"use client";
import { memo, useEffect, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/lib/permissions";
import QrDisplay from "@/components/QrDisplay";
import QRCode from "react-qr-code";
import { useAdminGuests, type Guest, type NewGuestInput, type ZbsDelivery, type DuplicatedGuestInfo } from "@/hooks/useAdminGuests";
import { api } from "@/lib/api";
import { BUSINESS_MODEL_OPTIONS } from "@/lib/business-models";
import { GUEST_SOURCE_OPTIONS } from "@/lib/guest-sources";
import GuestQrScanner from "@/components/GuestQrScanner";
import GiftRedeemModal from "@/components/GiftRedeemModal";
import CheckinDialog from "@/components/CheckinDialog";
import { getClientOrigin, getPublicOrigin } from "@/lib/urls";
import WorkshopPicker from "@/components/WorkshopPicker";
import { formatEventDateTime, shortLocation } from "@/lib/date-format";
import { useDialogFocus } from "@/hooks/useDialogFocus";

// =============================================================================
// Inline SVG icon set — stroke 1.8-2, kế thừa color qua currentColor.
// Nhỏ gọn, dùng chung cho toàn mobile view, không phụ thuộc thư viện ngoài.
// =============================================================================

type IconProps = React.SVGProps<SVGSVGElement>;

function IconSearch(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" {...props}>
      <circle cx="11" cy="11" r="8" />
      <path d="M21 21l-4.3-4.3" />
    </svg>
  );
}

function IconCheck(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
      strokeLinecap="round" strokeLinejoin="round" {...props}>
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function IconClose(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" {...props}>
      <path d="M18 6L6 18M6 6l12 12" />
    </svg>
  );
}

function IconStar({ filled, ...props }: IconProps & { filled?: boolean }) {
  return filled ? (
    <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
      <path d="M12 2l2.5 6.5L21 9l-5 4.5L17.5 21 12 17l-5.5 4L8 13.5 3 9l6.5-.5L12 2z" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" {...props}>
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

function IconPhone(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07 19.5 19.5 0 01-6-6 19.79 19.79 0 01-3.07-8.67A2 2 0 014.11 2h3a2 2 0 012 1.72c.13.96.37 1.9.72 2.8a2 2 0 01-.45 2.11L8.09 9.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.9.35 1.84.59 2.8.72A2 2 0 0122 16.92z" />
    </svg>
  );
}

function IconCopy(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" {...props}>
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
    </svg>
  );
}

function IconArrowUp(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
      strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  );
}

function IconQrCode(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" {...props}>
      <rect x="3" y="3" width="7" height="7" />
      <rect x="14" y="3" width="7" height="7" />
      <rect x="3" y="14" width="7" height="7" />
      <path d="M14 14h3v3h-3zM20 14v3M14 20h3M20 20v.01" />
    </svg>
  );
}

function IconShare(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" />
    </svg>
  );
}

function IconUserPlus(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" />
      <path d="M19 8v6M16 11h6" />
    </svg>
  );
}

function IconPlus(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
      strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function IconMinus(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
      strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M5 12h14" />
    </svg>
  );
}

function IconTrash(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
    </svg>
  );
}

function IconUser(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  );
}

function IconLink(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" />
    </svg>
  );
}

// =============================================================================
// Helpers
// =============================================================================

function isVip(g: Guest): boolean {
  return (g.guest_type || "").trim().toLowerCase() === "vip";
}

function normalizePhone(p: string | null | undefined): string {
  return (p || "").replace(/\D/g, "");
}

function ZbsBadge({ label, delivery, onRetry }: { label: string; delivery?: ZbsDelivery; onRetry?: (delivery: ZbsDelivery) => void }) {
  if (!delivery) return null;
  const failed = delivery.status === "failed";
  const text = delivery.status === "delivered" ? "✓" : delivery.status === "sent" ? "đã gửi" : delivery.status === "pending" ? "chờ" : delivery.status === "sending" ? "đang" : delivery.status === "expired" ? "quá hạn" : delivery.status === "cancelled" ? "đã hủy" : "lỗi";
  return <span className={`text-xs ${failed ? "text-red-600" : "text-muted"}`} title={delivery.last_error || ""}>{label}:{text}{failed && onRetry && <button className="ml-1 underline" onClick={() => onRetry(delivery)}>lại</button>}</span>;
}

/** Format ISO date → "HH:MM". Trả "—" nếu không parse được. */
function formatHm(v?: string | null): string {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

/** Chênh giữa actual và registered party size. null nếu không có hoặc không lệch. */
function partyDelta(g: Guest): number | null {
  if (g.checkin_status !== "checked_in") return null;
  const registered = g.party_size || 1;
  const actual = g.actual_party_size ?? registered;
  const diff = actual - registered;
  return diff === 0 ? null : diff;
}

/** Tách URL thành host (cyan) + rest (secondary). */
function splitUrl(url: string): { host: string; rest: string } {
  if (!url) return { host: "", rest: "" };
  try {
    const u = new URL(url);
    return { host: u.host, rest: u.pathname + u.search };
  } catch {
    const idx = url.indexOf("/", url.indexOf("://") + 3);
    if (idx === -1) return { host: url, rest: "" };
    return { host: url.slice(0, idx), rest: url.slice(idx) };
  }
}

// =============================================================================
// Main
// =============================================================================

/**
 * Mobile-first view cho trang Admin — tối giản, tập trung check-in tại sự kiện.
 *
 * Visual + interaction patterns được port từ Open Design mockup
 * `admin-khach-moi-mobile` (dieptra-design-systems, 375px).
 *
 * Ẩn so với desktop: bảng danh sách rộng, form thêm khách, import/export,
 * edit modal chi tiết.
 */
export default function MobileAdmin() {
  const { user, canForWorkshop } = useAuth();
  const {
    workshops,
    wid,
    setWid,
    visibleGuests,
    guests,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    currentWorkshop,
    totalRegistered,
    totalCheckedIn,
    totalRecords,
    checkedInRecords,
    doCheckin,
    confirmRegistration,
    doUncheckin,
    toggleVip,
    copyPhone,
    msg,
    setMsg,
    newGuest,
    setNewGuest,
    createGuest,
    delGuest,
    busyGuestIds,
    retryZbs,
    reload,
    refreshGuest,
    guestsLoading,
    duplicatePhones,
    duplicateGuest,
    clearDuplicateGuest,
  } = useAdminGuests();

  const can = (permission: string) => canForWorkshop(permission, wid);
  const accessKey = JSON.stringify([user?.permissions, user?.workshop_access]);
  const [linkCopied, setLinkCopied] = useState(false);
  const [zaloCopied, setZaloCopied] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [showGiftRedeem, setShowGiftRedeem] = useState(false);
  const [giftCode, setGiftCode] = useState<string | null>(null);
  const [checkinGuest, setCheckinGuest] = useState<Guest | null>(null);
  const [showEventTools, setShowEventTools] = useState(false);
  const eventToolsRef = useRef<HTMLDivElement>(null);
  useDialogFocus(showEventTools, eventToolsRef);
  useEffect(() => {
    if (!showEventTools) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setShowEventTools(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [showEventTools]);
  const [origin, setOrigin] = useState(getPublicOrigin);
  const [editGuest, setEditGuest] = useState<DuplicatedGuestInfo | null>(null);

  // Hành động của thẻ khách luôn giữ cùng một object (đọc hàm mới nhất qua ref), để GuestCard
  // đã memo không render lại cả danh sách mỗi lần gõ tìm kiếm hay khi callback của hook đổi.
  const latestActions = useRef({ confirmRegistration, doUncheckin, toggleVip, copyPhone, delGuest, retryZbs });
  latestActions.current = { confirmRegistration, doUncheckin, toggleVip, copyPhone, delGuest, retryZbs };
  const [cardActions] = useState<GuestCardActions>(() => ({
    confirmRegistration: (g) => { void latestActions.current.confirmRegistration(g); },
    checkin: (g) => setCheckinGuest(g),
    uncheckin: (g) => { void latestActions.current.doUncheckin(g); },
    toggleVip: (g) => { void latestActions.current.toggleVip(g); },
    copyPhone: (phone) => { void latestActions.current.copyPhone(phone); },
    remove: (id) => { void latestActions.current.delGuest(id); },
    retryZbs: (delivery) => { void latestActions.current.retryZbs(delivery); },
  }));

  useEffect(() => {
    setShowAddForm(false); setShowScanner(false); setCheckinGuest(null); setEditGuest(null);
  }, [wid, accessKey]);

  useEffect(() => {
    if (!origin) setOrigin(getClientOrigin());
  }, [origin]);

  useEffect(() => {
    if (!duplicateGuest) return;
    const message = `Số điện thoại này đã đăng ký tham gia ${currentWorkshop?.name || "workshop này"}`;
    if (!can(PERMISSIONS.guestsEdit)) {
      window.alert(`${message}. Hãy tìm khách trong danh sách để check-in.`);
    } else if (window.confirm(`${message}, bạn có muốn sửa thông tin không?`)) {
      setEditGuest(duplicateGuest);
    }
    clearDuplicateGuest();
  }, [duplicateGuest, currentWorkshop, clearDuplicateGuest]);

  const welcomeUrl = currentWorkshop && origin
    ? `${origin}/welcome?w=${encodeURIComponent(currentWorkshop.slug)}`
    : "";

  const copyWelcomeLink = async () => {
    if (!welcomeUrl) return;
    try {
      await navigator.clipboard.writeText(welcomeUrl);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 1500);
    } catch {
      setMsg("Không thể copy link");
    }
  };

  const zaloGroupUrl = currentWorkshop?.zalo_group_url?.trim() || "";
  const copyZaloLink = async () => {
    if (!zaloGroupUrl) return;
    try {
      await navigator.clipboard.writeText(zaloGroupUrl);
      setZaloCopied(true);
      setTimeout(() => setZaloCopied(false), 1500);
    } catch {
      setMsg("Không thể copy link nhóm Zalo");
    }
  };

  const checkedInRecordCount = guests.filter((guest) => guest.checkin_status === "checked_in").length;
  const notCheckedInRecordCount = Math.max(0, totalRecords - checkedInRecordCount);
  const { host: welcomeHost, rest: welcomeRest } = splitUrl(welcomeUrl);
  const filterActive = statusFilter !== "all" || search.trim().length > 0;

  const openAddForm = (prefillPhone?: string) => {
    if (!(can(PERMISSIONS.guestsCreate) || can(PERMISSIONS.guestsCreateOnly))) return;
    setNewGuest({
      full_name: "",
      phone: (prefillPhone ?? search).trim(),
      business_model: "",
      party_size: 1,
      is_vip: false,
      source: "",
      source_detail: "",
    });
    setShowAddForm(true);
  };

  return (
    <div className="pb-20">
      {/* ======= 1. Sticky header — workshop picker + 4 KPI cards ======= */}
      <section className="sticky top-14 z-10 bg-surface border-b border-line">
        <div className="px-3 pt-3 pb-2.5 flex items-center gap-2">
          <div className="flex-1 min-w-0"><WorkshopPicker workshops={workshops} value={wid} onChange={setWid} compact /></div>
          {currentWorkshop && (
            <button
              type="button"
              onClick={() => setShowEventTools(true)}
              aria-haspopup="dialog"
              aria-label="Công cụ sự kiện: mã QR check-in, màn hình chào, nhóm Zalo"
              title="Công cụ sự kiện"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface text-navy active:bg-surface-muted"
            >
              <IconShare className="h-5 w-5" />
            </button>
          )}
        </div>
        {currentWorkshop && (currentWorkshop.event_date || currentWorkshop.event_time || currentWorkshop.location) && (
          <p className="px-3 -mt-1 pb-2 text-xs leading-5 text-text-secondary">
            {formatEventDateTime(currentWorkshop.event_date, currentWorkshop.event_time, true)}{currentWorkshop.location ? ` · ${shortLocation(currentWorkshop.location)}` : ""}
          </p>
        )}

        <div className="grid grid-cols-4 gap-1.5 px-3 pb-3">
          <KpiCard label="Khách đăng ký" value={totalRegistered} tone="default" loading={guestsLoading} />
          <KpiCard label="Phiếu đăng ký" value={totalRecords} tone="default" loading={guestsLoading} />
          <KpiCard label="Khách đã vào" value={totalCheckedIn} tone="success" loading={guestsLoading} />
          <KpiCard label="Phiếu đã xử lý" value={checkedInRecords} tone="success" loading={guestsLoading} />
        </div>
      </section>

      {/* ======= 2. Toast — có icon + animation slide-in ======= */}
      {msg && (
        <div
          role={/^Lỗi|^Không thể|^Vui lòng/.test(msg) ? "alert" : "status"}
          aria-live={/^Lỗi|^Không thể|^Vui lòng/.test(msg) ? "assertive" : "polite"}
          className={`mx-3 mt-2 flex items-center gap-2 p-2.5 rounded-md text-sm border animate-toast-in ${
            /^Lỗi|^Không thể|^Vui lòng/.test(msg)
              ? "bg-red-50 border-red-200 text-red-700"
              : "bg-success-soft border-success-border text-brand-teal"
          }`}
        >
          <span className={`w-5 h-5 rounded-full text-white inline-flex items-center justify-center shrink-0 ${/^Lỗi|^Không thể|^Vui lòng/.test(msg) ? "bg-error" : "bg-success"}`}>
            {/^Lỗi|^Không thể|^Vui lòng/.test(msg) ? <IconClose className="w-3 h-3" /> : <IconCheck className="w-3 h-3" />}
          </span>
          <span className="leading-snug flex-1 min-w-0">{msg}</span>
          <button
            onClick={() => setMsg("")}
            aria-label="Đóng thông báo"
            className="p-1 -mr-1 rounded text-text-secondary hover:bg-brand/5 hover:text-brand-teal"
          >
            <IconClose className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ======= 3. Search + status dropdown + Thêm khách ======= */}
      <section className="px-3 mt-3">
        <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <IconSearch className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted pointer-events-none" />
          <input
            type="search"
            className="h-12 w-full pl-9 pr-9 border border-line rounded-md text-base bg-surface [&::-webkit-search-cancel-button]:appearance-none text-brand-teal placeholder:text-muted focus:border-brand focus:ring-2 focus:ring-brand/20 focus:outline-none"
            placeholder="Tìm tên, SĐT, công ty..."
            aria-label="Tìm khách"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button
              onClick={() => setSearch("")}
              aria-label="Xóa tìm kiếm"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-md bg-surface-muted text-brand-teal inline-flex items-center justify-center"
            >
              <IconClose className="w-3 h-3" />
            </button>
          )}
        </div>
          {(can(PERMISSIONS.guestsCheckin) || can(PERMISSIONS.giftsRedeem)) && <button
            type="button"
            onClick={() => setShowScanner(true)}
            disabled={!currentWorkshop}
            aria-label="Quét mã QR khách hoặc mã quà"
            title="Quét mã QR"
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-navy text-white active:bg-navy-2 disabled:opacity-40"
          >
            <IconQrCode className="h-6 w-6" />
          </button>}
          {(can(PERMISSIONS.guestsCreate) || can(PERMISSIONS.guestsCreateOnly)) && <button
            type="button"
            onClick={() => openAddForm()}
            aria-label="Thêm khách"
            title="Thêm khách"
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface text-navy active:bg-surface-muted"
          >
            <IconUserPlus className="h-6 w-6" />
          </button>}
        </div>

        <div className="mt-2 flex flex-col gap-2">
          <div role="group" className="grid grid-cols-3 gap-1 rounded-md bg-surface-muted p-1" aria-label="Lọc trạng thái check-in">
            {([
              ["all", "Tất cả", totalRecords],
              ["not_checked_in", "Chưa đến", notCheckedInRecordCount],
              ["checked_in", "Đã đến", checkedInRecordCount],
            ] as const).map(([value, label, count]) => (
              <button
                key={value}
                type="button"
                aria-pressed={statusFilter === value}
                onClick={() => setStatusFilter(value)}
                className={`min-h-10 whitespace-nowrap rounded-sm px-1 text-sm transition-colors ${statusFilter === value ? "bg-white font-bold text-ink" : "font-semibold text-text-secondary"}`}
              >
                {label} <span className="tabular-nums">{count}</span>
              </button>
            ))}
          </div>
        </div>


        {filterActive && (
          <p className="text-xs text-muted mt-2">
            Hiển thị <strong className="text-brand-teal">{visibleGuests.length}</strong>{" "}
            trong <strong className="text-brand-teal">{totalRecords}</strong> phiếu
          </p>
        )}
      </section>

      {/* ======= 5. Guest card list ======= */}
      <section className="px-3 mt-3 flex flex-col gap-2.5">
        {guestsLoading && visibleGuests.length === 0 ? (
          <div className="flex flex-col gap-2.5" role="status" aria-label="Đang tải danh sách khách">
            {Array.from({ length: 4 }, (_, item) => <div key={item} className="h-28 animate-pulse rounded-md border border-line bg-surface motion-reduce:animate-none" />)}
          </div>
        ) : visibleGuests.length === 0 ? (
          filterActive && (can(PERMISSIONS.guestsCreate) || can(PERMISSIONS.guestsCreateOnly)) ? (
            <EmptyStateAddCustomer
              query={search.trim()}
              onAdd={() => openAddForm(search.trim())}
            />
          ) : (
            <div className="py-10 text-center text-muted text-sm bg-surface border border-line rounded-md">
              Không có khách khớp bộ lọc
            </div>
          )
        ) : (
          visibleGuests.map((g) => (
            <GuestCard
              key={g.id}
              g={g}
              actions={cardActions}
              busy={busyGuestIds.has(g.id)}
              workshopId={currentWorkshop?.id || ""}
              workshopName={currentWorkshop?.name || "Workshop"}
              duplicatePhone={duplicatePhones.has(normalizePhone(g.phone))}
            />
          ))
        )}
      </section>

      {showEventTools && currentWorkshop && (
        <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-labelledby="event-tools-title">
          <div className="absolute inset-0 bg-black/40" onClick={() => setShowEventTools(false)} aria-hidden="true" />
          <div ref={eventToolsRef} className="relative max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-surface pb-[env(safe-area-inset-bottom)] shadow-xl animate-sheet-up">
            <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-surface px-4 py-3">
              <div className="min-w-0 flex-1">
                <h2 id="event-tools-title" className="text-base font-bold leading-tight text-navy">Công cụ sự kiện</h2>
                <p className="truncate text-xs text-text-secondary">{currentWorkshop.name}</p>
              </div>
              <button type="button" onClick={() => setShowEventTools(false)} aria-label="Đóng" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-navy active:bg-surface-muted">
                <IconClose className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 p-4">
            <div className="bg-surface border border-line rounded-md p-3 flex flex-col items-center">
              <PanelLabel icon={<IconQrCode className="w-3 h-3" />}>QR Check-in</PanelLabel>
              <div className="flex-1 flex items-center justify-center w-full"><QrDisplay workshopSlug={currentWorkshop.slug} size={108} showUrl={false} /></div>
            </div>
            <div className="bg-surface border border-line rounded-md p-3 flex flex-col">
              <PanelLabel icon={<IconLink className="w-3 h-3" />}>Màn hình chào</PanelLabel>
              <div className="font-mono text-xs leading-[1.35] rounded-md bg-surface-muted px-2 py-1.5 my-2 break-all flex-1 min-h-[40px] flex items-center" title={welcomeUrl}>
                {welcomeUrl ? <span><span className="text-brand-teal font-medium">{welcomeHost}</span><span className="text-text-secondary">{welcomeRest}</span></span> : <span className="text-muted">—</span>}
              </div>
              <div className="grid grid-cols-2 gap-1.5 mt-auto">
                <button onClick={copyWelcomeLink} className="min-h-11 rounded-sm text-xs font-semibold border border-line bg-surface-muted text-brand-teal">{linkCopied ? "Đã copy" : "Sao chép"}</button>
                <a href={welcomeUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center rounded-sm text-xs font-bold border border-brand bg-brand text-brand-teal">Mở</a>
              </div>
            </div>
            <div className="col-span-2 rounded-md border border-line bg-surface p-3">
              <PanelLabel icon={<IconUser className="w-3 h-3" />}>Nhóm Zalo của workshop</PanelLabel>
              {zaloGroupUrl ? (
                <div className="mt-2 flex gap-3">
                  <div className="w-[116px] shrink-0 rounded-md border border-line bg-white p-2">
                    <QRCode value={zaloGroupUrl} size={100} fgColor="#162D3C" style={{ width: "100%", height: "auto" }} aria-label="Mã QR tham gia nhóm Zalo" />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <p className="text-xs leading-[1.4] text-text-secondary">Cho khách quét để vào nhóm Zalo của buổi này.</p>
                    <div className="break-all rounded-md bg-surface-muted px-2 py-1.5 font-mono text-xs leading-[1.35] text-brand-teal" title={zaloGroupUrl}>
                      {zaloGroupUrl.replace(/^https?:\/\//, "")}
                    </div>
                    <div className="mt-auto grid grid-cols-2 gap-1.5">
                      <button type="button" onClick={copyZaloLink} className="min-h-11 rounded-sm border border-line bg-surface-muted text-xs font-semibold text-brand-teal">{zaloCopied ? "Đã copy" : "Sao chép"}</button>
                      <a href={zaloGroupUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center rounded-sm border border-brand bg-brand text-xs font-bold text-brand-teal">Mở nhóm</a>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="mt-2 text-sm text-muted">Workshop này chưa có link nhóm Zalo. Thêm link ở trang Workshop.</p>
              )}
            </div>
          </div>
          </div>
        </div>
      )}

      {/* ======= 6. Add-customer bottom sheet ======= */}
      {showAddForm && (can(PERMISSIONS.guestsCreate) || can(PERMISSIONS.guestsCreateOnly)) && (
        <AddCustomerSheet
          newGuest={newGuest}
          setNewGuest={setNewGuest}
          onClose={() => setShowAddForm(false)}
          onSubmit={async () => {
            const ok = await createGuest();
            if (ok) {
              setShowAddForm(false);
              setSearch("");
            }
          }}
        />
      )}

      {showGiftRedeem && currentWorkshop && can(PERMISSIONS.giftsRedeem) && (
        <GiftRedeemModal workshopId={currentWorkshop.id} workshopName={currentWorkshop.name} initialCode={giftCode}
          onClose={() => { setShowGiftRedeem(false); setGiftCode(null); }} onRedeemed={(guestId) => void refreshGuest(guestId)} />
      )}

      {showScanner && currentWorkshop && (can(PERMISSIONS.guestsCheckin) || can(PERMISSIONS.giftsRedeem)) && (
        <GuestQrScanner
          workshopId={currentWorkshop.id}
          workshopSlug={currentWorkshop.slug}
          onClose={() => setShowScanner(false)}
          onGiftCode={can(PERMISSIONS.giftsRedeem) ? (code) => { setShowScanner(false); setGiftCode(code); setShowGiftRedeem(true); } : undefined}
          onCheckedIn={async (guestName, actualPartySize) => {
            setMsg(`Đã check-in ${guestName} (${actualPartySize} khách)`);
            await reload();
          }}
        />
      )}

      {checkinGuest && can(PERMISSIONS.guestsCheckin) && (
        <CheckinDialog
          guest={checkinGuest}
          onClose={() => setCheckinGuest(null)}
          onConfirm={async (actual) => {
            await doCheckin(checkinGuest, actual);
            setCheckinGuest(null);
          }}
        />
      )}

      {editGuest && can(PERMISSIONS.guestsEdit) && (
        <EditCustomerSheet
          workshopId={wid}
          guest={editGuest}
          onClose={() => setEditGuest(null)}
          onSaved={async () => {
            const savedId = editGuest.id;
            setEditGuest(null);
            setMsg("Đã lưu thông tin khách.");
            await refreshGuest(savedId);
          }}
        />
      )}

      {/* ======= 7. Home indicator — iOS-style, mờ ======= */}
      <div className="h-6 flex items-center justify-center pb-[env(safe-area-inset-bottom)]">
        <div className="w-[120px] h-1 rounded-full bg-border-strong opacity-40" />
      </div>
    </div>
  );
}

// =============================================================================
// Sub-components
// =============================================================================

function PanelLabel({
  children,
  icon,
  className = "",
}: {
  children: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex items-center gap-1 text-xs font-semibold tracking-wide text-brand-teal ${className}`}
    >
      {icon}
      {children}
    </div>
  );
}

function KpiCard({
  label,
  value,
  tone,
  loading = false,
}: {
  label: string;
  value: number;
  tone: "default" | "success";
  loading?: boolean;
}) {
  const cls =
    tone === "success"
      ? "bg-success-soft border-success-border"
      : "bg-surface-muted border-line";
  const labelCls = tone === "success" ? "text-success" : "text-text-secondary";
  const valueCls = tone === "success" ? "text-success" : "text-brand-teal";
  return (
    <div className={`${cls} border rounded-md px-2 py-2 text-center min-h-[64px] flex flex-col justify-center`}>
      <div className={`text-xs font-medium tracking-wide leading-tight ${labelCls}`}>{label}</div>
      {loading
        ? <div aria-label="Đang tải" className="mx-auto mt-1 h-5 w-8 animate-pulse rounded bg-white/70 motion-reduce:animate-none" />
        : <div className={`text-[18px] font-bold leading-tight mt-0.5 font-heading ${valueCls}`}>{value}</div>}
    </div>
  );
}

const SWIPE_REVEAL_WIDTH = 88; // px — bề rộng nút Xoá lộ ra khi vuốt trái

interface GuestCardActions {
  confirmRegistration: (g: Guest) => void;
  checkin: (g: Guest) => void;
  uncheckin: (g: Guest) => void;
  toggleVip: (g: Guest) => void;
  copyPhone: (phone: string) => void;
  remove: (guestId: string) => void;
  retryZbs: (delivery: ZbsDelivery) => void;
}

// memo: danh sách có thể vài trăm thẻ; chỉ thẻ có dữ liệu đổi mới render lại.
const GuestCard = memo(function GuestCard({
  g,
  actions,
  workshopId,
  workshopName,
  busy,
  duplicatePhone,
}: {
  g: Guest;
  actions: GuestCardActions;
  workshopId: string;
  workshopName: string;
  busy: boolean;
  duplicatePhone?: boolean;
}) {
  const onConfirmRegistration = () => actions.confirmRegistration(g);
  const onCheckin = () => actions.checkin(g);
  const onUncheckin = () => actions.uncheckin(g);
  const onToggleVip = () => actions.toggleVip(g);
  const onCopyPhone = () => { if (g.phone) actions.copyPhone(g.phone); };
  const onDelete = () => actions.remove(g.id);
  const onRetryZbs = actions.retryZbs;
  const { canForWorkshop } = useAuth();
  const can = (permission: string) => canForWorkshop(permission, workshopId);
  const vip = isVip(g);
  const checked = g.checkin_status === "checked_in";
  const delta = partyDelta(g);
  const registered = g.party_size || 1;

  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startX = useRef(0);
  const startY = useRef(0);
  const startOffset = useRef(0);
  const axis = useRef<"none" | "x" | "y">("none");

  const open = offset > 0;

  const onTouchStart = (e: React.TouchEvent) => {
    if (!can(PERMISSIONS.guestsDelete)) return;
    const t = e.touches[0];
    startX.current = t.clientX;
    startY.current = t.clientY;
    startOffset.current = offset;
    axis.current = "none";
    setDragging(true);
  };

  const onTouchMove = (e: React.TouchEvent) => {
    if (!can(PERMISSIONS.guestsDelete)) return;
    const t = e.touches[0];
    const dx = t.clientX - startX.current;
    const dy = t.clientY - startY.current;
    if (axis.current === "none") {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      axis.current = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    }
    if (axis.current !== "x") return; // để cuộn dọc bình thường
    const next = Math.min(SWIPE_REVEAL_WIDTH, Math.max(0, startOffset.current - dx));
    setOffset(next);
  };

  const onTouchEnd = () => {
    setDragging(false);
    if (axis.current === "x") {
      setOffset(offset > SWIPE_REVEAL_WIDTH * 0.4 ? SWIPE_REVEAL_WIDTH : 0);
    }
    axis.current = "none";
  };

  // Nếu đang mở, chạm vào nội dung sẽ đóng swipe thay vì kích hoạt action
  const guardAction = (fn: () => void) => () => {
    if (open) {
      setOffset(0);
      return;
    }
    fn();
  };

  return (
    <div className="relative overflow-hidden rounded-md">
      {/* Lớp dưới: nút Xoá lộ ra khi vuốt trái */}
      <div className="absolute inset-y-0 right-0 flex" style={{ width: SWIPE_REVEAL_WIDTH }} aria-hidden={!open}>
        {can(PERMISSIONS.guestsDelete) && <button
          type="button"
          disabled={!open || busy}
          tabIndex={open ? 0 : -1}
          onClick={() => {
            onDelete();
            setOffset(0);
          }}
          aria-label="Xoá khách"
          className="flex-1 flex flex-col items-center justify-center gap-1 bg-error text-white text-[12px] font-semibold active:opacity-90"
        >
          <IconTrash className="w-4 h-4" />
          Xoá
        </button>}
      </div>

      {/* Lớp trên: nội dung card, trượt theo offset */}
      <div
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        style={{
          // Chỉ đặt transform khi đang vuốt: transform (kể cả translateX(0)) biến thẻ thành khung chứa
          // của mọi phần tử position:fixed bên trong, khiến hộp thoại QR bị kẹt trong thẻ.
          transform: offset || dragging ? `translateX(-${offset}px)` : "none",
          transition: dragging ? "none" : "transform 0.2s ease-out",
        }}
        className={`relative bg-surface border rounded-md p-3 shadow-sm ${
          vip
            ? "border-brand ring-1 ring-brand bg-gradient-to-b from-cyan-bg to-white"
            : duplicatePhone
              ? "border-red-300 bg-red-50"
              : "border-line"
        }`}
      >
      {/* Row 1: name + badges | count chip */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="font-heading font-bold text-[15px] tracking-tight text-brand-teal leading-snug truncate">
            {g.full_name}
          </div>
          <div className="flex items-center gap-1 mt-1 flex-wrap">
            {vip && (
              <span className="inline-flex items-center gap-0.5 h-5 px-1.5 rounded text-xs font-semibold bg-brand-gold text-brand-gold-dark">
                <IconStar filled className="w-2.5 h-2.5" />
                VIP
              </span>
            )}
            <span className={`inline-flex h-5 items-center rounded px-1.5 text-xs font-semibold ${g.registration_status === "confirmed" ? "bg-green-50 text-green-700" : "bg-amber-100 text-amber-800"}`}>
              {g.registration_status === "confirmed" ? "Đã xác nhận" : "Chờ xác nhận"}
            </span>
            {g.role_title && (
              <span className="inline-flex items-center h-5 px-1.5 rounded text-xs font-semibold bg-surface-muted text-brand-teal">
                {g.role_title}
              </span>
            )}
            <ZbsBadge label="ĐK" delivery={g.zbs?.registration_confirmation} onRetry={can(PERMISSIONS.zbsManage) ? onRetryZbs : undefined} />
            <ZbsBadge label="Check-in" delivery={g.zbs?.checkin_confirmation} onRetry={can(PERMISSIONS.zbsManage) ? onRetryZbs : undefined} />
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-0.5 text-xs font-semibold rounded-md px-1.5 py-1 shrink-0 ${
            delta && delta > 0
              ? "bg-error/10 text-error"
              : delta && delta < 0
                ? "bg-amber-50 text-warning"
                : "bg-surface-muted text-text-secondary"
          }`}
          title={`${registered} khách đăng ký`}
        >
          {delta && delta > 0 && <IconArrowUp className="w-2.5 h-2.5" />}
          {checked ? (g.actual_party_size ?? registered) : registered} khách
          {delta ? ` (${delta > 0 ? "+" : ""}${delta})` : ""}
        </span>
        {(checked || (g.gifts_redeemed || 0) > 0) && (
          <span className="inline-flex items-center gap-0.5 text-xs font-semibold rounded-md px-1.5 py-1 shrink-0 bg-surface-muted text-text-secondary"
            title="Quà khảo sát đã trao / số khách đã check-in">
            Quà {g.gifts_redeemed || 0}/{checked ? (g.actual_party_size ?? registered) : 0}
          </span>
        )}
      </div>

      {/* Row 2: phone chip | meta */}
      <div className="mt-2 flex items-center gap-2 flex-wrap text-[12px]">
        {g.phone ? (
          <button
            onClick={guardAction(onCopyPhone)}
            disabled={busy}
            className="inline-flex items-center gap-1 bg-surface-muted font-mono px-2 py-1 rounded-md text-text-secondary active:bg-cyan-bg"
            title="Sao chép SĐT"
          >
            <IconPhone className="w-3 h-3" />
            {g.phone}
            <IconCopy className="w-2.5 h-2.5 ml-0.5 text-muted" />
          </button>
        ) : (
          <span className="text-muted">—</span>
        )}
        {g.company && (
          <span className="text-muted truncate">
            · <strong className="font-medium text-brand-teal">{g.company}</strong>
          </span>
        )}
      </div>
      <div className="mt-2 text-xs leading-5 text-muted">
        <span>Nguồn: <strong className="font-medium text-brand-teal">{g.source === "Khác" && g.source_detail ? `Khác: ${g.source_detail}` : g.source || "—"}</strong></span>
        <span className="mx-1.5">·</span>
        <span>Người tạo: <strong className="font-medium text-brand-teal">{g.creator_name || "—"}</strong></span>
      </div>

      {/* Row 3: CTA + VIP toggle */}
      <div className="mt-3 grid grid-cols-[1fr_44px] gap-2 [@media(pointer:fine)]:grid-cols-[1fr_44px_44px]">
        {g.registration_status !== "confirmed" ? (can(PERMISSIONS.guestsEdit) ? (
          <button
            onClick={guardAction(onConfirmRegistration)}
            disabled={busy}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-md border border-brand bg-brand text-[13px] font-bold text-brand-teal active:opacity-90 disabled:opacity-50"
          >
            <IconCheck className="h-3.5 w-3.5" />
            Xác nhận đăng ký
          </button>) : <span className="self-center text-xs text-muted">Chờ xác nhận</span>
        ) : !can(PERMISSIONS.guestsCheckin) ? <span className="self-center text-xs text-muted">{checked ? "Đã check-in" : "Chưa check-in"}</span> : checked ? (
          <button
            onClick={guardAction(onUncheckin)}
            disabled={busy}
            className="inline-flex items-center justify-center gap-1.5 h-11 rounded-md text-[13px] font-semibold border bg-success-soft text-success border-success-border active:opacity-90 disabled:opacity-50"
          >
            <IconCheck className="w-3.5 h-3.5" />
            Đã check-in · {formatHm(g.checked_in_at)}
          </button>
        ) : (
          <button
            onClick={guardAction(onCheckin)}
            disabled={busy}
            className="inline-flex items-center justify-center gap-1.5 h-11 rounded-md text-[13px] font-bold border bg-brand text-brand-teal border-brand active:opacity-90 disabled:opacity-50"
          >
            <IconCheck className="w-3.5 h-3.5" />
            Check-in · {registered} khách
          </button>
        )}
        {can(PERMISSIONS.guestsEdit) && <button
          onClick={guardAction(onToggleVip)}
          disabled={busy}
          aria-label={vip ? "Bỏ đánh dấu VIP" : "Đánh dấu VIP"}
          title={vip ? "Bỏ VIP" : "Đánh dấu VIP"}
          className={`inline-flex items-center justify-center h-11 rounded-md border disabled:opacity-50 ${
            vip
              ? "bg-brand-gold-soft border-brand-gold text-brand-gold"
              : "border-line text-muted bg-surface"
          }`}
        >
          <IconStar filled={vip} className="w-4 h-4" />
        </button>}
        {can(PERMISSIONS.guestsDelete) && <button
          type="button"
          onClick={guardAction(onDelete)}
          disabled={busy}
          aria-label={`Xóa ${g.full_name}`}
          className="hidden h-11 items-center justify-center rounded-md border border-red-200 text-red-600 disabled:opacity-50 [@media(pointer:fine)]:inline-flex"
        >
          <IconTrash className="h-4 w-4" />
        </button>}
      </div>
      </div>
    </div>
  );
});

// =============================================================================
// Empty state — search SĐT không khớp → gợi ý thêm nhanh
// =============================================================================

function EmptyStateAddCustomer({
  query,
  onAdd,
}: {
  query: string;
  onAdd: () => void;
}) {
  return (
    <div className="py-8 px-3 text-center bg-surface border border-dashed border-brand/40 rounded-md">
      <div className="w-10 h-10 mx-auto rounded-full bg-brand/10 text-brand-link inline-flex items-center justify-center mb-2">
        <IconSearch className="w-5 h-5" />
      </div>
      <p className="text-sm text-brand-teal font-semibold leading-snug">
        Không có khách khớp
        {query ? (
          <>
            {" "}
            <span className="font-mono text-brand-link">“{query}”</span>
          </>
        ) : null}
      </p>
      <p className="text-xs text-muted mt-1">
        Có thể khách ngoài danh sách — thêm nhanh để check-in.
      </p>
      <button
        onClick={onAdd}
        className="mt-3 inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-md text-[13px] font-bold border bg-brand text-brand-teal border-brand active:opacity-90"
      >
        <IconPlus className="w-3.5 h-3.5" />
        Thêm khách
      </button>
    </div>
  );
}

// =============================================================================
// AddCustomerSheet — bottom-sheet form thêm khách nhanh (mobile)
// =============================================================================

function AddCustomerSheet({
  newGuest,
  setNewGuest,
  onClose,
  onSubmit,
}: {
  newGuest: NewGuestInput;
  setNewGuest: React.Dispatch<React.SetStateAction<NewGuestInput>>;
  onClose: () => void;
  onSubmit: () => void | Promise<void>;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-label="Thêm khách nhanh"
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/40"
        onClick={onClose}
        aria-label="Đóng"
      />

      {/* Sheet — trượt từ dưới lên, chiếm phần dưới màn hình */}
      <div className="relative w-full max-w-md bg-surface rounded-t-2xl shadow-xl animate-sheet-up pb-[env(safe-area-inset-bottom)]">
        {/* Handle */}
        <div className="pt-2 flex justify-center">
          <div className="w-10 h-1 rounded-full bg-border-strong opacity-50" />
        </div>

        {/* Header */}
        <div className="px-4 pt-2 pb-3 flex items-center gap-2 border-b border-line">
          <div className="w-7 h-7 rounded-full bg-brand/10 text-brand-link inline-flex items-center justify-center shrink-0">
            <IconUser className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-heading font-bold text-[15px] text-brand-teal leading-tight">
              Thêm khách nhanh
            </div>
            <p className="text-xs text-muted leading-tight">
              Thêm và check-in sau khi xác minh
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-md text-text-secondary hover:bg-brand/5 hover:text-brand-teal inline-flex items-center justify-center"
          >
            <IconClose className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <div className="px-4 py-3 space-y-3 max-h-[70vh] overflow-y-auto">
          <Field label="Họ tên" required>
            <input
              autoFocus
              type="text"
              value={newGuest.full_name}
              onChange={(e) =>
                setNewGuest({ ...newGuest, full_name: e.target.value })
              }
              placeholder="Nguyễn Văn A"
              className="w-full px-3 py-2 border border-line rounded-md text-sm bg-surface text-brand-teal placeholder:text-muted focus:border-brand focus:ring-2 focus:ring-brand/20 focus:outline-none"
            />
          </Field>

          <Field label="Số điện thoại" required>
            <input
              type="tel"
              inputMode="numeric"
              value={newGuest.phone}
              onChange={(e) =>
                setNewGuest({ ...newGuest, phone: e.target.value })
              }
              placeholder="0901234567"
              className="w-full px-3 py-2 border border-line rounded-md text-sm font-mono bg-surface text-brand-teal placeholder:text-muted focus:border-brand focus:ring-2 focus:ring-brand/20 focus:outline-none"
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Số khách" required>
              <div className="flex items-stretch h-[38px] border border-line rounded-md overflow-hidden bg-surface focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/20">
                <button
                  type="button"
                  aria-label="Giảm số khách"
                  disabled={newGuest.party_size <= 1}
                  onClick={() =>
                    setNewGuest({
                      ...newGuest,
                      party_size: Math.max(1, newGuest.party_size - 1),
                    })
                  }
                  className="px-3 flex items-center justify-center text-brand-teal disabled:opacity-40 active:bg-brand/10"
                >
                  <IconMinus className="w-3.5 h-3.5" />
                </button>
                <input
                  type="number"
                  min={1}
                  value={newGuest.party_size}
                  onChange={(e) =>
                    setNewGuest({
                      ...newGuest,
                      party_size: Math.max(1, parseInt(e.target.value) || 1),
                    })
                  }
                  className="flex-1 w-full min-w-0 text-center text-sm bg-surface text-brand-teal border-x border-line focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <button
                  type="button"
                  aria-label="Tăng số khách"
                  onClick={() =>
                    setNewGuest({
                      ...newGuest,
                      party_size: newGuest.party_size + 1,
                    })
                  }
                  className="px-3 flex items-center justify-center text-brand-teal active:bg-brand/10"
                >
                  <IconPlus className="w-3.5 h-3.5" />
                </button>
              </div>
            </Field>

            <Field label="VIP">
              <label className="h-[38px] px-3 inline-flex items-center gap-2 border border-line rounded-md text-sm text-brand-teal bg-surface">
                <input
                  type="checkbox"
                  checked={newGuest.is_vip}
                  onChange={(e) =>
                    setNewGuest({ ...newGuest, is_vip: e.target.checked })
                  }
                  className="h-[18px] w-[18px] accent-brand"
                />
                <IconStar filled={newGuest.is_vip} className="w-3.5 h-3.5 text-brand-gold" />
                Đánh dấu VIP
              </label>
            </Field>
          </div>

          <Field label="Mô hình kinh doanh">
            <select
              value={newGuest.business_model}
              onChange={(e) =>
                setNewGuest({ ...newGuest, business_model: e.target.value })
              }
              className="w-full px-3 py-2 border border-line rounded-md text-sm bg-surface text-brand-teal focus:border-brand focus:ring-2 focus:ring-brand/20 focus:outline-none"
            >
              <option value="">— Chọn —</option>
              {BUSINESS_MODEL_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Nguồn">
            <select
              value={newGuest.source}
              onChange={(e) => setNewGuest({ ...newGuest, source: e.target.value, source_detail: "" })}
              className="w-full px-3 py-2 border border-line rounded-md text-sm bg-surface text-brand-teal focus:border-brand focus:ring-2 focus:ring-brand/20 focus:outline-none"
            >
              <option value="">— Chọn —</option>
              {GUEST_SOURCE_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
            </select>
          </Field>
          {newGuest.source === "Khác" && (
            <Field label="Ghi rõ nguồn" required>
              <input
                value={newGuest.source_detail}
                onChange={(e) => setNewGuest({ ...newGuest, source_detail: e.target.value })}
                placeholder="Nhập nguồn cụ thể"
                className="w-full px-3 py-2 border border-line rounded-md text-sm bg-surface text-brand-teal placeholder:text-muted focus:border-brand focus:ring-2 focus:ring-brand/20 focus:outline-none"
              />
            </Field>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-line grid grid-cols-2 gap-2">
          <button
            onClick={onClose}
            className="h-10 rounded-md text-[13px] font-semibold border border-line bg-surface text-brand-teal active:bg-cyan-pale"
          >
            Hủy
          </button>
          <button
            onClick={onSubmit}
            disabled={
              !newGuest.full_name.trim() ||
              !newGuest.phone.trim()
              || (newGuest.source === "Khác" && !newGuest.source_detail.trim())
            }
            className="h-10 rounded-md text-[13px] font-bold border bg-brand text-brand-teal border-brand active:opacity-90 inline-flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <IconPlus className="w-3.5 h-3.5" />
            Thêm
          </button>
        </div>
      </div>
    </div>
  );
}

function EditCustomerSheet({
  workshopId,
  guest,
  onClose,
  onSaved,
}: {
  workshopId: string;
  guest: DuplicatedGuestInfo;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { canForWorkshop } = useAuth();
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    full_name: guest.full_name || "",
    phone: guest.phone || "",
    business_model: guest.business_model || "",
    party_size: guest.party_size || 1,
    is_vip: (guest.guest_type || "").toLowerCase() === "vip",
  });

  const save = async () => {
    if (!canForWorkshop(PERMISSIONS.guestsEdit, workshopId)) return;
    const full_name = form.full_name.trim();
    const phone = form.phone.trim();
    const business_model = form.business_model.trim();
    const party_size = Math.max(1, Math.floor(Number(form.party_size)) || 1);
    if (!full_name || !phone || !business_model) return;
    setBusy(true);
    try {
      await api(`/guests/${guest.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          full_name,
          phone,
          business_model,
          party_size,
          guest_type: form.is_vip ? "vip" : null,
        }),
      });
      onSaved();
    } catch (e: any) {
      /* lỗi sẽ được hiển thị qua msg state của parent */
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-label="Sửa thông tin khách"
    >
      <div
        className="absolute inset-0 bg-black/40"
        onClick={onClose}
        aria-label="Đóng"
      />
      <div className="relative w-full max-w-md bg-surface rounded-t-2xl shadow-xl animate-sheet-up pb-[env(safe-area-inset-bottom)]">
        <div className="pt-2 flex justify-center">
          <div className="w-10 h-1 rounded-full bg-border-strong opacity-50" />
        </div>
        <div className="px-4 pt-2 pb-3 flex items-center gap-2 border-b border-line">
          <div className="w-7 h-7 rounded-full bg-brand/10 text-brand-link inline-flex items-center justify-center shrink-0">
            <IconUser className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-heading font-bold text-[15px] text-brand-teal leading-tight">
              Sửa thông tin khách
            </div>
            <p className="text-xs text-muted leading-tight">
              SĐT này đã có trong workshop
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-md text-text-secondary hover:bg-brand/5 hover:text-brand-teal inline-flex items-center justify-center"
          >
            <IconClose className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-3 space-y-3 max-h-[70vh] overflow-y-auto">
          <Field label="Họ tên" required>
            <input
              autoFocus
              type="text"
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              placeholder="Nguyễn Văn A"
              className="w-full px-3 py-2 border border-line rounded-md text-sm bg-surface text-brand-teal placeholder:text-muted focus:border-brand focus:ring-2 focus:ring-brand/20 focus:outline-none"
            />
          </Field>

          <Field label="Số điện thoại" required>
            <input
              type="tel"
              inputMode="numeric"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="0901234567"
              className="w-full px-3 py-2 border border-line rounded-md text-sm font-mono bg-surface text-brand-teal placeholder:text-muted focus:border-brand focus:ring-2 focus:ring-brand/20 focus:outline-none"
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Số khách" required>
              <div className="flex items-stretch h-[38px] border border-line rounded-md overflow-hidden bg-surface focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/20">
                <button
                  type="button"
                  aria-label="Giảm số khách"
                  disabled={form.party_size <= 1}
                  onClick={() => setForm({ ...form, party_size: Math.max(1, form.party_size - 1) })}
                  className="px-3 flex items-center justify-center text-brand-teal disabled:opacity-40 active:bg-brand/10"
                >
                  <IconMinus className="w-3.5 h-3.5" />
                </button>
                <input
                  type="number"
                  min={1}
                  value={form.party_size}
                  onChange={(e) => setForm({ ...form, party_size: Math.max(1, parseInt(e.target.value) || 1) })}
                  className="flex-1 w-full min-w-0 text-center text-sm bg-surface text-brand-teal border-x border-line focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <button
                  type="button"
                  aria-label="Tăng số khách"
                  onClick={() => setForm({ ...form, party_size: form.party_size + 1 })}
                  className="px-3 flex items-center justify-center text-brand-teal active:bg-brand/10"
                >
                  <IconPlus className="w-3.5 h-3.5" />
                </button>
              </div>
            </Field>

            <Field label="VIP">
              <label className="h-[38px] px-3 inline-flex items-center gap-2 border border-line rounded-md text-sm text-brand-teal bg-surface">
                <input
                  type="checkbox"
                  checked={form.is_vip}
                  onChange={(e) => setForm({ ...form, is_vip: e.target.checked })}
                  className="h-[18px] w-[18px] rounded accent-brand-teal"
                />
                Khách VIP
              </label>
            </Field>
          </div>

          <Field label="Mô hình kinh doanh" required>
            <select
              value={form.business_model}
              onChange={(e) => setForm({ ...form, business_model: e.target.value })}
              className="w-full px-3 py-2 border border-line rounded-md text-sm bg-surface text-brand-teal focus:border-brand focus:ring-2 focus:ring-brand/20 focus:outline-none"
            >
              <option value="" disabled>— Chọn mô hình —</option>
              {form.business_model && !(BUSINESS_MODEL_OPTIONS as readonly string[]).includes(form.business_model) && (
                <option value={form.business_model}>{form.business_model}</option>
              )}
              {BUSINESS_MODEL_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
          </Field>
        </div>

        <div className="px-4 py-3 border-t border-line grid grid-cols-2 gap-2">
          <button
            onClick={onClose}
            className="h-10 rounded-md text-[13px] font-semibold border border-line bg-surface text-brand-teal active:bg-cyan-pale"
          >
            Hủy
          </button>
          <button
            onClick={save}
            disabled={busy || !form.full_name.trim() || !form.phone.trim() || !form.business_model}
            className="h-10 rounded-md text-[13px] font-bold border bg-brand text-brand-teal border-brand active:opacity-90 inline-flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {busy ? "Đang lưu..." : "Lưu"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="block text-xs font-semibold text-text-secondary mb-1">
        {label}
        {required && <span className="text-error ml-0.5">*</span>}
      </span>
      {children}
    </label>
  );
}
