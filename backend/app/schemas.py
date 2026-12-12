import uuid
from datetime import datetime, date, time
from pydantic import BaseModel, ConfigDict, Field


# ===== Workshop =====

WORKSHOP_STATUSES = ("draft", "published", "completed", "cancelled")
WORKSHOP_STATUS_TRANSITIONS = {
    "draft": ("published", "cancelled"),
    "published": ("completed", "cancelled"),
    "completed": (),
    "cancelled": ("draft",),
}
WORKSHOP_MEDIA_TYPES = ("banner", "invitation", "document")


class WorkshopMediaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    workshop_id: uuid.UUID
    media_type: str
    file_url: str
    file_name: str | None = None
    mime_type: str | None = None
    file_size: int | None = None
    sort_order: int = 0
    created_at: datetime


class WorkshopLinkedFormOut(BaseModel):
    id: uuid.UUID
    token: str
    greeting: str | None = None
    is_active: bool
    submission_count: int = 0
    created_at: datetime


class WorkshopCreate(BaseModel):
    name: str
    slug: str
    event_date: date | None = None
    event_time: time | None = None
    location: str | None = None
    status: str = "draft"
    auto_confirm_registration: bool = True
    branch: str | None = None
    maps_url: str | None = None
    registration_short_url: str | None = None
    zalo_group_url: str | None = None


class WorkshopUpdate(BaseModel):
    name: str | None = None
    slug: str | None = None
    event_date: date | None = None
    event_time: time | None = None
    location: str | None = None
    status: str | None = None
    auto_confirm_registration: bool | None = None
    branch: str | None = None
    maps_url: str | None = None
    registration_short_url: str | None = None
    zalo_group_url: str | None = None


class WorkshopStatusUpdate(BaseModel):
    status: str


class WorkshopLandingPageUpdate(BaseModel):
    registration_form_id: uuid.UUID


class WorkshopLandingContentUpdate(BaseModel):
    content: dict


class WorkshopLandingContentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    workshop_id: uuid.UUID
    draft_content: dict | None = None
    published_content: dict | None = None
    published_at: datetime | None = None
    updated_at: datetime | None = None


class WorkshopOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    name: str
    slug: str
    event_date: date | None
    event_time: time | None = None
    location: str | None
    status: str = "draft"
    auto_confirm_registration: bool = True
    branch: str | None = None
    maps_url: str | None = None
    registration_short_url: str | None = None
    zalo_group_url: str | None = None
    landing_registration_form_id: uuid.UUID | None = None
    created_at: datetime
    updated_at: datetime | None = None
    media: list[WorkshopMediaOut] = []
    registration_forms: list[WorkshopLinkedFormOut] = []


class WorkshopLandingPagePublic(BaseModel):
    id: uuid.UUID
    name: str
    slug: str
    event_date: date | None = None
    event_time: time | None = None
    location: str | None = None
    status: str
    branch: str | None = None
    maps_url: str | None = None
    zalo_group_url: str | None = None
    media: list[WorkshopMediaOut] = []
    registration_form: WorkshopLinkedFormOut
    landing_content: dict | None = None


# ===== Guest =====

class GuestCreate(BaseModel):
    full_name: str
    phone: str | None = None
    email: str | None = None
    company: str | None = None
    business_model: str | None = None
    role_title: str | None = None
    guest_type: str | None = None
    note: str | None = None
    source: str | None = None
    source_detail: str | None = None
    party_size: int = 1


class GuestUpdate(BaseModel):
    full_name: str | None = None
    phone: str | None = None
    email: str | None = None
    company: str | None = None
    business_model: str | None = None
    role_title: str | None = None
    guest_type: str | None = None
    note: str | None = None
    party_size: int | None = None


class GuestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    workshop_id: uuid.UUID
    full_name: str
    phone: str | None
    email: str | None
    company: str | None
    business_model: str | None = None
    role_title: str | None
    guest_type: str | None
    note: str | None
    notes_summary: str | None = None
    gifts_redeemed: int = 0
    zalo_uid: str | None = None
    zalo_uid_by_app: str | None = None
    zalo_uid_seen_at: datetime | None = None
    zalo_uid_source: str | None = None
    source: str | None = None
    source_detail: str | None = None
    creator_name: str | None = None
    creator_user_id: uuid.UUID | None = None
    party_size: int
    registration_status: str = "confirmed"
    confirmed_at: datetime | None = None
    confirmed_by: uuid.UUID | None = None
    actual_party_size: int | None = None
    checkin_status: str
    checked_in_at: datetime | None
    registered_at: datetime | None = None
    created_at: datetime
    local_updated_at: datetime | None = None


class GuestUpdateResult(BaseModel):
    guest: GuestOut


class GuestNoteCreate(BaseModel):
    content: str


class GuestNoteUpdate(BaseModel):
    content: str


class GuestNoteOut(BaseModel):
    id: uuid.UUID
    guest_id: uuid.UUID
    author_user_id: uuid.UUID | None
    author_name: str
    content: str
    created_at: datetime
    updated_at: datetime


# ===== Check-in =====

class CheckinResult(BaseModel):
    guest: GuestOut


class CheckinLogOut(BaseModel):
    id: uuid.UUID
    guest_id: uuid.UUID | None
    method: str
    status: str | None
    checked_in_at: datetime | None
    checked_in_by: str | None = None
    note: str | None = None
    created_at: datetime


# ===== Self check-in và QR nhân viên =====

class CheckinSelfRequest(BaseModel):
    """Body dùng chung cho admin và self check-in."""
    actual_party_size: int | None = None


class GuestSelfCheckinRequest(BaseModel):
    workshop_slug: str
    phone: str
    actual_party_size: int | None = None


class GuestQrInfo(BaseModel):
    id: uuid.UUID
    full_name: str
    company: str | None = None
    party_size: int
    actual_party_size: int | None = None
    checkin_status: str
    checked_in_at: datetime | None = None
    workshop_id: uuid.UUID
    workshop_name: str
    workshop_slug: str


class PublicCheckinGuest(BaseModel):
    """Thông tin tối thiểu trả cho trang check-in công khai (không đăng nhập).

    Ai biết SĐT + slug đều gọi được, nên tuyệt đối không trả email, công ty, ghi chú,
    SĐT, UID Zalo hay thông tin người tạo.
    """
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    workshop_id: uuid.UUID
    full_name: str
    party_size: int
    actual_party_size: int | None = None
    checkin_status: str
    checked_in_at: datetime | None = None


class SelfCheckinResult(BaseModel):
    guest: PublicCheckinGuest


class LookupByPhoneResult(BaseModel):
    found: bool
    reason: str | None = None  # not_in_workshop | wrong_workshop | ok
    guest: PublicCheckinGuest | None = None
    workshop_name: str | None = None
    other_workshop_name: str | None = None
    other_workshop_slug: str | None = None
    registered_party_size: int | None = None  # số vé đăng ký


class SelfRegisterRequest(BaseModel):
    workshop_slug: str
    full_name: str
    phone: str
    actual_party_size: int = 1
    business_model: str | None = None
    company: str | None = None
    email: str | None = None


class SelfRegisterResult(BaseModel):
    guest: PublicCheckinGuest
    warning: str | None = None


# ===== Registration Forms =====

class RegistrationWorkshopOption(BaseModel):
    id: uuid.UUID
    name: str
    event_date: date | None = None
    event_time: time | None = None
    location: str | None = None
    zalo_group_url: str | None = None
    auto_confirm_registration: bool = True


class RegistrationFormCreate(BaseModel):
    workshop_ids: list[uuid.UUID] | None = None
    workshop_id: uuid.UUID | None = None  # backward-compatible: form cũ chỉ 1 workshop
    greeting: str | None = None


class RegistrationFormUpdate(BaseModel):
    greeting: str | None = None
    is_active: bool | None = None
    workshop_ids: list[uuid.UUID] | None = None


class RegistrationFormOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    token: str
    workshop_id: uuid.UUID
    workshop_name: str | None = None
    workshops: list[RegistrationWorkshopOption] = []
    greeting: str | None = None
    is_active: bool
    submission_count: int = 0
    created_at: datetime
    updated_at: datetime


class RegistrationFormPublic(BaseModel):
    """Dữ liệu form công khai cho trang /register/:token."""
    token: str
    greeting: str | None = None
    is_active: bool
    workshop_id: uuid.UUID
    workshop_name: str
    workshop_event_date: date | None = None
    workshop_event_time: time | None = None
    workshop_location: str | None = None
    workshops: list[RegistrationWorkshopOption] = []


class RegistrationSubmitRequest(BaseModel):
    workshop_id: uuid.UUID
    full_name: str
    phone: str
    party_size: int
    business_model: str | None = None
    source: str
    source_detail: str | None = None


class RegistrationSubmitResult(BaseModel):
    guest: PublicCheckinGuest
    submission_id: uuid.UUID
    registration_status: str
    already_registered: bool = False


# ===== Zalo personal-account messaging =====

class ZaloTemplateCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    content_blocks: list[dict]
    status: str = "draft"
    auto_send_new_guest: bool = False
    auto_send_confirmed: bool = False
    auto_send_checkin: bool = False


class ZaloTemplateUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    content_blocks: list[dict] | None = None
    status: str | None = None
    auto_send_new_guest: bool | None = None
    auto_send_confirmed: bool | None = None
    auto_send_checkin: bool | None = None


class ZaloTemplateToggleRequest(BaseModel):
    status: str | None = None


class ZaloTemplateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    name: str
    description: str | None = None
    content_blocks: list[dict]
    status: str
    auto_send_new_guest: bool = False
    auto_send_confirmed: bool = False
    auto_send_checkin: bool = False
    created_by: uuid.UUID | None = None
    created_at: datetime
    updated_at: datetime


class ZaloRecipientSelection(BaseModel):
    guest_ids: list[uuid.UUID] = Field(default_factory=list, max_length=1000)
    workshop_id: uuid.UUID | None = None


class ZaloPreflightRequest(ZaloRecipientSelection):
    template_id: uuid.UUID
    refresh_recipients: bool = False
    page_pid: str | None = None  # kênh Zalo (Smax); mặc định = kênh mặc định


class ZaloSendRequest(BaseModel):
    template_id: uuid.UUID
    guest_id: uuid.UUID
    idempotency_key: uuid.UUID
    page_pid: str | None = None


class ZaloBroadcastRequest(ZaloRecipientSelection):
    """Gửi block Smax (Zalo User) cho khách được chọn, giãn nhịp rate_per_minute tin/phút."""
    block_id: str = Field(min_length=1, max_length=64)
    page_pid: str | None = None
    rate_per_minute: int = Field(default=60, ge=1, le=120)
    idempotency_key: uuid.UUID


class ZaloBatchSendRequest(ZaloRecipientSelection):
    template_id: uuid.UUID
    name: str | None = Field(default=None, max_length=120)
    idempotency_key: uuid.UUID
    page_pid: str | None = None


class ZaloDeliveryItemOut(BaseModel):
    workshop_id: uuid.UUID | None = None
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    delivery_id: uuid.UUID
    guest_id: uuid.UUID | None = None
    recipient_id: str | None = None
    recipient_name: str | None = None
    phone: str | None = None
    block_position: int
    block_payload: dict
    quota_cost: int
    status: str
    attempt_count: int
    message_ids: list[str]
    last_error: str | None = None
    provider_response: dict | None = None
    sent_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class ZaloGuestSendStatusOut(BaseModel):
    guest_id: uuid.UUID
    status: str
    delivery_id: uuid.UUID
    last_sent_at: datetime | None = None
    last_error: str | None = None


class ZaloDeliveryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    batch_id: uuid.UUID | None = None
    template_id: uuid.UUID | None = None
    template_name: str
    content_blocks: list[dict]
    status: str
    recipient_count: int
    sent_count: int
    failed_count: int
    created_by: uuid.UUID | None = None
    created_at: datetime
    updated_at: datetime
    completed_at: datetime | None = None
    source: str = "template"
    rate_per_minute: int | None = None
    sender_page_pid: str | None = None
    smax_block_id: str | None = None
    items: list[ZaloDeliveryItemOut] = Field(default_factory=list)


class ZaloDeliveryListOut(BaseModel):
    data: list[ZaloDeliveryOut]
    metadata: dict
