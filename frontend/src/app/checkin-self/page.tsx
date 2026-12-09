"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

// Trang này phụ thuộc hoàn toàn vào query param `w` (slug workshop) ở runtime
// nên không thể prerender tĩnh được.
export const dynamic = "force-dynamic";

import {
  lookupByPhone,
  selfRegisterAndCheckin,
  selfCheckinGuestById,
  getWorkshopBySlug,
} from "@/lib/api";
import { formatEventDateTime, shortLocation } from "@/lib/date-format";

/** Ô số người với nút −/+ lớn (64px), dễ bấm trên điện thoại tại quầy check-in. */
function CountStepper({ id, value, onChange, label }: { id: string; value: number; onChange: (value: number) => void; label: string }) {
  const set = (next: number) => onChange(Number.isFinite(next) ? Math.max(1, Math.floor(next)) : 1);
  return (
    <div className="grid h-16 grid-cols-[64px_minmax(0,1fr)_64px] items-stretch rounded-md border border-border-strong bg-white transition-[border-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] focus-within:border-navy motion-reduce:transition-none">
      <button
        type="button"
        aria-label={`Giảm ${label}`}
        disabled={value <= 1}
        onClick={() => set(value - 1)}
        className="grid place-items-center rounded-l-md text-[28px] font-semibold leading-none text-navy transition-[background-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-surface-muted active:bg-line focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-link disabled:cursor-not-allowed disabled:text-border-strong disabled:hover:bg-transparent motion-reduce:transition-none"
      >
        −
      </button>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        value={value}
        onChange={(e) => set(Number(e.target.value))}
        className="min-w-0 bg-transparent text-center text-[32px] font-extrabold tabular-nums text-ink focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />
      <button
        type="button"
        aria-label={`Tăng ${label}`}
        onClick={() => set(value + 1)}
        className="grid place-items-center rounded-r-md text-[28px] font-semibold leading-none text-navy transition-[background-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-surface-muted active:bg-line focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand-link motion-reduce:transition-none"
      >
        +
      </button>
    </div>
  );
}

type Step = "loading" | "phone" | "confirm" | "register" | "success" | "error" | "wrong_workshop";

interface Guest {
  id: string;
  full_name: string;
  company?: string | null;
  party_size: number;
  checkin_status: string;
  actual_party_size?: number | null;
  phone?: string;
  checked_in_at?: string | null;
}

interface Workshop {
  id: string;
  name: string;
  slug: string;
  event_date?: string;
  event_time?: string | null;
  location?: string;
}

// -----------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------

function normalizePhone(raw: string): string {
  // Bỏ hết ký tự không phải số, +84/84 → 0
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("84") && d.length >= 11) d = "0" + d.slice(2);
  return d;
}

// -----------------------------------------------------------------
// Page
// -----------------------------------------------------------------

export default function CheckinSelfPage() {
  return (
    <Suspense fallback={
      <main className="flex min-h-dvh items-center justify-center bg-white p-4 font-sans">
        <div className="text-base text-muted">Đang tải…</div>
      </main>
    }>
      <CheckinSelfInner />
    </Suspense>
  );
}

function CheckinSelfInner() {
  const sp = useSearchParams();
  const slug = sp.get("w") || "";

  const [workshop, setWorkshop] = useState<Workshop | null>(null);
  const [step, setStep] = useState<Step>("loading");
  const [phone, setPhone] = useState("");
  const [guest, setGuest] = useState<Guest | null>(null);
  const [partySize, setPartySize] = useState(1);
  const [actual, setActual] = useState(1);
  const [extra, setExtra] = useState(1);
  const [errMsg, setErrMsg] = useState("");
  const phoneRef = useRef<HTMLInputElement>(null);

  // Register form (khi SĐT không có trong DS)
  const [regName, setRegName] = useState("");
  const [regActual, setRegActual] = useState(1);
  // Tên workshop khác mà SĐT đã đăng ký; khác rỗng nghĩa là khách đang đăng ký thêm workshop hiện tại.
  const [otherWorkshop, setOtherWorkshop] = useState("");

  const resetKiosk = () => {
    setPhone("");
    setGuest(null);
    setErrMsg("");
    setOtherWorkshop("");
    setStep("phone");
    requestAnimationFrame(() => phoneRef.current?.focus());
  };

  useEffect(() => {
    if (!slug) {
      setErrMsg("Thiếu workshop. Vui lòng quét lại QR.");
      setStep("error");
      return;
    }
    (async () => {
      try {
        const w = await getWorkshopBySlug(slug);
        setWorkshop(w);
        setStep("phone");
      } catch {
        setErrMsg("Workshop không tồn tại hoặc đã bị xoá.");
        setStep("error");
      }
    })();
  }, [slug]);

  // -----------------------------------------------------------------
  // Step 1: nhập SĐT → lookup
  // -----------------------------------------------------------------
  const handleLookup = async () => {
    const norm = normalizePhone(phone);
    if (norm.length < 9 || norm.length > 11) {
      setErrMsg("Số điện thoại không hợp lệ (cần 9-11 số).");
      return;
    }
    try {
      const res = await lookupByPhone(norm, slug);
      if (res.found && res.guest) {
        setGuest(res.guest);
        const defaultActual = res.guest.party_size || 1;
        setPartySize(defaultActual);
        setActual(defaultActual);
        setExtra(1);
        if (res.guest.checkin_status === "checked_in") {
          // Đã check-in → vẫn cho phép cộng dồn (không reset state)
          setStep("confirm");
        } else {
          setStep("confirm");
        }
      } else if (res.reason === "wrong_workshop") {
        setErrMsg("");
        setOtherWorkshop(res.other_workshop_name || "workshop khác");
        setStep("wrong_workshop");
      } else {
        // not_in_workshop → cho đăng ký nhanh
        setStep("register");
      }
    } catch (e: any) {
      // 409: workshop chưa mở / đã huỷ; 429: thao tác quá nhanh — hiện đúng thông báo của máy chủ.
      if (e?.status === 409 || e?.status === 429) {
        setErrMsg(String(e.message || "").replace(/^\d+:\s*/, ""));
      } else {
        setErrMsg("Lỗi kết nối, vui lòng thử lại: " + (e?.message || ""));
      }
    }
  };

  // -----------------------------------------------------------------
  // Step 2a: tìm thấy khách → cộng dồn + confirm
  // -----------------------------------------------------------------
  const handleConfirmCheckin = async () => {
    if (!guest) return;
    const newParty = Math.max(1, Math.floor(actual) || 1);
    try {
      await selfCheckinGuestById(guest.id, slug, normalizePhone(phone), newParty);
      setStep("success");
    } catch (e: any) {
      setErrMsg("Lỗi check-in: " + (e?.message || ""));
    }
  };

  // -----------------------------------------------------------------
  // Step 2b: tìm thấy nhưng đã check-in → cho cộng thêm extra
  // -----------------------------------------------------------------
  const handleExtraCheckin = async () => {
    if (!guest) return;
    const added = Math.max(1, Math.floor(extra) || 1);
    try {
      await selfCheckinGuestById(guest.id, slug, normalizePhone(phone), added);
      setStep("success");
    } catch (e: any) {
      setErrMsg("Lỗi cập nhật: " + (e?.message || ""));
    }
  };

  // -----------------------------------------------------------------
  // Step 3: đăng ký nhanh (SĐT không có trong DS)
  // -----------------------------------------------------------------
  const handleRegister = async () => {
    if (!regName.trim()) {
      setErrMsg("Vui lòng nhập họ tên.");
      return;
    }
    const norm = normalizePhone(phone);
    const newActual = Math.max(1, Math.floor(regActual) || 1);
    try {
      const res = await selfRegisterAndCheckin({
        workshop_slug: slug,
        full_name: regName.trim(),
        phone: norm,
        actual_party_size: newActual,
      });
      setGuest(res.guest);
      setStep("success");
    } catch (e: any) {
      setErrMsg("Lỗi đăng ký: " + (e?.message || ""));
    }
  };

  // -----------------------------------------------------------------
  // Render
  // -----------------------------------------------------------------

  if (step === "loading") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-white p-4 font-sans">
        <div className="text-base text-muted">Đang tải…</div>
      </main>
    );
  }

  const wsName = workshop?.name || "Workshop";
  const wsLabel = /^workshop\b/i.test(wsName) ? wsName : `Workshop ${wsName}`;
  const wsMeta = workshop?.event_date
    ? `${formatEventDateTime(workshop.event_date, workshop.event_time, true)}${workshop.location ? ` · ${shortLocation(workshop.location)}` : ""}`
    : "";
  // Lời chào trên dải màu đầu trang; bước thành công / lỗi đặt tiêu đề trong thân trang.
  const heading =
    step === "phone" ? "Chào anh/chị, mình check-in nhé"
    : step === "confirm" && guest ? (guest.checkin_status === "checked_in" ? `Chào ${guest.full_name}` : `Chào ${guest.full_name}, mình check-in nhé`)
    : step === "register" ? (otherWorkshop ? "Đăng ký tham gia workshop này" : "Số điện thoại chưa có trong danh sách")
    : step === "wrong_workshop" ? "Số điện thoại đã đăng ký workshop khác"
    : null;

  const ease = "duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";
  const primaryBtn = `flex min-h-[60px] w-full items-center justify-center rounded-md bg-navy px-5 text-lg font-bold text-white transition-[background-color] ${ease} hover:bg-navy-2 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-link disabled:cursor-not-allowed disabled:bg-line disabled:text-muted`;
  const linkBtn = `flex min-h-11 w-full items-center justify-center rounded-md px-3 text-base font-semibold text-brand-link transition-[color] ${ease} hover:text-navy focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-link`;
  const textInput = `h-14 w-full rounded-md border border-border-strong bg-white px-4 text-ink placeholder:text-muted transition-[border-color,box-shadow] ${ease} focus:border-navy focus:outline-none focus:ring-1 focus:ring-navy`;
  const row = "flex items-baseline justify-between gap-4 border-b border-line py-3.5";

  return (
    <main className="flex min-h-dvh flex-col bg-white font-sans text-ink">
      {/* Dải đầu trang: logo + workshop + lời chào */}
      <header className="bg-brand text-navy">
        <div className="mx-auto flex w-full max-w-md flex-col gap-5 px-5 pb-7 pt-5">
          <div className="flex items-center gap-2.5">
            <img src="/brand/lermao-logo.png" alt="Logo LerMao" width={40} height={38} className="h-[38px] w-10 shrink-0 object-contain" />
            <div className="min-w-0">
              <div className="truncate text-sm font-bold leading-5">{wsLabel}</div>
              {wsMeta && <div className="truncate text-[13px] font-medium leading-[18px]">{wsMeta}</div>}
            </div>
          </div>
          {heading && (
            <h1 className="m-0 text-[32px] font-extrabold leading-9 tracking-[-0.03em] [overflow-wrap:anywhere]">{heading}</h1>
          )}
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-5 pb-8 pt-6">
        {/* Error banner */}
        {errMsg && step !== "error" && (
          <div id="checkin-error" role="alert" className="rounded-md border border-error bg-[#FDECEF] px-4 py-3 text-[15px] leading-[22px] text-ink">
            {errMsg}
          </div>
        )}

        {/* ───── Step: phone ───── */}
        {step === "phone" && (
          <form className="flex flex-1 flex-col gap-6" onSubmit={(event) => { event.preventDefault(); void handleLookup(); }}>
            <div className="flex flex-col gap-2">
              <label htmlFor="checkin-phone" className="text-base font-bold leading-[22px] text-ink">Nhập số điện thoại đã đăng ký</label>
              <input
                id="checkin-phone"
                ref={phoneRef}
                name="phone"
                type="tel"
                autoFocus
                inputMode="tel"
                autoComplete="tel"
                aria-invalid={Boolean(errMsg)}
                aria-describedby={errMsg ? "checkin-phone-hint checkin-error" : "checkin-phone-hint"}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0909 123 456"
                className={`${textInput} text-xl font-semibold tabular-nums aria-[invalid=true]:border-error`}
              />
              <div id="checkin-phone-hint" className="text-sm leading-5 text-muted">
                Hệ thống sẽ tìm trong danh sách của <b className="font-semibold text-ink">{workshop?.name}</b>.
              </div>
            </div>
            <div className="mt-auto">
              <button type="submit" disabled={!phone.trim()} className={primaryBtn}>
                Tiếp tục
              </button>
            </div>
          </form>
        )}

        {/* ───── Step: confirm (tìm thấy khách) ───── */}
        {step === "confirm" && guest && (
          <div className="flex flex-1 flex-col gap-6">
            <dl className="m-0 text-base leading-[22px]">
              <div className={`${row} pt-0`}>
                <dt className="text-muted">Họ tên</dt>
                <dd className="m-0 text-right font-bold [overflow-wrap:anywhere]">{guest.full_name}</dd>
              </div>
              {phone && (
                <div className={row}>
                  <dt className="text-muted">Số điện thoại</dt>
                  <dd className="m-0 text-right font-bold tabular-nums">{phone}</dd>
                </div>
              )}
              {guest.company && (
                <div className={row}>
                  <dt className="text-muted">Công ty</dt>
                  <dd className="m-0 text-right font-bold [overflow-wrap:anywhere]">{guest.company}</dd>
                </div>
              )}
              <div className={row}>
                <dt className="text-muted">Đã đăng ký</dt>
                <dd className="m-0 text-right font-bold tabular-nums">{guest.party_size} người</dd>
              </div>
            </dl>

            {guest.checkin_status === "checked_in" && (
              <p className="m-0 rounded-md bg-surface-muted px-4 py-3 text-[15px] leading-[22px] text-ink">
                Bạn đã check-in lúc{" "}
                <b className="tabular-nums">
                  {guest.checked_in_at
                    ? new Date(guest.checked_in_at).toLocaleString("vi-VN")
                    : "trước đó"}
                </b>
                . Có thể cộng thêm số người bên dưới.
              </p>
            )}

            {guest.checkin_status !== "checked_in" ? (
              <>
                <div className="flex flex-col gap-3">
                  <label htmlFor="checkin-actual" className="text-base font-bold leading-[22px] text-ink">
                    Hôm nay có bao nhiêu người đến?
                  </label>
                  <CountStepper id="checkin-actual" value={actual} onChange={setActual} label="số người tham gia thực tế" />
                </div>
                <div className="mt-auto flex flex-col gap-3">
                  <button type="button" onClick={handleConfirmCheckin} className={primaryBtn}>
                    Check-in {Math.max(1, Math.floor(actual) || 1)} người
                  </button>
                  <button type="button" onClick={resetKiosk} className={linkBtn}>
                    Nhập lại số điện thoại
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex flex-col gap-3">
                  <label htmlFor="checkin-extra" className="text-base font-bold leading-[22px] text-ink">
                    Cộng thêm số người tham gia
                  </label>
                  <CountStepper id="checkin-extra" value={extra} onChange={setExtra} label="số người cộng thêm" />
                </div>
                <div className="mt-auto flex flex-col gap-3">
                  <button type="button" onClick={handleExtraCheckin} className={primaryBtn}>
                    Cập nhật số người
                  </button>
                  <button type="button" onClick={resetKiosk} className={linkBtn}>
                    Nhập lại số điện thoại
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* ───── Step: register (không có trong DS) ───── */}
        {step === "register" && (
          <div className="flex flex-1 flex-col gap-6">
            <p className="m-0 text-base leading-6 text-muted">
              {otherWorkshop
                ? <>Đăng ký mới cho workshop <b className="text-ink">{workshop?.name}</b>. Đăng ký ở workshop &quot;{otherWorkshop}&quot; vẫn được giữ nguyên.</>
                : <>Workshop <b className="text-ink">{workshop?.name}</b>. Bạn có thể đăng ký nhanh tại đây hoặc đến quầy để nhân viên hỗ trợ.</>}
            </p>

            <div className="flex flex-col gap-2">
              <label htmlFor="checkin-register-name" className="text-base font-bold leading-[22px] text-ink">
                Họ và tên <span className="text-error">*</span>
              </label>
              <input
                id="checkin-register-name" name="name" autoComplete="name"
                autoFocus
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                placeholder="Nguyễn Văn A"
                className={`${textInput} text-lg`}
              />
            </div>

            <div className="flex flex-col gap-3">
              <label htmlFor="checkin-register-party" className="text-base font-bold leading-[22px] text-ink">
                Số người tham gia <span className="text-error">*</span>
              </label>
              <CountStepper id="checkin-register-party" value={regActual} onChange={setRegActual} label="số người tham gia" />
            </div>

            <div className="mt-auto flex flex-col gap-3">
              <button type="button" onClick={handleRegister} disabled={!regName.trim()} className={primaryBtn}>
                Đăng ký &amp; Check-in
              </button>
              <button type="button" onClick={resetKiosk} className={linkBtn}>
                Thử lại số khác
              </button>
            </div>
          </div>
        )}

        {/* ───── Step: success ───── */}
        {step === "success" && guest && (
          <div role="status" aria-live="polite" className="flex flex-1 flex-col items-center gap-6 pt-4 text-center">
            <div className="grid h-24 w-24 place-items-center rounded-full bg-brand-gold text-navy" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round" className="h-12 w-12"><path d="m5 12.5 4.5 4.5L19 7" /></svg>
            </div>
            <div className="flex flex-col gap-2">
              <h1 className="m-0 text-[32px] font-extrabold leading-9 tracking-[-0.03em] text-navy">Check-in thành công</h1>
              <p className="m-0 text-lg leading-[26px] text-ink">
                Cảm ơn <b className="[overflow-wrap:anywhere]">{guest.full_name}</b>
              </p>
            </div>
            <dl className="m-0 w-full border-y border-line text-base leading-[22px]">
              <div className="flex items-baseline justify-between gap-4 py-3.5">
                <dt className="text-muted">Số người tham gia</dt>
                <dd className="m-0 text-right font-bold tabular-nums">{guest.actual_party_size || guest.party_size || 1} người</dd>
              </div>
            </dl>
            <p className="m-0 text-base leading-6 text-muted">
              Vui lòng vào khu vực workshop. Chúc anh/chị buổi trải nghiệm vui vẻ!
            </p>
          </div>
        )}

        {/* ───── Step: error ───── */}
        {step === "error" && (
          <div role="alert" className="flex flex-1 flex-col gap-4">
            <h1 className="m-0 text-[28px] font-extrabold leading-8 tracking-[-0.03em] text-navy">Chưa mở được trang check-in</h1>
            <p className="m-0 text-base leading-6 text-ink">{errMsg}</p>
            <a href="/" className={`${linkBtn} mt-auto`}>
              Về trang chính
            </a>
          </div>
        )}

        {/* ───── Step: wrong_workshop ───── */}
        {step === "wrong_workshop" && (
          <div className="flex flex-1 flex-col gap-6">
            <p className="m-0 text-base leading-6 text-ink">
              Số <b className="tabular-nums">{phone}</b> đang đăng ký <b>&quot;{otherWorkshop}&quot;</b>.
            </p>
            <p className="m-0 rounded-md bg-surface-muted px-4 py-3 text-base leading-6 text-ink">
              Bạn có muốn đăng ký và check-in workshop <b>{workshop?.name}</b> không?
            </p>
            <div className="mt-auto flex flex-col gap-3">
              <button
                type="button"
                autoFocus
                onClick={() => { setErrMsg(""); setRegName(""); setRegActual(1); setStep("register"); }}
                className={primaryBtn}
              >
                Có, đăng ký workshop này
              </button>
              <button
                type="button"
                onClick={resetKiosk}
                className={`flex min-h-12 w-full items-center justify-center rounded-md border border-border-strong bg-white px-4 text-base font-semibold text-ink transition-[background-color] ${ease} hover:bg-surface-muted focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-link`}
              >
                Không, thử số khác
              </button>
              <p className="m-0 pt-1 text-center text-sm leading-5 text-muted">Nếu muốn chuyển đăng ký từ workshop khác sang, vui lòng đến quầy để nhân viên hỗ trợ.</p>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
