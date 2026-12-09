"use client";

import { Suspense, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { useAdminLoading } from "@/contexts/AdminLoadingContext";
import { trackedFetch } from "@/lib/pending-actions";

function safeRedirect(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || /[\u0000-\u001f\u007f]/.test(value)) return "/admin";
  try {
    const url = new URL(value, "https://local.invalid");
    if (url.origin !== "https://local.invalid" || url.pathname === "/admin/login") return "/admin";
    return url.pathname + url.search + url.hash;
  } catch { return "/admin"; }
}

function AdminLoginForm() {
  const search = useSearchParams();
  const [submitting, setSubmitting] = useState<"lark" | "password" | null>(null);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const { status, error, refresh } = useAuth();
  const { begin } = useAdminLoading();
  const redirectTo = safeRedirect(search?.get("redirect") || null);

  useEffect(() => { if (status === "authenticated") window.location.replace(redirectTo); }, [status, redirectTo]);

  const larkLogin = () => {
    if (submitting) return;
    const endPending = begin();
    setSubmitting("lark");
    window.location.assign("/api/auth/lark/login?return_to=" + encodeURIComponent(redirectTo));
    window.setTimeout(() => { endPending(); setSubmitting(null); }, 15000);
  };

  const passwordLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting("password");
    setLoginError("");
    const endPending = begin();
    try {
      const response = await trackedFetch("/api/auth/login", {
        method: "POST", credentials: "include", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(typeof payload?.detail === "string" ? payload.detail : "Không thể đăng nhập. Vui lòng kiểm tra username/email và mật khẩu.");
      }
      setPassword("");
      await refresh();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : "Đăng nhập thất bại. Vui lòng thử lại.");
    } finally { setSubmitting(null); endPending(); }
  };

  const errorText = loginError || error || (search?.get("error") ? "Đăng nhập thất bại. Vui lòng thử lại hoặc liên hệ quản trị viên." : "");
  const inputClass = "mt-1.5 min-h-12 w-full rounded-md border border-border-strong bg-white px-3.5 text-base text-ink focus:border-brand-link focus:outline-none focus:ring-2 focus:ring-brand-link/25 disabled:opacity-60";

  return <div className="flex w-full max-w-[400px] flex-col gap-6">
    <div className="flex flex-col gap-2">
      <h1 className="text-[38px] font-extrabold leading-[46px] tracking-tight text-navy">Đăng nhập</h1>
      <p className="text-base text-muted">Nhân viên Hi Sweetie dùng tài khoản Lark.</p>
    </div>
    {errorText && <div role="alert" className="rounded-md border border-error/30 bg-error/10 p-3 text-sm font-medium text-error">{errorText}</div>}
    <button type="button" onClick={larkLogin} disabled={Boolean(submitting) || status === "loading"} className="flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-md bg-brand px-4 text-base font-bold text-ink transition-colors hover:bg-brand-accent disabled:opacity-60">
      <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5"><path d="M4 12l7-7 9 3-7 7z" /><path d="M11 5l2 10" /></svg>
      {submitting === "lark" ? "Đang chuyển đến Lark…" : "Đăng nhập bằng Lark"}
    </button>
    <div className="flex items-center gap-4 text-sm text-muted"><span className="h-px flex-1 bg-line" />hoặc tài khoản riêng<span className="h-px flex-1 bg-line" /></div>
    <form onSubmit={passwordLogin} className="flex flex-col gap-4">
      <label htmlFor="login-identifier" className="block text-sm font-semibold text-ink">Email hoặc tên đăng nhập
        <input id="login-identifier" type="text" required autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254} value={identifier} onChange={(event) => setIdentifier(event.target.value)} disabled={Boolean(submitting)} className={inputClass} />
      </label>
      <label htmlFor="login-password" className="block text-sm font-semibold text-ink">Mật khẩu
        <input id="login-password" type="password" required maxLength={128} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} disabled={Boolean(submitting)} className={inputClass} />
      </label>
      <button type="submit" disabled={Boolean(submitting) || status === "loading"} className="min-h-[52px] w-full rounded-md border border-navy bg-white px-4 text-base font-bold text-navy transition-colors hover:bg-surface-muted disabled:opacity-60">{submitting === "password" ? "Đang đăng nhập…" : "Đăng nhập"}</button>
    </form>
    <p className="text-sm leading-[22px] text-muted">Tài khoản khách check-in chỉ dùng được trong khung giờ đã cấp. Liên hệ quản trị viên nếu cần đặt lại mật khẩu.</p>
  </div>;
}

export default function AdminLoginPage() {
  return <div className="flex min-h-[var(--admin-vh)] bg-white">
    <section aria-hidden className="hidden w-[min(600px,42vw)] shrink-0 flex-col justify-between bg-brand-gold p-12 lg:flex">
      <div className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- logo tĩnh */}
        <img src="/brand/lermao-logo.png" alt="" className="h-14 w-14 object-contain" />
        <span className="text-2xl font-extrabold tracking-tight text-navy">LerMao Workshop</span>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- minh hoạ tĩnh */}
      <img src="/brand/lermao-fruits.webp" alt="" className="mx-auto w-full max-w-[480px] object-contain" />
      <p className="max-w-[440px] text-lg font-semibold leading-[26px] text-navy">Quản lý khách mời, check-in và quà tặng cho mọi buổi workshop.</p>
    </section>
    <main className="flex flex-1 flex-col items-center justify-center gap-8 px-5 py-10">
      <div className="flex items-center gap-3 lg:hidden">
        {/* eslint-disable-next-line @next/next/no-img-element -- logo tĩnh */}
        <img src="/brand/lermao-logo.png" alt="" className="h-12 w-12 object-contain" />
        <span className="text-xl font-extrabold tracking-tight text-navy">LerMao Workshop</span>
      </div>
      <Suspense fallback={<div className="p-6 text-center text-sm text-muted">Đang tải…</div>}><AdminLoginForm /></Suspense>
    </main>
  </div>;
}
