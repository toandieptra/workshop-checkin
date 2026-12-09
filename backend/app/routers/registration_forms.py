import re
import secrets
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import delete, select, func
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.workshop_access import WORKSHOP_PERMISSIONS, allowed_workshop_ids, is_global_workshop_admin, require_workshop_permission
from ..db import get_db
from ..models import Guest, RegistrationForm, RegistrationFormWorkshop, RegistrationSubmission, Workshop
from ..schemas import (
    PublicCheckinGuest,
    RegistrationFormCreate,
    RegistrationFormOut,
    RegistrationFormPublic,
    RegistrationFormUpdate,
    RegistrationSubmitRequest,
    RegistrationSubmitResult,
    RegistrationWorkshopOption,
)
from ..auth.dependencies import current_user, require_permission
from ..services.guest_provenance import normalize_guest_source, resolve_public_creator
from ..services.public_rate_limit import client_address, hit
from ..services.registration_confirmation import apply_registration_policy

router = APIRouter(prefix="/api", tags=["registration-forms"])

# Regex SĐT Việt Nam: cho phép số, khoảng trắng, +, -, (), . — 9-15 ký tự thô.
_PHONE_RE = re.compile(r"^[\d\s\-+().]{9,15}$")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _normalize_phone(phone: str) -> str:
    """Chuẩn hoá SĐT: bỏ ký tự không phải số, +84/84 prefix → 0."""
    digits = re.sub(r"\D", "", phone or "")
    if digits.startswith("84") and len(digits) >= 11:
        digits = "0" + digits[2:]
    return digits


async def _submission_count(db: AsyncSession, form_id: uuid.UUID) -> int:
    return (await db.execute(
        select(func.count(RegistrationSubmission.id)).where(
            RegistrationSubmission.form_id == form_id
        )
    )).scalar_one()


async def _form_workshops(db: AsyncSession, form: RegistrationForm) -> list[Workshop]:
    """Danh sách workshop của form; fallback về form.workshop_id cho form cũ."""
    workshops = (await db.execute(
        select(Workshop)
        .join(RegistrationFormWorkshop, RegistrationFormWorkshop.workshop_id == Workshop.id)
        .where(RegistrationFormWorkshop.form_id == form.id)
        .order_by(Workshop.event_date.asc().nulls_last(), Workshop.name.asc())
    )).scalars().all()
    if workshops:
        return workshops
    fallback = await db.get(Workshop, form.workshop_id)
    return [fallback] if fallback else []


async def _form_workshop_ids(db: AsyncSession, form: RegistrationForm) -> set[uuid.UUID]:
    linked = set((await db.execute(
        select(RegistrationFormWorkshop.workshop_id).where(RegistrationFormWorkshop.form_id == form.id)
    )).scalars().all())
    return linked or ({form.workshop_id} if form.workshop_id else set())


async def _require_form_permission(db, user, form, permission):
    workshop_ids = await _form_workshop_ids(db, form)
    if not workshop_ids:
        raise HTTPException(403, "Không xác định được workshop của form")
    for workshop_id in workshop_ids:
        await require_workshop_permission(db, user, workshop_id, permission)


async def _can_read_form(db, user, form, accessible):
    workshop_ids = await _form_workshop_ids(db, form)
    return bool(workshop_ids) and (accessible is None or workshop_ids <= accessible)


def _option(w: Workshop) -> RegistrationWorkshopOption:
    return RegistrationWorkshopOption(
        id=w.id,
        name=w.name,
        event_date=w.event_date,
        event_time=w.event_time,
        location=w.location,
        zalo_group_url=w.zalo_group_url,
        auto_confirm_registration=w.auto_confirm_registration,
    )


async def _to_out(db: AsyncSession, form: RegistrationForm) -> RegistrationFormOut:
    workshops = await _form_workshops(db, form)
    primary = workshops[0] if workshops else await db.get(Workshop, form.workshop_id)
    return RegistrationFormOut(
        id=form.id,
        token=form.token,
        workshop_id=form.workshop_id,
        workshop_name=primary.name if primary else None,
        workshops=[_option(w) for w in workshops],
        greeting=form.greeting,
        is_active=form.is_active,
        submission_count=await _submission_count(db, form.id),
        created_at=form.created_at,
        updated_at=form.updated_at,
    )


async def _validate_workshop_ids(db: AsyncSession, ids: list[uuid.UUID]) -> list[Workshop]:
    unique_ids = list(dict.fromkeys(ids))
    if not unique_ids:
        raise HTTPException(400, "Vui lòng chọn ít nhất 1 workshop")
    workshops = (await db.execute(
        select(Workshop).where(Workshop.id.in_(unique_ids))
    )).scalars().all()
    found = {w.id for w in workshops}
    missing = [str(i) for i in unique_ids if i not in found]
    if missing:
        raise HTTPException(404, "workshop not found: " + ", ".join(missing))
    blocked = [
        f"{w.name} ({w.status or 'draft'})"
        for w in workshops
        if (w.status or "draft") in ("draft", "cancelled")
    ]
    if blocked:
        raise HTTPException(
            400,
            "Không thể gắn form với workshop Nháp/Đã hủy: " + ", ".join(blocked),
        )
    return [w for i in unique_ids for w in workshops if w.id == i]


async def _replace_form_workshops(db: AsyncSession, form: RegistrationForm, workshop_ids: list[uuid.UUID]) -> None:
    stale_landings = (await db.execute(
        select(Workshop).where(
            Workshop.landing_registration_form_id == form.id,
            Workshop.id.not_in(workshop_ids),
        )
    )).scalars().all()
    for workshop in stale_landings:
        workshop.landing_registration_form_id = None
    await db.execute(delete(RegistrationFormWorkshop).where(RegistrationFormWorkshop.form_id == form.id))
    for wid in workshop_ids:
        db.add(RegistrationFormWorkshop(form_id=form.id, workshop_id=wid))


# -----------------------------------------------------------------
# Admin CRUD
# -----------------------------------------------------------------

@router.get("/registration-forms", response_model=list[RegistrationFormOut])
async def list_registration_forms(db: AsyncSession = Depends(get_db), user=Depends(current_user)):
    forms = (await db.execute(
        select(RegistrationForm).order_by(RegistrationForm.created_at.desc())
    )).scalars().all()
    accessible = await allowed_workshop_ids(db, user, "registration_forms.read")
    return [await _to_out(db, f) for f in forms if await _can_read_form(db, user, f, accessible)]


@router.post("/registration-forms", response_model=RegistrationFormOut, status_code=201)
async def create_registration_form(
    body: RegistrationFormCreate,
    db: AsyncSession = Depends(get_db),
    user=Depends(current_user),
):
    workshop_ids = body.workshop_ids or ([body.workshop_id] if body.workshop_id else [])
    for workshop_id in set(workshop_ids):
        await require_workshop_permission(db, user, workshop_id, "registration_forms.write")
    workshops = await _validate_workshop_ids(db, workshop_ids)
    primary = workshops[0]

    form = RegistrationForm(
        token=secrets.token_hex(16),
        workshop_id=primary.id,  # backward-compatible primary workshop
        greeting=(body.greeting or None),
        is_active=True,
        created_by="admin",
    )
    db.add(form)
    await db.flush()
    await _replace_form_workshops(db, form, [w.id for w in workshops])
    await db.commit()
    await db.refresh(form)
    return await _to_out(db, form)


@router.patch("/registration-forms/{form_id}", response_model=RegistrationFormOut)
async def update_registration_form(
    form_id: uuid.UUID,
    body: RegistrationFormUpdate,
    db: AsyncSession = Depends(get_db),
    user=Depends(current_user),
):
    form = await db.get(RegistrationForm, form_id)
    if not form:
        raise HTTPException(404, "form not found")
    await _require_form_permission(db, user, form, "registration_forms.write")
    changes = body.model_dump(exclude_unset=True)
    for workshop_id in set(changes.get("workshop_ids") or []):
        await require_workshop_permission(db, user, workshop_id, "registration_forms.write")
    if "greeting" in changes:
        form.greeting = changes["greeting"] or None
    if "is_active" in changes and changes["is_active"] is not None:
        form.is_active = changes["is_active"]
    if "workshop_ids" in changes and changes["workshop_ids"] is not None:
        workshops = await _validate_workshop_ids(db, changes["workshop_ids"])
        form.workshop_id = workshops[0].id
        await _replace_form_workshops(db, form, [w.id for w in workshops])
    form.updated_at = _now()
    await db.commit()
    await db.refresh(form)
    return await _to_out(db, form)


@router.delete("/registration-forms/{form_id}", status_code=204)
async def delete_registration_form(form_id: uuid.UUID, db: AsyncSession = Depends(get_db), user=Depends(current_user)):
    form = await db.get(RegistrationForm, form_id)
    if not form:
        raise HTTPException(404, "form not found")
    await _require_form_permission(db, user, form, "registration_forms.write")
    await db.delete(form)
    await db.commit()


# -----------------------------------------------------------------
# Public (khách truy cập qua link/QR)
# -----------------------------------------------------------------

@router.get("/public/registration-forms/{token}", response_model=RegistrationFormPublic)
async def get_public_registration_form(token: str, db: AsyncSession = Depends(get_db)):
    form = (await db.execute(
        select(RegistrationForm).where(RegistrationForm.token == token)
    )).scalar_one_or_none()
    if not form:
        raise HTTPException(404, "Form không tồn tại")
    workshops = await _form_workshops(db, form)
    if not workshops:
        raise HTTPException(404, "Workshop không tồn tại")
    primary = workshops[0]
    return RegistrationFormPublic(
        token=form.token,
        greeting=form.greeting,
        is_active=form.is_active,
        workshop_id=primary.id,
        workshop_name=primary.name,
        workshop_event_date=primary.event_date,
        workshop_event_time=primary.event_time,
        workshop_location=primary.location,
        workshops=[_option(w) for w in workshops],
    )


async def _existing_workshop_guest(db: AsyncSession, workshop_id: uuid.UUID, phone: str) -> Guest | None:
    return (await db.execute(
        select(Guest)
        .where(
            Guest.workshop_id == workshop_id,
            Guest.deleted_at.is_(None),
            Guest.phone.is_not(None),
            func.regexp_replace(Guest.phone, r"\D", "", "g") == phone,
        )
        .order_by(Guest.created_at.asc())
        .limit(1)
        .with_for_update()
    )).scalar_one_or_none()


async def submit_registration_core(
    token: str,
    body: RegistrationSubmitRequest,
    request: Request,
    db: AsyncSession,
) -> tuple[Guest, RegistrationSubmission, bool]:
    """Ghi nhận một lượt đăng ký. Trả (guest, submission, already_registered).

    SĐT đã đăng ký workshop này thì KHÔNG tạo khách trùng: lượt gửi được ghi vào
    lịch sử submission và gắn vào khách sẵn có, thông tin khách giữ nguyên."""
    form = (await db.execute(
        select(RegistrationForm).where(RegistrationForm.token == token)
    )).scalar_one_or_none()
    if not form:
        raise HTTPException(404, "Form không tồn tại")
    if not form.is_active:
        raise HTTPException(410, "Form đã đóng, không thể đăng ký")

    workshops = await _form_workshops(db, form)
    allowed_ids = {w.id for w in workshops}
    if body.workshop_id not in allowed_ids:
        raise HTTPException(400, "Workshop không thuộc form đăng ký này")
    workshop = next(w for w in workshops if w.id == body.workshop_id)

    # Validation
    full_name = (body.full_name or "").strip()
    if not full_name:
        raise HTTPException(400, "Vui lòng nhập họ và tên")
    if not _PHONE_RE.match((body.phone or "").strip()):
        raise HTTPException(400, "Số điện thoại không hợp lệ")
    phone = _normalize_phone(body.phone)
    if len(phone) < 9 or len(phone) > 11:
        raise HTTPException(400, "Số điện thoại không hợp lệ")
    if body.party_size is None or body.party_size < 1:
        raise HTTPException(400, "Số khách đăng ký phải lớn hơn hoặc bằng 1")

    party_size = int(body.party_size)
    business_model = (body.business_model or "").strip() or None
    source, source_detail = normalize_guest_source(body.source, body.source_detail)

    existing = await _existing_workshop_guest(db, workshop.id, phone)
    if existing is not None:
        submission = RegistrationSubmission(
            form_id=form.id,
            workshop_id=workshop.id,
            guest_id=existing.id,
            full_name=full_name,
            phone=phone,
            party_size=party_size,
            business_model=business_model,
            source=source,
            source_detail=source_detail,
            submitted_at=_now(),
        )
        db.add(submission)
        await db.commit()
        await db.refresh(existing)
        await db.refresh(submission)
        return existing, submission, True

    creator_name, creator_user_id = await resolve_public_creator(request, db)

    # Tạo guest (giống flow admin thêm khách)
    guest = Guest(
        workshop_id=workshop.id,
        full_name=full_name,
        phone=phone,
        business_model=business_model,
        source=source,
        source_detail=source_detail,
        creator_name=creator_name,
        creator_user_id=creator_user_id,
        party_size=party_size,
        registration_status="pending",
        checkin_status="not_checked_in",
        registered_at=_now(),
        local_updated_at=_now(),
    )
    db.add(guest)
    await db.flush()
    await apply_registration_policy(
        db,
        guest,
        auto_confirm=workshop.auto_confirm_registration,
    )
    from ..services.zalo_messages import enqueue_auto_send_new_guest
    await enqueue_auto_send_new_guest(db, guest)

    submission = RegistrationSubmission(
        form_id=form.id,
        workshop_id=workshop.id,
        guest_id=guest.id,
        full_name=full_name,
        phone=phone,
        party_size=party_size,
        business_model=business_model,
        source=source,
        source_detail=source_detail,
        submitted_at=_now(),
    )
    db.add(submission)
    await db.commit()
    await db.refresh(guest)
    await db.refresh(submission)
    return guest, submission, False


@router.post(
    "/public/registration-forms/{token}/submit",
    response_model=RegistrationSubmitResult,
    status_code=201,
)
async def submit_registration_form(
    token: str,
    body: RegistrationSubmitRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    # Endpoint công khai: giới hạn theo IP và theo SĐT để chặn spam khách ảo.
    address = client_address(request)
    await hit("register:form:min", address, 20, 60)
    await hit("register:form:hour", address, 300, 3600)
    await hit("register:form:phone", _normalize_phone(body.phone or ""), 5, 600)
    guest, submission, already = await submit_registration_core(token, body, request, db)
    return RegistrationSubmitResult(
        guest=PublicCheckinGuest.model_validate(guest),
        submission_id=submission.id,
        registration_status=guest.registration_status,
        already_registered=already,
    )
