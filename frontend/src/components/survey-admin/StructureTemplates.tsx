"use client";

// Mẫu "Món & nhóm" dùng chung mọi workshop: lưu cấu trúc đang soạn thành mẫu, áp dụng mẫu vào khảo sát này,
// cập nhật / đổi tên / xoá mẫu. Áp dụng chỉ nạp vào trình soạn — người dùng xem lại rồi bấm "Lưu danh sách món".
import { useCallback, useEffect, useState } from "react";
import { surveyTemplateApi, type StructureGroup, type StructureItem, type StructureTemplateSummary } from "@/lib/survey-admin";

const errText = (e: unknown) => (e instanceof Error ? e.message : "Thao tác thất bại");
const fmt = (v: string | null) => (v ? new Date(v).toLocaleDateString("vi-VN") : "");

export default function StructureTemplates({ groups, items, canManage, onApply }: {
  groups: StructureGroup[]; items: StructureItem[]; canManage: boolean;
  onApply: (groups: StructureGroup[], items: StructureItem[], name: string) => void;
}) {
  const [list, setList] = useState<StructureTemplateSummary[] | null>(null);
  const [sel, setSel] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const current = list?.find((t) => t.id === sel) || null;

  const load = useCallback(async (keep?: string) => {
    try { const l = await surveyTemplateApi.list(); setList(l); setSel((s) => (keep !== undefined ? keep : l.some((t) => t.id === s) ? s : "")); }
    catch (e) { setList([]); setMsg({ ok: false, text: errText(e) }); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const structure = () => ({
    groups: groups.map((g) => ({ key: g.key, title: g.title, short_title: g.short_title, tint: g.tint, parent_key: g.parent_key })),
    items: items.map((i) => ({ item_type: i.item_type, source_id: i.source_id, group_key: i.group_key, display_name: i.display_name })),
  });
  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true); setMsg(null);
    try { const text = await fn(); if (text) setMsg({ ok: true, text }); } catch (e) { setMsg({ ok: false, text: errText(e) }); } finally { setBusy(false); }
  };

  const apply = () => run(async () => {
    if (!current) return;
    if (items.length && !window.confirm(`Áp dụng mẫu “${current.name}”? Nhóm và món đang soạn sẽ được thay bằng nội dung của mẫu (chưa lưu cho tới khi bấm “Lưu danh sách món”).`)) return;
    const t = await surveyTemplateApi.get(current.id);
    const ok = t.items.filter((i) => i.catalog_status !== "missing");
    onApply(t.groups.map((g) => ({ key: g.key, title: g.title, short_title: g.short_title, tint: g.tint, parent_key: g.parent_key })), ok, t.name);
    return `Đã nạp mẫu “${t.name}”: ${t.groups.length} nhóm, ${ok.length} món${t.missing_count ? ` (bỏ ${t.missing_count} món không còn trong danh mục)` : ""}. Xem lại rồi bấm “Lưu danh sách món”.`;
  });
  const saveNew = () => run(async () => {
    const name = window.prompt("Tên mẫu mới (VD: Workshop chuẩn — Topping & Trà)");
    if (!name?.trim()) return;
    const t = await surveyTemplateApi.create({ name: name.trim(), structure: structure() });
    await load(t.id);
    return `Đã lưu mẫu “${t.name}” (${t.group_count} nhóm, ${t.item_count} món).`;
  });
  const overwrite = () => run(async () => {
    if (!current) return;
    if (!window.confirm(`Ghi đè mẫu “${current.name}” bằng nhóm & món đang soạn ở khảo sát này (${groups.length} nhóm, ${items.length} món)?`)) return;
    const t = await surveyTemplateApi.update(current.id, { structure: structure() });
    await load(t.id);
    return `Đã cập nhật mẫu “${t.name}”.`;
  });
  const rename = () => run(async () => {
    if (!current) return;
    const name = window.prompt("Tên mới cho mẫu", current.name);
    if (!name?.trim() || name.trim() === current.name) return;
    const t = await surveyTemplateApi.update(current.id, { name: name.trim() });
    await load(t.id);
    return `Đã đổi tên thành “${t.name}”.`;
  });
  const remove = () => run(async () => {
    if (!current) return;
    if (!window.confirm(`Xoá mẫu “${current.name}”? Khảo sát đã áp dụng mẫu này không bị ảnh hưởng.`)) return;
    await surveyTemplateApi.remove(current.id);
    await load("");
    return `Đã xoá mẫu “${current.name}”.`;
  });

  const btn = "min-h-10 rounded-md border border-line px-3 disabled:opacity-40";
  return (
    <section className="rounded-md border border-line bg-surface p-4 text-sm">
      <h2 className="mb-1 font-heading text-base font-bold text-brand-teal">Mẫu món &amp; nhóm</h2>
      <p className="mb-2 text-xs text-muted">Dùng chung cho mọi workshop. Ảnh riêng của món không lưu trong mẫu.</p>
      <select value={sel} onChange={(e) => { setSel(e.target.value); setMsg(null); }} disabled={!list} aria-label="Chọn mẫu"
        className="mb-1 min-h-10 w-full rounded-md border border-line bg-white px-3">
        <option value="">{list === null ? "Đang tải mẫu…" : list.length ? "— Chọn mẫu —" : "Chưa có mẫu nào"}</option>
        {list?.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.group_count} nhóm · {t.item_count} món</option>)}
      </select>
      {current && <p className="mb-2 text-xs text-muted">Cập nhật {fmt(current.updated_at)}{current.updated_by ? ` · ${current.updated_by}` : ""}</p>}
      {canManage && <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" onClick={apply} disabled={busy || !current} className="col-span-2 min-h-10 rounded-md bg-brand px-3 font-semibold text-brand-teal disabled:opacity-40">Áp dụng mẫu vào khảo sát này</button>
        <button type="button" onClick={saveNew} disabled={busy || (!items.length && !groups.length)} className={btn}>Lưu thành mẫu mới</button>
        <button type="button" onClick={overwrite} disabled={busy || !current} className={btn} title="Ghi đè mẫu đang chọn bằng nhóm & món đang soạn">Cập nhật mẫu</button>
        <button type="button" onClick={rename} disabled={busy || !current} className={btn}>Đổi tên</button>
        <button type="button" onClick={remove} disabled={busy || !current} className={`${btn} text-error`}>Xoá mẫu</button>
      </div>}
      {canManage && <p className="mt-2 text-xs text-muted">Sửa mẫu: áp dụng mẫu, chỉnh nhóm &amp; món ở bên trái, rồi bấm “Cập nhật mẫu”.</p>}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-2 text-xs font-semibold ${msg.ok ? "text-green-700" : "text-error"}`}>{msg.text}</p>}
    </section>
  );
}
