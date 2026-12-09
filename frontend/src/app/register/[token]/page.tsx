"use client";
import { useEffect, useRef, useState } from "react";
import {
  getPublicRegistrationForm,
  submitPublicRegistrationForm,
  type RegistrationFormPublic,
} from "@/lib/api";
import { GUEST_SOURCE_OPTIONS } from "@/lib/guest-sources";
import { formatEventDateTime, shortLocation } from "@/lib/date-format";
import QRCode from "react-qr-code";
import "./landing-form.css";

// Trang phụ thuộc token ở runtime → không prerender tĩnh.
export const dynamic = "force-dynamic";

type Step = "loading" | "form" | "success" | "error" | "closed";

// Regex SĐT thô: số, khoảng trắng, +, -, (), . — 9-15 ký tự.
const PHONE_RE = /^[\d\s\-+().]{9,15}$/;

function normalizePhone(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("84") && d.length >= 11) d = "0" + d.slice(2);
  return d;
}

export default function RegisterPage({
  params,
  searchParams,
}: {
  params: { token: string };
  searchParams?: { workshop?: string; embedded?: string; theme?: string };
}) {
  const token = params.token;
  const embedded = searchParams?.embedded === "1";
  const landingTheme = embedded && searchParams?.theme === "landing";
  const lockedWorkshopId = searchParams?.workshop || "";

  useEffect(() => {
    if (!landingTheme) return;
    const previous = document.body.style.background;
    document.body.style.background = "#FFFFFF";
    return () => { document.body.style.background = previous; };
  }, [landingTheme]);

  const [form, setForm] = useState<RegistrationFormPublic | null>(null);
  const [step, setStep] = useState<Step>("loading");
  const [errMsg, setErrMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [registrationStatus, setRegistrationStatus] = useState<"pending" | "confirmed">("pending");

  // Fields
  const [workshopId, setWorkshopId] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [partySize, setPartySize] = useState(1);
  const [businessModel, setBusinessModel] = useState("");
  const [source, setSource] = useState("");
  const [sourceDetail, setSourceDetail] = useState("");

  // Field-level errors
  const [errWorkshop, setErrWorkshop] = useState("");
  const [errName, setErrName] = useState("");
  const [errPhone, setErrPhone] = useState("");
  const [errParty, setErrParty] = useState("");
  const [errBusinessModel, setErrBusinessModel] = useState("");
  const [errSource, setErrSource] = useState("");
  const workshopRef = useRef<HTMLSelectElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const partyRef = useRef<HTMLInputElement>(null);
  const businessModelRef = useRef<HTMLSelectElement>(null);
  const sourceRef = useRef<HTMLSelectElement>(null);
  const sourceDetailRef = useRef<HTMLInputElement>(null);

  const BUSINESS_MODEL_OPTIONS = [
    "Đang kinh doanh cà phê / trà sữa",
    "Cung cấp dịch vụ đào tạo, setup quán",
    "Công ty / Hộ kinh doanh cung cấp nguyên liệu",
    "Đang chuẩn bị mở quán",
    "Đối tác hợp tác thương hiệu",
    "Khác",
  ];

  useEffect(() => {
    if (!token) {
      setErrMsg("Thiếu mã form. Vui lòng kiểm tra lại link.");
      setStep("error");
      return;
    }
    (async () => {
      try {
        const f = await getPublicRegistrationForm(token);
        setForm(f);
        const ws = f.workshops?.length
          ? f.workshops
          : f.workshop_id
          ? [{ id: f.workshop_id, name: f.workshop_name, event_date: f.workshop_event_date, event_time: f.workshop_event_time, location: f.workshop_location }]
          : [];
        const lockedWorkshop = ws.find((workshop) => workshop.id === lockedWorkshopId);
        setWorkshopId(lockedWorkshop?.id || (ws.length === 1 ? ws[0].id : ""));
        setStep(f.is_active ? "form" : "closed");
      } catch {
        setErrMsg("Form không tồn tại hoặc đã bị xoá.");
        setStep("error");
      }
    })();
  }, [lockedWorkshopId, token]);

  useEffect(() => {
    if (!embedded || window.parent === window) return;
    // Đo body thay vì documentElement: documentElement bị kéo giãn theo chiều
    // cao iframe nên chiều cao báo về không bao giờ co lại được.
    const notifyHeight = () => window.parent.postMessage({
      type: "registration-form-height",
      height: Math.ceil(document.body.getBoundingClientRect().height),
    }, window.location.origin);
    notifyHeight();
    const observer = new ResizeObserver(notifyHeight);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, [embedded, errMsg, source, step]);

  useEffect(() => {
    if (!embedded) return;
    const onReset = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.data?.type !== "registration-reset") return;
      setFullName("");
      setPhone("");
      setPartySize(1);
      setBusinessModel("");
      setSource("");
      setSourceDetail("");
      setErrWorkshop("");
      setErrName("");
      setErrPhone("");
      setErrParty("");
      setErrBusinessModel("");
      setErrSource("");
      setErrMsg("");
      const opts = form?.workshops?.length
        ? form.workshops
        : form?.workshop_id
        ? [{ id: form.workshop_id }]
        : [];
      setWorkshopId(lockedWorkshopId || (opts.length === 1 ? opts[0].id : ""));
      setStep("form");
    };
    window.addEventListener("message", onReset);
    return () => window.removeEventListener("message", onReset);
  }, [embedded, lockedWorkshopId, form]);

  const validate = (): boolean => {
    let ok = true;
    if (!workshopId) {
      setErrWorkshop("Vui lòng chọn workshop.");
      ok = false;
    } else setErrWorkshop("");

    if (!fullName.trim()) {
      setErrName("Vui lòng nhập họ và tên.");
      ok = false;
    } else setErrName("");

    if (!phone.trim()) {
      setErrPhone("Vui lòng nhập số điện thoại.");
      ok = false;
    } else if (!PHONE_RE.test(phone.trim()) || normalizePhone(phone).length < 9 || normalizePhone(phone).length > 11) {
      setErrPhone("Số điện thoại không hợp lệ.");
      ok = false;
    } else setErrPhone("");

    if (!partySize || partySize < 1) {
      setErrParty("Số khách đăng ký phải lớn hơn hoặc bằng 1.");
      ok = false;
    } else setErrParty("");

    if (!businessModel.trim() || !BUSINESS_MODEL_OPTIONS.includes(businessModel)) {
      setErrBusinessModel("Vui lòng chọn mô hình kinh doanh.");
      ok = false;
    } else setErrBusinessModel("");

    if (!source || !GUEST_SOURCE_OPTIONS.includes(source as typeof GUEST_SOURCE_OPTIONS[number])) {
      setErrSource("Vui lòng chọn nguồn thông tin Workshop.");
      ok = false;
    } else if (source === "Khác" && !sourceDetail.trim()) {
      setErrSource("Vui lòng ghi rõ nguồn thông tin.");
      ok = false;
    } else setErrSource("");

    if (!ok) {
      const target = !workshopId ? workshopRef.current
        : !fullName.trim() ? nameRef.current
        : !phone.trim() || !PHONE_RE.test(phone.trim()) || normalizePhone(phone).length < 9 || normalizePhone(phone).length > 11 ? phoneRef.current
        : !partySize || partySize < 1 ? partyRef.current
        : !businessModel.trim() || !BUSINESS_MODEL_OPTIONS.includes(businessModel) ? businessModelRef.current
        : source === "Khác" && !sourceDetail.trim() ? sourceDetailRef.current
        : sourceRef.current;
      requestAnimationFrame(() => target?.focus());
    }
    return ok;
  };

  const submit = async () => {
    if (busy) return;
    if (!validate()) return;
    setBusy(true);
    setErrMsg("");
    try {
      const result = await submitPublicRegistrationForm(token, {
        workshop_id: workshopId,
        full_name: fullName.trim(),
        phone: normalizePhone(phone),
        party_size: Math.max(1, Math.floor(partySize) || 1),
        business_model: businessModel.trim() || undefined,
        source,
        source_detail: source === "Khác" ? sourceDetail.trim() : undefined,
      });
      setRegistrationStatus(result.registration_status);
      setStep("success");
      if (embedded && window.parent !== window) {
        window.parent.postMessage({
          type: "registration-success",
          zaloGroupUrl: selectedZaloGroupUrl,
          status: result.registration_status,
          fullName: fullName.trim(),
        }, window.location.origin);
      }
    } catch (e: any) {
      if (e?.message?.includes("410")) {
        setStep("closed");
      } else {
        setErrMsg("Lỗi đăng ký: " + (e?.message || "vui lòng thử lại"));
      }
    } finally {
      setBusy(false);
    }
  };

  const workshopOptions: Array<RegistrationFormPublic["workshops"][number]> = form?.workshops?.length ? form.workshops : form ? [{
    id: form.workshop_id,
    name: form.workshop_name,
    event_date: form.workshop_event_date,
    event_time: form.workshop_event_time,
    location: form.workshop_location,
    zalo_group_url: form.zalo_group_url,
    auto_confirm_registration: true,
  }] : [];
  const selectedWorkshop = workshopOptions.find((w) => w.id === workshopId) || workshopOptions[0];
  const selectedZaloGroupUrl = selectedWorkshop?.zalo_group_url || form?.zalo_group_url || "";

  const chosenWorkshop = workshopOptions.find((w) => w.id === workshopId) || (workshopOptions.length === 1 ? workshopOptions[0] : undefined);
  const headerTitle = chosenWorkshop?.name || "Đăng ký workshop";
  const headerMeta = chosenWorkshop
    ? [
        chosenWorkshop.event_date || chosenWorkshop.event_time
          ? formatEventDateTime(chosenWorkshop.event_date, chosenWorkshop.event_time, true)
          : "",
        shortLocation(chosenWorkshop.location),
      ].filter(Boolean).join(" · ")
    : "";

  return (
    <main data-theme={landingTheme ? "landing" : undefined} className={landingTheme ? "landing-registration bg-white font-sans text-navy" : embedded ? "bg-white font-sans text-navy" : "min-h-screen bg-white font-sans text-navy"}>
      {!embedded && (
        <header className="bg-brand-gold text-navy">
          <div className="mx-auto w-full max-w-6xl px-5 pb-6 pt-5 sm:px-8 sm:pb-12 sm:pt-8">
            <div className="flex items-center justify-between gap-4">
              <img src="/brand/lermao-logo.png" alt="Logo LerMao" width={44} height={42} className="h-[42px] w-11 object-contain sm:h-[54px] sm:w-14" />
              <a href="tel:0973123230" aria-label="Gọi hotline 0973 123 230" className="inline-flex min-h-[44px] items-center text-sm font-semibold text-navy underline underline-offset-4 transition-[color] duration-[160ms] motion-reduce:transition-none ease-[cubic-bezier(0.22,1,0.36,1)] hover:text-[#0d1d28] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy">
                Hotline: 0973 123 230
              </a>
            </div>
            <h1 className="mt-3 max-w-4xl break-words text-[28px] font-extrabold leading-8 tracking-[-0.03em] sm:mt-6 sm:text-5xl sm:leading-[1.05]">
              {headerTitle}
            </h1>
            {headerMeta && <p className="mt-3 text-sm font-semibold leading-5 sm:text-lg sm:leading-7">{headerMeta}</p>}
          </div>
        </header>
      )}

      <div className={embedded ? "w-full" : "mx-auto grid w-full max-w-6xl gap-10 px-5 py-6 sm:px-8 sm:py-10 lg:grid-cols-[minmax(0,1fr)_minmax(320px,0.72fr)] lg:items-start"}>
        <div className={embedded ? "relative w-full bg-white" : "relative w-full max-w-[640px] lg:rounded-lg lg:border lg:border-line lg:p-8"}>
          {step === "loading" && (
            <div className={`space-y-5 py-6 ${embedded ? "px-5 sm:px-8" : ""}`} aria-busy="true">
              <div>
                <div className="h-7 w-3/4 rounded-md bg-surface-muted" />
                <div className="mt-3 h-4 w-full rounded-md bg-surface-muted" />
              </div>
              <div className="space-y-4">
                {[0, 1, 2, 3].map((item) => (
                  <div key={item} className="h-12 rounded-md border border-line bg-surface-muted" />
                ))}
              </div>
              <div className="text-sm font-medium text-muted">Đang kiểm tra link đăng ký…</div>
            </div>
          )}

          {step === "form" && (
            <>
              {!landingTheme && (embedded ? (
                <div className="border-b border-line px-5 pb-4 pt-5 text-center sm:px-8">
                  <h1 className="text-2xl font-extrabold leading-tight tracking-[-0.02em] text-navy">Đăng ký tham gia Workshop</h1>
                  <p className="mt-2 text-sm leading-6 text-muted">
                    Vui lòng để lại thông tin chính xác để đội ngũ Hi Sweetie Việt Nam xác nhận suất tham dự.
                  </p>
                </div>
              ) : (
                <div>
                  <h2 className="text-2xl font-extrabold leading-tight tracking-[-0.02em] text-navy">Thông tin đăng ký</h2>
                  <p className="mt-2 text-sm leading-6 text-muted">
                    Vui lòng để lại thông tin chính xác để đội ngũ Hi Sweetie Việt Nam xác nhận suất tham dự.
                  </p>
                </div>
              ))}

              {form?.greeting && (
                <div className={`mt-5 whitespace-pre-line rounded-md border border-line bg-surface-muted p-4 text-sm leading-6 text-navy ${embedded ? "mx-5 sm:mx-8" : ""}`}>
                  {form.greeting}
                </div>
              )}

              {errMsg && (
                <div role="alert" className={`mt-5 rounded-md border border-error/40 bg-error/10 p-4 text-sm font-semibold text-error ${embedded ? "mx-5 sm:mx-8" : ""}`}>
                  {errMsg}
                </div>
              )}

              <form className={`${embedded ? "px-5 pb-6 pt-5 sm:px-8 sm:pb-8 sm:pt-8" : "mt-6"} space-y-5`} onSubmit={(event) => { event.preventDefault(); void submit(); }} noValidate>
                <div hidden={!(workshopOptions.length > 1 && !lockedWorkshopId) && !errWorkshop}>
                  {workshopOptions.length > 1 && !lockedWorkshopId ? <>
                    <label htmlFor="registration-workshop" className={LABEL_CLS}>Workshop <span className="text-crimson">*</span></label>
                    <select
                      id="registration-workshop" name="workshop" required ref={workshopRef}
                      value={workshopId}
                      onChange={(e) => setWorkshopId(e.target.value)}
                      aria-invalid={Boolean(errWorkshop)} aria-describedby={errWorkshop ? "registration-workshop-error" : undefined}
                      className={SELECT_CLS}
                    >
                      <option value="" disabled>Chọn workshop</option>
                      {workshopOptions.map((w) => <option key={w.id} value={w.id}>{w.name}{w.event_date || w.event_time ? " · " + formatEventDateTime(w.event_date, w.event_time) : ""}</option>)}
                    </select>
                  </> : <input type="hidden" id="registration-workshop" name="workshop" value={workshopId} ref={workshopRef as unknown as React.RefObject<HTMLInputElement>} />}
                  {errWorkshop && <div id="registration-workshop-error" role="alert" className={ERROR_CLS}>{errWorkshop}</div>}
                </div>

                <div>
                  <label htmlFor="registration-name" className={LABEL_CLS}>
                    Họ và tên <span className="text-crimson">*</span>
                  </label>
                  <input
                    id="registration-name" name="name" required autoComplete="name" ref={nameRef}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Nguyễn Văn A"
                    aria-invalid={Boolean(errName)} aria-describedby={errName ? "registration-name-error" : undefined}
                    className={FIELD_CLS}
                  />
                  {errName && <div id="registration-name-error" role="alert" className={ERROR_CLS}>{errName}</div>}
                </div>

                <div>
                  <label htmlFor="registration-phone" className={LABEL_CLS}>
                    Số điện thoại <span className="text-crimson">*</span>
                  </label>
                  <input
                    id="registration-phone" name="phone" type="tel" inputMode="tel" required autoComplete="tel" ref={phoneRef}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0909 123 456"
                    aria-invalid={Boolean(errPhone)} aria-describedby={`registration-phone-hint${errPhone ? " registration-phone-error" : ""}`}
                    className={`${FIELD_CLS} tabular-nums`}
                  />
                  <div id="registration-phone-hint" className={HINT_CLS}>Dùng để xác nhận suất tham dự.</div>
                  {errPhone && <div id="registration-phone-error" role="alert" className={ERROR_CLS}>{errPhone}</div>}
                </div>

                <div>
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <label htmlFor="registration-party" className="block text-sm font-semibold leading-5 text-ink">
                        Số khách <span className="text-crimson">*</span>
                      </label>
                      <div id="registration-party-hint" className="mt-0.5 text-sm leading-5 text-muted">Số người tham dự.</div>
                    </div>
                    <div className="flex shrink-0 items-center overflow-hidden rounded-md border border-border-strong bg-white transition-[border-color,box-shadow] duration-[160ms] motion-reduce:transition-none ease-[cubic-bezier(0.22,1,0.36,1)] focus-within:border-brand-link focus-within:ring-2 focus-within:ring-brand-link">
                      <button
                        type="button"
                        aria-label="Giảm số khách"
                        disabled={partySize <= 1}
                        onClick={() => setPartySize((value) => Math.max(1, value - 1))}
                        className={STEPPER_BTN_CLS}
                      >
                        −
                      </button>
                      <input
                        id="registration-party" name="partySize" type="number" inputMode="numeric" required ref={partyRef}
                        min={1}
                        value={partySize}
                        onChange={(e) => setPartySize(Math.max(1, parseInt(e.target.value, 10) || 1))}
                        aria-describedby="registration-party-hint"
                        className="h-12 w-11 min-w-0 border-0 bg-transparent px-0 text-center text-lg font-bold tabular-nums text-ink focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                      />
                      <button
                        type="button"
                        aria-label="Tăng số khách"
                        onClick={() => setPartySize((value) => value + 1)}
                        className={STEPPER_BTN_CLS}
                      >
                        +
                      </button>
                    </div>
                  </div>
                  {errParty && <div className={ERROR_CLS}>{errParty}</div>}
                </div>

                <div>
                  <label htmlFor="registration-business-model" className={LABEL_CLS}>
                    Mô hình kinh doanh <span className="text-crimson">*</span>
                  </label>
                  <select
                    id="registration-business-model" name="businessModel" required ref={businessModelRef}
                    value={businessModel}
                    onChange={(e) => setBusinessModel(e.target.value)}
                    aria-invalid={Boolean(errBusinessModel)}
                    className={SELECT_CLS}
                  >
                    <option value="" disabled>
                      Chọn mô hình phù hợp
                    </option>
                    {BUSINESS_MODEL_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  {errBusinessModel && <div className={ERROR_CLS}>{errBusinessModel}</div>}
                </div>

                <div>
                  <label htmlFor="registration-source" className={LABEL_CLS}>
                    Bạn biết workshop qua đâu? <span className="text-crimson">*</span>
                  </label>
                  <select
                    id="registration-source" name="source" required ref={sourceRef}
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                    aria-invalid={Boolean(errSource)}
                    className={SELECT_CLS}
                  >
                    <option value="" disabled>Chọn nguồn thông tin</option>
                    {GUEST_SOURCE_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                  {source === "Khác" && (
                    <input
                      id="registration-source-detail" name="sourceDetail" aria-label="Ghi rõ nguồn thông tin" required ref={sourceDetailRef}
                      value={sourceDetail}
                      onChange={(e) => setSourceDetail(e.target.value)}
                      placeholder="Vui lòng ghi rõ"
                      className={`mt-3 ${FIELD_CLS}`}
                    />
                  )}
                  {errSource && <div className={ERROR_CLS}>{errSource}</div>}
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className={`mt-1 ${PRIMARY_BTN_CLS}`}
                >
                  {busy ? "Đang gửi đăng ký..." : landingTheme ? "Giữ chỗ tham gia" : embedded ? "Nhận vé Miễn phí ngay" : "Gửi đăng ký"}
                </button>

                <p className="text-center text-sm leading-5 text-muted">
                  Hi Sweetie Việt Nam chỉ sử dụng thông tin này để xác nhận workshop và hỗ trợ khách tham dự.
                </p>
              </form>
            </>
          )}

          {step === "success" && (
            selectedZaloGroupUrl ? (
              <div className={`py-8 text-center ${embedded ? "px-5 sm:px-8" : ""}`}>
                <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-brand-gold">
                  <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="#162D3C" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </div>
                <h2 className="mt-5 text-[28px] font-extrabold leading-8 tracking-[-0.03em] text-navy">Đăng ký thành công!</h2>
                <p className="mt-3 text-base font-semibold leading-6 text-navy">Vui lòng tham gia Group Zalo để nhận:</p>
                <ul className="mx-auto mt-4 max-w-[340px] text-left">
                  {ZALO_BENEFITS.map((item) => (
                    <li key={item} className="flex gap-3 border-t border-line py-2.5 text-sm leading-6 text-navy last:border-b">
                      <svg viewBox="0 0 24 24" className="mt-0.5 h-5 w-5 shrink-0 text-crimson" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M5 12.5l4.5 4.5L19 7.5" />
                      </svg>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <div className="mx-auto mt-6 hidden w-fit rounded-lg border border-line bg-white p-3 sm:grid" aria-label="Mã QR tham gia Group Zalo">
                  <QRCode value={selectedZaloGroupUrl} size={150} bgColor="#ffffff" fgColor="#162D3C" level="M" />
                </div>
                <a
                  href={selectedZaloGroupUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={`mt-6 ${PRIMARY_BTN_CLS}`}
                >
                  Tham gia Group Zalo ngay
                </a>
                <p className="mt-3 text-sm leading-5 text-muted">
                  Công thức, slide và media của chương trình sẽ được cập nhật trực tiếp trong Zalo Group.
                </p>
              </div>
            ) : (
              <StateCard
                padded={embedded}
                tone={registrationStatus === "confirmed" ? "success" : "warning"}
                label={registrationStatus === "confirmed" ? "Đã xác nhận" : "Chờ xác nhận"}
                title={registrationStatus === "confirmed" ? "Đăng ký thành công" : "Đăng ký đã được tiếp nhận"}
                description={registrationStatus === "confirmed"
                  ? [
                      `Cảm ơn ${fullName.trim() || "quý khách"} đã đăng ký tham gia workshop.`,
                      "Suất tham dự của bạn đã được xác nhận.",
                      "Thông tin xác nhận đã được gửi qua Zalo. Vui lòng kiểm tra tin nhắn để biết thêm chi tiết.",
                    ]
                  : [
                      `Cảm ơn ${fullName.trim() || "quý khách"} đã đăng ký tham gia workshop.`,
                      "Thông tin đăng ký của bạn đã được tiếp nhận và đang chờ xác nhận từ ban tổ chức.",
                      "Bạn sẽ nhận được thông báo qua Zalo ngay khi đăng ký được xác nhận.",
                    ]}
                details={[
                  ["Workshop", selectedWorkshop?.name || "—"],
                  ["Số khách đăng ký", String(Math.max(1, Math.floor(partySize) || 1))],
                ]}
              />
            )
          )}

          {step === "closed" && (
            <StateCard
              padded={embedded}
              tone="warning"
              label="Form đã đóng"
              title="Workshop hiện chưa nhận đăng ký"
              description="Form đăng ký này hiện đã đóng hoặc chưa được mở. Vui lòng liên hệ ban tổ chức để được hỗ trợ thông tin workshop phù hợp."
              details={[["Hotline", "0973 123 230"], ["Thương hiệu", "Hi Sweetie Việt Nam"]]}
            />
          )}

          {step === "error" && (
            <StateCard
              padded={embedded}
              tone="error"
              label="Không thể tải form"
              title="Link đăng ký không khả dụng"
              description={errMsg || "Vui lòng kiểm tra lại link đăng ký hoặc liên hệ ban tổ chức để được hỗ trợ."}
              details={[["Hotline", "0973 123 230"], ["Đường dẫn", "/register/:token"]]}
            />
          )}
        </div>

        {!embedded && step === "form" && selectedWorkshop && (
          <aside className="hidden rounded-lg bg-surface-muted p-8 lg:block" aria-label="Thông tin workshop">
            <h2 className="break-words text-2xl font-extrabold leading-tight tracking-[-0.02em] text-navy">{selectedWorkshop.name}</h2>
            <dl className="mt-5 border-t border-line">
              {(selectedWorkshop.event_date || selectedWorkshop.event_time) && (
                <div className="border-b border-line py-3">
                  <dt className="text-sm font-semibold text-muted">Thời gian</dt>
                  <dd className="mt-0.5 text-base font-semibold text-navy">{formatEventDateTime(selectedWorkshop.event_date, selectedWorkshop.event_time, true)}</dd>
                </div>
              )}
              {selectedWorkshop.location && (
                <div className="border-b border-line py-3">
                  <dt className="text-sm font-semibold text-muted">Địa điểm</dt>
                  <dd className="mt-0.5 text-base font-semibold text-navy">{selectedWorkshop.location}</dd>
                </div>
              )}
            </dl>
            {selectedZaloGroupUrl && (
              <div className="mt-8" aria-label="Group Zalo Workshop">
                <h3 className="text-lg font-bold text-navy">Group Zalo Workshop</h3>
                <p className="mt-2 text-sm leading-6 text-[#3D4B55]">Tham gia group ngay để kết nối và nhận lịch trình, công thức, slide và media sự kiện.</p>
                <div className="mt-5 flex items-center gap-5">
                  <div className="grid shrink-0 place-items-center rounded-lg border border-line bg-white p-3" aria-label="Mã QR tham gia Group Zalo">
                    <QRCode value={selectedZaloGroupUrl} size={116} bgColor="#ffffff" fgColor="#162D3C" level="M" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm leading-6 text-[#3D4B55]">Quét mã QR hoặc nhấn nút để tham gia.</p>
                    <a href={selectedZaloGroupUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-[44px] items-center justify-center rounded-md border border-navy px-5 text-sm font-bold text-navy transition-[background-color,color] duration-[160ms] motion-reduce:transition-none ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-navy hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-link focus-visible:ring-offset-2">
                      Mở Group Zalo
                    </a>
                  </div>
                </div>
              </div>
            )}
          </aside>
        )}
      </div>
    </main>
  );
}

const LABEL_CLS = "mb-2 block text-sm font-semibold leading-5 text-ink";
const FIELD_BASE_CLS = "h-12 w-full min-w-0 rounded-md border border-border-strong bg-white text-base font-medium text-ink transition-[border-color,box-shadow] duration-[160ms] motion-reduce:transition-none ease-[cubic-bezier(0.22,1,0.36,1)] focus:border-brand-link focus:outline-none focus:ring-2 focus:ring-brand-link aria-[invalid=true]:border-error";
const FIELD_CLS = `${FIELD_BASE_CLS} px-4 placeholder:text-muted`;
const SELECT_CLS = `${FIELD_BASE_CLS} px-3`;
const HINT_CLS = "mt-1.5 text-sm leading-5 text-muted";
const ERROR_CLS = "mt-1.5 text-sm font-semibold leading-5 text-error";
const STEPPER_BTN_CLS = "grid h-12 w-12 place-items-center text-[22px] font-medium text-ink transition-[background-color] duration-[160ms] motion-reduce:transition-none ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-surface-muted focus-visible:bg-surface-muted focus-visible:outline-none disabled:cursor-not-allowed disabled:text-[#A7B1B8] disabled:hover:bg-transparent";
const PRIMARY_BTN_CLS = "flex min-h-[56px] w-full items-center justify-center rounded-md bg-navy px-5 text-lg font-bold text-white transition-[background-color] duration-[160ms] motion-reduce:transition-none ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-[#0d1d28] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-link focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-muted";
const ZALO_BENEFITS = [
  "Thông báo & lịch trình Workshop",
  "Bộ công thức sau chương trình",
  "Slide & tài liệu chia sẻ",
  "Hình ảnh, video & media sự kiện",
];

function StateCard({
  tone,
  label,
  title,
  description,
  details,
  padded = false,
}: {
  tone: "success" | "warning" | "error";
  label: string;
  title: string;
  description: string | string[];
  details: Array<[string, string]>;
  padded?: boolean;
}) {
  const toneClass = {
    success: "text-success",
    warning: "text-warning",
    error: "text-error",
  }[tone];

  return (
    <div className={`py-6 text-center sm:py-8 ${padded ? "px-5 sm:px-8" : ""}`}>
      <h2 className="text-[28px] font-extrabold leading-8 tracking-[-0.03em] text-navy">
        {title}
      </h2>
      <p className={`mt-2 text-sm font-semibold leading-5 ${toneClass}`}>{label}</p>
      <div className="mx-auto mt-4 max-w-md space-y-2 text-base leading-7 text-[#3D4B55]">
        {(Array.isArray(description) ? description : [description]).map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
      </div>
      <dl className="mt-6 border-t border-line text-left">
        {details.map(([name, value]) => (
          <div key={name} className="border-b border-line py-3">
            <dt className="text-sm font-semibold leading-5 text-muted">{name}</dt>
            {name === "Hotline" ? (
              <dd className="mt-0.5">
                <a href="tel:0973123230" className="inline-flex min-h-[44px] items-center text-base font-semibold text-brand-link underline underline-offset-4 hover:text-navy">{value}</a>
              </dd>
            ) : (
              <dd className="mt-0.5 text-base font-semibold text-navy">{value}</dd>
            )}
          </div>
        ))}
      </dl>
    </div>
  );
}
