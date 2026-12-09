"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useWebSocket } from "@/hooks/useWebSocket";
import { api, getWorkshopBySlug } from "@/lib/api";
import QrDisplay from "@/components/QrDisplay";
import Link from "next/link";

// Phụ thuộc hoàn toàn vào query param `w` ở runtime nên không prerender.
export const dynamic = "force-dynamic";

const WELCOME_MS = 10000;

interface Workshop {
  id: string;
  name: string;
  slug: string;
  event_date?: string;
  location?: string;
}

/** Định dạng ngày về dạng dd/mm/yyyy. Trả về "—" nếu không hợp lệ. */
function formatEventDate(v?: string): string {
  if (!v) return "—";
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
}

/** Lời chào mặc định do máy chủ gửi kèm; đã có chữ "Chào mừng" ở trên nên thay bằng lời mời ngồi. */
const STOCK_MESSAGE = "Chào mừng anh/chị đến với Workshop";

/** Cỡ chữ tiêu đề lớn (đơn vị --u ≈ 1vw trên màn 16:9) theo độ dài, để tên dài vẫn nằm gọn trong khung. */
function headlineSize(text: string): string {
  const n = text.trim().length;
  if (n <= 18) return "calc(var(--u) * 7.8)";
  if (n <= 28) return "calc(var(--u) * 6.4)";
  if (n <= 42) return "calc(var(--u) * 5.2)";
  return "calc(var(--u) * 4.4)";
}

export default function WelcomePage() {
  return (
    <Suspense
      fallback={
        <main className="fixed inset-0 flex items-center justify-center bg-navy font-sans">
          <div className="text-lg text-[#D6E2EA]">Đang tải…</div>
        </main>
      }
    >
      <WelcomeInner />
    </Suspense>
  );
}

function WelcomeInner() {
  const sp = useSearchParams();
  const slug = sp.get("w") || "";

  const [workshop, setWorkshop] = useState<Workshop | null>(null);
  const [welcome, setWelcome] = useState<{ name: string; message: string } | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ok" | "notfound">("loading");
  const timerRef = useRef<any>(null);

  // Tải workshop theo slug.
  useEffect(() => {
    if (!slug) {
      setLoadState("notfound");
      return;
    }
    (async () => {
      try {
        const w = await getWorkshopBySlug(slug);
        if (!w || !w.id) {
          setLoadState("notfound");
          return;
        }
        setWorkshop(w);
        setLoadState("ok");
      } catch {
        setLoadState("notfound");
      }
    })();
  }, [slug]);

  // WebSocket: chỉ nhận event đúng workshop hiện tại
  const wsWorkshopId = workshop?.id || "";
  const { connected } = useWebSocket(wsWorkshopId, (data: any) => {
    if (data?.type === "welcome" && data.workshop_id && data.workshop_id === wsWorkshopId) {
      if (data.display_name) {
        setWelcome({ name: data.display_name, message: data.display_message || "" });
        clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setWelcome(null), WELCOME_MS);
      }
    }
  });

  // Polling fallback cho latest welcome, lọc theo workshop_id.
  useEffect(() => {
    if (!workshop) return;
    const wid = workshop.id;
    if (connected) return;
    let lastEventId: string | null = null;
    let isInitial = true;
    const poll = async () => {
      try {
        const res = await api<any>(`/checkin/welcome/latest?workshop_id=${encodeURIComponent(wid)}`, { background: true });
        if (res && res.id) {
          if (isInitial) {
            isInitial = false;
            lastEventId = res.id;
            const diff = Date.now() - new Date(res.created_at).getTime();
            if (diff < WELCOME_MS) {
              setWelcome({ name: res.display_name, message: res.display_message || "" });
              clearTimeout(timerRef.current);
              timerRef.current = setTimeout(() => setWelcome(null), WELCOME_MS);
            }
            return;
          }
          if (res.id !== lastEventId) {
            lastEventId = res.id;
            setWelcome({ name: res.display_name, message: res.display_message || "" });
            clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => setWelcome(null), WELCOME_MS);
          }
        }
      } catch (err) {
        console.error("Failed to poll latest welcome:", err);
      }
    };
    poll();
    const interval = setInterval(poll, 3000);
    return () => clearInterval(interval);
  }, [connected, workshop]);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  // Không slug hoặc slug không tồn tại → render nội dung not-found inline.
  if (!welcome && loadState === "notfound") {
    return (
      <main className="fixed inset-0 flex items-center justify-center bg-navy p-6 font-sans">
        <div className="w-full max-w-md rounded-lg bg-white p-8 text-center text-ink">
          <img src="/brand/lermao-logo.png" alt="Logo LerMao" width={72} height={69} className="mx-auto mb-4 h-[69px] w-[72px] object-contain" />
          <h1 className="mb-2 text-2xl font-extrabold leading-8 tracking-[-0.02em] text-navy">
            Không tìm thấy trang Welcome
          </h1>
          <p className="mb-6 text-[15px] leading-6 text-muted">
            Trang Welcome cần một workshop hợp lệ. Vui lòng mở URL dạng
            <br />
            <code className="font-mono font-semibold text-navy">/welcome?w=&lt;slug&gt;</code>
            <br />
            do quản trị viên cung cấp.
          </p>
          <Link
            href="/"
            className="inline-flex min-h-12 items-center justify-center rounded-md bg-brand px-6 text-base font-bold text-ink transition-[background-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-brand-accent focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-link motion-reduce:transition-none"
          >
            Về trang chủ
          </Link>
        </div>
      </main>
    );
  }

  // Đang tải workshop → render nhẹ
  if (loadState !== "ok" || !workshop) {
    return (
      <main className="fixed inset-0 flex items-center justify-center bg-navy font-sans">
        <div className="text-lg text-[#D6E2EA]">Đang tải…</div>
      </main>
    );
  }

  // Có khách vừa check-in → chào tên khách; không có → chào chung cho workshop. Cùng một bố cục.
  const dateLabel = formatEventDate(workshop.event_date);
  const place = workshop.location ? workshop.location.split(",")[0].trim() : "";
  // Tên workshop thường đã chứa ngày; không lặp lại. Khi chưa có khách, tên đã là tiêu đề lớn nên dòng meta bỏ tên.
  const showDate = dateLabel !== "—" && !workshop.name.includes(dateLabel);
  const metaLine = [welcome ? workshop.name : "", showDate ? dateLabel : "", place].filter(Boolean).join(" · ");
  const guestMessage = welcome && welcome.message.trim() && welcome.message.trim() !== STOCK_MESSAGE
    ? welcome.message.trim()
    : "Mời anh/chị vào chỗ ngồi. Chúc buổi workshop thật vui.";
  const headline = welcome ? welcome.name : workshop.name;

  return (
    <div className="welcome-root">
      <div className="welcome-block welcome-block-crimson" aria-hidden="true" />
      <div className="welcome-block welcome-block-gold" aria-hidden="true" />

      <header className="welcome-head">
        <img src="/brand/lermao-logo.png" alt="Logo LerMao" className="welcome-logo" />
        <span className="welcome-meta">{metaLine}</span>
      </header>

      <main className="welcome-main" aria-live="polite">
        <span className="welcome-script">{welcome ? "Chào mừng" : "Chào mừng anh/chị"}</span>
        <h1
          key={welcome ? `guest:${welcome.name}` : "idle"}
          className="welcome-name"
          style={{ fontSize: headlineSize(headline) }}
        >
          {headline}
        </h1>
        <p className="welcome-sub">
          {welcome
            ? guestMessage
            : "Quét mã bên phải để tự check-in, chỉ cần số điện thoại đã đăng ký."}
        </p>
      </main>

      <aside className="welcome-qr" aria-label="Mã QR tự check-in">
        <div className="welcome-qr-code">
          <QrDisplay workshopSlug={workshop.slug} size={600} showUrl={false} />
        </div>
        <span className="welcome-qr-caption">Quét để tự check-in</span>
      </aside>

      <style>{`
        body:has(.welcome-root) { zoom: 1; overflow: hidden; }
        .welcome-root {
          /* 1u ≈ 1vw trên màn 16:9; co theo cạnh hẹp hơn để mọi tỉ lệ màn đều không tràn. */
          --u: min(1vw, 1.7778vh);
          position: fixed;
          inset: 0;
          overflow: hidden;
          background: #162D3C;
          color: #FFFFFF;
          font-family: Montserrat, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Arial, sans-serif;
        }
        .welcome-block {
          position: absolute;
          right: calc(var(--u) * -2.08);
          width: calc(var(--u) * 32.3);
          border-radius: 10px;
        }
        .welcome-block-crimson {
          top: calc(var(--u) * -2.08);
          height: calc(var(--u) * 18.75);
          background: #DD2746;
        }
        .welcome-block-gold {
          bottom: calc(var(--u) * -2.08);
          height: calc(var(--u) * 33.3);
          background: #F6B31F;
        }
        .welcome-head {
          position: absolute;
          left: calc(var(--u) * 6.25);
          top: calc(var(--u) * 4.17);
          max-width: calc(var(--u) * 58);
          display: flex;
          align-items: center;
          gap: calc(var(--u) * 1.04);
        }
        .welcome-logo {
          height: calc(var(--u) * 3.75);
          width: auto;
          flex: none;
        }
        .welcome-meta {
          min-width: 0;
          overflow: hidden;
          white-space: nowrap;
          text-overflow: ellipsis;
          font-size: calc(var(--u) * 1.46);
          line-height: 1.3;
          font-weight: 700;
          color: #D6E2EA;
        }
        .welcome-main {
          position: absolute;
          left: calc(var(--u) * 6.25);
          top: calc(var(--u) * 15.6);
          bottom: calc(var(--u) * 5.2);
          width: calc(var(--u) * 56.25);
          display: flex;
          flex-direction: column;
          justify-content: center;
          gap: calc(var(--u) * 1.25);
          overflow: hidden;
        }
        .welcome-script {
          font-family: "SVN Cookies", Montserrat, cursive;
          font-weight: 400;
          font-size: calc(var(--u) * 5);
          line-height: 1.1;
          color: #F6B31F;
        }
        .welcome-name {
          margin: 0;
          font-weight: 800;
          line-height: 0.98;
          letter-spacing: -0.045em;
          color: #FFFFFF;
          text-wrap: balance;
          overflow-wrap: anywhere;
          animation: welcome-rise 240ms cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .welcome-sub {
          margin: 0;
          font-size: calc(var(--u) * 2.08);
          line-height: 1.3;
          font-weight: 500;
          color: #D6E2EA;
          white-space: pre-line;
          display: -webkit-box;
          -webkit-line-clamp: 3;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        .welcome-qr {
          position: absolute;
          right: calc(var(--u) * 5.2);
          bottom: calc(var(--u) * 5.2);
          width: calc(var(--u) * 21.9);
          padding: calc(var(--u) * 1.67);
          border-radius: 10px;
          background: #FFFFFF;
          color: #162D3C;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: calc(var(--u) * 1.04);
        }
        .welcome-qr-code { width: calc(var(--u) * 15.6); }
        .welcome-qr-code > div > div {
          max-width: none !important;
          padding: 0;
          border: 0;
          border-radius: 0;
        }
        .welcome-qr-caption {
          font-size: calc(var(--u) * 1.67);
          line-height: 1.2;
          font-weight: 800;
          text-align: center;
        }
        @keyframes welcome-rise {
          from { opacity: 0; transform: translateY(calc(var(--u) * 1.25)); }
          to { opacity: 1; transform: none; }
        }
        @media (prefers-reduced-motion: reduce) {
          .welcome-name { animation: none; }
        }
      `}</style>
    </div>
  );
}
