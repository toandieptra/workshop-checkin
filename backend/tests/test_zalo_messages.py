import asyncio
import uuid
from datetime import date, time
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.config import settings
from app.models import Guest, Workshop
from app.services.zalo_messages import (
    AUTO_SEND_CHECKIN,
    AUTO_SEND_NEW_GUEST,
    album_bridge_paths,
    calls_per_guest,
    create_delivery,
    enqueue_auto_send,
    guest_send_status,
    render_block,
    resolve_recipients,
    template_variables,
    validate_blocks,
)


@pytest.mark.parametrize("suffix", [".png", ".jpg", ".jpeg", ".webp"])
def test_album_bridge_paths_normalize_existing_uploads(monkeypatch, tmp_path, suffix):
    folder = tmp_path / "zalo" / "image"
    folder.mkdir(parents=True)
    (folder / f"a{suffix}").write_bytes(b"binary")
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path))

    paths = album_bridge_paths([{"url": f"/uploads/zalo/image/a{suffix}"}])

    assert paths == [f"/uploads/zalo/image/a{suffix}"]


def test_album_bridge_paths_reject_missing_file_before_calling_bridge(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path))

    with pytest.raises(ValueError, match="/uploads/zalo/image/gone.png"):
        album_bridge_paths([{"url": "/uploads/zalo/image/gone.png"}])


@pytest.mark.parametrize(("statuses", "expected"), [
    ([], "not_sent"),
    (["pending"], "not_sent"),
    (["sending", "sent"], "not_sent"),
    (["sent"], "sent"),
    (["sent", "sent"], "sent"),
    (["failed"], "failed"),
    (["sent", "failed"], "failed"),
    (["unknown"], "failed"),
])
def test_guest_send_status_aggregates_delivery_items(statuses, expected):
    assert guest_send_status(statuses) == expected


def test_template_blocks_support_text_album_and_video(monkeypatch):
    monkeypatch.setattr(settings, "PUBLIC_BASE_URL", "https://workshop.example.com")
    blocks = validate_blocks([
        {"type": "text", "text": "Xin chao"},
        {"type": "image_album", "images": [{"url": "/uploads/a.jpg"}]},
        {"type": "video", "url": "/uploads/a.mp4", "thumbnail_url": "/uploads/a.jpg"},
    ])
    assert [item["type"] for item in blocks] == ["text", "image_album", "video"]


def test_template_blocks_reject_video_without_thumbnail():
    with pytest.raises(ValueError, match="thumbnail_url"):
        validate_blocks([{"type": "video", "url": "/uploads/a.mp4"}])


def test_template_blocks_enforce_image_count(monkeypatch):
    monkeypatch.setattr(settings, "ZALO_TEMPLATE_MAX_IMAGE_COUNT", 1)
    with pytest.raises(ValueError, match="ảnh"):
        validate_blocks([{"type": "image_album", "images": [{"url": "/uploads/a.jpg"}, {"url": "/uploads/b.jpg"}]}])


def test_template_blocks_reject_unknown_type():
    with pytest.raises(ValueError, match="block type"):
        validate_blocks([{"type": "file", "url": "/uploads/a.pdf"}])


def test_template_blocks_reject_blank_text():
    with pytest.raises(ValueError, match="text block"):
        validate_blocks([{"type": "text", "text": "  "}])


def test_consecutive_images_are_compiled_to_one_album_and_media_limit_includes_videos(monkeypatch):
    monkeypatch.setattr(settings, "PUBLIC_BASE_URL", "https://workshop.example.com")
    blocks = validate_blocks([
        {"type": "text", "text": "A"},
        {"type": "image", "url": "/uploads/a.jpg"},
        {"type": "image", "url": "/uploads/b.jpg"},
        {"type": "video", "url": "/uploads/v.mp4", "thumbnail_url": "/uploads/t.jpg"},
        {"type": "text", "text": "B"},
    ])
    assert [block["type"] for block in blocks] == ["text", "image_album", "video", "text"]
    assert len(blocks[1]["images"]) == 2
    assert calls_per_guest(blocks) == 4


def test_media_limit_is_shared_by_images_and_videos(monkeypatch):
    monkeypatch.setattr(settings, "ZALO_TEMPLATE_MAX_MEDIA_COUNT", 2)
    with pytest.raises(ValueError, match="media"):
        validate_blocks([
            {"type": "image", "url": "/uploads/a.jpg"},
            {"type": "video", "url": "https://example.com/v.mp4", "thumbnail_url": "https://example.com/t.jpg"},
            {"type": "image", "url": "/uploads/b.jpg"},
        ])


def test_template_text_accepts_known_variables_and_renders_missing_as_empty():
    validate_blocks([{"type": "text", "text": "Chào {{full_name}} {{workshop_name}}"}])
    guest = Guest(full_name="Mai", email=None)
    values = template_variables(guest, None)
    assert render_block({"type": "text", "text": "{{full_name}}/{{email}}"}, values)["text"] == "Mai/"


@pytest.mark.parametrize("text", [
    "{{unknown}}",
    "{full_name}",
    "{{full_name}",
    "full_name}}",
    "{{ full_name }}",
])
def test_template_text_rejects_unknown_or_malformed_placeholders(text):
    with pytest.raises(ValueError):
        validate_blocks([{"type": "text", "text": text}])


def test_template_variables_include_workshop_values():
    guest = Guest(full_name="Mai", party_size=2, actual_party_size=None)
    workshop = Workshop(
        name="Workshop A", slug="workshop-a", event_date=date(2026, 7, 24),
        event_time=time(9, 30), location="Hanoi", branch="Hà Nội",
    )
    values = template_variables(guest, workshop)
    assert values["workshop_date"] == "24/07/2026"
    assert values["workshop_time"] == "09:30"
    assert values["workshop_branch"] == "Hà Nội"
    assert values["actual_party_size"] == ""


def test_batch_guests_get_distinct_rendered_text_snapshots():
    workshop = Workshop(name="Workshop A", slug="workshop-a")
    block = {"type": "text", "text": "Chào {{full_name}} từ {{company}}"}
    first = render_block(block, template_variables(Guest(full_name="Mai", company="A"), workshop))
    second = render_block(block, template_variables(Guest(full_name="Lan", company="B"), workshop))
    assert first["text"] == "Chào Mai từ A"
    assert second["text"] == "Chào Lan từ B"
    assert block["text"] == "Chào {{full_name}} từ {{company}}"


def test_rendered_text_snapshot_keeps_image_album_unchanged():
    block = {"type": "image_album", "images": [{"url": "/uploads/a.jpg"}]}
    assert render_block(block, {"full_name": "Mai"}) == block


def test_create_delivery_renders_each_guest_item_snapshot(monkeypatch):
    workshop_id = uuid.uuid4()
    workshop = Workshop(id=workshop_id, name="Workshop A", slug="workshop-a")
    guests = [
        Guest(id=uuid.uuid4(), workshop_id=workshop_id, full_name="Mai"),
        Guest(id=uuid.uuid4(), workshop_id=workshop_id, full_name="Lan"),
    ]
    template = SimpleNamespace(
        id=uuid.uuid4(), name="Greeting",
        content_blocks=[{"type": "text", "text": "Chào {{full_name}}"}],
    )

    class FakeDb:
        def __init__(self):
            self.added = []

        def add(self, value):
            self.added.append(value)
            if value.__class__.__name__ == "ZaloDelivery" and value.id is None:
                value.id = uuid.uuid4()

        async def flush(self):
            pass

        async def get(self, model, key):
            return workshop if model is Workshop and key == workshop_id else None

    async def resolve_recipients(db, selected, *, refresh=False, **_kw):
        return {
            guest.id: SimpleNamespace(recipient_id=str(guest.id), recipient_name=guest.full_name)
            for guest in selected
        }

    async def reserve_quota(db, amount, delivery_id, **_kw):
        return None

    monkeypatch.setattr(settings, "ZALO_MESSAGES_ENABLED", True)
    monkeypatch.setattr("app.services.zalo_messages.resolve_recipients", resolve_recipients)
    monkeypatch.setattr("app.services.zalo_messages.reserve_quota", reserve_quota)
    db = FakeDb()

    delivery = asyncio.run(create_delivery(db, template, guests, idempotency_key=uuid.uuid4()))
    items = [value for value in db.added if value.__class__.__name__ == "ZaloDeliveryItem"]
    assert delivery.content_blocks[0]["text"] == "Chào {{full_name}}"
    assert [item.block_payload["text"] for item in items] == ["Chào Mai", "Chào Lan"]


def test_create_delivery_skips_unresolved_guests(monkeypatch):
    resolved_guest = Guest(id=uuid.uuid4(), full_name="Mai")
    unresolved_guest = Guest(id=uuid.uuid4(), full_name="Lan")
    template = SimpleNamespace(
        id=uuid.uuid4(), name="Greeting",
        content_blocks=[{"type": "text", "text": "Chào {{full_name}}"}],
    )

    class FakeDb:
        def __init__(self):
            self.added = []

        def add(self, value):
            self.added.append(value)
            if value.__class__.__name__ == "ZaloDelivery" and value.id is None:
                value.id = uuid.uuid4()

        async def flush(self):
            pass

        async def get(self, *_args):
            return None

    async def resolve_recipients(_db, _guests, *, refresh=False, **_kw):
        return {
            resolved_guest.id: SimpleNamespace(
                recipient_id=str(resolved_guest.id), recipient_name=resolved_guest.full_name,
            ),
        }

    async def reserve_quota(_db, amount, _delivery_id, **_kw):
        assert amount == 1

    monkeypatch.setattr(settings, "ZALO_MESSAGES_ENABLED", True)
    monkeypatch.setattr("app.services.zalo_messages.resolve_recipients", resolve_recipients)
    monkeypatch.setattr("app.services.zalo_messages.reserve_quota", reserve_quota)
    db = FakeDb()

    delivery = asyncio.run(create_delivery(
        db, template, [resolved_guest, unresolved_guest], idempotency_key=uuid.uuid4(),
    ))
    items = [value for value in db.added if value.__class__.__name__ == "ZaloDeliveryItem"]

    assert delivery.recipient_count == 1
    assert [item.guest_id for item in items] == [resolved_guest.id]


def test_resolve_recipients_uses_one_bulk_request_and_keeps_not_found_ineligible(monkeypatch):
    first = Guest(id=uuid.uuid4(), full_name="Mai", phone="0901234567")
    missing = Guest(id=uuid.uuid4(), full_name="Lan", phone="0907654321")

    class FakeDb:
        def __init__(self):
            self.mappings = {}

        async def get(self, model, key):
            return self.mappings.get(key) if model.__name__ == "GuestZaloMapping" else None

        def add(self, mapping):
            self.mappings[mapping.guest_id] = mapping

        async def flush(self):
            pass

    class QuotaDb:
        async def commit(self):
            pass

        async def rollback(self):
            pass

    class QuotaContext:
        async def __aenter__(self):
            return QuotaDb()

        async def __aexit__(self, *_args):
            pass

    calls = []

    async def fake_bridge(method, path, payload):
        calls.append((method, path, payload))
        return {
            "request_id": "req-bulk",
            "recipients": [
                {"guest_id": str(first.id), "thread_id": "123456789", "recipient_name": "Mai Zalo"},
                {"guest_id": str(missing.id), "error": "Không tìm thấy tài khoản Zalo"},
            ],
        }

    async def fake_consume_quota(_db, kind, amount, **_kw):
        assert (kind, amount) == ("friend_lookup", 2)

    monkeypatch.setattr(settings, "ZALO_AGENT_ACCOUNT_OWNER_ID", "627379924046177199")
    monkeypatch.setattr("app.services.zalo_messages.async_session_maker", QuotaContext)
    monkeypatch.setattr("app.services.zalo_messages.consume_quota", fake_consume_quota)
    monkeypatch.setattr("app.services.zalo_messages.bridge_request", fake_bridge)

    resolved = asyncio.run(resolve_recipients(FakeDb(), [first, missing]))

    assert set(resolved) == {first.id}
    assert resolved[first.id].recipient_name == "Mai Zalo"
    assert len(calls) == 1
    assert calls[0][1] == "/resolve-recipients"
    assert len(calls[0][2]["recipients"]) == 2



class _Savepoint:
    def __init__(self, db):
        self.db = db

    async def __aenter__(self):
        self.db.savepoints.append("open")
        return self

    async def __aexit__(self, exc_type, *_args):
        self.db.savepoints[-1] = "rolled_back" if exc_type else "released"
        return False


class _SavepointDb:
    def __init__(self):
        self.savepoints = []

    def begin_nested(self):
        return _Savepoint(self)

def test_enqueue_auto_send_uses_active_templates_and_dedupes(monkeypatch):
    guest = Guest(id=uuid.uuid4(), full_name="Mai", phone="0901234567")
    active = SimpleNamespace(
        id=uuid.uuid4(), name="Active", status="active",
        auto_send_new_guest=True, auto_send_checkin=False,
        content_blocks=[{"type": "text", "text": "Xin chào"}],
    )
    inactive = SimpleNamespace(
        id=uuid.uuid4(), name="Inactive", status="draft",
        auto_send_new_guest=True, auto_send_checkin=False,
        content_blocks=[{"type": "text", "text": "Không gửi"}],
    )
    created = []

    class FakeResult:
        def scalars(self):
            return self

        def __iter__(self):
            return iter([active])

    class FakeDb(_SavepointDb):
        async def scalar(self, stmt):
            return None

        async def execute(self, stmt):
            return FakeResult()

    async def fake_create_delivery(db, template, guests, created_by=None, batch_id=None, refresh=False, idempotency_key=None):
        created.append((template.id, str(idempotency_key), [guest.id for guest in guests]))
        return SimpleNamespace(id=uuid.uuid4(), template_id=template.id, idempotency_key=str(idempotency_key))

    monkeypatch.setattr(settings, "ZALO_MESSAGES_ENABLED", True)
    monkeypatch.setattr("app.services.zalo_messages.create_delivery", fake_create_delivery)

    first = asyncio.run(enqueue_auto_send(FakeDb(), guest, AUTO_SEND_NEW_GUEST))
    assert len(first) == 1
    assert created == [(active.id, f"{AUTO_SEND_NEW_GUEST}:{active.id}:{guest.id}", [guest.id])]
    assert inactive.id not in {item[0] for item in created}

    class DedupDb(FakeDb):
        async def scalar(self, stmt):
            return uuid.uuid4()

    second = asyncio.run(enqueue_auto_send(DedupDb(), guest, AUTO_SEND_NEW_GUEST))
    assert second == []
    assert len(created) == 1


def test_enqueue_auto_send_checkin_selects_flag(monkeypatch):
    guest = Guest(id=uuid.uuid4(), full_name="Mai", phone="0901234567")
    template = SimpleNamespace(
        id=uuid.uuid4(), name="Checkin", status="active",
        auto_send_new_guest=False, auto_send_checkin=True,
        content_blocks=[{"type": "text", "text": "Check-in ok"}],
    )
    created = []

    class FakeResult:
        def scalars(self):
            return self

        def __iter__(self):
            return iter([template])

    class FakeDb(_SavepointDb):
        async def scalar(self, stmt):
            return None

        async def execute(self, stmt):
            return FakeResult()

    async def fake_create_delivery(db, template, guests, created_by=None, batch_id=None, refresh=False, idempotency_key=None):
        created.append(str(idempotency_key))
        return SimpleNamespace(id=uuid.uuid4())

    monkeypatch.setattr(settings, "ZALO_MESSAGES_ENABLED", True)
    monkeypatch.setattr("app.services.zalo_messages.create_delivery", fake_create_delivery)
    deliveries = asyncio.run(enqueue_auto_send(FakeDb(), guest, AUTO_SEND_CHECKIN))
    assert len(deliveries) == 1
    assert created == [f"{AUTO_SEND_CHECKIN}:{template.id}:{guest.id}"]


def test_enqueue_auto_send_isolates_provider_errors(monkeypatch):
    """Smax/bridge lỗi khi auto-send không được làm hỏng check-in hay đăng ký."""
    guest = Guest(id=uuid.uuid4(), full_name="Mai", phone="0901234567")
    broken = SimpleNamespace(
        id=uuid.uuid4(), name="Broken", status="active",
        auto_send_new_guest=False, auto_send_checkin=True,
        content_blocks=[{"type": "text", "text": "Check-in ok"}],
    )
    working = SimpleNamespace(
        id=uuid.uuid4(), name="Working", status="active",
        auto_send_new_guest=False, auto_send_checkin=True,
        content_blocks=[{"type": "text", "text": "Check-in ok"}],
    )

    class FakeResult:
        def scalars(self):
            return self

        def __iter__(self):
            return iter([broken, working])

    class FakeDb(_SavepointDb):
        async def scalar(self, stmt):
            return None

        async def execute(self, stmt):
            return FakeResult()

    async def fake_create_delivery(db, template, guests, created_by=None, batch_id=None, refresh=False, idempotency_key=None):
        if template is broken:
            raise HTTPException(503, "Smax timeout")
        return SimpleNamespace(id=uuid.uuid4())

    monkeypatch.setattr(settings, "ZALO_MESSAGES_ENABLED", True)
    monkeypatch.setattr("app.services.zalo_messages.create_delivery", fake_create_delivery)
    db = FakeDb()
    deliveries = asyncio.run(enqueue_auto_send(db, guest, AUTO_SEND_CHECKIN))
    assert len(deliveries) == 1
    assert db.savepoints == ["rolled_back", "released"]


def test_checkin_qr_block_validates_caption_and_allows_only_one(monkeypatch):
    blocks = validate_blocks([
        {"type": "text", "text": "Chào {{full_name}}"},
        {"type": "checkin_qr", "caption": "  QR của {{full_name}}  "},
    ])
    assert blocks[1] == {"type": "checkin_qr", "caption": "QR của {{full_name}}"}
    assert validate_blocks([{"type": "checkin_qr"}]) == [{"type": "checkin_qr"}]
    with pytest.raises(ValueError):
        validate_blocks([{"type": "checkin_qr"}, {"type": "checkin_qr"}])
    with pytest.raises(ValueError):
        validate_blocks([{"type": "checkin_qr", "caption": "{{khong_co}}"}])


def test_checkin_qr_renders_a_per_guest_png_with_scanner_payload(monkeypatch, tmp_path):
    from app.services.zalo_messages import checkin_qr_payload, render_block
    monkeypatch.setattr(settings, "UPLOAD_DIR", str(tmp_path))
    guest = Guest(id=uuid.uuid4(), workshop_id=uuid.uuid4(), full_name="Mai", phone="0901234567")
    rendered = render_block({"type": "checkin_qr", "caption": "QR của {{full_name}}"}, {"full_name": "Mai"}, guest)
    assert rendered["type"] == "image_album" and rendered["caption"] == "QR của Mai"
    url = rendered["images"][0]["url"]
    assert url.startswith("/uploads/zalo/checkin-qr/") and url.endswith(".png")
    png = tmp_path / url.removeprefix("/uploads/")
    assert png.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n"
    # Trùng định dạng GuestQrScanner đang đọc.
    assert checkin_qr_payload(guest.workshop_id, guest.id) == f"WORKSHOP_CHECKIN:v1:{guest.workshop_id}:{guest.id}"
    # Hai lần render cho ra hai file khác nhau (tên ngẫu nhiên, không đoán được).
    again = render_block({"type": "checkin_qr"}, {}, guest)
    assert again["images"][0]["url"] != url and "caption" not in again
    with pytest.raises(ValueError):
        render_block({"type": "checkin_qr"}, {})


def test_seed_template_in_migration_053_is_valid():
    import json
    import pathlib
    import re
    sql = (pathlib.Path(__file__).resolve().parents[2] / "migrations" / "053_zalo_confirmed_auto_send_checkin_qr.sql").read_text()
    text = re.search(r"'text', E'(.*?)'\n", sql, re.S).group(1).replace("\\n", "\n")
    caption = re.search(r"'caption', '(.*?)'\n", sql, re.S).group(1)
    blocks = validate_blocks([{"type": "text", "text": text}, {"type": "checkin_qr", "caption": caption}])
    assert [block["type"] for block in blocks] == ["text", "checkin_qr"]
    assert json.dumps(blocks, ensure_ascii=False)
