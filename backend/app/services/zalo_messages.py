import asyncio
import ipaddress
import logging
import re
import socket
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo
from urllib.parse import urlparse
from urllib.parse import urljoin

import httpx
from fastapi import HTTPException, UploadFile
from sqlalchemy import exists, func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from ..config import settings
from ..db import async_session_maker
from ..models import (
    Guest, GuestZaloMapping, Workshop, ZaloDelivery, ZaloDeliveryItem,
    ZaloQuotaReservation, ZaloQuotaUsage, ZaloTemplate, ZaloUserChannel,
)
from .zalo_agent import bridge_request
from . import smax
from .zalo_sender import Sender, current_sender

log = logging.getLogger("zalo_messages")
VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")
BLOCK_TYPES = {"text", "image", "image_album", "video", "checkin_qr"}
# Block "checkin_qr": khi gửi, mỗi khách nhận một ảnh QR riêng mang đúng nội dung mà máy quét
# của nhân viên (GuestQrScanner) đọc: WORKSHOP_CHECKIN:v1:<workshop_id>:<guest_id>.
CHECKIN_QR_PREFIX = "WORKSHOP_CHECKIN:v1"
TEMPLATE_VARIABLES = {
    "guest": [
        "full_name", "phone", "email", "company", "role_title", "business_model",
        "guest_type", "party_size", "actual_party_size", "registration_status",
        "checkin_status",
    ],
    "workshop": ["workshop_name", "workshop_date", "workshop_time", "workshop_location", "workshop_branch"],
}
KNOWN_TEMPLATE_VARIABLES = set(TEMPLATE_VARIABLES["guest"] + TEMPLATE_VARIABLES["workshop"])
PLACEHOLDER_RE = re.compile(r"\{\{([A-Za-z_][A-Za-z0-9_]*)\}\}")


def guest_send_status(statuses: list[str]) -> str:
    if any(status in {"failed", "unknown"} for status in statuses):
        return "failed"
    if statuses and all(status == "sent" for status in statuses):
        return "sent"
    return "not_sent"


def validate_public_media_url(value: str) -> str:
    if value.startswith("/uploads/"):
        return value
    parsed = urlparse(value)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise ValueError("media URL phải dùng http(s)")
    try:
        addresses = {item[4][0] for item in socket.getaddrinfo(parsed.hostname, parsed.port or 443)}
    except socket.gaierror as exc:
        raise ValueError("Không phân giải được media URL") from exc
    for address in addresses:
        ip = ipaddress.ip_address(address)
        if not ip.is_global:
            raise ValueError("media URL không được trỏ tới mạng nội bộ")
    return value


def validate_template_text(text: str) -> None:
    remaining = PLACEHOLDER_RE.sub("", text)
    if "{" in remaining or "}" in remaining:
        raise ValueError("placeholder phải có dạng {{identifier}}")
    for name in PLACEHOLDER_RE.findall(text):
        if name not in KNOWN_TEMPLATE_VARIABLES:
            raise ValueError(f"placeholder không được hỗ trợ: {name}")


def validate_blocks(blocks: list[dict]) -> list[dict]:
    if not blocks:
        raise ValueError("content_blocks cần ít nhất 1 block")
    normalized: list[dict] = []
    pending_images: list[dict] = []
    media_count = 0

    def flush_images() -> None:
        if pending_images:
            normalized.append({"type": "image_album", "images": list(pending_images)})
            pending_images.clear()

    for block in blocks:
        if not isinstance(block, dict) or block.get("type") not in BLOCK_TYPES:
            raise ValueError("block type phải là text, image, video hoặc checkin_qr")
        kind = block["type"]
        value = dict(block)
        if kind == "text":
            flush_images()
            if not str(value.get("text") or "").strip():
                raise ValueError("text block cần text")
            if len(str(value["text"])) > 2000:
                raise ValueError("text block tối đa 2000 ký tự")
            validate_template_text(str(value["text"]))
            normalized.append(value)
        elif kind == "checkin_qr":
            flush_images()
            if any(item.get("type") == "checkin_qr" for item in normalized):
                raise ValueError("mỗi mẫu tin chỉ có một block QR check-in")
            caption = str(value.get("caption") or "").strip()
            qr_block: dict = {"type": "checkin_qr"}
            if caption:
                if len(caption) > 2000:
                    raise ValueError("chú thích QR tối đa 2000 ký tự")
                validate_template_text(caption)
                qr_block["caption"] = caption
            normalized.append(qr_block)
            media_count += 1
        elif kind in {"image", "image_album"}:
            images = [value] if kind == "image" else value.get("images")
            if not isinstance(images, list) or not images:
                raise ValueError("image block cần url")
            for image in images:
                if not isinstance(image, dict) or not image.get("url"):
                    raise ValueError("mỗi ảnh cần url")
                validate_public_media_url(str(image["url"]))
                pending_images.append({key: image[key] for key in ("url", "id") if key in image})
                media_count += 1
        else:
            flush_images()
            if not value.get("url"):
                raise ValueError("video block cần url")
            if not value.get("thumbnail_url"):
                raise ValueError("video block cần thumbnail_url")
            validate_public_media_url(str(value["url"]))
            validate_public_media_url(str(value["thumbnail_url"]))
            if (str(value["url"]).startswith("/") or str(value["thumbnail_url"]).startswith("/")) and not settings.PUBLIC_BASE_URL:
                raise ValueError("Cần cấu hình PUBLIC_BASE_URL để gửi video đã upload")
            normalized.append(value)
            media_count += 1
    flush_images()
    if media_count > min(settings.ZALO_TEMPLATE_MAX_MEDIA_COUNT, settings.ZALO_TEMPLATE_MAX_IMAGE_COUNT):
        raise ValueError("tổng số media (ảnh và video) vượt giới hạn 10")
    return normalized


def template_variables(guest: Guest, workshop: Workshop | None) -> dict[str, str]:
    values = {name: "" for name in KNOWN_TEMPLATE_VARIABLES}
    for name in TEMPLATE_VARIABLES["guest"]:
        value = getattr(guest, name, None)
        values[name] = "" if value is None else str(value)
    if workshop:
        values.update({
            "workshop_name": workshop.name or "",
            "workshop_date": workshop.event_date.strftime("%d/%m/%Y") if workshop.event_date else "",
            "workshop_time": workshop.event_time.strftime("%H:%M") if workshop.event_time else "",
            "workshop_location": workshop.location or "",
            "workshop_branch": workshop.branch or "",
        })
    return values


def render_template_text(text: str, values: dict[str, str]) -> str:
    rendered = PLACEHOLDER_RE.sub(lambda match: values.get(match.group(1), ""), text)
    if len(rendered) > 2000:
        raise ValueError("text block tối đa 2000 ký tự sau khi render")
    return rendered


def checkin_qr_payload(workshop_id, guest_id) -> str:
    return f"{CHECKIN_QR_PREFIX}:{workshop_id}:{guest_id}"


def write_checkin_qr_image(guest: Guest) -> str:
    """Vẽ QR check-in của khách thành PNG trong /uploads, trả URL /uploads/... .

    Tên file ngẫu nhiên (uuid4) nên không đoán được đường dẫn QR của khách khác."""
    import segno

    qr = segno.make(checkin_qr_payload(guest.workshop_id, guest.id), error="m")
    path, url = local_upload_path("checkin-qr", "qr.png")
    qr.save(str(path), kind="png", scale=12, border=4, dark="#0D3B42", light="#FFFFFF")
    return url


def render_block(block: dict, values: dict[str, str], guest: Guest | None = None) -> dict:
    rendered = dict(block)
    if rendered.get("type") == "text":
        rendered["text"] = render_template_text(str(rendered.get("text") or ""), values)
    elif rendered.get("type") == "checkin_qr":
        if guest is None:
            raise ValueError("block QR check-in cần thông tin khách")
        # Gửi như một album 1 ảnh: cả Smax lẫn bridge đã hỗ trợ sẵn, kèm chú thích nếu có.
        album: dict = {"type": "image_album", "images": [{"url": write_checkin_qr_image(guest)}], "checkin_qr": True}
        if rendered.get("caption"):
            album["caption"] = render_template_text(str(rendered["caption"]), values)
        return album
    return rendered


def calls_per_guest(blocks: list[dict]) -> int:
    return len(validate_blocks(blocks))


def local_upload_path(kind: str, filename: str) -> tuple[Path, str]:
    ext = Path(filename).suffix.lower() or ".bin"
    folder = Path(settings.UPLOAD_DIR) / "zalo" / kind
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{__import__('uuid').uuid4().hex}{ext}"
    return path, f"/uploads/zalo/{kind}/{path.name}"


async def save_media(file: UploadFile, kind: str) -> dict:
    mime = (file.content_type or "").lower()
    allowed = (mime.startswith("image/") if kind == "image" else mime.startswith("video/"))
    if not allowed:
        raise HTTPException(400, f"Định dạng {kind} không được hỗ trợ")
    data = await file.read()
    if not data or len(data) > settings.ZALO_MEDIA_MAX_FILE_BYTES:
        raise HTTPException(400, "File rỗng hoặc vượt dung lượng cho phép")
    path, url = local_upload_path(kind, file.filename or kind)
    path.write_bytes(data)
    return {"url": url, "file_name": file.filename, "mime_type": mime, "file_size": len(data)}


def album_bridge_paths(images: list[dict]) -> list[str]:
    """Map stored album URLs to the paths the bridge container reads.

    The bridge always mounts uploads at /uploads while the backend writes to
    settings.UPLOAD_DIR, so existence is checked against the local file and only
    the normalized bridge path is sent.
    """
    paths: list[str] = []
    for image in images:
        relative = str(image["url"]).removeprefix("/uploads/")
        if not (Path(settings.UPLOAD_DIR) / relative).is_file():
            raise ValueError(f"Ảnh không còn trên máy chủ: /uploads/{relative}")
        paths.append(f"/uploads/{relative}")
    return paths


async def cache_remote_media(blocks: list[dict]) -> list[dict]:
    async def download(url: str, kind: str) -> str:
        if url.startswith("/uploads/"):
            return url
        current = validate_public_media_url(url)
        async with httpx.AsyncClient(timeout=60.0, follow_redirects=False) as client:
            for _ in range(4):
                response = await client.get(current)
                if response.is_redirect:
                    location = response.headers.get("location")
                    if not location:
                        raise ValueError("Media redirect không hợp lệ")
                    current = validate_public_media_url(urljoin(current, location))
                    continue
                response.raise_for_status()
                mime = response.headers.get("content-type", "").split(";", 1)[0].lower()
                expected = "image/" if kind == "image" else "video/"
                if not mime.startswith(expected):
                    raise ValueError(f"URL không trả về {kind} hợp lệ")
                data = response.content
                if not data or len(data) > settings.ZALO_MEDIA_MAX_FILE_BYTES:
                    raise ValueError("Media URL rỗng hoặc vượt dung lượng cho phép")
                suffix = Path(urlparse(current).path).suffix or (".jpg" if kind == "image" else ".mp4")
                path, local_url = local_upload_path(kind, f"remote{suffix}")
                path.write_bytes(data)
                return local_url
        raise ValueError("Media URL redirect quá nhiều lần")

    cached: list[dict] = []
    for original in blocks:
        block = dict(original)
        if block.get("type") == "image":
            block["url"] = await download(str(block.get("url") or ""), "image")
        elif block.get("type") == "image_album":
            block["images"] = [
                {**image, "url": await download(str(image.get("url") or ""), "image")}
                for image in block.get("images") or []
            ]
        elif block.get("type") == "video":
            block["url"] = await download(str(block.get("url") or ""), "video")
            block["thumbnail_url"] = await download(str(block.get("thumbnail_url") or ""), "image")
        cached.append(block)
    return cached


async def _store_mapping(db: AsyncSession, guest: Guest, owner: str, recipient_id: str, name: str | None, resolution: dict) -> GuestZaloMapping:
    mapping = await db.get(GuestZaloMapping, guest.id)
    if mapping is None:
        mapping = GuestZaloMapping(guest_id=guest.id, account_owner_id=owner, recipient_id=recipient_id)
        db.add(mapping)
    mapping.account_owner_id = owner
    mapping.recipient_id = recipient_id
    mapping.recipient_name = name
    mapping.resolution = resolution
    mapping.resolved_at = mapping.refreshed_at = datetime.now(timezone.utc)
    await db.flush()
    return mapping


async def _consume_lookup(sender: Sender, amount: int) -> None:
    async with async_session_maker() as quota_db:
        try:
            await consume_quota(quota_db, "friend_lookup", amount, owner_id=sender.quota_owner)
            await quota_db.commit()
        except Exception:
            await quota_db.rollback()
            raise


async def _smax_lookup(db: AsyncSession, guest: Guest, sender: Sender) -> GuestZaloMapping | None:
    try:
        found = await smax.find_friend(sender.page_pid, guest.phone)
    except smax.SmaxRejected as exc:
        raise ValueError(str(exc)) from exc
    if not found:
        return None
    return await _store_mapping(db, guest, sender.mapping_owner, found["uid"], found["display_name"] or None, {
        "provider": "smax", "page_pid": sender.page_pid, "user_id": found["uid"],
        "display_name": found["display_name"], "avatar": found.get("avatar"),
    })


async def resolve_recipient(db: AsyncSession, guest: Guest, *, refresh: bool = False, sender: Sender | None = None) -> GuestZaloMapping | None:
    sender = sender or await current_sender(db)
    mapping = await db.get(GuestZaloMapping, guest.id)
    if mapping and mapping.account_owner_id == sender.mapping_owner and not refresh:
        return mapping
    await _consume_lookup(sender, 1)
    if sender.provider == "smax":
        return await _smax_lookup(db, guest, sender)
    try:
        result = await bridge_request("POST", "/resolve-recipient", {
            "account_owner_id": sender.mapping_owner,
            "guest_id": str(guest.id), "name": guest.full_name, "phone": guest.phone,
        })
    except HTTPException as exc:
        if exc.status_code == 404:
            return None
        raise
    recipient_id = str(result.get("thread_id") or result.get("recipient_id") or result.get("user_id") or result.get("id") or "").strip()
    if not recipient_id:
        return None
    return await _store_mapping(db, guest, sender.mapping_owner, recipient_id,
                                result.get("recipient_name") or result.get("name"), result)


async def resolve_recipients(db: AsyncSession, guests: list[Guest], *, refresh: bool = False, sender: Sender | None = None) -> dict:
    sender = sender or await current_sender(db)
    pending = []
    resolved = {}
    for guest in guests:
        mapping = await db.get(GuestZaloMapping, guest.id)
        if mapping and mapping.account_owner_id == sender.mapping_owner and not refresh:
            resolved[guest.id] = mapping
        else:
            pending.append(guest)
    if not pending:
        return resolved
    await _consume_lookup(sender, len(pending))
    if sender.provider == "smax":
        # Smax không có API tra nhiều SĐT một lần → tra lần lượt
        for guest in pending:
            mapping = await _smax_lookup(db, guest, sender)
            if mapping:
                resolved[guest.id] = mapping
        return resolved
    result = await bridge_request("POST", "/resolve-recipients", {
        "account_owner_id": sender.mapping_owner,
        "recipients": [
            {"guest_id": str(guest.id), "name": guest.full_name, "phone": guest.phone}
            for guest in pending
        ],
    })
    items = {item.get("guest_id"): item for item in result.get("recipients", [])}
    for guest in pending:
        item = items.get(str(guest.id), {})
        recipient_id = str(item.get("thread_id") or item.get("recipient_id") or item.get("user_id") or item.get("id") or "").strip()
        if not recipient_id:
            continue
        resolved[guest.id] = await _store_mapping(db, guest, sender.mapping_owner, recipient_id,
                                                  item.get("recipient_name") or item.get("name"), item)
    return resolved


async def selected_guests(db: AsyncSession, guest_ids: list, workshop_id=None) -> list[Guest]:
    stmt = select(Guest).where(Guest.deleted_at.is_(None))
    if guest_ids:
        stmt = stmt.where(Guest.id.in_(guest_ids))
    elif workshop_id:
        stmt = stmt.where(Guest.workshop_id == workshop_id)
    else:
        return []
    return list((await db.execute(stmt.order_by(Guest.full_name))).scalars().all())


UNLIMITED_QUOTA = 10_000_000  # "không giới hạn" — vẫn ghi nhận số đã dùng để theo dõi


def quota_limit(capability: str, *, smax_channel: bool = False) -> int:
    if capability not in ("friend_lookup", "message"):
        raise ValueError("capability quota không hợp lệ")
    if smax_channel:  # kênh Zalo cá nhân qua Smax: Smax/Zalo tự giới hạn
        return settings.ZALO_SMAX_DAILY_QUOTA or UNLIMITED_QUOTA
    if capability == "friend_lookup":
        return settings.ZALO_FRIEND_LOOKUP_DAILY_QUOTA
    if capability == "message":
        return settings.ZALO_MESSAGES_DAILY_QUOTA
    raise ValueError("capability quota không hợp lệ")


async def quota_usage(db: AsyncSession, capability: str, *, now: datetime | None = None, lock: bool = False,
                      owner_id: str | None = None) -> ZaloQuotaUsage:
    """Hạn mức theo tài khoản Zalo gửi: page_pid (Smax) hoặc owner id (bridge). Mặc định: nguồn gửi hiện tại."""
    if owner_id is None:
        owner_id = (await current_sender(db)).quota_owner
    now = now or datetime.now(timezone.utc)
    day = now.astimezone(VN_TZ).date()
    limit = quota_limit(capability, smax_channel=await db.get(ZaloUserChannel, owner_id) is not None)
    await db.execute(text("""
        INSERT INTO zalo_quota_usage (account_owner_id, capability, usage_date, daily_limit)
        VALUES (:owner_id, :capability, :day, :limit)
        ON CONFLICT (account_owner_id, capability, usage_date)
        DO UPDATE SET daily_limit = EXCLUDED.daily_limit
    """), {"owner_id": owner_id, "capability": capability, "day": day, "limit": limit})
    stmt = select(ZaloQuotaUsage).where(
        ZaloQuotaUsage.account_owner_id == owner_id,
        ZaloQuotaUsage.capability == capability,
        ZaloQuotaUsage.usage_date == day,
    )
    if lock:
        stmt = stmt.with_for_update()
    usage = await db.scalar(stmt)
    if not usage:
        raise RuntimeError("Không tạo được quota usage")
    return usage


async def consume_quota(db: AsyncSession, capability: str, amount: int, *, owner_id: str | None = None) -> None:
    usage = await quota_usage(db, capability, lock=True, owner_id=owner_id)
    if amount < 1 or usage.used_count + usage.reserved_count + amount > usage.daily_limit:
        raise ValueError(f"Đã vượt quota {capability} trong ngày")
    usage.used_count += amount
    usage.updated_at = datetime.now(timezone.utc)


async def reserve_quota(db: AsyncSession, amount: int, delivery_id, *, capability: str = "message", now: datetime | None = None,
                        owner_id: str | None = None) -> ZaloQuotaReservation:
    if amount < 1:
        raise ValueError("quota reservation phải lớn hơn 0")
    now = now or datetime.now(timezone.utc)
    usage = await quota_usage(db, capability, now=now, lock=True, owner_id=owner_id)
    day = usage.usage_date
    # Active deliveries own their reservation until every item reaches a terminal
    # state. A wall-clock TTL must not release quota while the worker can still send.
    if not usage or usage.used_count + usage.reserved_count + amount > usage.daily_limit:
        left = max(0, usage.daily_limit - usage.used_count - usage.reserved_count) if usage else 0
        raise ValueError(f"Đã vượt quota gửi Zalo trong ngày: cần {amount} tin, kênh chỉ còn {left}/{usage.daily_limit if usage else 0} tin hôm nay")
    usage.reserved_count += amount
    usage.updated_at = now
    reservation = ZaloQuotaReservation(
        account_owner_id=usage.account_owner_id, capability=capability,
        usage_date=day, delivery_id=delivery_id, amount=amount,
        expires_at=now + timedelta(seconds=settings.ZALO_MESSAGES_RESERVATION_TTL_SECONDS),
    )
    db.add(reservation)
    await db.flush()
    return reservation


async def settle_quota(db: AsyncSession, delivery_id, *, consumed: int = 0, released: int = 0) -> None:
    reservation = await db.scalar(select(ZaloQuotaReservation).where(
        ZaloQuotaReservation.delivery_id == delivery_id,
    ).with_for_update())
    if not reservation:
        return
    unsettled = reservation.amount - reservation.consumed_count - reservation.released_count
    consumed = min(max(0, consumed), unsettled)
    released = min(max(0, released), unsettled - consumed)
    if not consumed and not released:
        return
    usage = await db.scalar(select(ZaloQuotaUsage).where(
        ZaloQuotaUsage.account_owner_id == reservation.account_owner_id,
        ZaloQuotaUsage.capability == reservation.capability,
        ZaloQuotaUsage.usage_date == reservation.usage_date,
    ).with_for_update())
    if not usage:
        raise RuntimeError("Không tìm thấy quota usage của reservation")
    usage.reserved_count -= consumed + released
    usage.used_count += consumed
    reservation.consumed_count += consumed
    reservation.released_count += released
    if reservation.consumed_count + reservation.released_count == reservation.amount:
        reservation.status = "completed" if reservation.consumed_count else "released"
    usage.updated_at = reservation.updated_at = datetime.now(timezone.utc)


async def reopen_quota(db: AsyncSession, delivery_id, amount: int = 1) -> None:
    reservation = await db.scalar(select(ZaloQuotaReservation).where(
        ZaloQuotaReservation.delivery_id == delivery_id,
    ).with_for_update())
    if not reservation or reservation.released_count < amount:
        raise ValueError("Không còn quota reservation để retry")
    usage = await db.scalar(select(ZaloQuotaUsage).where(
        ZaloQuotaUsage.account_owner_id == reservation.account_owner_id,
        ZaloQuotaUsage.capability == reservation.capability,
        ZaloQuotaUsage.usage_date == reservation.usage_date,
    ).with_for_update())
    if not usage or usage.used_count + usage.reserved_count + amount > usage.daily_limit:
        raise ValueError("Đã vượt quota gửi Zalo trong ngày")
    reservation.released_count -= amount
    reservation.status = "active"
    usage.reserved_count += amount
    usage.updated_at = reservation.updated_at = datetime.now(timezone.utc)


async def ensure_current_day_reservation(db: AsyncSession, delivery_id) -> None:
    reservation = await db.scalar(select(ZaloQuotaReservation).where(
        ZaloQuotaReservation.delivery_id == delivery_id,
    ).with_for_update())
    if not reservation:
        raise RuntimeError("Không tìm thấy quota reservation")
    now = datetime.now(timezone.utc)
    current_day = now.astimezone(VN_TZ).date()
    if reservation.usage_date == current_day:
        return
    remainder = reservation.amount - reservation.consumed_count - reservation.released_count
    old_usage = await db.scalar(select(ZaloQuotaUsage).where(
        ZaloQuotaUsage.account_owner_id == reservation.account_owner_id,
        ZaloQuotaUsage.capability == reservation.capability,
        ZaloQuotaUsage.usage_date == reservation.usage_date,
    ).with_for_update())
    new_usage = await quota_usage(db, reservation.capability, now=now, lock=True, owner_id=reservation.account_owner_id)
    if new_usage.used_count + new_usage.reserved_count + remainder > new_usage.daily_limit:
        raise ValueError("Không đủ quota gửi Zalo của ngày hiện tại")
    if old_usage:
        old_usage.reserved_count = max(0, old_usage.reserved_count - remainder)
    new_usage.reserved_count += remainder
    reservation.usage_date = current_day
    reservation.updated_at = now


async def create_delivery(db: AsyncSession, template: ZaloTemplate, guests: list[Guest], created_by=None, batch_id=None, refresh=False,
                          idempotency_key=None, page_pid: str | None = None) -> ZaloDelivery:
    if not settings.ZALO_MESSAGES_ENABLED:
        raise ValueError("Gửi tin Zalo đang tắt trên máy chủ này (ZALO_MESSAGES_ENABLED=false)")
    sender = await current_sender(db, page_pid)
    blocks = validate_blocks(template.content_blocks)
    delivery = ZaloDelivery(batch_id=batch_id, template_id=template.id, template_name=template.name,
                             content_blocks=blocks, recipient_count=len(guests), created_by=created_by,
                             idempotency_key=str(idempotency_key), sender_page_pid=sender.page_pid)
    db.add(delivery)
    await db.flush()
    mappings = await resolve_recipients(db, guests, refresh=refresh, sender=sender)
    resolved: list[tuple[Guest, GuestZaloMapping]] = []
    workshops: dict = {}
    for guest in guests:
        mapping = mappings.get(guest.id)
        if mapping:
            resolved.append((guest, mapping))
            if guest.workshop_id not in workshops:
                workshops[guest.workshop_id] = await db.get(Workshop, guest.workshop_id)
    if not resolved:
        raise ValueError("Không resolve được recipient Zalo nào")
    delivery.recipient_count = len(resolved)
    required = len(blocks) * len(resolved)
    await reserve_quota(db, required, delivery.id, owner_id=sender.quota_owner)
    for guest, mapping in resolved:
        for position, block in enumerate(blocks):
            db.add(ZaloDeliveryItem(
                delivery_id=delivery.id, guest_id=guest.id,
                recipient_id=mapping.recipient_id, recipient_name=mapping.recipient_name,
                phone=guest.phone, block_position=position,
                block_payload=render_block(block, template_variables(guest, workshops.get(guest.workshop_id)), guest),
                quota_cost=1,
            ))
    await db.flush()
    return delivery


AUTO_SEND_NEW_GUEST = "auto_send_new_guest"
AUTO_SEND_CONFIRMED = "auto_send_confirmed"
AUTO_SEND_CHECKIN = "auto_send_checkin"


async def _already_auto_sent(db: AsyncSession, template_id, guest_id, event_type: str) -> bool:
    return await db.scalar(select(ZaloDelivery.id).where(
        ZaloDelivery.template_id == template_id,
        ZaloDelivery.idempotency_key == f"{event_type}:{template_id}:{guest_id}",
    ).limit(1)) is not None


async def enqueue_auto_send(db: AsyncSession, guest: Guest, event_type: str) -> list[ZaloDelivery]:
    if not settings.ZALO_MESSAGES_ENABLED:
        return []
    if event_type not in {AUTO_SEND_NEW_GUEST, AUTO_SEND_CONFIRMED, AUTO_SEND_CHECKIN}:
        raise ValueError("event_type auto-send không hợp lệ")
    flag = event_type
    templates = list((await db.execute(select(ZaloTemplate).where(
        ZaloTemplate.status == "active",
        getattr(ZaloTemplate, flag).is_(True),
    ).order_by(ZaloTemplate.updated_at.desc()))).scalars())
    deliveries: list[ZaloDelivery] = []
    for template in templates:
        key = f"{event_type}:{template.id}:{guest.id}"
        if await _already_auto_sent(db, template.id, guest.id, event_type):
            continue
        # Auto-send chạy ngay trong request check-in / đăng ký: lỗi của Smax hoặc bridge
        # (timeout, 429, 5xx, HTTPException 503…) không được làm hỏng nghiệp vụ chính.
        # Savepoint để dòng delivery dở dang bị rollback, phần còn lại của giao dịch vẫn commit được.
        try:
            async with db.begin_nested():
                delivery = await create_delivery(
                    db, template, [guest], created_by=None, idempotency_key=key,
                )
            deliveries.append(delivery)
        except ValueError as exc:
            log.warning("auto-send %s skipped for template=%s guest=%s: %s", event_type, template.id, guest.id, exc)
        except Exception:
            log.exception("auto-send %s failed for template=%s guest=%s", event_type, template.id, guest.id)
    return deliveries


async def enqueue_auto_send_new_guest(db: AsyncSession, guest: Guest) -> list[ZaloDelivery]:
    return await enqueue_auto_send(db, guest, AUTO_SEND_NEW_GUEST)


async def enqueue_auto_send_confirmed(db: AsyncSession, guest: Guest) -> list[ZaloDelivery]:
    """Tự gửi khi đăng ký được xác nhận (tự động hoặc nhân viên bấm xác nhận)."""
    return await enqueue_auto_send(db, guest, AUTO_SEND_CONFIRMED)


async def enqueue_auto_send_checkin(db: AsyncSession, guest: Guest) -> list[ZaloDelivery]:
    return await enqueue_auto_send(db, guest, AUTO_SEND_CHECKIN)


# ───────────── Broadcast từ block Smax (Zalo User) ─────────────
# Biến trong block Smax dạng {{tên}}: nhận biến của workshop + vài tên thường dùng trong Smax.
SMAX_VAR_ALIASES = {"name": "full_name", "customer_name": "full_name", "ten": "full_name", "sdt": "phone"}


def smax_block_contents(block: dict) -> list[dict]:
    """Card tin nhắn Zalo User → các block gửi: chữ trước, ảnh sau (Smax bỏ chữ nếu gửi kèm ảnh)."""
    from .smax_blocks import card_view, message_cards
    out: list[dict] = []
    for card in message_cards(block):
        view = card_view(card)
        if view["text"].strip():
            if len(view["text"]) > 2000:
                raise ValueError("Tin chữ trong block dài quá 2000 ký tự")
            out.append({"type": "text", "text": view["text"]})
        if view["images"]:
            out.append({"type": "image_album", "images": [{"url": u} for u in view["images"]]})
    if not out:
        raise ValueError("Block không có nội dung chữ hoặc ảnh để gửi")
    return out


def unknown_placeholders(blocks: list[dict]) -> list[str]:
    names = set()
    for b in blocks:
        if b["type"] == "text":
            names.update(PLACEHOLDER_RE.findall(b["text"]))
    return sorted(n for n in names if n not in KNOWN_TEMPLATE_VARIABLES and n not in SMAX_VAR_ALIASES)


def render_smax_block(block: dict, values: dict[str, str]) -> dict:
    if block.get("type") != "text":
        return dict(block)
    text_value = PLACEHOLDER_RE.sub(lambda m: values.get(SMAX_VAR_ALIASES.get(m.group(1), m.group(1)), ""), block["text"])
    return {**block, "text": text_value}


def dedupe_by_phone(guests: list[Guest]) -> tuple[list[Guest], int]:
    """Mỗi SĐT chỉ nhận 1 lần (một người đăng ký nhiều lần). Trả (danh sách, số bị bỏ do trùng)."""
    seen, out = set(), []
    for g in guests:
        key = re.sub(r"\D", "", g.phone or "")[-9:]
        if key and key in seen:
            continue
        if key:
            seen.add(key)
        out.append(g)
    return out, len(guests) - len(out)


async def create_smax_broadcast(db: AsyncSession, block_id: str, guests: list[Guest], *, created_by=None, batch_id=None,
                                page_pid: str | None = None, rate_per_minute: int = 60, idempotency_key=None) -> ZaloDelivery:
    """Xếp hàng gửi block Smax cho khách. Tra Zalo theo SĐT để worker làm dần (không chặn request)."""
    if not settings.ZALO_MESSAGES_ENABLED:
        raise ValueError("Gửi tin Zalo đang tắt trên máy chủ này (ZALO_MESSAGES_ENABLED=false)")
    from .smax_blocks import get_block
    sender = await current_sender(db, page_pid)
    if sender.provider != "smax":
        raise ValueError("Broadcast block Smax cần dùng kênh Zalo qua Smax")
    try:
        block = await get_block(block_id)
    except smax.SmaxRejected as exc:
        raise ValueError(str(exc)) from exc
    if not block or block.get("platform") != "zaloweb":
        raise ValueError("Không tìm thấy block Zalo User trên Smax")
    contents = smax_block_contents(block)
    unknown = unknown_placeholders(contents)
    if unknown:
        raise ValueError("Block có biến chưa hỗ trợ: " + ", ".join("{{%s}}" % n for n in unknown))
    guests = [g for g in guests if g.phone]
    guests, _dupes = dedupe_by_phone(guests)
    if not guests:
        raise ValueError("Không có khách nào có số điện thoại")
    rate = max(1, min(int(rate_per_minute or 60), 120))
    delivery = ZaloDelivery(batch_id=batch_id, template_id=None, template_name=f"Broadcast · {block.get('name') or block_id}",
                            content_blocks=contents, recipient_count=len(guests), created_by=created_by,
                            idempotency_key=str(idempotency_key), sender_page_pid=sender.page_pid,
                            rate_per_minute=rate, source="smax_block", smax_block_id=block_id)
    db.add(delivery)
    await db.flush()
    await reserve_quota(db, len(contents) * len(guests), delivery.id, owner_id=sender.quota_owner)
    workshops: dict = {}
    for guest in guests:
        if guest.workshop_id not in workshops:
            workshops[guest.workshop_id] = await db.get(Workshop, guest.workshop_id)
        mapping = await db.get(GuestZaloMapping, guest.id)
        known = mapping if mapping and mapping.account_owner_id == sender.mapping_owner else None
        values = template_variables(guest, workshops.get(guest.workshop_id))
        for position, content in enumerate(contents):
            db.add(ZaloDeliveryItem(
                delivery_id=delivery.id, guest_id=guest.id,
                recipient_id=known.recipient_id if known else None,
                recipient_name=known.recipient_name if known else None,
                phone=guest.phone, block_position=position,
                block_payload=render_smax_block(content, values), quota_cost=1,
            ))
    await db.flush()
    return delivery


async def _finish_delivery_if_done(db: AsyncSession, delivery: ZaloDelivery) -> None:
    remaining = await db.scalar(select(ZaloDeliveryItem.id).where(
        ZaloDeliveryItem.delivery_id == delivery.id, ZaloDeliveryItem.status.in_(["pending", "sending"])
    ).limit(1))
    if not remaining:
        guest_states = (await db.execute(select(
            ZaloDeliveryItem.guest_id, ZaloDeliveryItem.status
        ).where(ZaloDeliveryItem.delivery_id == delivery.id))).all()
        statuses: dict = {}
        for guest_id, status in guest_states:
            statuses.setdefault(guest_id, []).append(status)
        delivery.sent_count = sum(all(status == "sent" for status in values) for values in statuses.values())
        delivery.failed_count = sum(any(status == "failed" for status in values) for values in statuses.values())
        has_pending = any(status in {"pending", "sending"} for values in statuses.values() for status in values)
        has_success = any(status == "sent" for values in statuses.values() for status in values)
        has_failed = any(status == "failed" for values in statuses.values() for status in values)
        if has_pending:
            delivery.status = "queued"
        elif has_failed and has_success:
            delivery.status = "partial_success"
        elif has_failed:
            delivery.status = "failed"
        else:
            delivery.status = "success"
        delivery.completed_at = datetime.now(timezone.utc)
        if delivery.batch_id:
            from ..models import ZaloDeliveryBatch
            batch = await db.get(ZaloDeliveryBatch, delivery.batch_id)
            if batch:
                batch.status = delivery.status
                batch.updated_at = delivery.completed_at


async def _resolve_deferred(db: AsyncSession, delivery: ZaloDelivery, item: ZaloDeliveryItem) -> bool:
    """Broadcast: tra Zalo theo SĐT ngay trước khi gửi. Không có Zalo → bỏ mọi tin của khách này trong lượt."""
    guest = await db.get(Guest, item.guest_id) if item.guest_id else None
    error = None
    mapping = None
    if guest:
        try:
            sender = await current_sender(db, delivery.sender_page_pid)
            mapping = await resolve_recipient(db, guest, sender=sender)
        except smax.SmaxError as exc:  # tạm thời → thử lại sau
            item.next_attempt_at = datetime.now(timezone.utc) + timedelta(minutes=1)
            item.last_error = str(exc)
            return False
        except ValueError as exc:
            error = str(exc)
    if mapping:
        siblings = (await db.execute(select(ZaloDeliveryItem).where(
            ZaloDeliveryItem.delivery_id == delivery.id, ZaloDeliveryItem.guest_id == item.guest_id))).scalars().all()
        for s in siblings:
            s.recipient_id, s.recipient_name = mapping.recipient_id, mapping.recipient_name
        return True
    reason = error or "Không tìm thấy Zalo của số điện thoại này"
    now = datetime.now(timezone.utc)
    pending = (await db.execute(select(ZaloDeliveryItem).where(
        ZaloDeliveryItem.delivery_id == delivery.id, ZaloDeliveryItem.guest_id == item.guest_id,
        ZaloDeliveryItem.status == "pending"))).scalars().all()
    for s in pending:
        s.status, s.last_error, s.updated_at = "failed", reason, now
    await settle_quota(db, delivery.id, released=sum(s.quota_cost for s in pending))
    await _finish_delivery_if_done(db, delivery)
    return False


class _Sent(Exception):
    """Đánh dấu đã gửi xong qua Smax (thoát khối try của đường bridge)."""


def _public_url(url: str) -> str:
    url = str(url)
    if url.startswith("/"):
        url = f"{(settings.PUBLIC_BASE_URL or '').rstrip('/')}{url}"
    if not url.startswith("https://"):
        raise ValueError("Ảnh/video phải có link https công khai để Smax tải (kiểm tra PUBLIC_BASE_URL)")
    return url


async def _send_block_smax(item: ZaloDeliveryItem, page_pid: str) -> None:
    """Một block template → các lần gọi Smax. Chữ không gộp với ảnh (Smax bỏ mất chữ); video gửi dạng file."""
    block = item.block_payload
    steps: list[dict] = []
    if block["type"] == "text":
        steps.append({"message": block["text"]})
    elif block["type"] == "image_album":
        steps.append({"images": [_public_url(img["url"]) for img in block["images"]]})
        if block.get("caption"):
            steps.append({"message": block["caption"]})
    else:
        steps.append({"file": _public_url(block["url"])})
        if block.get("caption"):
            steps.append({"message": block["caption"]})
    message_ids = list(item.message_ids or [])
    responses = []
    for content in steps:
        resp = await smax.send_zaloweb(page_pid, str(item.recipient_id), content)
        responses.append(resp)
        mid = smax.message_id(resp)
        if mid:
            message_ids.append(mid)
    item.status, item.message_ids, item.sent_at = "sent", message_ids, datetime.now(timezone.utc)
    item.provider_response = {"provider": "smax", "page_pid": page_pid, "responses": responses}


async def process_once(db: AsyncSession) -> None:
    now = datetime.now(timezone.utc)
    await db.execute(update(ZaloDeliveryItem).where(
        ZaloDeliveryItem.status == "sending",
        ZaloDeliveryItem.sending_started_at < now - timedelta(minutes=10),
    ).values(status="pending", next_attempt_at=now, updated_at=now))
    earlier = aliased(ZaloDeliveryItem)
    deferred = select(ZaloDelivery.id).where(ZaloDelivery.source == "smax_block")
    item = await db.scalar(select(ZaloDeliveryItem).where(
        ZaloDeliveryItem.status == "pending", ZaloDeliveryItem.next_attempt_at <= now,
        (ZaloDeliveryItem.recipient_id.is_not(None)) | (ZaloDeliveryItem.delivery_id.in_(deferred)),
        ~exists().where(
            earlier.delivery_id == ZaloDeliveryItem.delivery_id,
            earlier.guest_id == ZaloDeliveryItem.guest_id,
            earlier.block_position < ZaloDeliveryItem.block_position,
            earlier.status != "sent",
        ),
    ).order_by(ZaloDeliveryItem.created_at, ZaloDeliveryItem.guest_id,
               ZaloDeliveryItem.block_position).with_for_update(skip_locked=True).limit(1))
    if not item:
        await db.commit()
        return
    delivery = await db.get(ZaloDelivery, item.delivery_id)
    if delivery.rate_per_minute:
        # Giãn nhịp như Broadcast của Smax: tối đa rate_per_minute tin/phút cho lượt gửi này
        interval = timedelta(seconds=60 / max(1, delivery.rate_per_minute))
        last = await db.scalar(select(func.max(ZaloDeliveryItem.sending_started_at)).where(
            ZaloDeliveryItem.delivery_id == delivery.id, ZaloDeliveryItem.id != item.id))
        if last and now - last < interval:
            item.next_attempt_at = last + interval
            await db.commit()
            return
    if not item.recipient_id:
        if not await _resolve_deferred(db, delivery, item):
            await db.commit()
            return
    try:
        await ensure_current_day_reservation(db, delivery.id)
    except ValueError as exc:
        item.next_attempt_at = now + timedelta(minutes=5)
        item.last_error = str(exc)
        await db.commit()
        return
    item.status, item.attempt_count, item.sending_started_at = "sending", item.attempt_count + 1, now
    await db.commit()
    try:
        if delivery.sender_page_pid:
            await _send_block_smax(item, delivery.sender_page_pid)
            await settle_quota(db, delivery.id, consumed=item.quota_cost)
            raise _Sent()
        message_ids = list(item.message_ids or [])
        block = item.block_payload
        payload = {
            "account_owner_id": settings.ZALO_AGENT_ACCOUNT_OWNER_ID,
            "thread_id": item.recipient_id, "thread_type": 0,
            "delivery_id": str(delivery.id), "item_id": str(item.id),
        }
        if block["type"] == "text":
            payload.update({"type": "text", "text": block["text"]})
        elif block["type"] == "image_album":
            paths = album_bridge_paths(block["images"])
            payload.update({"type": "image_album", "paths": paths})
            if block.get("caption") is not None:
                payload["caption"] = block["caption"]
        else:
            url = str(block["url"])
            thumb = str(block["thumbnail_url"])
            if url.startswith("/"):
                url = f"{(settings.PUBLIC_BASE_URL or '').rstrip('/')}{url}"
            if thumb.startswith("/"):
                thumb = f"{(settings.PUBLIC_BASE_URL or '').rstrip('/')}{thumb}"
            payload.update({"type": "video", "url": url, "thumbnail_url": thumb,
                            "metadata": block.get("metadata") or {}})
            if block.get("caption") is not None:
                payload["caption"] = block["caption"]
        result = await bridge_request("POST", "/messages", payload)
        result_data = result.get("result") if isinstance(result, dict) else {}
        message_id = (result_data or {}).get("message_id") or (result_data or {}).get("msg_id") or result.get("message_id")
        if message_id:
            message_ids.append(str(message_id))
        item.status, item.message_ids, item.sent_at = "sent", message_ids, datetime.now(timezone.utc)
        item.provider_response = result
        await settle_quota(db, delivery.id, consumed=item.quota_cost)
    except _Sent:
        pass
    except Exception as exc:
        item.last_error = str(exc)
        item.provider_response = item.provider_response or {}
        if isinstance(exc, smax.SmaxRejected):
            exc = ValueError(str(exc))  # từ chối có lý do → không thử lại
        if (isinstance(exc, HTTPException) and exc.status_code == 503) or isinstance(exc, smax.SmaxAmbiguousError):
            item.status = "unknown"
            await settle_quota(db, delivery.id, consumed=item.quota_cost)
            item.updated_at = datetime.now(timezone.utc)
            await db.commit()
            return
        if item.attempt_count < settings.ZALO_MESSAGES_MAX_ATTEMPTS and not isinstance(exc, ValueError):
            item.status, item.next_attempt_at = "pending", now + timedelta(seconds=2 ** item.attempt_count)
        else:
            item.status = "failed"
            await settle_quota(db, delivery.id, released=item.quota_cost)
            blocked = await db.scalars(select(ZaloDeliveryItem).where(
                ZaloDeliveryItem.delivery_id == item.delivery_id,
                ZaloDeliveryItem.guest_id == item.guest_id,
                ZaloDeliveryItem.block_position > item.block_position,
                ZaloDeliveryItem.status == "pending",
            ))
            blocked_items = list(blocked)
            for blocked_item in blocked_items:
                blocked_item.status = "failed"
                blocked_item.last_error = "Bị chặn bởi provider call trước đó"
                blocked_item.updated_at = datetime.now(timezone.utc)
            if blocked_items:
                await settle_quota(db, delivery.id, released=sum(x.quota_cost for x in blocked_items))
    item.updated_at = datetime.now(timezone.utc)
    await _finish_delivery_if_done(db, delivery)
    delivery.updated_at = datetime.now(timezone.utc)
    await db.commit()


async def worker_loop(session_maker) -> None:
    while True:
        try:
            async with session_maker() as db:
                await process_once(db)
        except Exception:
            log.exception("Zalo message worker iteration failed")
        await asyncio.sleep(max(1, settings.ZALO_MESSAGES_WORKER_INTERVAL_SECONDS))
