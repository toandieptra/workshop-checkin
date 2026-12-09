"use client";
import { Fragment, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import QrDisplay from "@/components/QrDisplay";
import { api, downloadGuestsXlsx } from "@/lib/api";
import { BUSINESS_MODEL_OPTIONS } from "@/lib/business-models";
import { GUEST_SOURCE_OPTIONS } from "@/lib/guest-sources";
import { useAdminGuests, type Guest, type ZbsDelivery, type DuplicatedGuestInfo } from "@/hooks/useAdminGuests";
import ColumnVisibilityMenu from "@/components/ColumnVisibilityMenu";
import GuestQr from "@/components/GuestQr";
import GuestDetailRow from "@/components/GuestDetailRow";
import { useAuth } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/lib/permissions";
import WorkshopPicker from "@/components/WorkshopPicker";
import GiftRedeemModal from "@/components/GiftRedeemModal";
import CheckinDialog from "@/components/CheckinDialog";
import ZaloBroadcastModal from "@/components/ZaloBroadcastModal";
import { formatEventDateTime, formatTimestamp } from "@/lib/date-format";

type ColumnKey = "name" | "phone" | "businessModel" | "source" | "note" | "creator" | "registered" | "checkedIn" | "gifts" | "qr" | "zbs" | "actions" | "registeredAt";
const TABLE_COLUMNS = [
  { key: "name", label: "Tên khách" }, { key: "phone", label: "SĐT" }, { key: "businessModel", label: "Mô hình kinh doanh" },
  { key: "source", label: "Nguồn" }, { key: "note", label: "Ghi chú" }, { key: "creator", label: "Người tạo" },
  { key: "registered", label: "Đăng ký" }, { key: "checkedIn", label: "Check in" }, { key: "gifts", label: "Quà tặng" },
  { key: "qr", label: "QR" },
  { key: "zbs", label: "ZBS" },
  { key: "actions", label: "Thao tác" }, { key: "registeredAt", label: "Ngày đăng ký" },
] as const;

function truncate(s: string | null | undefined, n = 40): string {
  if (!s) return "—";
  return s.length > n ? s.slice(0, n) + "…" : s;
}

function isVip(g: Guest): boolean {
  return (g.guest_type || "").trim().toLowerCase() === "vip";
}

function normalizePhone(p: string | null | undefined): string {
  return (p || "").replace(/\D/g, "");
}

function ZbsBadge({ label, delivery, onRetry }: { label: string; delivery?: ZbsDelivery; onRetry?: (delivery: ZbsDelivery) => void }) {
  if (!delivery) return <span className="text-xs text-muted">{label}: chưa tạo</span>;
  const failed = delivery.status === "failed";
  const text = delivery.status === "delivered" ? "đã nhận" : delivery.status === "sent" ? "đã gửi" : delivery.status === "sending" ? "đang gửi" : delivery.status === "pending" ? "chờ gửi" : delivery.status === "expired" ? "quá hạn" : delivery.status === "cancelled" ? "đã hủy" : "lỗi";
  return <span className={`text-xs ${failed ? "text-red-600" : delivery.status === "delivered" ? "text-green-700" : "text-muted"}`} title={delivery.last_error || ""}>{label}: {text}{failed && onRetry && <button className="ml-1 underline" onClick={() => onRetry(delivery)}>gửi lại</button>}</span>;
}

function WelcomeLinkCard({ slug }: { slug: string }) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const url = `${origin}/welcome?w=${slug}`;
  const [copied, setCopied] = useState(false);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard không khả dụng */
    }
  };

  return (
    <div className="bg-surface rounded-md border border-line p-5 flex flex-col items-center">
      <div className="font-semibold text-brand-teal mb-1 flex items-center gap-1.5">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0"><path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5" /><path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" /></svg> Link màn hình chào
      </div>
      <div className="text-xs text-muted mb-3 text-center">
        Trang TV đón khách của riêng workshop này
      </div>
      <div className="w-full max-w-[280px] flex flex-col items-center gap-2">
        <div className="flex items-center gap-1.5 text-xs text-muted w-full">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0"><path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5" /><path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" /></svg>
          <span className="truncate font-mono" title={url}>{url}</span>
        </div>
        <button
          onClick={copyLink}
          className="border border-line text-brand-teal px-3 py-1.5 rounded-sm text-sm hover:bg-brand/5 w-full"
        >
          {copied ? "Đã sao chép ✓" : "Sao chép link"}
        </button>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="border border-brand text-brand-link px-3 py-1.5 rounded-sm text-sm hover:bg-brand/5 w-full text-center"
        >
          Mở màn hình chào
        </a>
      </div>
    </div>
  );
}

/**
 * Desktop view cho trang Admin Khách mời — UI gốc, không đổi hành vi.
 * State/actions lấy từ useAdminGuests (share với MobileAdmin).
 * Edit modal là desktop-only và giữ state cục bộ tại đây.
 */
export default function DesktopAdmin() {
  const { canForWorkshop, user } = useAuth();
  const {
    workshops,
    wid,
    setWid,
    visibleGuests,
    newGuest,
    setNewGuest,
    createGuest,
    delGuest,
    doCheckin,
    confirmRegistration,
    doUncheckin,
    toggleVip,
    copyPhone,
    importFile,
    reload,
    refreshGuest,
    guestsLoading,
    totalRegistered,
    totalCheckedIn,
    totalRecords,
    checkedInRecords,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    showDuplicateOnly,
    setShowDuplicateOnly,
    currentWorkshop,
    workshopGuestIds,
    msg,
    setMsg,
    retryZbs,
    sendZbsManually,
    guestDetails,
    loadGuestDetail,
    busyGuestIds,
    importing,
    duplicatePhones,
    duplicateGuest,
    clearDuplicateGuest,
  } = useAdminGuests();
  const can = (permission: string) => canForWorkshop(permission, wid);
  const accessKey = JSON.stringify(user?.workshop_access);
  const defaultVisibleColumns: ColumnKey[] = [
    "name", "phone", "businessModel", "source", "note", "creator",
    "registered", "checkedIn", "gifts", "actions", "registeredAt",
  ];
  const [visibleColumns, setVisibleColumns] = useState<Record<ColumnKey, boolean>>(() =>
    Object.fromEntries(TABLE_COLUMNS.map(({ key }) => [key, defaultVisibleColumns.includes(key)])) as Record<ColumnKey, boolean>);
  const canBroadcast = can(PERMISSIONS.zaloMessagesBulkSend) || can(PERMISSIONS.zaloMessagesSend);
  const visibleColumnCount = TABLE_COLUMNS.filter(({ key }) => visibleColumns[key]).length + (canBroadcast ? 1 : 0);
  const searchRef = useRef<HTMLInputElement>(null);
  const [isMac, setIsMac] = useState(true);
  // ⌘K / Ctrl+K đưa con trỏ tới ô tìm khách từ bất kỳ đâu trên trang.
  useEffect(() => {
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent));
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  const [expandedGuestId, setExpandedGuestId] = useState<string | null>(null);
  const [showAdminTools, setShowAdminTools] = useState(false);
  const [showAddGuest, setShowAddGuest] = useState(false);
  const [pageSize, setPageSize] = useState(50);
  const [currentPage, setCurrentPage] = useState(1);

  // Chọn khách để Broadcast Zalo (giữ khi đổi trang / lọc; xoá khi đổi workshop)
  type PickedGuest = { id: string; full_name: string; phone: string | null };
  const [selectedIds, setSelectedIds] = useState<Map<string, PickedGuest>>(new Map());
  const [showBroadcast, setShowBroadcast] = useState(false);
  useEffect(() => { setSelectedIds(new Map()); }, [currentWorkshop?.id]);
  // Khách bị xoá / gộp sau khi đã tích (danh sách tải lại) → gỡ khỏi danh sách chọn
  useEffect(() => {
    if (guestsLoading || workshopGuestIds.size === 0) return;
    setSelectedIds((prev) => {
      if ([...prev.keys()].every((id) => workshopGuestIds.has(id))) return prev;
      return new Map([...prev].filter(([id]) => workshopGuestIds.has(id)));
    });
  }, [workshopGuestIds, guestsLoading]);
  const pick = (g: Guest): PickedGuest => ({ id: g.id, full_name: g.full_name, phone: g.phone ?? null });
  const allVisibleSelected = visibleGuests.length > 0 && visibleGuests.every((g) => selectedIds.has(g.id));
  const toggleSelectAll = () => setSelectedIds((prev) => {
    const next = new Map(prev);
    if (allVisibleSelected) visibleGuests.forEach((g) => next.delete(g.id));
    else visibleGuests.forEach((g) => next.set(g.id, pick(g)));
    return next;
  });
  const toggleSelect = (g: Guest) => setSelectedIds((prev) => {
    const next = new Map(prev);
    if (next.has(g.id)) next.delete(g.id); else next.set(g.id, pick(g));
    return next;
  });
  const pageCount = Math.max(1, Math.ceil(visibleGuests.length / pageSize));
  const page = Math.min(currentPage, pageCount);
  const pagedGuests = useMemo(
    () => visibleGuests.slice((page - 1) * pageSize, page * pageSize),
    [visibleGuests, page, pageSize],
  );
  const firstRow = visibleGuests.length ? (page - 1) * pageSize + 1 : 0;
  const lastRow = Math.min(page * pageSize, visibleGuests.length);

  const toggleGuestDetail = (guestId: string) => {
    setExpandedGuestId((current) => current === guestId ? null : guestId);
    if (expandedGuestId !== guestId) void loadGuestDetail(guestId);
  };

  const onGuestRowClick = (event: MouseEvent<HTMLTableRowElement>, guestId: string) => {
    const target = event.target as HTMLElement;
    if (target.closest("button, a, input, select, textarea, label, [data-row-action]")) return;
    toggleGuestDetail(guestId);
  };

  useEffect(() => {
    setCurrentPage(1);
    setExpandedGuestId(null);
  }, [wid, search, statusFilter, pageSize]);

  useEffect(() => {
    if (currentPage > pageCount) setCurrentPage(pageCount);
  }, [currentPage, pageCount]);

  useEffect(() => {
    setExpandedGuestId(null);
  }, [page]);

  useEffect(() => {
    if (expandedGuestId && !visibleGuests.some((guest) => guest.id === expandedGuestId)) {
      setExpandedGuestId(null);
    }
  }, [expandedGuestId, visibleGuests]);

  useEffect(() => {
    if (!duplicateGuest) return;
    const message = `Số điện thoại này đã đăng ký tham gia ${currentWorkshop?.name || "workshop này"}`;
    if (!can(PERMISSIONS.guestsEdit)) {
      window.alert(`${message}. Hãy tìm khách trong danh sách để check-in.`);
    } else if (window.confirm(`${message}, bạn có muốn sửa thông tin không?`)) {
      openEdit({
        id: duplicateGuest.id,
        full_name: duplicateGuest.full_name,
        phone: duplicateGuest.phone,
        business_model: duplicateGuest.business_model,
        party_size: duplicateGuest.party_size,
        guest_type: duplicateGuest.guest_type,
      } as Guest);
    }
    clearDuplicateGuest();
  }, [duplicateGuest, currentWorkshop, clearDuplicateGuest]);

  // ----- Edit modal (desktop-only) -----
  const [editId, setEditId] = useState<string | null>(null);
  const [ef, setEf] = useState<any>({});
  const [editBusy, setEditBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);

  useEffect(() => { setEditId(null); setEf({}); setShowAddGuest(false); setExpandedGuestId(null); }, [wid, accessKey]);

  const runExport = async () => {
    if (!wid || !can(PERMISSIONS.guestsExport)) return;
    setExportBusy(true);
    setMsg("Đang xuất Excel...");
    try {
      await downloadGuestsXlsx({
        workshopIds: [wid],
        status: statusFilter,
        filename:
          "guests_" +
          (wid ? wid.slice(0, 8) : "all") +
          "_" +
          new Date().toISOString().slice(0, 10) +
          ".xlsx",
      });
      setMsg("Đã xuất Excel");
    } catch (e: any) {
      setMsg("Xuất Excel thất bại: " + (e?.message || "không rõ"));
    } finally {
      setExportBusy(false);
    }
  };

  const openEdit = (g: Guest) => {
    if (!can(PERMISSIONS.guestsEdit) || (g.workshop_id && g.workshop_id !== wid)) return;
    setEditId(g.id);
    setEf({
      full_name: g.full_name || "",
      phone: g.phone || "",
      business_model: g.business_model || "",
      party_size: g.party_size || 1,
      is_vip: isVip(g),
    });
  };

  const saveEdit = async () => {
    if (!editId || editBusy || !can(PERMISSIONS.guestsEdit)) return;
    const full_name = (ef.full_name || "").trim();
    const phone = (ef.phone || "").trim();
    const business_model = (ef.business_model || "").trim();
    const party_size = Math.max(1, parseInt(String(ef.party_size), 10) || 1);
    if (!full_name || !phone || !business_model) {
      setMsg("Vui lòng nhập Họ tên, SĐT, Số khách và chọn Mô hình kinh doanh.");
      return;
    }
    setEditBusy(true);
    try {
      await api("/guests/" + editId, {
        method: "PATCH",
        body: JSON.stringify({
          full_name,
          phone,
          business_model,
          party_size,
          guest_type: ef.is_vip ? "vip" : null,
        }),
      });
      setMsg("Đã lưu thông tin khách");
      setEditId(null);
      await refreshGuest(editId);
      await loadGuestDetail(editId, true);
    } catch (e: any) {
      setMsg("Lỗi lưu: " + (e?.message || "không rõ"));
    } finally {
      setEditBusy(false);
    }
  };

  const [showGiftRedeem, setShowGiftRedeem] = useState(false);
  const [checkinGuest, setCheckinGuest] = useState<Guest | null>(null);

  // ----- Render -----
  return (
    <div className="min-h-[calc(100dvh-var(--admin-top))] p-6 md:pb-px">
      <div className="flex min-h-[calc(100dvh-6.5rem)] w-full flex-col md:h-[calc(var(--admin-vh)_-_var(--admin-top)_-_1.5rem_-_1px)] md:min-h-0 md:overflow-y-auto">
        <h1 className="mb-5 text-[32px] font-extrabold leading-10 tracking-tight text-navy">Khách mời</h1>
        {msg && (
          <div className="mb-3 p-2 bg-brand/10 text-brand-teal rounded-sm text-sm flex items-center justify-between">
            <span>{msg}</span>
            <button onClick={() => setMsg("")} className="text-muted text-lg leading-none">×</button>
          </div>
        )}

        {showGiftRedeem && currentWorkshop && can(PERMISSIONS.giftsRedeem) && (
          <GiftRedeemModal workshopId={currentWorkshop.id} workshopName={currentWorkshop.name} onClose={() => setShowGiftRedeem(false)} onRedeemed={(guestId) => void refreshGuest(guestId)} />
        )}

      {showBroadcast && currentWorkshop && (
        <ZaloBroadcastModal
          workshopId={currentWorkshop.id}
          guests={Array.from(selectedIds.values())}
          onClose={() => setShowBroadcast(false)}
        />
      )}
        {checkinGuest && can(PERMISSIONS.guestsCheckin) && (
          <CheckinDialog guest={checkinGuest} onClose={() => setCheckinGuest(null)}
            onConfirm={async (actual) => { await doCheckin(checkinGuest, actual); setCheckinGuest(null); }} />
        )}

        {/* Workshop info */}
        <section className="contents">
          <div className="order-1 bg-surface rounded-md border border-line p-4 mb-4 flex items-center gap-3 flex-wrap justify-between">
            <div className="w-full max-w-xl"><WorkshopPicker workshops={workshops} value={wid} onChange={setWid} /></div>
            <div className="flex items-center gap-2 flex-wrap">
              {(can(PERMISSIONS.guestsCreate) || can(PERMISSIONS.guestsCreateOnly)) && <button type="button" onClick={() => setShowAddGuest((value) => !value)} className="min-h-10 rounded-md border border-brand bg-brand px-4 text-sm font-bold text-ink hover:bg-brand-accent">{showAddGuest ? "Đóng form thêm khách" : "Thêm khách"}</button>}
              {currentWorkshop && can(PERMISSIONS.giftsRedeem) && <button type="button" onClick={() => setShowGiftRedeem(true)} className="min-h-10 rounded-md border border-brand px-4 text-sm font-semibold text-brand-teal">Trao quà</button>}
              <button type="button" aria-expanded={showAdminTools} onClick={() => setShowAdminTools((value) => !value)} className="min-h-10 rounded-md border border-line px-4 text-sm font-semibold text-brand-teal">{showAdminTools ? "Ẩn công cụ quản trị" : "Công cụ quản trị"}</button>
            </div>
            {showAdminTools && <div className="flex w-full items-center gap-2 flex-wrap border-t border-line pt-3">
              {can(PERMISSIONS.guestsExport) && <button
                onClick={runExport}
                disabled={exportBusy}
                className="border border-line px-3 py-2 rounded-sm text-sm disabled:opacity-50"
              >
                {exportBusy ? "Đang xuất..." : "Xuất Excel"}
              </button>}
              {can(PERMISSIONS.guestsImport) && <label className={`border border-line px-3 py-2 rounded-sm text-sm ${importing ? "opacity-50" : "cursor-pointer"}`}>
                {importing ? "Đang nhập..." : "Nhập CSV/XLSX"}
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  className="hidden"
                  disabled={importing}
                  onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])}
                />
              </label>}
            </div>}
          </div>

          {showAdminTools && currentWorkshop && (
            <div className="order-2 grid lg:grid-cols-10 gap-4 mb-4 items-stretch">
              <div className="lg:col-span-7 h-full bg-surface rounded-md border border-line p-5 flex flex-col">
                <h2 className="font-semibold text-brand-teal mb-4 flex items-center gap-1.5">
                  Thông tin Workshop
                </h2>

                <div className="grid sm:grid-cols-2 gap-6">
                  <div>
                    <div className="text-xs text-muted flex items-center gap-1.5 mb-1">
                      Địa điểm
                    </div>
                    <div className="font-semibold text-ink whitespace-pre-line">{currentWorkshop.location || "—"}</div>
                    {currentWorkshop.location && (
                      <a
                        href={"https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(currentWorkshop.location)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 mt-3 border border-line px-3 py-1.5 rounded-sm text-sm text-brand-teal hover:bg-brand/5"
                      >
                        Xem trên bản đồ
                      </a>
                    )}
                  </div>
                  <div>
                    <div className="text-xs text-muted flex items-center gap-1.5 mb-1">
                      Thời gian
                    </div>
                    <div className="font-semibold text-ink">
                      {formatEventDateTime(currentWorkshop.event_date, currentWorkshop.event_time, true)}
                    </div>
                  </div>
                </div>

                <hr className="my-5 border-line" />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1 auto-rows-fr">
                  <div className="bg-white border border-line rounded-md p-4">
                    <div className="text-sm text-muted mt-1">Khách tham gia đã đăng ký</div>
                    <div className="text-2xl font-extrabold tabular-nums text-navy mt-2">
                      {totalRegistered} <span className="text-sm font-normal text-muted">khách</span>
                    </div>
                  </div>
                  <div className="bg-white border border-line rounded-md p-4">
                    <div className="text-sm text-muted mt-1">Số phiếu đăng ký</div>
                    <div className="text-2xl font-extrabold tabular-nums text-ink mt-2">
                      {totalRecords} <span className="text-sm font-normal text-muted">phiếu</span>
                    </div>
                  </div>
                  <div className="bg-white border border-line rounded-md p-4">
                    <div className="text-sm text-muted mt-1">Khách đã check-in</div>
                    <div className="text-2xl font-extrabold tabular-nums text-success mt-2">
                      {totalCheckedIn} <span className="text-sm font-normal text-muted">khách</span>
                    </div>
                  </div>
                  <div className="bg-white border border-line rounded-md p-4">
                    <div className="text-sm text-muted mt-1">Số phiếu đã check-in</div>
                    <div className="text-2xl font-extrabold tabular-nums text-success mt-2">
                      {checkedInRecords} <span className="text-sm font-normal text-muted">phiếu</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-3 flex flex-col gap-4 h-full">
                <div className="bg-surface rounded-md border border-line p-5 flex flex-col items-center flex-1 justify-center">
                  <div className="font-bold text-navy mb-1 flex items-center gap-1.5">
                    Mã QR tự check-in
                  </div>
                  <div className="text-xs text-muted mb-3 text-center">Khách quét QR để tự check-in</div>
                  <QrDisplay workshopSlug={currentWorkshop.slug} size={160} showActions />
                </div>
                <WelcomeLinkCard slug={currentWorkshop.slug} />
              </div>
            </div>
          )}
        </section>

        {/* Add guest — cùng field với form đăng ký + VIP */}
        {showAddGuest && (can(PERMISSIONS.guestsCreate) || can(PERMISSIONS.guestsCreateOnly)) && <section className="order-3 bg-surface rounded-md border border-line p-4 mb-4">
          <h2 className="font-semibold text-brand-teal mb-2">Thêm khách</h2>
          <div className="flex flex-wrap items-end gap-3 text-sm">
            <label className="block min-w-[160px] flex-1">
              <span className="block text-muted text-xs mb-1">Họ và tên *</span>
              <input
                className="border border-line rounded-sm px-2 py-1.5 w-full"
                value={newGuest.full_name}
                onChange={(e) => setNewGuest({ ...newGuest, full_name: e.target.value })}
                placeholder="Nguyễn Văn A"
              />
            </label>
            <label className="block w-[140px] shrink-0">
              <span className="block text-muted text-xs mb-1">Số điện thoại *</span>
              <input
                inputMode="tel"
                className="border border-line rounded-sm px-2 py-1.5 w-full"
                value={newGuest.phone}
                onChange={(e) => setNewGuest({ ...newGuest, phone: e.target.value })}
                placeholder="0909 123 456"
              />
            </label>
            <label className="block w-[88px] shrink-0">
              <span className="block text-muted text-xs mb-1">Số khách *</span>
              <input
                type="number"
                min={1}
                className="border border-line rounded-sm px-2 py-1.5 w-full"
                value={newGuest.party_size}
                onChange={(e) =>
                  setNewGuest({ ...newGuest, party_size: Math.max(1, parseInt(e.target.value) || 1) })
                }
              />
            </label>
            <label className="block min-w-[200px] flex-[1.2]">
              <span className="block text-muted text-xs mb-1">Mô hình kinh doanh</span>
              <select
                className="border border-line rounded-sm px-2 py-1.5 w-full bg-surface"
                value={newGuest.business_model}
                onChange={(e) => setNewGuest({ ...newGuest, business_model: e.target.value })}
              >
                <option value="">— Chọn mô hình phù hợp —</option>
                {BUSINESS_MODEL_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>
            <label className="block min-w-[220px] flex-[1.2]">
              <span className="block text-muted text-xs mb-1">Nguồn</span>
              <select
                className="border border-line rounded-sm px-2 py-1.5 w-full bg-surface"
                value={newGuest.source}
                onChange={(e) => setNewGuest({ ...newGuest, source: e.target.value, source_detail: "" })}
              >
                <option value="">— Chọn nguồn —</option>
                {GUEST_SOURCE_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
              </select>
            </label>
            {newGuest.source === "Khác" && (
              <label className="block min-w-[200px] flex-1">
                <span className="block text-muted text-xs mb-1">Ghi rõ nguồn *</span>
                <input
                  className="border border-line rounded-sm px-2 py-1.5 w-full"
                  value={newGuest.source_detail}
                  onChange={(e) => setNewGuest({ ...newGuest, source_detail: e.target.value })}
                  placeholder="Nhập nguồn cụ thể"
                />
              </label>
            )}
            <label className="flex items-center gap-2 text-sm cursor-pointer shrink-0 pb-2">
              <input
                type="checkbox"
                checked={newGuest.is_vip}
                onChange={(e) => setNewGuest({ ...newGuest, is_vip: e.target.checked })}
              />
              <span>Khách VIP</span>
            </label>
          </div>
          <button
            onClick={createGuest}
            disabled={
              !newGuest.full_name.trim() ||
              !newGuest.phone.trim() ||
              (newGuest.source === "Khác" && !newGuest.source_detail.trim()) ||
              !wid
            }
            className="mt-3 bg-brand text-brand-teal px-3 py-1.5 rounded-sm text-sm font-semibold disabled:opacity-40"
          >
            Thêm
          </button>
        </section>}

        {/* Guest list */}
        <section className="order-4 overflow-hidden bg-surface rounded-md border border-line mb-4 md:mb-0 flex min-h-[24rem] flex-col flex-1">
          <div className="bg-surface border-b border-line px-4 py-3 flex shrink-0 items-center justify-between gap-3 flex-wrap">
            <h2 className="font-bold text-navy">
              {guestsLoading ? <span className="text-muted">Đang tải danh sách khách…</span> : <>Phiếu đã check-in: {checkedInRecords}/{totalRecords} · Khách đã check-in: {totalCheckedIn}/{totalRegistered}</>}
            </h2>
            <div className="flex items-center gap-2 flex-wrap">
              <select
                className="border border-line rounded-sm px-3 py-2 text-sm"
                aria-label="Lọc theo trạng thái check-in"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              >
                <option value="all">Tất cả</option>
                <option value="checked_in">Đã check-in</option>
                <option value="not_checked_in">Chưa check-in</option>
              </select>
              {canBroadcast && selectedIds.size > 0 && (
                <div className="flex items-center gap-2 rounded-md border border-brand bg-cyan-50 px-2 py-1 text-sm">
                  <span className="font-semibold text-brand-teal">Đã chọn {selectedIds.size}</span>
                  <button type="button" onClick={() => setShowBroadcast(true)} className="min-h-8 rounded-md bg-brand px-3 text-xs font-bold text-brand-teal">Broadcast Zalo</button>
                  <button type="button" onClick={() => setSelectedIds(new Map())} className="min-h-8 rounded-md px-2 text-xs text-muted hover:text-ink">Bỏ chọn</button>
                </div>
              )}
              <div className="relative">
                <input
                  ref={searchRef}
                  className="border border-line rounded-sm py-2 pl-3 pr-14 text-sm min-w-[240px]"
                  placeholder="Tìm tên, SĐT, công ty..."
                  aria-label="Tìm khách"
                  aria-keyshortcuts="Meta+K Control+K"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Escape") { if (search) setSearch(""); else e.currentTarget.blur(); } }}
                />
                <kbd aria-hidden className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded border border-line bg-surface-muted px-1.5 py-0.5 font-sans text-xs font-medium text-muted">{isMac ? "⌘K" : "Ctrl K"}</kbd>
              </div>
              <label className="flex items-center gap-1.5 text-sm cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showDuplicateOnly}
                  onChange={(e) => setShowDuplicateOnly(e.target.checked)}
                  className="h-[18px] w-[18px] rounded accent-brand-teal"
                />
                <span className={showDuplicateOnly ? "text-red-600 font-semibold" : "text-muted"}>Trùng SĐT</span>
              </label>
              <ColumnVisibilityMenu columns={TABLE_COLUMNS} visible={visibleColumns} onChange={setVisibleColumns} />
            </div>
          </div>

          <div className="admin-table-scroll min-h-0 max-h-none flex-1 overscroll-x-contain overscroll-y-auto">
            <table className="min-w-[1100px] w-full text-sm">
              <thead className="bg-surface-muted text-left text-muted">
                <tr>
                  {canBroadcast && <th className="w-10 px-3 py-2">
                    <input type="checkbox" aria-label="Chọn tất cả khách đang lọc" checked={allVisibleSelected} onChange={toggleSelectAll}
                      className="h-[18px] w-[18px] cursor-pointer rounded accent-brand-teal" title={`Chọn tất cả ${visibleGuests.length} khách đang lọc`} />
                  </th>}
                  {visibleColumns.name && <th className="px-3 py-2 font-medium min-w-[200px]">Tên khách</th>}
                  {visibleColumns.phone && <th className="px-3 py-2 font-medium">SĐT</th>}
                  {visibleColumns.businessModel && <th className="px-3 py-2 font-medium min-w-[160px]">Mô hình kinh doanh</th>}
                  {visibleColumns.source && <th className="px-3 py-2 font-medium min-w-[180px]">Nguồn</th>}
                  {visibleColumns.note && <th className="px-3 py-2 font-medium min-w-[200px]">Ghi chú</th>}
                  {visibleColumns.creator && <th className="px-3 py-2 font-medium min-w-[130px]">Người tạo</th>}
                  {visibleColumns.registered && <th className="text-center px-3 py-2 font-medium whitespace-nowrap" title="Số khách đăng ký">Đăng ký</th>}
                  {visibleColumns.checkedIn && <th className="text-center px-3 py-2 font-medium whitespace-nowrap w-28" title="Số khách đã check-in">Check in</th>}
                  {visibleColumns.gifts && <th className="text-center px-3 py-2 font-medium whitespace-nowrap" title="Số quà khảo sát đã trao / số khách đã check-in">Quà tặng</th>}
                   {visibleColumns.qr && <th className="text-center px-3 py-2 font-medium w-24">QR</th>}
                   {visibleColumns.zbs && <th className="text-center px-3 py-2 font-medium min-w-[130px]">ZBS</th>}
                  {visibleColumns.actions && <th className="text-right px-3 py-2 font-medium min-w-[160px]">Thao tác</th>}
                  {visibleColumns.registeredAt && <th className="px-3 py-2 font-medium">Ngày đăng ký</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                 {pagedGuests.map((g) => {
                   const vip = isVip(g);
                   const expanded = expandedGuestId === g.id;
                   return (
                     <Fragment key={g.id}>
                     <tr
                       tabIndex={0}
                       aria-expanded={expanded}
                       onClick={(event) => onGuestRowClick(event, g.id)}
                       onKeyDown={(event) => {
                         if ((event.key === "Enter" || event.key === " ") && event.target === event.currentTarget) {
                           event.preventDefault();
                           toggleGuestDetail(g.id);
                         }
                       }}
                       className={`${expanded ? "border-x-2 border-t-2 border-brand bg-cyan-50" : vip ? "bg-cyan-50" : duplicatePhones.has(normalizePhone(g.phone)) ? "bg-red-50" : ""} cursor-pointer hover:bg-brand/5 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-brand`}
                     >
                        {canBroadcast && <td className="px-3 py-2 align-top" data-row-action>
                          <input type="checkbox" aria-label={`Chọn ${g.full_name}`} checked={selectedIds.has(g.id)} onChange={() => toggleSelect(g)}
                            className="mt-0.5 h-[18px] w-[18px] cursor-pointer rounded accent-brand-teal" />
                        </td>}
                        {visibleColumns.name && <td className="px-3 py-2 align-top">
                         <div className="flex items-start justify-between gap-3">
                           <div className="font-semibold text-ink">{g.full_name}</div>
                           <svg className={`mt-0.5 shrink-0 text-muted transition-transform ${expanded ? "rotate-180" : ""}`} width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                         </div>
                         <div className="mt-1 flex gap-1 flex-wrap">
                           {vip && <span className="text-xs px-2 py-0.5 rounded bg-cyan-200 text-cyan-900 font-semibold">VIP</span>}
                           <span className={`text-xs px-2 py-0.5 rounded font-semibold ${g.registration_status === "confirmed" ? "bg-green-50 text-green-700" : "bg-amber-100 text-amber-800"}`}>{g.registration_status === "confirmed" ? "Đã xác nhận" : "Chờ xác nhận"}</span>
                          {g.role_title && <span className="text-xs px-2 py-0.5 rounded bg-surface-muted text-muted">{g.role_title}</span>}
                        </div>
                      </td>}
                      {visibleColumns.phone && <td className="px-3 py-2 align-top whitespace-nowrap">
                        {g.phone ? (
                           <button
                             onClick={(event) => { event.stopPropagation(); void copyPhone(g.phone!); }}
                            className="text-muted hover:text-brand-teal font-mono text-xs px-2 rounded min-h-[32px] flex items-center"
                            title="Copy DT"
                          >
                            {g.phone}
                          </button>
                        ) : <span className="text-muted">-</span>}
                      </td>}
                      {visibleColumns.businessModel && <td className="px-3 py-2 align-top text-muted" title={g.business_model || ""}>
                        {truncate(g.business_model, 60)}
                      </td>}
                      {visibleColumns.source && <td className="px-3 py-2 align-top text-muted" title={g.source_detail || g.source || ""}>
                        {truncate(g.source === "Khác" && g.source_detail ? `Khác: ${g.source_detail}` : g.source, 60)}
                      </td>}
                      {visibleColumns.note && <td className="px-3 py-2 align-top max-w-[260px]" title={g.notes_summary || g.note || ""}>
                        {(() => {
                          // notes_summary: mỗi dòng "Người viết · giờ: nội dung", ghi chú mới nhất ở đầu.
                          const lines = (g.notes_summary || "").split("\n").filter(Boolean);
                          if (!lines.length) return g.note ? <span className="line-clamp-3 whitespace-pre-wrap break-words text-muted">{g.note}</span> : <span className="text-muted">—</span>;
                          const separator = lines[0].indexOf(": ");
                          const meta = separator > 0 ? lines[0].slice(0, separator) : "";
                          const content = separator > 0 ? lines[0].slice(separator + 2) : lines[0];
                          return <div className="min-w-0">
                            <p className="line-clamp-3 whitespace-pre-wrap break-words text-ink">{content}</p>
                            <p className="mt-0.5 truncate text-xs text-muted">{meta}{lines.length > 1 ? ` · +${lines.length - 1} ghi chú` : ""}</p>
                          </div>;
                        })()}
                      </td>}
                      {visibleColumns.creator && <td className="px-3 py-2 align-top text-muted whitespace-nowrap">{g.creator_name || "—"}</td>}
                      {visibleColumns.registered && <td className="px-3 py-2 align-top text-center">{g.party_size || 1}</td>}
                      {visibleColumns.checkedIn && <td className="px-3 py-2 align-top text-center">
                        {(() => {
                          const registered = g.party_size || 1;
                          const actual = g.actual_party_size ?? registered;
                          const checkedIn = g.checkin_status === "checked_in";
                          // Số khách check-in khác số đăng ký được tô đỏ để dễ nhận ra.
                          const count = <span className={`font-semibold tabular-nums ${actual === registered ? "text-cyan-700" : "text-red-600"}`}>{actual}</span>;
                          if (!can(PERMISSIONS.guestsCheckin)) {
                            return checkedIn ? count : <span className="text-xs text-muted">Chưa check-in</span>;
                          }
                          return checkedIn ? (
                            <button
                              type="button"
                              onClick={(event) => { event.stopPropagation(); void doUncheckin(g); }}
                              title="Bấm để hoàn tác check-in"
                              aria-label={`Đã check-in ${actual} khách — bấm để hoàn tác`}
                              className="flex min-h-[32px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-sm bg-green-50 px-3 py-1.5 text-xs font-semibold text-green-700 hover:bg-green-100"
                            >
                              <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-3.5 w-3.5"><path d="m5 12 5 5L20 7" /></svg>
                              {count} khách
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={(event) => { event.stopPropagation(); setCheckinGuest(g); }}
                              className="flex min-h-[32px] w-full items-center justify-center whitespace-nowrap rounded-sm border border-green-600 px-3 py-1.5 text-xs font-semibold text-green-700 hover:bg-green-50"
                            >
                              Check-in
                            </button>
                          );
                        })()}
                      </td>}
                      {visibleColumns.gifts && <td className="px-3 py-2 align-top text-center">
                        {(() => {
                          const given = g.gifts_redeemed || 0;
                          const slots = g.checkin_status === "checked_in" ? (g.actual_party_size ?? g.party_size ?? 1) : 0;
                          if (!given && !slots) return <span className="text-muted">—</span>;
                          return (
                            <span title={`Đã trao ${given} quà · tối đa ${slots} (số khách đã check-in)`}
                              className={`inline-flex min-w-[44px] justify-center rounded-sm px-2 py-1 text-xs font-semibold tabular-nums ${given >= slots && slots > 0 ? "bg-green-50 text-green-700" : given ? "bg-amber-50 text-warning" : "text-muted"}`}>
                              {given}/{slots}
                            </span>
                          );
                        })()}
                      </td>}
                       {visibleColumns.qr && <td className="px-3 py-2 align-top">
                         <div onClick={(event) => event.stopPropagation()}>
                         {currentWorkshop && can(PERMISSIONS.guestsView) && (
                           <GuestQr
                             guestId={g.id}
                             guestName={g.full_name}
                             workshopId={currentWorkshop.id}
                             workshopName={currentWorkshop.name}
                             compact
                           />
                         )}
                         </div>
                       </td>}
                       {visibleColumns.zbs && <td className="px-3 py-2 align-top">
                         <div className="flex flex-col gap-1 items-start">
                           <ZbsBadge label="ĐK" delivery={g.zbs?.registration_confirmation} onRetry={can(PERMISSIONS.zbsManage) ? retryZbs : undefined} />
                           <ZbsBadge label="Check-in" delivery={g.zbs?.checkin_confirmation} onRetry={can(PERMISSIONS.zbsManage) ? retryZbs : undefined} />
                         </div>
                       </td>}
                      {visibleColumns.actions && <td className="px-3 py-2 align-top text-sm">
                        <div className="flex flex-wrap justify-end gap-1">
                           {can(PERMISSIONS.guestsEdit) && g.registration_status !== "confirmed" && <button
                             onClick={(event) => { event.stopPropagation(); void confirmRegistration(g); }}
                             className="rounded-sm border border-brand/30 px-2 py-1 text-xs font-semibold text-brand-teal"
                           >
                             Xác nhận
                           </button>}
                           {can(PERMISSIONS.guestsEdit) && <button
                             onClick={(event) => { event.stopPropagation(); openEdit(g); }}
                            className="rounded-sm border border-line px-2 py-1 text-xs text-brand-link hover:bg-surface-muted"
                          >
                            Sửa
                          </button>}
                            {can(PERMISSIONS.guestsEdit) && <button
                              onClick={(event) => { event.stopPropagation(); void toggleVip(g); }}
                             disabled={busyGuestIds.has(g.id)}
                             className="rounded-sm border border-line px-2 py-1 text-xs text-muted hover:bg-surface-muted disabled:opacity-40"
                          >
                            {vip ? "Bỏ VIP" : "VIP"}
                          </button>}
                            {can(PERMISSIONS.guestsDelete) && <button
                              onClick={(event) => { event.stopPropagation(); void delGuest(g.id).then((deleted) => { if (deleted) setExpandedGuestId(null); }); }}
                             disabled={busyGuestIds.has(g.id)}
                             className="rounded-sm border border-red-200 px-2 py-1 text-xs text-red-600 disabled:opacity-40"
                          >
                            Xóa
                          </button>}
                        </div>
                      </td>}
                      {visibleColumns.registeredAt && <td className="px-3 py-2 align-top text-muted text-xs whitespace-nowrap">
                         {formatTimestamp(g.registered_at || g.created_at)}
                      </td>}
                     </tr>
                     {expanded && currentWorkshop && <GuestDetailRow
                       detail={guestDetails[g.id]}
                       colSpan={visibleColumnCount}
                       workshopName={currentWorkshop.name}
                       workshopId={currentWorkshop.id}
                       onRetryLoad={() => void loadGuestDetail(g.id, true)}
                       onEdit={openEdit}
                        onCheckin={(guest) => setCheckinGuest(guest)}
                        onConfirmRegistration={(guest) => void confirmRegistration(guest)}
                       onUncheckin={(guest) => void doUncheckin(guest)}
                       onToggleVip={(guest) => void toggleVip(guest)}
                       onDelete={(guest) => void delGuest(guest.id).then((deleted) => { if (deleted) setExpandedGuestId(null); })}
                       onSendManualZbs={(guest, taskKey) => void sendZbsManually(guest, taskKey)}
                        canSendManualZbs={can(PERMISSIONS.zbsManage)}
                        canReadZalo={can(PERMISSIONS.zaloMessagesView)}
                        canSendZalo={can(PERMISSIONS.zaloMessagesSend)}
                        onNotesChanged={() => void refreshGuest(g.id)}
                     />}
                     </Fragment>
                   );
                })}
                {guestsLoading && !visibleGuests.length && Array.from({ length: 6 }, (_, row) => (
                  <tr key={`skeleton-${row}`} aria-hidden>
                    {Array.from({ length: visibleColumnCount }, (_, cell) => <td key={cell} className="px-3 py-3"><div className="h-4 animate-pulse rounded bg-surface-muted motion-reduce:animate-none" /></td>)}
                  </tr>
                ))}
                {!guestsLoading && !visibleGuests.length && (
                  <tr><td colSpan={visibleColumnCount} className="py-10 text-center text-muted">{search.trim() || statusFilter !== "all" ? "Không có khách khớp bộ lọc" : "Workshop chưa có khách"}</td></tr>
                )}
              </tbody>
            </table>
          </div>
          {visibleGuests.length > 0 && (
            <div className="admin-table-pagination flex flex-wrap items-center justify-between gap-3 border-t border-line px-3 py-3 text-sm">
              <div className="text-muted">Hiển thị {firstRow}–{lastRow} trong tổng số {visibleGuests.length} khách</div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-muted">
                  Dòng/trang
                  <select
                    aria-label="Số khách hiển thị mỗi trang"
                    value={pageSize}
                    onChange={(event) => setPageSize(Number(event.target.value))}
                    className="rounded-sm border border-line bg-surface px-2 py-1 text-ink"
                  >
                    {[25, 50, 100, 150, 200].map((size) => <option key={size} value={size}>{size}</option>)}
                  </select>
                </label>
                <button type="button" disabled={page <= 1} onClick={() => setCurrentPage(page - 1)} className="rounded-sm border border-line px-2 py-1 disabled:opacity-40">Trước</button>
                <span>Trang {page}/{pageCount}</span>
                <button type="button" disabled={page >= pageCount} onClick={() => setCurrentPage(page + 1)} className="rounded-sm border border-line px-2 py-1 disabled:opacity-40">Sau</button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Edit modal — cùng field với form đăng ký + VIP */}
      {editId && can(PERMISSIONS.guestsEdit) && (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center bg-black/40 p-4"
          onClick={() => !editBusy && setEditId(null)}
        >
          <div className="bg-surface rounded-md border border-line p-5 w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold text-brand-teal mb-3">Chỉnh sửa khách</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <label className="sm:col-span-2">
                <span className="block text-muted text-xs mb-1">Họ và tên *</span>
                <input
                  className="border border-line rounded-sm px-2 py-1.5 w-full"
                  value={ef.full_name || ""}
                  onChange={(e) => setEf({ ...ef, full_name: e.target.value })}
                />
              </label>
              <label>
                <span className="block text-muted text-xs mb-1">Số điện thoại *</span>
                <input
                  inputMode="tel"
                  className="border border-line rounded-sm px-2 py-1.5 w-full"
                  value={ef.phone || ""}
                  onChange={(e) => setEf({ ...ef, phone: e.target.value })}
                />
              </label>
              <label>
                <span className="block text-muted text-xs mb-1">Số khách *</span>
                <input
                  type="number"
                  min={1}
                  className="border border-line rounded-sm px-2 py-1.5 w-full"
                  value={ef.party_size ?? 1}
                  onChange={(e) => setEf({ ...ef, party_size: Math.max(1, parseInt(e.target.value) || 1) })}
                />
              </label>
              <label className="sm:col-span-2">
                <span className="block text-muted text-xs mb-1">Mô hình kinh doanh *</span>
                <select
                  className="border border-line rounded-sm px-2 py-1.5 w-full bg-surface"
                  value={ef.business_model || ""}
                  onChange={(e) => setEf({ ...ef, business_model: e.target.value })}
                >
                  <option value="" disabled>
                    — Chọn mô hình phù hợp —
                  </option>
                  {/* Giữ value cũ nếu không nằm trong list chuẩn. */}
                  {ef.business_model &&
                    !(BUSINESS_MODEL_OPTIONS as readonly string[]).includes(ef.business_model) && (
                      <option value={ef.business_model}>{ef.business_model}</option>
                    )}
                  {BUSINESS_MODEL_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sm:col-span-2 flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={!!ef.is_vip}
                  onChange={(e) => setEf({ ...ef, is_vip: e.target.checked })}
                />
                <span>Khách VIP</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={() => setEditId(null)}
                disabled={editBusy}
                className="border border-line px-3 py-1.5 rounded-sm text-sm disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                onClick={saveEdit}
                disabled={
                  editBusy ||
                  !(ef.full_name || "").trim() ||
                  !(ef.phone || "").trim() ||
                  !(ef.business_model || "").trim()
                }
                className="bg-brand text-brand-teal px-3 py-1.5 rounded-sm text-sm font-semibold disabled:opacity-50"
              >
                {editBusy ? "Đang lưu..." : "Lưu"}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
