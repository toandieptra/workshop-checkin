"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, downloadGuestsXlsx } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/lib/permissions";
import ColumnVisibilityMenu from "@/components/ColumnVisibilityMenu";
import { useOutsidePointerDown } from "@/hooks/useOutsidePointerDown";
import { GUEST_SOURCE_OPTIONS, type GuestSource } from "@/lib/guest-sources";

interface Workshop { id: string; name: string; slug: string; }
interface Guest {
  id: string; workshop_id: string; full_name: string; phone?: string; email?: string;
  company?: string; business_model?: string; role_title?: string; guest_type?: string; note?: string; notes_summary?: string;
  source?: string | null; source_detail?: string | null;
  party_size?: number; actual_party_size?: number; checkin_status: string; checked_in_at?: string;
  created_at?: string; registered_at?: string | null;
}
type CheckinFilter = "all" | "checked_in" | "not_checked_in";
type ColumnKey = "name" | "phone" | "businessModel" | "source" | "note" | "registered" | "checkedIn" | "status" | "checkedInAt" | "workshop";
const TABLE_COLUMNS = [
  { key: "name", label: "Tên" }, { key: "phone", label: "Số điện thoại" },
  { key: "businessModel", label: "Mô hình kinh doanh" },
  { key: "source", label: "Nguồn" },
  { key: "note", label: "Ghi chú" },
  { key: "registered", label: "Số khách đăng ký" },
  { key: "checkedIn", label: "Số khách check-in" }, { key: "status", label: "Trạng thái" },
  { key: "checkedInAt", label: "Check-in lúc" },
  { key: "workshop", label: "Workshop" },
] as const;

/** 5 giá trị chuẩn; mọi business_model khác (kể cả rỗng) thuộc nhóm "Khác". */
const BUSINESS_MODEL_KNOWN = [
  "Đang kinh doanh cà phê / trà sữa",
  "Cung cấp dịch vụ đào tạo, setup quán",
  "Công ty / Hộ kinh doanh cung cấp nguyên liệu",
  "Đang chuẩn bị mở quán",
  "Đối tác hợp tác thương hiệu",
] as const;

const BUSINESS_MODEL_FILTER_OPTIONS = [
  ...BUSINESS_MODEL_KNOWN,
  "Khác",
] as const;

type BusinessModelFilter = "" | (typeof BUSINESS_MODEL_FILTER_OPTIONS)[number];
type SourceFilter = "" | GuestSource;

const WS_NAME: Record<string, string> = {};

function matchesBusinessModelFilter(value: string | undefined | null, filter: BusinessModelFilter): boolean {
  if (!filter) return true;
  const v = (value || "").trim();
  if (filter === "Khác") {
    return !BUSINESS_MODEL_KNOWN.includes(v as (typeof BUSINESS_MODEL_KNOWN)[number]);
  }
  return v === filter;
}

export default function ThongKePage() {
  const { canForWorkshop, canInAnyWorkshop } = useAuth();
  const [loadError, setLoadError] = useState("");
  const [workshops, setWorkshops] = useState<Workshop[]>([]);
  const [selectedWorkshopIds, setSelectedWorkshopIds] = useState<string[]>([]);
  const [workshopMenuOpen, setWorkshopMenuOpen] = useState(false);
  const workshopMenuRef = useRef<HTMLDivElement>(null);
  const [guests, setGuests] = useState<Guest[]>([]);
  const [loading, setLoading] = useState(true);
  const [checkin, setCheckin] = useState<CheckinFilter>("all");
  const [businessModel, setBusinessModel] = useState<BusinessModelFilter>("");
  const [source, setSource] = useState<SourceFilter>("");
  const [exporting, setExporting] = useState(false);
  const [pageSize, setPageSize] = useState(25);
  const [currentPage, setCurrentPage] = useState(1);
  const [gotoPage, setGotoPage] = useState("1");
  const [visibleColumns, setVisibleColumns] = useState<Record<ColumnKey, boolean>>(() =>
    Object.fromEntries(
      TABLE_COLUMNS.map(({ key }) => [key, key !== "checkedInAt"]),
    ) as Record<ColumnKey, boolean>);
  const selectableColumns = useMemo(
    () => selectedWorkshopIds.length === 1 ? TABLE_COLUMNS.filter(({ key }) => key !== "workshop") : TABLE_COLUMNS,
    [selectedWorkshopIds.length],
  );

  useEffect(() => {
    if (!selectableColumns.some(({ key }) => visibleColumns[key])) {
      setVisibleColumns((current) => ({ ...current, name: true }));
    }
  }, [selectableColumns, visibleColumns]);

  useEffect(() => {
    let alive = true;
    setWorkshops([]);
    setGuests([]);
    if (!canInAnyWorkshop(PERMISSIONS.reportsView)) return;
    api<Workshop[]>("/workshops?permission=reports.read").then((ws) => {
      if (!alive) return;
      const accessible = ws.filter((workshop) => canForWorkshop(PERMISSIONS.reportsView, workshop.id));
      setWorkshops(accessible);
      setSelectedWorkshopIds((current) => {
        const next = current.filter((id) => accessible.some((workshop) => workshop.id === id));
        return next.length === current.length ? current : next;
      });
      accessible.forEach((workshop) => (WS_NAME[workshop.id] = workshop.name));
    }).catch((error) => { if (alive) setLoadError(error instanceof Error ? error.message : "Không tải được danh sách workshop."); });
    return () => { alive = false; };
  }, [canForWorkshop, canInAnyWorkshop]);

  useOutsidePointerDown(workshopMenuRef, useCallback(() => setWorkshopMenuOpen(false), []), workshopMenuOpen);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setGuests([]);
    setLoadError("");
    const run = async () => {
      try {
        const list = workshops.filter((workshop) => (!selectedWorkshopIds.length || selectedWorkshopIds.includes(workshop.id)) && canForWorkshop(PERMISSIONS.reportsView, workshop.id));
        const batches = await Promise.all(list.map((workshop) => api<Guest[]>("/workshops/" + workshop.id + "/guests?permission=reports.read")));
        if (alive) setGuests(batches.flat());
      } catch (error) {
        if (alive) setLoadError(error instanceof Error ? error.message : "Không tải được thống kê.");
      } finally {
        if (alive) setLoading(false);
      }
    };
    void run();
    return () => { alive = false; };
  }, [selectedWorkshopIds, workshops, canForWorkshop]);

  const filtered = useMemo(() => {
    return guests.filter((g) => {
      if (checkin === "checked_in" && g.checkin_status !== "checked_in") return false;
      if (checkin === "not_checked_in" && g.checkin_status === "checked_in") return false;
      if (!matchesBusinessModelFilter(g.business_model, businessModel)) return false;
      if (source && g.source !== source) return false;
      return true;
    });
  }, [guests, checkin, businessModel, source]);

  const kpi = useMemo(() => {
    const registeredGuests = filtered.reduce((s, g) => s + (g.party_size || 1), 0);
    const registeredRecords = filtered.length;
    const checkedInRecords = filtered.filter((g) => g.checkin_status === "checked_in").length;
    const checkedInGuests = filtered
      .filter((g) => g.checkin_status === "checked_in")
      .reduce((s, g) => s + (g.actual_party_size ?? g.party_size ?? 1), 0);
    const pct = (n: number, base: number) => (base ? Math.round((n / base) * 100) : 0);
    return {
      registeredGuests, registeredRecords, checkedInGuests, checkedInRecords,
      pctCheckedIn: pct(checkedInGuests, registeredGuests),
    };
  }, [filtered]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(currentPage, pageCount);
  const pagedGuests = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page, pageSize],
  );
  const firstRow = filtered.length ? (page - 1) * pageSize + 1 : 0;
  const lastRow = Math.min(page * pageSize, filtered.length);

  useEffect(() => {
    setCurrentPage(1);
    setGotoPage("1");
  }, [selectedWorkshopIds, checkin, businessModel, source, pageSize]);

  useEffect(() => {
    if (currentPage > pageCount) setCurrentPage(pageCount);
  }, [currentPage, pageCount]);

  const workshopLabel = useMemo(() => {
    if (selectedWorkshopIds.length === 0) return "Tất cả workshop";
    if (selectedWorkshopIds.length === 1) return WS_NAME[selectedWorkshopIds[0]] || "1 workshop";
    if (selectedWorkshopIds.length === workshops.length && workshops.length > 0) return "Tất cả workshop";
    return `${selectedWorkshopIds.length} workshop`;
  }, [selectedWorkshopIds, workshops]);

  const toggleWorkshop = (id: string) => {
    setSelectedWorkshopIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const exportWorkshopIds = workshops.filter((workshop) => !selectedWorkshopIds.length || selectedWorkshopIds.includes(workshop.id)).map((workshop) => workshop.id);
  const canExport = exportWorkshopIds.length > 0 && exportWorkshopIds.every((id) => canForWorkshop(PERMISSIONS.reportsExport, id));

  const exportXlsx = async () => {
    if (!canExport) return;
    setExporting(true);
    try {
      await downloadGuestsXlsx({
        context: "reports",
        workshopIds: exportWorkshopIds,
        status: checkin,
        businessModel: businessModel || undefined,
        source: source || undefined,
        filename: "thong-ke_" + new Date().toISOString().slice(0, 10) + ".xlsx",
      });
    } catch (e: any) {
      // Lỗi từ backend (vd 500, mất mạng). Hiển thị tối giản để user biết.
      window.alert("Xuất Excel thất bại: " + (e?.message || "không rõ"));
    } finally {
      setExporting(false);
    }
  };

  if (!canInAnyWorkshop(PERMISSIONS.reportsView)) return <div className="p-8 text-center text-muted">Bạn không có quyền xem thống kê.</div>;

  return (
    <div className="p-4 sm:p-6 md:h-[calc(var(--admin-vh)_-_var(--admin-top))] md:overflow-hidden md:pb-px">
      <div className="w-full md:flex md:h-full md:min-h-0 md:flex-col">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4 md:shrink-0">
          <h1 className="text-[32px] font-extrabold leading-10 tracking-tight text-navy">Thống kê khách mời</h1>
          <button onClick={exportXlsx} disabled={!filtered.length || exporting || !canExport}
            className="bg-brand-teal text-white px-3 py-2 rounded-sm text-sm disabled:opacity-40">
            {exporting ? "Đang xuất..." : `Xuất Excel (${filtered.length})`}
          </button>
        </div>

        {loadError && <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-error">{loadError}</p>}

        <div className="space-y-4 md:flex md:min-h-0 md:flex-1 md:flex-col">
          {/* Filter bar */}
          <div className="bg-surface rounded-md border border-line p-3 flex flex-col sm:flex-row sm:flex-wrap lg:flex-nowrap sm:items-center gap-3 md:shrink-0">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:min-w-[280px] lg:w-[300px] lg:min-w-0 max-w-full lg:shrink-0">
              <label className="text-xs font-semibold text-muted whitespace-nowrap">Workshop</label>
              <div className="relative flex-1 min-w-0 sm:min-w-[220px] lg:min-w-0" ref={workshopMenuRef}>
                <button
                  type="button"
                  aria-label="Chọn workshop"
                  aria-expanded={workshopMenuOpen}
                  aria-haspopup="listbox"
                  onClick={() => setWorkshopMenuOpen((o) => !o)}
                  className="w-full min-w-0 sm:min-w-[220px] lg:min-w-0 border border-line rounded-sm px-2 py-1.5 text-sm bg-surface text-left flex items-center justify-between gap-2"
                >
                  <span className="truncate">{workshopLabel}</span>
                  <span className="text-muted text-xs shrink-0">{workshopMenuOpen ? "▲" : "▼"}</span>
                </button>
                {workshopMenuOpen && (
                  <div
                    role="listbox"
                    aria-multiselectable="true"
                    className="absolute z-20 mt-1 left-0 w-max min-w-full max-w-[min(560px,90vw)] max-h-72 overflow-auto rounded-sm border border-line bg-surface shadow-md"
                  >
                    <label className="flex items-start gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-surface-muted border-b border-line">
                      <input
                        type="checkbox"
                        className="mt-0.5 shrink-0"
                        checked={selectedWorkshopIds.length === 0}
                        onChange={() => setSelectedWorkshopIds([])}
                      />
                      <span>Tất cả workshop</span>
                    </label>
                    {workshops.map((w) => {
                      const checked = selectedWorkshopIds.includes(w.id);
                      return (
                        <label
                          key={w.id}
                          role="option"
                          aria-selected={checked}
                          className="flex items-start gap-2 px-3 py-2 text-sm cursor-pointer hover:bg-surface-muted"
                        >
                          <input
                            type="checkbox"
                            className="mt-0.5 shrink-0"
                            checked={checked}
                            onChange={() => toggleWorkshop(w.id)}
                          />
                          <span className="whitespace-normal break-words leading-snug">{w.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 min-w-[200px] lg:w-[220px] lg:min-w-0 lg:shrink-0">
              <label className="text-xs font-semibold text-muted whitespace-nowrap" htmlFor="filter-checkin">
                Trạng thái check-in
              </label>
              <select
                id="filter-checkin"
                aria-label="Trạng thái check-in"
                className="flex-1 border border-line rounded-sm px-2 py-1.5 text-sm bg-surface min-w-[120px] lg:min-w-0"
                value={checkin}
                onChange={(e) => setCheckin(e.target.value as CheckinFilter)}
              >
                <option value="all">Tất cả</option>
                <option value="checked_in">Đã check-in</option>
                <option value="not_checked_in">Chưa check-in</option>
              </select>
            </div>
            <div className="flex items-center gap-2 min-w-[260px] max-w-full lg:min-w-0 lg:flex-1">
              <label className="text-xs font-semibold text-muted whitespace-nowrap" htmlFor="filter-business-model">
                Mô hình kinh doanh
              </label>
              <select
                id="filter-business-model"
                aria-label="Mô hình kinh doanh"
                className="flex-1 border border-line rounded-sm px-2 py-1.5 text-sm bg-surface min-w-[180px] max-w-[min(420px,90vw)] lg:min-w-0 lg:max-w-none"
                value={businessModel}
                onChange={(e) => setBusinessModel(e.target.value as BusinessModelFilter)}
              >
                <option value="">Tất cả</option>
                {BUSINESS_MODEL_FILTER_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2 min-w-[220px] max-w-full lg:min-w-0 lg:flex-1">
              <label className="text-xs font-semibold text-muted whitespace-nowrap" htmlFor="filter-source">
                Nguồn
              </label>
              <select
                id="filter-source"
                aria-label="Nguồn khách"
                className="flex-1 border border-line rounded-sm px-2 py-1.5 text-sm bg-surface min-w-[160px] max-w-[min(420px,90vw)] lg:min-w-0 lg:max-w-none"
                value={source}
                onChange={(e) => setSource(e.target.value as SourceFilter)}
              >
                <option value="">Tất cả</option>
                {GUEST_SOURCE_OPTIONS.map((option) => (
                  <option key={option} value={option}>{option}</option>
                ))}
              </select>
            </div>
            <div className="sm:ml-auto shrink-0">
              <ColumnVisibilityMenu columns={selectableColumns} visible={visibleColumns} onChange={setVisibleColumns} />
            </div>
          </div>

          {/* KPI */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:shrink-0">
            <KpiCard label="Khách tham gia đã đăng ký" value={kpi.registeredGuests} sub="khách" />
            <KpiCard label="Số phiếu đăng ký" value={kpi.registeredRecords} sub="phiếu" />
            <KpiCard label="Khách đã check-in" value={kpi.checkedInGuests} sub={kpi.pctCheckedIn + "%"} />
            <KpiCard label="Số phiếu đã check-in" value={kpi.checkedInRecords} sub="phiếu" />
          </div>

          {/* Table */}
          <div className="bg-surface rounded-md border border-line overflow-hidden md:flex md:min-h-0 md:flex-1 md:flex-col">
            {loading ? (
              <div className="py-20 text-center text-muted md:flex md:flex-1 md:items-center md:justify-center">Đang tải...</div>
            ) : filtered.length === 0 ? (
              <div className="py-20 text-center text-muted md:flex md:flex-1 md:items-center md:justify-center">Không có khách khớp bộ lọc</div>
            ) : (
              <div className="admin-table-scroll md:min-h-0 md:max-h-none md:flex-1">
                <table className="w-full text-sm min-w-[1180px]">
                  <thead className="bg-surface-muted text-muted text-xs">
                    <tr>
                      {visibleColumns.name && <th className="text-left px-3 py-2">Tên</th>}
                      {visibleColumns.phone && <th className="text-left px-3 py-2">Số điện thoại</th>}
                       {visibleColumns.businessModel && <th className="text-left px-3 py-2">Mô hình kinh doanh</th>}
                       {visibleColumns.source && <th className="text-left px-3 py-2 min-w-[180px]">Nguồn</th>}
                      {visibleColumns.note && <th className="text-left px-3 py-2 min-w-[320px]">Ghi chú</th>}
                      {visibleColumns.registered && <th className="text-center px-3 py-2">Số khách đăng ký</th>}
                      {visibleColumns.checkedIn && <th className="text-center px-3 py-2">Số khách check-in</th>}
                      {visibleColumns.status && <th className="text-center px-3 py-2">Trạng thái</th>}
                      {visibleColumns.checkedInAt && <th className="text-left px-3 py-2">Check-in lúc</th>}
                      {visibleColumns.workshop && selectedWorkshopIds.length !== 1 && <th className="text-left px-3 py-2">Workshop</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {pagedGuests.map((g) => (
                      <tr key={g.id}>
                        {visibleColumns.name && <td className="px-3 py-2 font-medium text-ink">{g.full_name}</td>}
                        {visibleColumns.phone && <td className="px-3 py-2 font-mono text-xs text-muted whitespace-nowrap">{g.phone || "—"}</td>}
                        {visibleColumns.businessModel && <td className="px-3 py-2 text-muted">{g.business_model || "—"}</td>}
                        {visibleColumns.source && <td className="px-3 py-2 text-muted">{g.source === "Khác" && g.source_detail ? `Khác: ${g.source_detail}` : g.source || "—"}</td>}
                        {visibleColumns.note && <td className="px-3 py-2 text-muted min-w-[320px] max-w-[480px] break-words whitespace-pre-wrap">{g.notes_summary || "—"}</td>}
                        {visibleColumns.registered && <td className="px-3 py-2 text-center">{g.party_size || 1}</td>}
                        {visibleColumns.checkedIn && <td className="px-3 py-2 text-center">
                          {g.checkin_status === "checked_in" ? (
                            (() => {
                              const registered = g.party_size || 1;
                              const actual = g.actual_party_size ?? registered;
                              const same = actual === registered;
                              return (
                                <span className={(same ? "text-cyan-600" : "text-red-600") + " font-semibold"}>
                                  {actual}
                                </span>
                              );
                            })()
                          ) : (
                            "—"
                          )}
                        </td>}
                        {visibleColumns.status && <td className="px-3 py-2 text-center">
                          <span className={"text-xs px-2 py-0.5 rounded " + (g.checkin_status === "checked_in" ? "bg-green-50 text-green-700" : "bg-surface-muted text-muted")}>
                            {g.checkin_status === "checked_in" ? "Đã check-in" : "Chưa"}
                          </span>
                        </td>}
                        {visibleColumns.checkedInAt && <td className="px-3 py-2 text-muted text-xs">
                          {g.checked_in_at ? new Date(g.checked_in_at).toLocaleString("vi-VN") : "—"}
                        </td>}
                        {visibleColumns.workshop && selectedWorkshopIds.length !== 1 && <td className="px-3 py-2 text-muted text-xs">{WS_NAME[g.workshop_id] || "—"}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!loading && filtered.length > 0 && (
              <div className="admin-table-pagination border-t border-line px-3 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div className="text-muted">Hiển thị {firstRow}–{lastRow} trong tổng số {filtered.length} khách</div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 text-muted">
                    Dòng/trang
                    <select
                      aria-label="Số dòng hiển thị mỗi trang"
                      className="border border-line rounded-sm bg-surface px-2 py-1 text-ink"
                      value={pageSize}
                      onChange={(e) => setPageSize(Number(e.target.value))}
                    >
                      {[10, 25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="border border-line rounded-sm px-2 py-1 disabled:opacity-40"
                    disabled={page <= 1}
                    onClick={() => setCurrentPage(page - 1)}
                  >Trước</button>
                  <span>Trang {page}/{pageCount}</span>
                  <button
                    type="button"
                    className="border border-line rounded-sm px-2 py-1 disabled:opacity-40"
                    disabled={page >= pageCount}
                    onClick={() => setCurrentPage(page + 1)}
                  >Sau</button>
                  <label className="flex items-center gap-1.5 text-muted">
                    Đến trang
                    <input
                      aria-label="Nhảy tới trang"
                      type="number"
                      min={1}
                      max={pageCount}
                      className="w-16 border border-line rounded-sm bg-surface px-2 py-1 text-ink"
                      value={gotoPage}
                      onChange={(e) => setGotoPage(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          const nextPage = Number(gotoPage);
                          if (Number.isInteger(nextPage)) setCurrentPage(Math.min(Math.max(nextPage, 1), pageCount));
                        }
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="border border-line rounded-sm px-2 py-1"
                    onClick={() => {
                      const nextPage = Number(gotoPage);
                      if (Number.isInteger(nextPage)) setCurrentPage(Math.min(Math.max(nextPage, 1), pageCount));
                    }}
                  >Đi tới</button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function KpiCard({ label, value, sub }: { label: string; value: number; sub?: string }) {
  return (
    <div className="bg-surface rounded-md border border-line p-4">
      <div className="text-muted text-xs">{label}</div>
      <div className="flex items-baseline gap-2 mt-1">
        <div className="text-2xl font-bold text-brand-teal">{value}</div>
        {sub && <div className="text-sm text-brand-link">{sub}</div>}
      </div>
    </div>
  );
}
