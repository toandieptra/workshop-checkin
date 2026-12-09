"use client";

import { useState } from "react";
import QRCode from "react-qr-code";
import { Alert, Bang, Check, Clock, Gift, Info, Lock, Mail, Phone } from "./icons";
import { ddmm, hhmm, telHref, validPhone, type GiftResult, type PublicSurvey, type Submission, type SurveyItem } from "@/lib/survey-public";

export const MASCOT = "/brand/lermao-logo.png";
const HERO = "/survey/hero-default.jpg";

function itemThumb(item: SurveyItem | undefined) {
  const img = item?.images[0];
  return img ? { src: img.thumb || img.src, pos: `center ${img.focus_y}%` } : null;
}

/** Dải navy đầu trang dùng chung: logo + dòng nhỏ, tiêu đề trắng, chữ phụ xanh nhạt. */
function NavyHead({ line, sub, title, help, status }: {
  line?: React.ReactNode; sub?: React.ReactNode; title: React.ReactNode; help?: React.ReactNode; status?: React.ReactNode;
}) {
  return (
    <header className="lm-head">
      <div className="lm-head-inner lm-head-narrow">
        <div className="lm-head-top">
          <img className="lm-head-logo" src={MASCOT} alt="Logo LerMao" width={40} height={38} />
          {(line || sub) && (
            <div className="lm-head-who">
              {line && <span>{line}</span>}
              {sub && <span>{sub}</span>}
            </div>
          )}
        </div>
        {status}
        <h1 className="lm-head-title">{title}</h1>
        {help && <p className="lm-head-help">{help}</p>}
      </div>
    </header>
  );
}

export function ContactCard({ hotline, email }: { hotline: string; email: string }) {
  if (!hotline && !email) return null;
  return (
    <div className="lm-contact">
      <h2 className="lm-contact-title">Cần hỗ trợ?</h2>
      {hotline && (
        <a href={telHref(hotline)} style={{ fontSize: 16, fontWeight: 700, color: "#000", textDecoration: "none" }}><Phone />Hotline {hotline}</a>
      )}
      {email && (
        <a href={`mailto:${email}`} style={{ fontSize: 15, fontWeight: 600, wordBreak: "break-all" }}><Mail />{email}</a>
      )}
    </div>
  );
}

export function InvalidScreen({ path, hotline }: { path: string; hotline?: string }) {
  return (
    <main className="lm-state">
      <NavyHead
        status={<span className="lm-state-status"><Alert size={16} color="#d6e2ea" />Không tìm thấy workshop</span>}
        title="Gấu LerMao chưa tìm thấy phiếu này"
      />
      <div className="lm-body lm-narrow">
        <p className="lm-state-text">Đường dẫn có thể bị thiếu ký tự hoặc mã QR đã cũ. Vui lòng quét lại mã QR tại bàn workshop.</p>
        <code style={{ display: "block", width: "100%", padding: "10px 12px", borderRadius: 8, background: "#f5f5f5", fontSize: 13, color: "#4a5863", wordBreak: "break-all" }}>…{path}</code>
        <div className="lm-boxed">
          <b>Cách khắc phục nhanh</b>
          <span>1. Quét lại QR bằng camera điện thoại.</span>
          <span>2. Hỏi nhân viên LerMao tại quầy để lấy link mới.</span>
        </div>
        {hotline && <a href={telHref(hotline)} className="lm-btn lm-btn-secondary lm-btn-block">Gọi hotline {hotline}</a>}
      </div>
    </main>
  );
}

export function LoadingScreen() {
  return (
    <main className="lm-loading lm-narrow" aria-busy="true">
      <img src={MASCOT} alt="" width={96} height={92} style={{ objectFit: "contain" }} />
      <span className="lm-sr">Đang tải khảo sát…</span>
      <div className="lm-skeleton" style={{ width: "70%", height: 20 }} />
      <div className="lm-skeleton" style={{ width: "50%", height: 14 }} />
    </main>
  );
}

export function ClosedScreen({ data, likedCount, onViewLiked, notOpen }: {
  data: PublicSurvey; likedCount: number; onViewLiked?: () => void; notOpen?: boolean;
}) {
  const s = data.survey;
  const closedAt = data.closed_at || data.closes_at;
  return (
    <main className="lm-state">
      <NavyHead
        line={s.title}
        status={<span className="lm-state-status"><Lock color="#d6e2ea" />{notOpen ? "Chưa mở nhận phiếu" : "Đã đóng nhận phiếu"}</span>}
        title={notOpen ? "Khảo sát chưa bắt đầu" : "Workshop đã kết thúc"}
      />
      <div className="lm-body lm-narrow">
        {notOpen ? (
          <p className="lm-state-text">
            <b>{s.title}</b> sẽ mở nhận góp ý{data.opens_at ? ` lúc ${hhmm(data.opens_at)} ngày ${ddmm(data.opens_at)}` : " khi workshop bắt đầu"}. Hẹn gặp anh/chị!
          </p>
        ) : (
          <p className="lm-state-text">
            <b>{s.title}</b> đã dừng nhận góp ý{closedAt ? ` lúc ${hhmm(closedAt)} ngày ${ddmm(closedAt)}` : ""}. Cảm ơn anh/chị đã ghé!
          </p>
        )}
        {!notOpen && likedCount > 0 && (
          <div className="lm-boxed lm-boxed-muted">
            <b>Anh/chị có {likedCount} món đã thích chưa gửi</b>
            <span>Phiếu nháp không còn gửi được, nhưng team vẫn muốn nghe. Gọi hotline hoặc gửi email bên dưới.</span>
            {onViewLiked && (
              <button type="button" onClick={onViewLiked} className="lm-btn-ghost" style={{ alignSelf: "flex-start", padding: 0 }}>Xem lại món đã thích (chỉ xem)</button>
            )}
          </div>
        )}
        {s.hotline && <a href={telHref(s.hotline)} className="lm-btn lm-btn-primary lm-btn-block">Gọi hotline {s.hotline}</a>}
        {s.email && <a href={`mailto:${s.email}`} style={{ minHeight: 44, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 600 }}>{s.email}</a>}
      </div>
    </main>
  );
}

export function IdentifyScreen({ data, busy, serverError, onStart }: {
  data: PublicSurvey; busy: boolean; serverError: string | null;
  onStart: (phone: string) => void;
}) {
  const s = data.survey;
  const [phone, setPhone] = useState("");
  const [tried, setTried] = useState(false);
  const [touched, setTouched] = useState<{ phone?: boolean }>({});
  const showPhone = tried || touched.phone;
  const phoneErr = showPhone && !validPhone(phone)
    ? (phone.trim() ? "Số điện thoại chưa đúng, kiểm tra lại 10 số, bắt đầu bằng 0." : "Nhập số điện thoại để team phản hồi sau workshop.") : "";
  const errorCount = tried && !validPhone(phone) ? 1 : 0;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!validPhone(phone)) { document.getElementById("lm-phone")?.focus(); return; }
    onStart(phone.trim());
  };
  const timeLabel = data.state === "open" && s.event_time ? `Đang diễn ra · ${s.event_time}` : data.state === "open" ? "Đang mở nhận phiếu" : "";

  return (
    <main className="lm-page">
      <div className="lm-hero">
        <img src={s.hero_image_url || HERO} alt="Các ly đồ uống LerMao" />
      </div>
      <NavyHead
        line={s.brand_line || s.workshop_name || undefined}
        sub={timeLabel ? <span className="lm-live"><span className="lm-live-dot" aria-hidden="true" />{timeLabel}</span> : undefined}
        title={s.title}
        help={s.tagline || undefined}
      />
      <form className="lm-body lm-narrow" onSubmit={submit} noValidate>
        {errorCount > 0 ? (
          <div role="alert" className="lm-alert"><Alert /><span><b>Còn {errorCount} thông tin cần bổ sung</b> để team ghi nhận lựa chọn của anh/chị.</span></div>
        ) : s.greeting ? <p className="lm-greeting">{s.greeting}</p> : null}
        {serverError && <div role="alert" className="lm-alert"><Alert /><span>{serverError}</span></div>}
        <div className="lm-field">
          <label htmlFor="lm-phone" className="lm-label">Số điện thoại đã đăng ký <span className="lm-req">*</span></label>
          <input id="lm-phone" className="lm-input" type="tel" inputMode="tel" autoComplete="tel" placeholder="09xx xxx xxx" value={phone} maxLength={20}
            onChange={(e) => setPhone(e.target.value)} onBlur={() => setTouched((t) => ({ ...t, phone: tried || t.phone }))}
            aria-invalid={phoneErr ? "true" : "false"} aria-describedby={["lm-phone-help", phoneErr ? "lm-phone-err" : ""].join(" ").trim()} />
          {phoneErr && <span id="lm-phone-err" role="alert" className="lm-field-error"><Bang />{phoneErr}</span>}
          {s.phone_helper && <div id="lm-phone-help" className="lm-helper"><Info /><span>{s.phone_helper}</span></div>}
        </div>
        <button type="submit" className="lm-btn lm-btn-primary" style={{ marginTop: 4, minHeight: 56 }} disabled={busy} aria-busy={busy}>
          {busy ? "Đang mở phiếu…" : "Bắt đầu trải nghiệm"}
        </button>
        <p className="lm-fineprint">Không cần tạo tài khoản · Lựa chọn được lưu tự động</p>
      </form>
    </main>
  );
}

export function ResumeScreen({ data, name, favorites, adjCount, savedAt, onContinue, onFinish, onReset }: {
  data: PublicSurvey; name: string; favorites: SurveyItem[]; adjCount: number; savedAt: string | null;
  onContinue: () => void; onFinish: () => void; onReset: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const shown = favorites.slice(0, 5);
  return (
    <main className="lm-state">
      <NavyHead
        line={data.survey.title}
        title={`Chào lại ${name}!`}
        help="Mọi lựa chọn vẫn còn nguyên. Tiếp tục thử món và chạm tim nhé."
      />
      <div className="lm-body lm-narrow" style={{ flex: "1 1 auto" }}>
        <div className="lm-card">
          <div className="lm-card-head">
            <b style={{ fontSize: 16 }}>Tiến độ của anh/chị</b>
            {savedAt && <span style={{ fontSize: 13, color: "var(--ink-secondary)" }}>Lưu lần cuối {hhmm(savedAt)}</span>}
          </div>
          {shown.length > 0 && (
            <div className="lm-thumbs">
              {shown.map((it) => {
                const t = itemThumb(it);
                const tint = data.groups.find((g) => g.key === it.group)?.tint || "#f5f5f5";
                return t ? <img key={it.key} className="lm-thumb52" src={t.src} alt="" style={{ objectPosition: t.pos, background: tint }} />
                  : <span key={it.key} className="lm-thumb52" style={{ background: tint }} />;
              })}
              {favorites.length > 5 && <span className="lm-thumb-more">+{favorites.length - 5}</span>}
            </div>
          )}
          <dl className="lm-stats">
            <div><dt>món đã thích</dt><dd style={{ color: "var(--crimson)" }}>{favorites.length}</dd></div>
            <div><dt>tính từ</dt><dd>{adjCount}</dd></div>
            <div><dt>chưa gửi</dt><dd>Nháp</dd></div>
          </dl>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10, paddingTop: 4 }}>
          <button type="button" className="lm-btn lm-btn-primary" style={{ minHeight: 56 }} onClick={onContinue}>Tiếp tục thử món</button>
          <button type="button" className="lm-btn lm-btn-secondary" onClick={onFinish}>Đi tới Hoàn tất &amp; gửi</button>
          {confirming ? (
            <div className="lm-boxed" role="alertdialog" aria-label="Xác nhận bắt đầu phiếu mới">
              <b>Xoá phiếu nháp của {name} trên máy này?</b>
              <span style={{ color: "var(--ink-secondary)" }}>Các món đã thích và góp ý chưa gửi sẽ bị xoá.</span>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="lm-btn-soft" onClick={() => setConfirming(false)}>Giữ lại</button>
                <button type="button" className="lm-btn-outline-link" style={{ borderColor: "var(--danger)", color: "var(--danger)" }} onClick={onReset}>Xoá &amp; bắt đầu lại</button>
              </div>
            </div>
          ) : (
            <button type="button" className="lm-btn-ghost" style={{ alignSelf: "center", fontWeight: 600 }} onClick={() => setConfirming(true)}>
              Không phải {name}? Bắt đầu phiếu mới
            </button>
          )}
        </div>
        <p style={{ margin: "auto 0 0", paddingTop: 20, fontSize: 13, lineHeight: "20px", color: "var(--ink-secondary)", textAlign: "center" }}>
          Phiếu được lưu cho tới khi gửi. Mở lại đúng đường dẫn này trên điện thoại để tiếp tục.
        </p>
      </div>
    </main>
  );
}

/** Dòng trạng thái quà ở cuối thẻ QR. */
function GiftStatusLine({ gift, usable }: { gift: GiftResult; usable: boolean }) {
  if (gift.status === "redeemed") return <div className="lm-gift-status" data-tone="success"><Check size={16} />Đã nhận quà{gift.redeemed_at ? ` lúc ${hhmm(gift.redeemed_at)}` : ""}</div>;
  if (gift.status === "expired") return <div className="lm-gift-status"><Lock size={16} />Mã nhận quà đã hết hạn</div>;
  if (gift.status === "revoked") return <div className="lm-gift-status" data-tone="danger"><Alert size={16} />Mã nhận quà đã bị thu hồi</div>;
  if (usable) {
    return (
      <div className="lm-gift-status">
        <Clock />Chưa nhận quà{gift.expires_at ? ` · Hạn dùng đến ${hhmm(gift.expires_at)} ngày ${ddmm(gift.expires_at)}` : ""}
      </div>
    );
  }
  return null;
}

export function ThanksScreen({ data, name, phoneMasked, submission, localGift, reissuing, reissueError, onReissue, onCompanion }: {
  data: PublicSurvey; name: string; phoneMasked: string; submission: Submission;
  localGift: { qr: string; code: string } | null; reissuing: boolean; reissueError: string | null; onReissue: () => void;
  onCompanion: () => void;
}) {
  const s = data.survey;
  const gift = submission.gift;
  const qr = gift.qr || localGift?.qr;
  const code = gift.code || localGift?.code;
  const usable = gift.variant === "gift" && (gift.status === "issued" || !gift.status);
  return (
    <main className="lm-thanks">
      <div className="lm-narrow" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <div className="lm-thanks-head">
          <img src={MASCOT} alt="Gấu LerMao" width={96} height={92} style={{ objectFit: "contain" }} />
          <h1>Cảm ơn anh/chị!</h1>
          {s.thank_you && <p>{s.thank_you}</p>}
        </div>

        {gift.variant === "gift" && (
          <div role="region" aria-label="Phiếu nhận quà" className="lm-panel lm-gift-card">
            <div className="lm-gift-title">
              <Gift color="#162d3c" />
              <span>{usable ? "Đưa mã này cho nhân viên để nhận quà" : "Phiếu nhận quà"}</span>
            </div>
            {usable && (
              <p className="lm-gift-help">
                {gift.instructions || "Nhân viên tại quầy LerMao sẽ quét mã QR bên dưới. Mỗi phiếu nhận quà 1 lần."}
              </p>
            )}
            {usable && qr && (
              <div className="lm-qr" aria-label="Mã QR nhận quà">
                <QRCode value={qr} size={208} level="M" fgColor="#162d3c" />
              </div>
            )}
            {usable && code && (
              <div className="lm-code">
                <span>Mã nhập tay</span>
                <b className="lm-gift-code">{code}</b>
              </div>
            )}
            {usable && !qr && (
              <div className="lm-boxed lm-boxed-muted">
                <span>Thiết bị này chưa lưu mã QR (có thể do xoá dữ liệu trình duyệt).</span>
                <button type="button" className="lm-btn lm-btn-navy" onClick={onReissue} disabled={reissuing}>
                  {reissuing ? "Đang tạo mã…" : "Hiển thị lại mã nhận quà"}
                </button>
                {reissueError && <span role="alert" style={{ color: "var(--danger)", fontWeight: 600 }}>{reissueError}</span>}
              </div>
            )}
            <GiftStatusLine gift={gift} usable={usable} />
            <dl className="lm-gift-grid">
              <dt>Quà tặng</dt><dd>{gift.gift_name}</dd>
              <dt>Khách</dt><dd>{name} · {phoneMasked}</dd>
              <dt>Đã thích / sao</dt><dd>{submission.favorite_count} món{submission.rating ? ` · ${submission.rating}/5 sao` : ""}</dd>
              <dt>Gửi lúc</dt><dd>{hhmm(submission.submitted_at)} · {ddmm(submission.submitted_at)} · {s.title}</dd>
            </dl>
          </div>
        )}

        {gift.variant === "ineligible" && (
          <div role="region" aria-label="Thông tin quà tặng" className="lm-panel">
            <b style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 16 }}><Info />Phiếu đã được ghi nhận</b>
            <span style={{ fontSize: 15, lineHeight: "22px" }}>
              {gift.reason === "expired"
                  ? "Chương trình quà tặng của workshop đã kết thúc."
                  : "Phiếu này chưa kèm quà tặng. Nếu cần hỗ trợ, vui lòng liên hệ nhân viên LerMao tại quầy."}
            </span>
          </div>
        )}

        {(submission.remaining ?? 0) > 0 && (
          <div className="lm-boxed">
            <b>Còn {submission.remaining} phiếu cho khách đi cùng</b>
            <span>Số điện thoại này đã check-in {submission.quota} khách. Mỗi người làm một phiếu và nhận một phần quà.</span>
            {usable ? (
              <span style={{ color: "var(--ink-secondary)" }}>Nhận quà cho phiếu này trước (mã QR ở trên sẽ không hiện lại sau khi mở phiếu mới).</span>
            ) : (
              <button type="button" className="lm-btn lm-btn-navy" style={{ minHeight: 56 }} onClick={onCompanion}>Làm phiếu cho người đi cùng</button>
            )}
          </div>
        )}

        <ContactCard hotline={s.hotline} email={s.email} />
        {s.signature && <p style={{ margin: 0, fontSize: 15, lineHeight: "22px", fontStyle: "italic", textAlign: "center" }}>{s.signature}</p>}
        <span className="lm-locked">
          <Lock color="#162d3c" />Đã gửi lúc {hhmm(submission.submitted_at)} · phiếu đã khoá chỉnh sửa
        </span>
      </div>
    </main>
  );
}
