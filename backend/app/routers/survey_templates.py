"""Mẫu "Món & nhóm" của khảo sát (dùng chung mọi workshop): lưu cây nhóm + danh sách món theo catalog
để workshop khác áp dụng nhanh ở tab "Món & nhóm". Áp dụng mẫu chỉ nạp vào trình soạn ở client — người dùng
xem lại rồi bấm "Lưu danh sách món" (PUT /api/workshops/{id}/survey/structure) như bình thường."""
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.dependencies import current_user
from ..auth.local_accounts import is_checkin_guest
from ..auth.permissions import effective_permissions_for_user
from ..auth.workshop_access import allowed_workshop_ids
from ..db import get_db
from ..models import AdminUser, CatalogProduct, CatalogRecipe, SurveyStructureTemplate
from ..services import surveys as svc
from .catalog import catalog_reader
from .surveys import StructureGroup, StructureItem

router = APIRouter(prefix="/api/survey-templates", tags=["survey-templates"])


async def template_manager(user: AdminUser = Depends(current_user), db: AsyncSession = Depends(get_db)) -> AdminUser:
    """Tạo / sửa / xoá mẫu: người được cấu hình khảo sát ở ít nhất một workshop (hoặc quyền toàn cục)."""
    if is_checkin_guest(user):
        raise HTTPException(403, "missing permission: surveys.manage")
    granted = await effective_permissions_for_user(db, user.role, user.permission_overrides)
    if "surveys.manage" in granted:
        return user
    scope = await allowed_workshop_ids(db, user, "surveys.manage")
    if scope is None or scope:
        return user
    raise HTTPException(403, "missing permission: surveys.manage")


class TemplateStructure(BaseModel):
    groups: list[StructureGroup] = Field(default_factory=list, max_length=200)
    items: list[StructureItem] = Field(default_factory=list, max_length=2000)


class TemplateIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    structure: TemplateStructure


class TemplatePatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    structure: TemplateStructure | None = None


def _clean_structure(s: TemplateStructure) -> dict:
    """Chuẩn hoá: bỏ id (gắn với khảo sát), kiểm tra khoá nhóm / 2 cấp / món trùng."""
    keys = [g.key for g in s.groups]
    if len(keys) != len(set(keys)):
        raise HTTPException(400, "Khoá nhóm bị trùng.")
    by_key = {g.key: g for g in s.groups}
    for g in s.groups:
        if g.parent_key and (g.parent_key not in by_key or by_key[g.parent_key].parent_key):
            raise HTTPException(400, f"Nhóm “{g.title}”: nhóm cha không hợp lệ (chỉ hỗ trợ 2 cấp).")
    seen = set()
    items = []
    for i in s.items:
        k = (i.item_type, i.source_id)
        if k in seen:
            raise HTTPException(400, "Một sản phẩm/công thức chỉ được xuất hiện một lần trong mẫu.")
        seen.add(k)
        items.append({"item_type": i.item_type, "source_id": str(i.source_id),
                      "group_key": i.group_key if i.group_key in by_key else None,
                      "display_name": (i.display_name or "").strip() or None})
    groups = [{"key": g.key, "parent_key": g.parent_key, "title": g.title.strip(),
               "short_title": (g.short_title or "").strip() or None, "tint": g.tint} for g in s.groups]
    return {"groups": groups, "items": items}


async def _user_names(db: AsyncSession, ids: set) -> dict:
    ids = {i for i in ids if i}
    if not ids:
        return {}
    rows = (await db.execute(select(AdminUser.id, AdminUser.name, AdminUser.email).where(AdminUser.id.in_(ids)))).all()
    return {r.id: r.name or r.email for r in rows}


def _summary(t: SurveyStructureTemplate, names: dict) -> dict:
    st = t.structure or {}
    return {"id": str(t.id), "name": t.name, "description": t.description,
            "group_count": len(st.get("groups", [])), "item_count": len(st.get("items", [])),
            "updated_at": t.updated_at.isoformat() if t.updated_at else None,
            "updated_by": names.get(t.updated_by or t.created_by)}


async def _detail(db: AsyncSession, t: SurveyStructureTemplate) -> dict:
    """Kèm tên / trạng thái / ảnh đại diện hiện tại từ catalog; món đã bị xoá khỏi catalog đánh dấu missing."""
    st = t.structure or {}
    items = st.get("items", [])
    pids = [uuid.UUID(i["source_id"]) for i in items if i["item_type"] == "product"]
    rids = [uuid.UUID(i["source_id"]) for i in items if i["item_type"] == "recipe"]
    rows = {}
    for model, ids in ((CatalogProduct, pids), (CatalogRecipe, rids)):
        if ids:
            for r in (await db.execute(select(model).where(model.id.in_(ids)))).scalars():
                rows[r.id] = r
    images = await svc.load_images(db, pids, rids)
    out = []
    for i in items:
        sid = uuid.UUID(i["source_id"])
        src = rows.get(sid)
        pics = images.get((i["item_type"], sid), [])
        out.append({**i, "catalog_name": src.name if src else "(đã xoá khỏi danh mục)",
                    "catalog_status": src.status if src and src.status != "archived" else "missing",
                    "thumb_url": pics[0].thumb_url if pics else None, "image_count": len(pics)})
    names = await _user_names(db, {t.updated_by, t.created_by})
    return {**_summary(t, names), "groups": st.get("groups", []), "items": out,
            "missing_count": sum(1 for i in out if i["catalog_status"] == "missing")}


async def _get(db: AsyncSession, template_id: uuid.UUID) -> SurveyStructureTemplate:
    t = await db.get(SurveyStructureTemplate, template_id)
    if t is None:
        raise HTTPException(404, "Không tìm thấy mẫu.")
    return t


async def _check_name(db: AsyncSession, name: str, exclude: uuid.UUID | None = None) -> str:
    name = " ".join(name.split())
    stmt = select(SurveyStructureTemplate.id).where(func.lower(SurveyStructureTemplate.name) == name.lower())
    if exclude:
        stmt = stmt.where(SurveyStructureTemplate.id != exclude)
    if await db.scalar(stmt):
        raise HTTPException(409, "Đã có mẫu trùng tên.")
    return name


@router.get("")
async def list_templates(db: AsyncSession = Depends(get_db), user=Depends(catalog_reader)):
    rows = (await db.execute(select(SurveyStructureTemplate).order_by(SurveyStructureTemplate.name))).scalars().all()
    names = await _user_names(db, {r.updated_by or r.created_by for r in rows})
    return [_summary(r, names) for r in rows]


@router.get("/{template_id}")
async def get_template(template_id: uuid.UUID, db: AsyncSession = Depends(get_db), user=Depends(catalog_reader)):
    return await _detail(db, await _get(db, template_id))


@router.post("", status_code=201)
async def create_template(body: TemplateIn, db: AsyncSession = Depends(get_db), user=Depends(template_manager)):
    t = SurveyStructureTemplate(name=await _check_name(db, body.name), description=(body.description or "").strip() or None,
                                structure=_clean_structure(body.structure), created_by=user.id, updated_by=user.id)
    db.add(t)
    await db.commit()
    await db.refresh(t)
    return await _detail(db, t)


@router.put("/{template_id}")
async def update_template(template_id: uuid.UUID, body: TemplatePatch, db: AsyncSession = Depends(get_db), user=Depends(template_manager)):
    t = await _get(db, template_id)
    if body.name is not None:
        t.name = await _check_name(db, body.name, exclude=t.id)
    if "description" in body.model_fields_set:
        t.description = (body.description or "").strip() or None
    if body.structure is not None:
        t.structure = _clean_structure(body.structure)
    t.updated_by, t.updated_at = user.id, datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(t)
    return await _detail(db, t)


@router.delete("/{template_id}", status_code=204)
async def delete_template(template_id: uuid.UUID, db: AsyncSession = Depends(get_db), user=Depends(template_manager)):
    await db.delete(await _get(db, template_id))
    await db.commit()
