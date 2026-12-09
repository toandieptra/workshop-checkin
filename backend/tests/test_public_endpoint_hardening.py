"""Hardening của các endpoint công khai (không đăng nhập) và webhook.

Dùng lại harness HTTP + SQLite của test_timed_checkin_http.
"""
import asyncio
import io
import uuid
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from openpyxl import Workbook
from sqlalchemy import func, select

from app.config import settings
from app.models import Guest, RegistrationForm, RegistrationSubmission, WelcomeEvent
from app.routers import guests, registration_forms, zbs as zbs_router
from app.ws import WSManager

from test_timed_checkin_http import ctx, password_hash  # noqa: F401  (pytest fixtures)

PRIVATE_FIELDS = {"email", "company", "note", "phone", "zalo_uid", "creator_name", "creator_user_id", "source"}


@pytest.fixture
def public(ctx, monkeypatch):  # noqa: F811
    limits = AsyncMock()
    monkeypatch.setattr(guests, "hit", limits)
    monkeypatch.setattr(registration_forms, "hit", limits)
    from app.services import zalo_messages
    monkeypatch.setattr(zalo_messages, "enqueue_auto_send_new_guest", AsyncMock())
    guest = ctx.guests[0]
    guest.phone = "0901234567"
    guest.email = "secret@example.com"
    guest.company = "Secret Co"
    guest.note = "VIP nội bộ"
    ctx.session.commit()
    ctx.limits = limits
    return ctx


def _count_guests(ctx, workshop_id):
    return ctx.session.scalar(select(func.count()).select_from(Guest).where(Guest.workshop_id == workshop_id))


def test_lookup_by_phone_returns_only_public_fields(public):
    ws = public.workshops[0]
    response = public.client.get("/api/guests/lookup-by-phone", params={"phone": "0901234567", "workshop_slug": ws.slug})
    assert response.status_code == 200, response.text
    guest = response.json()["guest"]
    assert guest["full_name"] == "Attendee A"
    assert PRIVATE_FIELDS.isdisjoint(guest)
    assert public.limits.await_count >= 2  # giới hạn theo IP và theo SĐT


def test_lookup_rate_limit_rejection_is_returned(public):
    public.limits.side_effect = HTTPException(429, "slow down")
    response = public.client.get("/api/guests/lookup-by-phone", params={"phone": "0901234567", "workshop_slug": public.workshops[0].slug})
    assert response.status_code == 429


def test_self_checkin_returns_only_public_fields(public):
    ws, guest = public.workshops[0], public.guests[0]
    response = public.client.post(f"/api/guests/{guest.id}/self-checkin", json={
        "workshop_slug": ws.slug, "phone": "0901234567", "actual_party_size": 2,
    })
    assert response.status_code == 200, response.text
    body = response.json()["guest"]
    assert body["checkin_status"] == "checked_in"
    assert PRIVATE_FIELDS.isdisjoint(body)


@pytest.mark.parametrize("status", ["draft", "cancelled"])
def test_public_checkin_flows_reject_unopened_workshops(public, status):
    ws, guest = public.workshops[0], public.guests[0]
    ws.status = status
    public.session.commit()
    lookup = public.client.get("/api/guests/lookup-by-phone", params={"phone": "0901234567", "workshop_slug": ws.slug})
    checkin = public.client.post(f"/api/guests/{guest.id}/self-checkin", json={"workshop_slug": ws.slug, "phone": "0901234567"})
    register = public.client.post("/api/guests/self-register-and-checkin", json={
        "workshop_slug": ws.slug, "full_name": "Walk in", "phone": "0911111111", "actual_party_size": 1,
    })
    assert (lookup.status_code, checkin.status_code, register.status_code) == (409, 409, 409)
    assert guest.checkin_status == "not_checked_in"
    public.effects.broadcast.assert_not_awaited()


def test_staff_cannot_check_in_cancelled_workshop(public):
    ws, guest = public.workshops[0], public.guests[0]
    ws.status = "cancelled"
    public.session.commit()
    response = public.admin.post(f"/api/guests/{guest.id}/checkin", json={"actual_party_size": 1})
    assert response.status_code == 409
    assert guest.checkin_status == "not_checked_in"


def test_self_register_rejects_phone_already_in_workshop(public):
    ws = public.workshops[0]
    before = _count_guests(public, ws.id)
    response = public.client.post("/api/guests/self-register-and-checkin", json={
        "workshop_slug": ws.slug, "full_name": "Someone else", "phone": "+84 901 234 567", "actual_party_size": 1,
    })
    assert response.status_code == 409
    assert _count_guests(public, ws.id) == before


def test_registration_form_resubmission_reuses_existing_guest(public):
    ws = public.workshops[0]
    form = RegistrationForm(id=uuid.uuid4(), token="tok-hardening", workshop_id=ws.id, is_active=True)
    public.session.add(form)
    public.session.commit()
    before = _count_guests(public, ws.id)
    response = public.client.post(f"/api/public/registration-forms/{form.token}/submit", json={
        "workshop_id": str(ws.id), "full_name": "Attendee A again", "phone": "0901 234 567",
        "party_size": 3, "source": "Khác", "source_detail": "bạn bè",
    })
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["already_registered"] is True
    assert body["registration_status"] == "confirmed"
    assert PRIVATE_FIELDS.isdisjoint(body["guest"])
    assert _count_guests(public, ws.id) == before
    submission = public.session.scalar(select(RegistrationSubmission))
    assert submission.guest_id == public.guests[0].id
    assert public.guests[0].full_name == "Attendee A"  # thông tin khách giữ nguyên


def test_import_skips_phones_already_registered_or_repeated(public):
    ws = public.workshops[0]
    book = Workbook()
    sheet = book.active
    sheet.append(["full_name", "phone"])
    sheet.append(["Trùng DB", "0901234567"])
    sheet.append(["Mới", "0912 345 678"])
    sheet.append(["Trùng file", "84912345678"])
    sheet.append(["Không SĐT", None])
    buffer = io.BytesIO()
    book.save(buffer)
    before = _count_guests(public, ws.id)
    response = public.admin.post(
        f"/api/workshops/{ws.id}/import",
        files={"file": ("guests.xlsx", buffer.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert response.status_code == 200, response.text
    assert response.json()["imported"] == 2
    assert response.json()["skipped_duplicates"] == 2
    assert _count_guests(public, ws.id) == before + 2


def test_public_welcome_latest_requires_workshop(public):
    ws = public.workshops[0]
    public.session.add(WelcomeEvent(id=uuid.uuid4(), workshop_id=ws.id, guest_id=public.guests[0].id, display_name="Attendee A"))
    public.session.commit()
    assert public.client.get("/api/checkin/welcome/latest").json() is None
    scoped = public.client.get("/api/checkin/welcome/latest", params={"workshop_id": str(ws.id)}).json()
    assert scoped["display_name"] == "Attendee A"
    other = public.client.get("/api/checkin/welcome/latest", params={"workshop_id": str(public.workshops[1].id)}).json()
    assert other is None


def test_ws_broadcast_reaches_only_subscribers_of_the_workshop():
    sent: dict[str, list[str]] = {"a": [], "b": []}

    class FakeSocket:
        def __init__(self, name):
            self.name = name

        async def accept(self):
            return None

        async def send_text(self, payload):
            sent[self.name].append(payload)

    fake_socket = FakeSocket

    async def scenario():
        manager = WSManager()
        a, b = fake_socket("a"), fake_socket("b")
        await manager.connect(a, "workshop-a")
        await manager.connect(b, "workshop-b")
        await manager.broadcast({"type": "welcome", "workshop_id": "workshop-a", "display_name": "Mai"})
        await manager.broadcast({"type": "welcome", "display_name": "No workshop"})

    asyncio.run(scenario())
    assert len(sent["a"]) == 1 and sent["b"] == []


def test_zbs_webhook_rejects_requests_without_configured_secret(monkeypatch):
    monkeypatch.setattr(settings, "ZBS_OA_SECRET_KEY", None)
    monkeypatch.setattr(settings, "ZBS_WEBHOOK_SECRET", None)
    app = FastAPI()
    app.include_router(zbs_router.router)

    async def no_db():
        yield None

    from app.db import get_db
    app.dependency_overrides[get_db] = no_db
    with TestClient(app) as client:
        response = client.post("/api/webhooks/zbs", json={"event_name": "user_received_message"})
    assert response.status_code == 503
