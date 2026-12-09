"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  getZbsTemplate,
  listZbsTaskConfigs,
  listZbsTemplates,
  setZbsTemplateHidden,
  syncZbsTemplates,
  updateZbsTaskConfig,
} from "@/lib/api";
import { PERMISSIONS } from "@/lib/permissions";
import { useAuth } from "@/contexts/AuthContext";
import type {
  ZbsTaskConfig,
  ZbsTemplateDetail,
  ZbsTemplateListItem,
  ZbsTemplateQuality,
  ZbsTemplateStatus,
} from "@/types/zbs-template";
import ZbsBulkHistory from "./ZbsBulkHistory";
import ZbsBulkSendModal from "./ZbsBulkSendModal";

const PAGE_SIZE = 20;
const STATUS_OPTIONS: Array<{ value: ZbsTemplateStatus | ""; label: string }> = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "ENABLE", label: "Đã kích hoạt" },
  { value: "PENDING_REVIEW", label: "Đang chờ duyệt" },
  { value: "REJECT", label: "Bị từ chối" },
  { value: "DISABLE", label: "Đã vô hiệu hóa" },
  { value: "DELETE", label: "Đã xóa" },
];

const STATUS_META: Record<ZbsTemplateStatus, { label: string; className: string }> = {
  ENABLE: { label: "Đã kích hoạt", className: "bg-green-50 text-green-700" },
  PENDING_REVIEW: { label: "Đang chờ duyệt", className: "bg-amber-50 text-amber-700" },
  REJECT: { label: "Bị từ chối", className: "bg-red-50 text-red-700" },
  DISABLE: { label: "Đã vô hiệu hóa", className: "bg-gray-100 text-gray-600" },
  DELETE: { label: "Đã xóa", className: "bg-gray-100 text-gray-500" },
};

const QUALITY_META: Record<ZbsTemplateQuality, { label: string; className: string }> = {
  HIGH: { label: "Tốt", className: "text-green-700" },
  MEDIUM: { label: "Trung bình", className: "text-amber-700" },
  LOW: { label: "Thấp", className: "text-red-700" },
  UNDEFINED: { label: "Chưa đánh giá", className: "text-muted" },
};

const TYPE_LABELS: Record<number, string> = {
  1: "Tùy chỉnh",
  2: "Xác thực",
  3: "Yêu cầu thanh toán",
  4: "Voucher",
  5: "Đánh giá dịch vụ",
};

const TAG_LABELS: Record<string, string> = {
  TRANSACTION: "Giao dịch",
  IN_TRANSACTION: "Giao dịch",
  CUSTOMER_CARE: "Chăm sóc khách hàng",
  PROMOTION: "Khuyến mãi",
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "không rõ";
}

function formatDateTime(value?: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("vi-VN");
}

async function listAllEnabledTemplates(): Promise<ZbsTemplateListItem[]> {
  const firstPage = await listZbsTemplates({ offset: 0, limit: 100, status: "ENABLE" });
  const templates = [...firstPage.data];
  for (let offset = 100; offset < firstPage.metadata.total; offset += 100) {
    const nextPage = await listZbsTemplates({ offset, limit: 100, status: "ENABLE" });
    templates.push(...nextPage.data);
  }
  return templates;
}

function DetailModal({ detail, loading, onClose }: {
  detail: ZbsTemplateDetail | null;
  loading: boolean;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    ));
    (focusable()[0] || dialog).focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const elements = focusable();
      if (!elements.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = elements[0];
      const last = elements[elements.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    dialog.addEventListener("keydown", handleKeyDown);
    return () => dialog.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
      <div ref={dialogRef} tabIndex={-1} className="max-h-[92vh] w-full overflow-y-auto rounded-t-xl bg-white shadow-xl sm:max-w-2xl sm:rounded-xl" role="dialog" aria-modal="true" aria-labelledby="zbs-detail-title">
        <div className="sticky top-0 flex items-center justify-between border-b border-line bg-white px-5 py-4">
          <div>
            <h2 id="zbs-detail-title" className="font-heading text-lg font-bold text-ink">Chi tiết mẫu tin</h2>
            {detail && <p className="mt-0.5 font-mono text-xs text-muted">{detail.template_id}</p>}
          </div>
          <button type="button" onClick={onClose} className="grid h-11 w-11 place-items-center rounded-full text-2xl text-muted hover:bg-surface-muted" aria-label="Đóng">×</button>
        </div>
        {loading ? (
          <div className="space-y-3 p-5" aria-label="Đang tải chi tiết">
            {[1, 2, 3, 4].map((item) => <div key={item} className="h-12 animate-pulse rounded bg-surface-muted" />)}
          </div>
        ) : detail ? (
          <div className="space-y-5 p-5 text-sm">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-muted">Tên mẫu tin</div>
              <div className="mt-1 text-base font-semibold text-ink">{detail.template_name}</div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-md bg-surface-muted p-3"><span className="text-muted">Trạng thái:</span> <strong>{STATUS_META[detail.status]?.label || detail.status}</strong></div>
              <div className="rounded-md bg-surface-muted p-3"><span className="text-muted">Chất lượng:</span> <strong>{detail.quality ? QUALITY_META[detail.quality]?.label : "Chưa đánh giá"}</strong></div>
              <div className="rounded-md bg-surface-muted p-3"><span className="text-muted">Nhóm nội dung:</span> <strong>{detail.tag ? TAG_LABELS[detail.tag] || detail.tag : "—"}</strong></div>
              <div className="rounded-md bg-surface-muted p-3"><span className="text-muted">Loại:</span> <strong>{detail.template_type ? TYPE_LABELS[detail.template_type] : "—"}</strong></div>
            </div>
            {detail.detail.reason && <div className="rounded-md border border-amber-200 bg-amber-50 p-3"><strong>Lý do trạng thái:</strong> {detail.detail.reason}</div>}
            <section>
              <h3 className="font-semibold text-ink">Tham số ({detail.detail.listParams?.length || 0})</h3>
              <div className="mt-2 overflow-hidden rounded-md border border-line">
                {(detail.detail.listParams || []).map((parameter) => (
                  <div key={parameter.name} className="flex items-center justify-between gap-3 border-b border-line px-3 py-2 last:border-b-0">
                    <span className="font-mono text-xs text-brand-teal">{parameter.name}</span>
                    <span className="text-xs text-muted">{parameter.type} · {parameter.minLength}-{parameter.maxLength} ký tự{parameter.require ? " · Bắt buộc" : ""}</span>
                  </div>
                ))}
                {!detail.detail.listParams?.length && <div className="px-3 py-4 text-center text-muted">Mẫu tin không có tham số động.</div>}
              </div>
            </section>
            <section>
              <h3 className="font-semibold text-ink">Nút thao tác ({detail.detail.listButtons?.length || 0})</h3>
              <div className="mt-2 space-y-2">
                {(detail.detail.listButtons || []).map((button, index) => (
                  <div key={`${button.type}-${index}`} className="rounded-md border border-line px-3 py-2">
                    <div className="font-medium text-ink">{button.title}</div>
                    <div className="mt-0.5 break-all text-xs text-muted">{button.content}</div>
                  </div>
                ))}
                {!detail.detail.listButtons?.length && <div className="rounded-md border border-line px-3 py-4 text-center text-muted">Mẫu tin không có nút thao tác.</div>}
              </div>
            </section>
            {detail.preview_url && <a href={detail.preview_url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center rounded-md border border-brand px-4 font-semibold text-brand-link hover:bg-brand/5">Mở bản xem trước</a>}
          </div>
        ) : <div className="p-8 text-center text-error">Không tải được chi tiết template.</div>}
      </div>
    </div>
  );
}

export default function ZbsTemplateSettingsPanel() {
  const { can } = useAuth();
  const canManage = can(PERMISSIONS.zbsManage);
  const [templates, setTemplates] = useState<ZbsTemplateListItem[]>([]);
  const [enabledTemplates, setEnabledTemplates] = useState<ZbsTemplateListItem[]>([]);
  const [taskConfigs, setTaskConfigs] = useState<ZbsTaskConfig[]>([]);
  const [taskDrafts, setTaskDrafts] = useState<Record<string, { enabled: boolean; templateId: string }>>({});
  const [status, setStatus] = useState<ZbsTemplateStatus | "">("");
  const [search, setSearch] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);
  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<ZbsTemplateDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const detailTriggerRef = useRef<HTMLButtonElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [list, enabled, configs] = await Promise.all([
        listZbsTemplates({ offset: (page - 1) * PAGE_SIZE, limit: PAGE_SIZE, status, search, includeHidden: showHidden }),
        listAllEnabledTemplates(),
        listZbsTaskConfigs(),
      ]);
      setTemplates(list.data);
      setTotal(list.metadata.total);
      setLastSyncedAt(list.metadata.last_synced_at);
      setHiddenCount(list.metadata.hidden_count);
      setEnabledTemplates(enabled);
      setTaskConfigs(configs);
      setTaskDrafts(Object.fromEntries(configs.map((config) => [config.task_key, {
        enabled: config.enabled,
        templateId: config.template_id || "",
      }])));
    } catch (loadError) {
      setError("Không tải được dữ liệu ZBS: " + errorMessage(loadError));
    } finally {
      setLoading(false);
    }
  }, [page, search, showHidden, status]);

  useEffect(() => { void load(); }, [load]);

  const synchronize = async () => {
    setSyncing(true);
    setMessage("");
    setError("");
    try {
      const result = await syncZbsTemplates();
      setMessage(`${result.message}. Thêm mới ${result.created}, cập nhật ${result.updated}.`);
      setPage(1);
      await load();
    } catch (syncError) {
      setError("Đồng bộ thất bại: " + errorMessage(syncError));
    } finally {
      setSyncing(false);
    }
  };

  const saveConfig = async (taskConfig: ZbsTaskConfig) => {
    const draft = taskDrafts[taskConfig.task_key];
    if (!draft) return;
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const updated = await updateZbsTaskConfig(taskConfig.task_key, {
        enabled: draft.enabled,
        template_id: draft.templateId || null,
      });
      setTaskConfigs((current) => current.map((config) => config.task_key === updated.task_key ? updated : config));
      setMessage(`Đã lưu cấu hình “${updated.task_label}”.`);
    } catch (saveError) {
      setError("Không thể lưu cấu hình: " + errorMessage(saveError));
    } finally {
      setSaving(false);
    }
  };

  const toggleHidden = async (template: ZbsTemplateListItem) => {
    setTogglingId(template.template_id);
    setMessage("");
    setError("");
    try {
      await setZbsTemplateHidden(template.template_id, !template.hidden);
      setMessage(template.hidden ? `Đã bỏ ẩn “${template.template_name}”.` : `Đã ẩn “${template.template_name}”.`);
      await load();
    } catch (toggleError) {
      setError("Không thể cập nhật mẫu tin: " + errorMessage(toggleError));
    } finally {
      setTogglingId(null);
    }
  };

  const openDetail = async (templateId: string, trigger: HTMLButtonElement) => {
    detailTriggerRef.current = trigger;
    setDetailOpen(true);
    setDetailLoading(true);
    setDetail(null);
    try {
      setDetail(await getZbsTemplate(templateId));
    } catch (detailError) {
      setError("Không tải được chi tiết template: " + errorMessage(detailError));
    } finally {
      setDetailLoading(false);
    }
  };

  const closeDetail = useCallback(() => {
    setDetailOpen(false);
    requestAnimationFrame(() => detailTriggerRef.current?.focus());
  }, []);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="lg:h-full lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-teal">Zalo Business Solutions</p>
          <h2 className="font-heading mt-1 text-2xl font-bold text-ink">Quản lý mẫu tin ZBS</h2>
          <p className="mt-1 text-sm text-muted">Cấu hình gửi tự động và lưu bản sao danh sách mẫu tin từ Zalo.</p>
        </div>
        {canManage && <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setBulkOpen(true)} disabled={!enabledTemplates.length} className="min-h-10 rounded-md border border-brand px-4 text-sm font-semibold text-brand-link hover:bg-brand/5 disabled:opacity-50">Gửi hàng loạt</button>
          <button type="button" onClick={() => void synchronize()} disabled={syncing} className="min-h-10 rounded-md bg-brand px-4 text-sm font-semibold text-brand-teal disabled:opacity-50">{syncing ? "Đang đồng bộ..." : "Đồng bộ từ Zalo"}</button>
        </div>}
      </div>

      {message && <div role="status" aria-live="polite" className="mb-4 flex items-center justify-between rounded-md border border-success-border bg-success-soft px-4 py-3 text-sm text-success"><span>{message}</span><button className="grid h-11 w-11 place-items-center" onClick={() => setMessage("")} aria-label="Đóng thông báo">×</button></div>}
      {error && <div role="alert" className="mb-4 flex items-center justify-between rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-error"><span>{error}</span><button className="grid h-11 w-11 place-items-center" onClick={() => setError("")} aria-label="Đóng lỗi">×</button></div>}

      <section className="mb-5 rounded-lg border border-line bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-heading text-lg font-bold text-ink">Cấu hình gửi tự động</h2>
            <p className="text-sm text-muted">Gắn mẫu tin với tác vụ và chủ động bật hoặc tắt việc gửi tin.</p>
          </div>
          {!!taskConfigs.length && <span className={`mt-2 w-fit rounded-full px-2.5 py-1 text-xs font-semibold sm:mt-0 ${taskConfigs[0].system_enabled ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}>Hệ thống ZBS: {taskConfigs[0].system_enabled ? "Đang bật" : "Đang tắt"}</span>}
        </div>
        {loading && !taskConfigs.length ? <div className="mt-5 h-40 animate-pulse rounded-md bg-surface-muted" /> : taskConfigs.length ? (
          <div className="mt-5 space-y-3">
            {taskConfigs.map((taskConfig) => {
              const draft = taskDrafts[taskConfig.task_key] || { enabled: false, templateId: "" };
              const selectedTemplate = templates.find((template) => template.template_id === draft.templateId)
                || enabledTemplates.find((template) => template.template_id === draft.templateId);
              const selectedStatus = selectedTemplate?.status || taskConfig.template_status;
              const selectedName = selectedTemplate?.template_name || taskConfig.template_name;
              const configDirty = draft.enabled !== taskConfig.enabled || draft.templateId !== (taskConfig.template_id || "");
              return <div key={taskConfig.task_key} className="grid gap-5 rounded-md border border-line bg-[#f8fbfb] p-4 lg:grid-cols-[1fr_280px_auto] lg:items-end">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted">Tác vụ</div>
                  <div className="mt-1 font-semibold text-ink">{taskConfig.task_label}</div>
                  <label className={`relative mt-4 flex w-fit items-center gap-3 ${canManage ? "cursor-pointer" : "cursor-not-allowed opacity-60"}`}>
                    <input type="checkbox" className="peer sr-only" checked={draft.enabled} disabled={!canManage || !taskConfig.system_enabled} onChange={(event) => setTaskDrafts((current) => ({ ...current, [taskConfig.task_key]: { ...draft, enabled: event.target.checked } }))} />
                    <span className={`relative h-6 w-11 rounded-full transition peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-teal ${draft.enabled ? "bg-brand" : "bg-gray-300"}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${draft.enabled ? "left-[22px]" : "left-0.5"}`} /></span>
                    <span className="text-sm font-medium text-text-primary">Tự động gửi ZBS khi tác vụ hoàn tất</span>
                  </label>
                  {selectedStatus && selectedStatus !== "ENABLE" && <p className="mt-2 text-xs text-amber-700">Mẫu tin đang ở trạng thái {STATUS_META[selectedStatus]?.label || selectedStatus}; chưa thể bật tự động gửi.</p>}
                  {!taskConfig.system_enabled && <p className="mt-2 text-xs text-red-700">Cần bật `ZBS_ENABLED` ở backend trước khi kích hoạt tác vụ.</p>}
                </div>
                <label className="block text-sm font-semibold text-text-secondary">Mẫu tin sử dụng
                  <select value={draft.templateId} disabled={!canManage} onChange={(event) => setTaskDrafts((current) => ({ ...current, [taskConfig.task_key]: { ...draft, templateId: event.target.value } }))} className="mt-1 min-h-10 w-full rounded-md border border-line bg-white px-3 text-sm outline-none focus:border-brand disabled:bg-gray-100">
                    <option value="">Chọn mẫu tin đã kích hoạt</option>
                    {taskConfig.template_id && !enabledTemplates.some((template) => template.template_id === taskConfig.template_id) && <option value={taskConfig.template_id}>{selectedName || "Mẫu tin đang chờ duyệt"} ({taskConfig.template_id})</option>}
                    {enabledTemplates.map((template) => <option key={template.template_id} value={template.template_id}>{template.template_name} ({template.template_id})</option>)}
                  </select>
                </label>
                {canManage && <button type="button" onClick={() => void saveConfig(taskConfig)} disabled={!configDirty || saving || (draft.enabled && (!draft.templateId || selectedStatus !== "ENABLE"))} className="min-h-10 rounded-md bg-brand px-5 text-sm font-semibold text-brand-teal disabled:opacity-40">{saving ? "Đang lưu..." : "Lưu cấu hình"}</button>}
              </div>;
            })}
          </div>
        ) : <div className="mt-5 rounded-md border border-line p-5 text-center text-muted">Không tải được cấu hình tác vụ.</div>}
      </section>

      <ZbsBulkHistory refreshKey={historyKey} canManage={canManage} />

      <section className="overflow-hidden rounded-lg border border-line bg-white shadow-sm">
        <div className="border-b border-line px-4 py-4">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-heading font-bold text-ink">Danh sách mẫu tin đã đồng bộ</h2>
              <p className="mt-0.5 text-xs text-muted">Đồng bộ gần nhất: {formatDateTime(lastSyncedAt)}</p>
              {hiddenCount > 0 && <label className="mt-1 flex w-fit cursor-pointer items-center gap-2 text-xs text-muted">
                <input type="checkbox" checked={showHidden} onChange={(event) => { setPage(1); setShowHidden(event.target.checked); }} />
                Hiện {hiddenCount} mẫu tin đã ẩn
              </label>}
            </div>
            <div className="mt-3 flex flex-col gap-2 sm:mt-0 sm:flex-row">
              <form onSubmit={(event) => { event.preventDefault(); setPage(1); setSearch(searchInput); }} className="relative flex">
                <label htmlFor="zbs-template-search" className="sr-only">Tìm mẫu tin ZBS</label>
                <input id="zbs-template-search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Tìm theo tên hoặc mã mẫu tin" className="min-h-11 min-w-0 rounded-l-md border border-line px-3 text-sm outline-none focus:border-brand sm:w-64" />
                <button type="submit" className="rounded-r-md border border-l-0 border-line px-3 text-sm font-semibold text-brand-teal">Tìm</button>
              </form>
              <select aria-label="Lọc mẫu tin theo trạng thái" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value as ZbsTemplateStatus | ""); }} className="min-h-11 rounded-md border border-line bg-white px-3 text-sm outline-none focus:border-brand">
                {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </div>
          </div>
        </div>

        <div className="admin-table-scroll">
          <table className="min-w-[1000px] w-full text-sm">
            <thead className="bg-surface-muted text-left text-xs text-muted"><tr><th className="px-4 py-3">Mã mẫu tin</th><th className="px-4 py-3">Tên mẫu tin</th><th className="px-4 py-3">Trạng thái</th><th className="px-4 py-3">Chất lượng</th><th className="px-4 py-3">Nhóm nội dung</th><th className="px-4 py-3">Loại</th><th className="px-4 py-3">Ngày tạo</th><th className="px-4 py-3">Thao tác</th></tr></thead>
            <tbody className="divide-y divide-line">
              {loading ? [1, 2, 3, 4, 5].map((row) => <tr key={row}>{[1, 2, 3, 4, 5, 6, 7, 8].map((cell) => <td key={cell} className="px-4 py-4"><div className="h-4 animate-pulse rounded bg-surface-muted" /></td>)}</tr>) : templates.map((template) => {
                const statusMeta = STATUS_META[template.status] || { label: template.status, className: "bg-gray-100 text-gray-600" };
                const qualityMeta = template.quality ? QUALITY_META[template.quality] : null;
                return <tr key={template.template_id} className="hover:bg-brand/5"><td className="px-4 py-3 font-mono text-xs text-muted">{template.template_id}</td><td className="px-4 py-3 font-semibold text-ink">{template.template_name}{template.hidden && <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-600">Đã ẩn</span>}</td><td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusMeta.className}`}>{statusMeta.label}</span></td><td className={`px-4 py-3 font-medium ${qualityMeta?.className || "text-muted"}`}>{qualityMeta?.label || "Chưa đánh giá"}</td><td className="px-4 py-3 text-text-secondary">{template.tag ? TAG_LABELS[template.tag] || template.tag : "—"}</td><td className="px-4 py-3 text-text-secondary">{template.template_type ? TYPE_LABELS[template.template_type] : "—"}</td><td className="px-4 py-3 whitespace-nowrap text-muted">{formatDateTime(template.zalo_created_at)}</td><td className="px-4 py-3"><div className="flex items-center gap-4"><button type="button" onClick={(event) => void openDetail(template.template_id, event.currentTarget)} className="min-h-11 font-semibold text-brand-teal underline">Xem chi tiết</button>{canManage && <button type="button" disabled={togglingId === template.template_id} onClick={() => void toggleHidden(template)} className="min-h-11 font-semibold text-muted underline disabled:opacity-50">{template.hidden ? "Bỏ ẩn" : "Ẩn"}</button>}</div></td></tr>;
              })}
              {!loading && !templates.length && <tr><td colSpan={8} className="px-4 py-14 text-center"><div className="font-semibold text-ink">Chưa có mẫu tin phù hợp</div><p className="mt-1 text-sm text-muted">Hãy đổi bộ lọc hoặc dùng nút “Đồng bộ từ Zalo” để tạo bản sao.</p></td></tr>}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-line px-4 py-3 text-sm">
          <span className="text-muted">Tổng cộng {total} mẫu tin</span>
          <div className="flex items-center gap-2"><button type="button" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)} className="min-h-9 rounded border border-line px-3 disabled:opacity-40">Trang trước</button><span className="text-muted">Trang {page}/{totalPages}</span><button type="button" disabled={page >= totalPages || loading} onClick={() => setPage((value) => value + 1)} className="min-h-9 rounded border border-line px-3 disabled:opacity-40">Trang sau</button></div>
        </div>
      </section>

      {bulkOpen && <ZbsBulkSendModal templates={enabledTemplates} onClose={() => setBulkOpen(false)} onSent={() => setHistoryKey((value) => value + 1)} />}
      {detailOpen && <DetailModal detail={detail} loading={detailLoading} onClose={closeDetail} />}
    </div>
  );
}
