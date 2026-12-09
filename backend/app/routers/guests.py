import re
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.workshop_access import WORKSHOP_PERMISSIONS, allowed_workshop_ids, is_global_workshop_admin, require_workshop_permission
from ..db import get_db
from ..models import AdminUser, CheckinLog, Guest, GuestNote, WelcomeEvent, Workshop, ZbsDelivery
from ..schemas import (
    GuestOut, GuestUpdate, GuestUpdateResult, CheckinResult,
    GuestNoteCreate, GuestNoteOut, GuestNoteUpdate,
    CheckinSelfRequest, GuestQrInfo, GuestSelfCheckinRequest, LookupByPhoneResult,
    PublicCheckinGuest, SelfCheckinResult, SelfRegisterRequest, SelfRegisterResult,
)
from ..services.guest_notes import notes_summaries
from ..services.gifts import redeemed_counts
from ..services.zalo_uid import uids_for_guests
from ..services.public_rate_limit import client_address, hit
from ..services.registration_confirmation import confirm_registration
from ..services.zbs import normalize_phone as normalize_zbs_phone, refresh_registration_recipient
from ..redis_client import is_duplicate, mark_checked_in, clear_dedup
from ..ws import manager
from ..auth.dependencies import current_user, require_permission

router = APIRouter(prefix="/api", tags=["guests"])


def _now():
    return datetime.now(timezone.utc)


def normalize_phone(phone: str) -> str:
    """Chuẩn hoá SĐT: bỏ hết ký tự không phải số, convert +84/84 prefix → 0.

    Ví dụ: "+84 909 123 456" -> "0909123456"
           "84909123456"      -> "0909123456"
           "0909.123.456"     -> "0909123456"
    """
    digits = re.sub(r"\D", "", phone or "")
    if digits.startswith("84") and len(digits) >= 11:
        digits = "0" + digits[2:]
    return digits


async def _load_guest(db: AsyncSession, guest_id: uuid.UUID) -> Guest:
    g = await db.get(Guest, guest_id)
    if not g:
        raise HTTPException(404, "guest not found")
    return g


def _can_edit_guest_note(user: AdminUser, note: GuestNote) -> bool:
    return user.role in {"admin", "super_admin"} or note.author_user_id == user.id


def _note_content(value: str) -> str:
    content = value.strip()
    if not content:
        raise HTTPException(422, "note content must not be empty")
    return content


def _guest_note_out(note: GuestNote, author_name: str | None, author_email: str | None) -> GuestNoteOut:
    return GuestNoteOut(
        id=note.id,
        guest_id=note.guest_id,
        author_user_id=note.author_user_id,
        author_name=author_name or author_email or "Tài khoản đã xóa",
        content=note.content,
        created_at=note.created_at,
        updated_at=note.updated_at,
    )


async def _broadcast_welcome(db: AsyncSession, workshop_id: uuid.UUID, guest: Guest):
    """Broadcast welcome event via WebSocket + save to welcome_events table."""
    we = WelcomeEvent(
        workshop_id=workshop_id,
        guest_id=guest.id,
        display_name=guest.full_name,
        display_message="Chào mừng anh/chị đến với Workshop",
        event_type="welcome",
    )
    db.add(we)
    await db.commit()
    await manager.broadcast({
        "type": "welcome",
        "workshop_id": str(workshop_id),
        "guest_id": str(guest.id),
        "display_name": guest.full_name,
        "display_message": we.display_message,
    })


async def _do_checkin(
    db: AsyncSession,
    guest: Guest,
    actual_party_size: int | None,
    method: str,
) -> Guest:
    """Core check-in logic, dùng chung cho admin flow và self QR flow.

    Quy tắc cộng dồn:
      - Nếu chưa check-in: lần đầu, đặt actual_party_size, tạo log.
      - Nếu đã check-in: cộng dồn actual_party_size vào giá trị hiện tại,
        KHÔNG đổi checked_in_at, KHÔNG tạo log mới (chỉ update note cộng dồn).
    """
    if guest.registration_status != "confirmed":
        raise HTTPException(409, "Khách đang chờ xác nhận đăng ký")
    workshop = await db.get(Workshop, guest.workshop_id)
    if workshop is not None and workshop.status == "cancelled":
        raise HTTPException(409, "Workshop đã huỷ, không thể check-in")
    added = max(1, actual_party_size or guest.party_size or 1)

    if guest.checkin_status == "checked_in":
        # Cộng dồn — giữ checked_in_at nguyên thuỷ (theo yêu cầu A)
        previous = guest.actual_party_size or guest.party_size or 1
        guest.actual_party_size = previous + added
        guest.note = (guest.note or "").rstrip()
        if guest.note:
            guest.note += " | "
        guest.note += f"Cộng dồn tham gia: +{added} (tổng {guest.actual_party_size}) lúc {_now().isoformat()}"
        guest.local_updated_at = _now()
        await db.commit()
        await db.refresh(guest)
        return guest

    # Lần đầu check-in
    guest.checkin_status = "checked_in"
    guest.checked_in_at = _now()
    guest.actual_party_size = added
    guest.local_updated_at = _now()

    log = CheckinLog(
        workshop_id=guest.workshop_id,
        guest_id=guest.id,
        method=method,
        status="checked_in",
        checked_in_at=_now(),
        checked_in_by=method,
        note=f"actual_party_size={added}",
    )
    db.add(log)
    from ..services.zbs import enqueue_checkin
    from ..services.zalo_messages import enqueue_auto_send_checkin
    await enqueue_checkin(db, guest)
    await enqueue_auto_send_checkin(db, guest)
    await db.commit()
    await mark_checked_in(guest.workshop_id, guest.id)

    await _broadcast_welcome(db, guest.workshop_id, guest)

    await db.refresh(guest)
    return guest


# =================================================================
# Self check-in và QR nhân viên. PHẢI ĐẶT TRƯỚC /guests/{guest_id}
# để FastAPI match đúng route (static path > dynamic path)
# =================================================================

@router.get(
    "/guests/{guest_id}/qr-info",
    response_model=GuestQrInfo
)
async def get_guest_qr_info(guest_id: uuid.UUID, db: AsyncSession = Depends(get_db), user=Depends(current_user)):
    scoped_guest = await _load_guest(db, guest_id)
    await require_workshop_permission(db, user, scoped_guest.workshop_id, "checkin.manage")
    """Thông tin tối thiểu để nhân viên xác nhận khách từ QR."""
    row = (await db.execute(
        select(Guest, Workshop)
        .join(Workshop, Workshop.id == Guest.workshop_id)
        .where(Guest.id == guest_id, Guest.deleted_at.is_(None))
    )).first()
    if not row:
        raise HTTPException(404, "guest not found")
    guest, workshop = row
    return GuestQrInfo(
        id=guest.id,
        full_name=guest.full_name,
        company=guest.company,
        party_size=guest.party_size or 1,
        actual_party_size=guest.actual_party_size,
        checkin_status=guest.checkin_status,
        checked_in_at=guest.checked_in_at,
        workshop_id=workshop.id,
        workshop_name=workshop.name,
        workshop_slug=workshop.slug,
    )


# Trạng thái workshop cho phép check-in. Luồng công khai (khách tự quét QR) chặn cả
# workshop nháp lẫn đã huỷ; nhân viên chỉ bị chặn khi workshop đã huỷ.
PUBLIC_CHECKIN_STATUSES = {"published", "completed"}


def _require_public_checkin_open(workshop: Workshop) -> None:
    if workshop.status == "cancelled":
        raise HTTPException(409, "Workshop đã huỷ, không thể check-in")
    if workshop.status not in PUBLIC_CHECKIN_STATUSES:
        raise HTTPException(409, "Workshop chưa mở check-in")


async def _public_limit(request: Request | None, bucket: str, per_minute: int, per_hour: int) -> None:
    """Giới hạn theo IP cho luồng check-in công khai. Nhiều khách có thể dùng chung Wi-Fi
    tại sự kiện nên ngưỡng rộng; Redis lỗi thì bỏ qua để không chặn khách đang xếp hàng."""
    if request is None:  # gọi nội bộ từ Public API (đã có rate limit theo API key)
        return
    address = client_address(request)
    await hit(f"{bucket}:min", address, per_minute, 60, fail_open=True)
    await hit(f"{bucket}:hour", address, per_hour, 3600, fail_open=True)


async def _find_workshop_guest_by_phone(db: AsyncSession, workshop_id: uuid.UUID, phone: str) -> Guest | None:
    norm = normalize_phone(phone)
    if not norm:
        return None
    return (await db.execute(
        select(Guest)
        .where(
            Guest.workshop_id == workshop_id,
            Guest.deleted_at.is_(None),
            Guest.phone.is_not(None),
            func.regexp_replace(Guest.phone, r"\D", "", "g") == norm,
        )
        .order_by(Guest.created_at.desc())
        .limit(1)
    )).scalar_one_or_none()


async def self_checkin_core(
    guest_id: uuid.UUID,
    body: GuestSelfCheckinRequest,
    db: AsyncSession,
) -> Guest:
    """Check-in sau khi khách đã tra cứu bằng SĐT tại QR chung workshop.

    Dùng chung cho endpoint công khai và Public API (Public API trả đủ trường qua scope riêng)."""
    row = (await db.execute(
        select(Guest, Workshop)
        .join(Workshop, Workshop.id == Guest.workshop_id)
        .where(Guest.id == guest_id, Guest.deleted_at.is_(None))
        .with_for_update()
    )).first()
    if not row:
        raise HTTPException(404, "guest not found")
    guest, workshop = row
    if workshop.slug != body.workshop_slug or normalize_phone(guest.phone or "") != normalize_phone(body.phone):
        raise HTTPException(403, "guest verification failed")
    _require_public_checkin_open(workshop)
    return await _do_checkin(db, guest, body.actual_party_size, method="self_qr")


@router.post("/guests/{guest_id}/self-checkin", response_model=SelfCheckinResult)
async def self_checkin_guest(
    guest_id: uuid.UUID,
    body: GuestSelfCheckinRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    await _public_limit(request, "checkin:self", 60, 1000)
    await hit("checkin:self:guest", str(guest_id), 10, 600, fail_open=True)
    guest = await self_checkin_core(guest_id, body, db)
    return SelfCheckinResult(guest=PublicCheckinGuest.model_validate(guest))


@router.get("/guests/lookup-by-phone", response_model=LookupByPhoneResult)
async def lookup_by_phone(
    request: Request,
    phone: str = Query(..., min_length=3),
    workshop_slug: str = Query(...),
    db: AsyncSession = Depends(get_db),
):
    """Tìm khách theo SĐT trong 1 workshop cụ thể.

    Trả 3 loại kết quả:
      - found=true: khách thuộc workshop đó
      - found=false, reason="not_in_workshop": SĐT không có trong workshop này
      - found=false, reason="wrong_workshop": SĐT có nhưng thuộc workshop khác

    Endpoint công khai: chỉ trả ``PublicCheckinGuest`` (không email/công ty/ghi chú…).
    """
    await _public_limit(request, "checkin:lookup", 60, 1000)
    norm = normalize_phone(phone)
    if not norm:
        raise HTTPException(400, "Số điện thoại không hợp lệ")
    await hit("checkin:lookup:phone", norm, 20, 600, fail_open=True)

    workshop = (await db.execute(
        select(Workshop).where(Workshop.slug == workshop_slug)
    )).scalar_one_or_none()
    if not workshop:
        raise HTTPException(404, "Workshop không tồn tại")
    _require_public_checkin_open(workshop)

    # Tìm khách có phone khớp (normalized) trong TẤT CẢ workshop, không phải bó hẹp.
    # Cùng một SĐT có thể đăng ký nhiều workshop: ưu tiên bản ghi của workshop đang check-in.
    rows = (await db.execute(
        select(Guest.id, Guest.workshop_id)
        .where(
            Guest.deleted_at.is_(None),
            Guest.phone.is_not(None),
            func.regexp_replace(Guest.phone, r"\D", "", "g") == norm,
        )
        .order_by((Guest.workshop_id == workshop.id).desc(), Guest.created_at.desc())
        .limit(1)
    )).first()

    if not rows:
        return LookupByPhoneResult(
            found=False, reason="not_in_workshop", workshop_name=workshop.name,
        )

    guest_workshop_id = rows.workshop_id
    if guest_workshop_id != workshop.id:
        other = await db.get(Workshop, guest_workshop_id)
        return LookupByPhoneResult(
            found=False,
            reason="wrong_workshop",
            workshop_name=workshop.name,
            other_workshop_name=other.name if other else None,
            other_workshop_slug=other.slug if other else None,
        )

    guest = await db.get(Guest, rows.id)
    return LookupByPhoneResult(
        found=True,
        reason="ok",
        workshop_name=workshop.name,
        registered_party_size=guest.party_size,
        guest=PublicCheckinGuest.model_validate(guest),
    )


async def self_register_core(body: SelfRegisterRequest, db: AsyncSession) -> tuple[Guest, str]:
    """Khách không có trong DS đăng ký — đăng ký nhanh + check-in luôn.

    Dùng chung cho endpoint công khai và Public API."""
    workshop = (await db.execute(
        select(Workshop).where(Workshop.slug == body.workshop_slug)
    )).scalar_one_or_none()
    if not workshop:
        raise HTTPException(404, "Workshop không tồn tại")
    _require_public_checkin_open(workshop)

    if not body.full_name.strip():
        raise HTTPException(400, "Vui lòng nhập họ tên")
    phone = normalize_zbs_phone(body.phone) or None
    if phone and await _find_workshop_guest_by_phone(db, workshop.id, phone):
        raise HTTPException(409, "Số điện thoại này đã đăng ký workshop — vui lòng check-in bằng số điện thoại")
    actual = max(1, body.actual_party_size)

    guest = Guest(
        workshop_id=workshop.id,
        full_name=body.full_name.strip(),
        phone=phone,
        email=body.email or None,
        company=body.company or None,
        business_model=body.business_model or None,
        party_size=actual,
        registration_status="pending",
        actual_party_size=actual,
        checkin_status="checked_in",
        checked_in_at=_now(),
        registered_at=_now(),
        local_updated_at=_now(),
        note="Đăng ký và xác nhận tại sự kiện qua QR",
    )
    db.add(guest)
    await db.flush()
    await confirm_registration(db, guest)
    from ..services.zbs import enqueue_checkin
    from ..services.zalo_messages import enqueue_auto_send_new_guest, enqueue_auto_send_checkin
    await enqueue_auto_send_new_guest(db, guest)
    await enqueue_checkin(db, guest)
    await enqueue_auto_send_checkin(db, guest)

    log = CheckinLog(
        workshop_id=workshop.id,
        guest_id=guest.id,
        method="self_qr",
        status="checked_in",
        checked_in_at=_now(),
        checked_in_by="self_qr",
        note=f"Self-register: actual_party_size={actual}",
    )
    db.add(log)
    await db.commit()
    await db.refresh(guest)

    await mark_checked_in(workshop.id, guest.id)
    await _broadcast_welcome(db, workshop.id, guest)

    return guest, "Đăng ký tại sự kiện đã được xác nhận và Check-in thành công."


@router.post("/guests/self-register-and-checkin", response_model=SelfRegisterResult)
async def self_register_and_checkin(
    body: SelfRegisterRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    await _public_limit(request, "checkin:register", 20, 300)
    guest, warning = await self_register_core(body, db)
    return SelfRegisterResult(guest=PublicCheckinGuest.model_validate(guest), warning=warning)


# =================================================================
# Guest CRUD (giữ nguyên flow admin)
# =================================================================

@router.get(
    "/guests/{guest_id}/notes",
    response_model=list[GuestNoteOut]
)
async def list_guest_notes(guest_id: uuid.UUID, db: AsyncSession = Depends(get_db), user=Depends(current_user)):
    scoped_guest = await _load_guest(db, guest_id)
    await require_workshop_permission(db, user, scoped_guest.workshop_id, "guests.read")
    guest = await db.scalar(
        select(Guest.id).where(Guest.id == guest_id, Guest.deleted_at.is_(None))
    )
    if not guest:
        raise HTTPException(404, "guest not found")

    rows = (await db.execute(
        select(GuestNote, AdminUser.name, AdminUser.email)
        .outerjoin(AdminUser, AdminUser.id == GuestNote.author_user_id)
        .where(GuestNote.guest_id == guest_id)
        .order_by(GuestNote.created_at.desc(), GuestNote.id.desc())
    )).all()
    return [_guest_note_out(note, name, email) for note, name, email in rows]


@router.post(
    "/guests/{guest_id}/notes",
    response_model=GuestNoteOut,
    status_code=201,
)
async def create_guest_note(
    guest_id: uuid.UUID,
    body: GuestNoteCreate,
    user: AdminUser = Depends(current_user),
    db: AsyncSession = Depends(get_db),
):
    scoped_guest = await _load_guest(db, guest_id)
    await require_workshop_permission(db, user, scoped_guest.workshop_id, "guests.write")
    guest = await _load_guest(db, guest_id)
    if guest.deleted_at is not None:
        raise HTTPException(404, "guest not found")
    content = _note_content(body.content)

    note = GuestNote(guest_id=guest_id, author_user_id=user.id, content=content)
    db.add(note)
    await db.commit()
    await db.refresh(note)
    return _guest_note_out(note, user.name, user.email)


@router.patch(
    "/guests/{guest_id}/notes/{note_id}",
    response_model=GuestNoteOut,
)
async def update_guest_note(
    guest_id: uuid.UUID,
    note_id: uuid.UUID,
    body: GuestNoteUpdate,
    user: AdminUser = Depends(current_user),
    db: AsyncSession = Depends(get_db),
):
    scoped_guest = await _load_guest(db, guest_id)
    await require_workshop_permission(db, user, scoped_guest.workshop_id, "guests.write")
    guest = await _load_guest(db, guest_id)
    if guest.deleted_at is not None:
        raise HTTPException(404, "guest not found")
    note = await db.scalar(
        select(GuestNote).where(GuestNote.id == note_id, GuestNote.guest_id == guest_id)
    )
    if not note:
        raise HTTPException(404, "note not found")
    if not _can_edit_guest_note(user, note):
        from ..auth.workshop_access import has_workshop_role
        if not await has_workshop_role(db, user, guest.workshop_id, "admin"):
            raise HTTPException(403, "you cannot edit this note")

    note.content = _note_content(body.content)
    note.updated_at = _now()
    await db.commit()
    await db.refresh(note)
    author = await db.get(AdminUser, note.author_user_id) if note.author_user_id else None
    return _guest_note_out(note, author.name if author else None, author.email if author else None)


@router.get("/guests/{guest_id}", response_model=GuestOut)
async def get_guest(guest_id: uuid.UUID, db: AsyncSession = Depends(get_db), user=Depends(current_user)):
    scoped_guest = await _load_guest(db, guest_id)
    await require_workshop_permission(db, user, scoped_guest.workshop_id, "guests.read")
    guest = await _load_guest(db, guest_id)
    # Kèm notes_summary như danh sách, để giao diện cập nhật một dòng mà không mất cột Ghi chú.
    summary = (await notes_summaries(db, [guest.id])).get(guest.id)
    gifts = (await redeemed_counts(db, [guest.id])).get(guest.id, 0)
    uid = (await uids_for_guests(db, [guest])).get(guest.id)
    return GuestOut.model_validate(guest).model_copy(update={
        "notes_summary": summary, "gifts_redeemed": gifts,
        "zalo_uid": uid[0] if uid else None, "zalo_uid_seen_at": uid[1] if uid else None,
        "zalo_uid_by_app": uid[2] if uid else None, "zalo_uid_source": uid[3] if uid else None,
    })


@router.patch("/guests/{guest_id}", response_model=GuestUpdateResult)
async def update_guest(
    guest_id: uuid.UUID,
    body: GuestUpdate,
    db: AsyncSession = Depends(get_db),
    user=Depends(current_user),
):
    scoped_guest = await _load_guest(db, guest_id)
    await require_workshop_permission(db, user, scoped_guest.workshop_id, "guests.write")
    g = await _load_guest(db, guest_id)
    changes = body.model_dump(exclude_unset=True)
    for k, v in changes.items():
        setattr(g, k, v)
    if "phone" in changes:
        g.phone = normalize_zbs_phone(g.phone) or None
        await refresh_registration_recipient(db, g)
    g.local_updated_at = _now()
    await db.commit()

    await db.refresh(g)
    return GuestUpdateResult(guest=GuestOut.model_validate(g))


@router.delete("/guests/{guest_id}", status_code=204)
async def delete_guest(guest_id: uuid.UUID, db: AsyncSession = Depends(get_db), user=Depends(current_user)):
    scoped_guest = await _load_guest(db, guest_id)
    await require_workshop_permission(db, user, scoped_guest.workshop_id, "guests.delete")
    g = await db.get(Guest, guest_id)
    if not g:
        raise HTTPException(404, "guest not found")
    g.deleted_at = _now()
    g.local_updated_at = _now()
    await db.commit()


@router.post("/guests/{guest_id}/confirm", response_model=GuestOut)
async def confirm_guest_registration(
    guest_id: uuid.UUID,
    user: AdminUser = Depends(current_user),
    db: AsyncSession = Depends(get_db),
):
    scoped_guest = await _load_guest(db, guest_id)
    await require_workshop_permission(db, user, scoped_guest.workshop_id, "guests.write")
    guest = await db.scalar(
        select(Guest).where(Guest.id == guest_id, Guest.deleted_at.is_(None)).with_for_update()
    )
    if not guest:
        raise HTTPException(404, "guest not found")
    await confirm_registration(db, guest, confirmed_by=user.id)
    await db.commit()
    await db.refresh(guest)
    return guest


# =================================================================
# Admin check-in (giữ tương thích — chấp nhận optional actual_party_size)
# =================================================================

@router.post("/guests/{guest_id}/checkin", response_model=CheckinResult)
async def checkin_guest(
    guest_id: uuid.UUID,
    body: CheckinSelfRequest | None = None,
    db: AsyncSession = Depends(get_db),
    user=Depends(current_user),
):
    scoped_guest = await _load_guest(db, guest_id)
    await require_workshop_permission(db, user, scoped_guest.workshop_id, "checkin.manage")
    guest = await db.scalar(
        select(Guest).where(Guest.id == guest_id, Guest.deleted_at.is_(None)).with_for_update()
    )
    if not guest:
        raise HTTPException(404, "guest not found")
    actual = body.actual_party_size if body else None
    guest = await _do_checkin(db, guest, actual, method="admin")
    return CheckinResult(guest=GuestOut.model_validate(guest))


@router.post("/guests/{guest_id}/uncheckin", response_model=CheckinResult)
async def uncheckin_guest(guest_id: uuid.UUID, db: AsyncSession = Depends(get_db), user=Depends(current_user)):
    scoped_guest = await _load_guest(db, guest_id)
    await require_workshop_permission(db, user, scoped_guest.workshop_id, "checkin.manage")
    guest = await _load_guest(db, guest_id)

    guest.checkin_status = "not_checked_in"
    guest.checked_in_at = None
    guest.actual_party_size = None
    guest.local_updated_at = _now()

    log = CheckinLog(
        workshop_id=guest.workshop_id,
        guest_id=guest.id,
        method="admin",
        status="unchecked",
        checked_in_at=None,
        checked_in_by="admin",
    )
    db.add(log)
    await db.execute(update(ZbsDelivery).where(
        ZbsDelivery.guest_id == guest.id,
        ZbsDelivery.event_type == "checkin_confirmation",
        ZbsDelivery.status.in_(["pending", "failed"]),
    ).values(status="cancelled", updated_at=_now()))
    await db.commit()
    await clear_dedup(guest.workshop_id, guest.id)

    await db.refresh(guest)
    return CheckinResult(guest=GuestOut.model_validate(guest))


# =================================================================
# Resolve slug (cho QR URL /checkin-self?w=<slug>)
# Dùng path riêng (/public/workshops/by-slug/...) để không bị
# /api/workshops/{workshop_id} (UUID) match nhầm.
# =================================================================

@router.get("/public/workshops/by-slug/{slug}")
async def get_workshop_by_slug(slug: str, db: AsyncSession = Depends(get_db)):
    from sqlalchemy.orm import selectinload
    from ..schemas import WorkshopOut
    w = (await db.execute(
        select(Workshop)
        .options(selectinload(Workshop.media))
        .where(Workshop.slug == slug)
    )).scalar_one_or_none()
    if not w:
        raise HTTPException(404, "Workshop không tồn tại")
    # Không load registration_forms (lazy) — public endpoint chỉ cần info cơ bản.
    return WorkshopOut(
        id=w.id,
        name=w.name,
        slug=w.slug,
        event_date=w.event_date,
        event_time=w.event_time,
        location=w.location,
        status=w.status or "draft",
        branch=w.branch,
        maps_url=w.maps_url,
        registration_short_url=w.registration_short_url,
        created_at=w.created_at,
        updated_at=w.updated_at,
        media=list(w.media or []),
        registration_forms=[],
    )
