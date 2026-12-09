"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useOutsidePointerDown } from "@/hooks/useOutsidePointerDown";
import { useAuth, type AuthUser } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/lib/permissions";
import { roleLabel } from "@/lib/roles";

const ITEMS = [
  { href: "/admin", label: "Khách mời", permission: PERMISSIONS.guestsView },
  { href: "/admin/workshop", label: "Workshop", permission: PERMISSIONS.workshopsView },
  { href: "/admin/forms", label: "Form đăng ký", permission: PERMISSIONS.formsView },
  { href: "/admin/thong-ke", label: "Thống kê", permission: PERMISSIONS.reportsView },
  { href: "/admin/khao-sat", label: "Khảo sát", permission: PERMISSIONS.surveysView },
];

function userDisplayName(user: AuthUser | null): string {
  return (user?.name || user?.display_name || user?.email || (user?.username as string | undefined) || "Tài khoản").trim();
}

function userSubtitle(user: AuthUser | null): string {
  if (!user) return "";
  if (user.account_type === "checkin_guest") return `Khách check-in · ${(user.username as string | undefined) || ""}`.trim();
  return [user.email, user.role ? roleLabel(user.role) : ""].filter(Boolean).join(" · ");
}

function UserAvatar({ user, size = "sm" }: { user: AuthUser | null; size?: "sm" | "md" }) {
  const [broken, setBroken] = useState(false);
  const dimension = size === "md" ? "h-10 w-10 text-sm" : "h-8 w-8 text-xs";
  const name = userDisplayName(user);
  const words = name.split(/\s+/).filter(Boolean);
  const initials = (words.length > 1 ? words[0][0] + words[words.length - 1][0] : name.slice(0, 2)).toLocaleUpperCase("vi");
  if (user?.avatar_url && !broken) {
    // eslint-disable-next-line @next/next/no-img-element -- ảnh đại diện từ Lark, không qua tối ưu ảnh của Next.
    return <img src={user.avatar_url} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={`${dimension} shrink-0 rounded-full object-cover ring-1 ring-white/30`} />;
  }
  return <span aria-hidden className={`${dimension} grid shrink-0 place-items-center rounded-full bg-brand-gold font-extrabold text-navy`}>{initials}</span>;
}

const ICONS: Record<string, JSX.Element> = {
  "/admin": <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.6c2 .7 3.2 2.5 3.6 5.4" /></>,
  "/admin/workshop": <><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  "/admin/forms": <><path d="M6 3.5h9l3.5 3.5v13.5H6z" /><path d="M9 11h6M9 15h6" /></>,
  "/admin/thong-ke": <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  "/admin/khao-sat": <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />,
  "/admin/san-pham": <><path d="M7 3.5h10l-1 17H8z" /><path d="M7.5 9h9" /></>,
  "/admin/cai-dat": <><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" /></>,
};

function NavIcon({ href }: { href: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5 shrink-0">
      {ICONS[href]}
    </svg>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/admin" className="flex items-center gap-2.5 rounded-md text-white">
      {/* eslint-disable-next-line @next/next/no-img-element -- logo tĩnh nhỏ */}
      <img src="/brand/lermao-logo.png" alt="" width={40} height={38} className={compact ? "h-8 w-8 object-contain" : "h-10 w-10 object-contain"} />
      <span className={`whitespace-nowrap font-extrabold tracking-tight ${compact ? "text-base" : "text-[17px]"}`}>LerMao Workshop</span>
    </Link>
  );
}

/** Tên + avatar người đăng nhập; bấm mở menu chứa thông tin tài khoản và nút đăng xuất. */
function UserMenu() {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  useOutsidePointerDown(ref, useCallback(() => setOpen(false), []), open);
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); buttonRef.current?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  const name = userDisplayName(user);

  return (
    <div ref={ref} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Tài khoản ${name}`}
        className={`flex min-h-12 w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors ${open ? "bg-navy-2" : "hover:bg-navy-2"}`}
      >
        <UserAvatar user={user} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-white">{name}</span>
          <span className="block truncate text-xs text-[#b9c8d3]">{user?.role ? roleLabel(user.role) : userSubtitle(user)}</span>
        </span>
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={`h-4 w-4 shrink-0 text-[#b9c8d3] transition-transform ${open ? "" : "rotate-180"}`}><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <div role="menu" aria-label="Tài khoản" className="absolute bottom-full left-0 z-30 mb-2 w-72 overflow-hidden rounded-lg border border-line bg-surface text-ink shadow-lg">
          <div className="flex items-center gap-3 border-b border-line px-4 py-3">
            <UserAvatar user={user} size="md" />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-ink">{name}</div>
              <div className="truncate text-xs text-muted">{userSubtitle(user)}</div>
            </div>
          </div>
          <div className="p-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => { setOpen(false); void logout(); }}
              className="flex min-h-10 w-full items-center gap-2 rounded-md px-3 text-left text-sm font-semibold text-error hover:bg-error/10"
            >
              <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" /><path d="m10 17-5-5 5-5" /><path d="M5 12h12" /></svg>
              Đăng xuất
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function isActive(pathname: string, href: string) {
  return pathname === href || (href !== "/admin" && pathname.startsWith(href));
}

export default function AdminNav() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const { user, can, canInAnyWorkshop, logout } = useAuth();
  const items = [
    ...ITEMS.filter((item) => canInAnyWorkshop(item.permission) || (item.permission === PERMISSIONS.workshopsView && can(PERMISSIONS.workshopsCreate))),
    ...(can(PERMISSIONS.catalogView) || can(PERMISSIONS.catalogManage) ? [{ href: "/admin/san-pham", label: "Sản phẩm", permission: PERMISSIONS.catalogView }] : []),
    ...(can(PERMISSIONS.usersView) || can(PERMISSIONS.connectionsView) || can(PERMISSIONS.zbsView) || can(PERMISSIONS.zaloTemplatesView)
      ? [{ href: "/admin/cai-dat", label: "Cài đặt", permission: PERMISSIONS.connectionsView }]
      : []),
  ];

  // Đóng drawer khi đổi route.
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [menuOpen]);

  if (pathname === "/admin/login") return null;

  return (
    <>
      {/* Desktop: sidebar navy cố định bên trái. */}
      <aside className="sticky top-0 z-20 hidden h-[var(--admin-vh)] w-60 shrink-0 flex-col gap-8 bg-navy px-4 py-6 md:flex">
        <div className="px-2"><Brand /></div>
        <nav aria-label="Điều hướng quản trị" className="flex flex-col gap-1">
          {items.map((it) => {
            const active = isActive(pathname, it.href);
            return (
              <Link
                key={it.href}
                href={it.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-11 items-center gap-3 rounded-md px-3 text-sm transition-colors ${
                  active ? "bg-brand font-bold text-ink" : "font-semibold text-[#e3ebf1] hover:bg-navy-2 hover:text-white"
                }`}
              >
                <NavIcon href={it.href} />
                {it.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto border-t border-navy-3 pt-3">
          <UserMenu />
        </div>
      </aside>

      {/* Điện thoại: thanh trên cùng + drawer. */}
      <header className="sticky top-0 z-20 bg-navy md:hidden">
        <div className="flex h-14 items-center justify-between px-4">
          <Brand compact />
          <button
            aria-label={menuOpen ? "Đóng menu" : "Mở menu"}
            aria-expanded={menuOpen}
            aria-controls="admin-mobile-navigation"
            onClick={() => setMenuOpen((v) => !v)}
            className="-mr-2 grid h-11 w-11 place-items-center rounded-md text-white active:bg-navy-2"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              {menuOpen ? (
                <>
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </>
              ) : (
                <>
                  <line x1="3" y1="6" x2="21" y2="6" />
                  <line x1="3" y1="12" x2="21" y2="12" />
                  <line x1="3" y1="18" x2="21" y2="18" />
                </>
              )}
            </svg>
          </button>
        </div>

        {menuOpen && (
          <>
            <div className="fixed inset-0 top-14 z-10 bg-black/40" onClick={() => setMenuOpen(false)} aria-hidden />
            <nav id="admin-mobile-navigation" aria-label="Điều hướng quản trị" className="fixed inset-x-0 top-14 z-20 border-b border-navy-3 bg-navy text-white">
              <div className="flex items-center gap-3 border-b border-navy-3 px-5 py-3">
                <UserAvatar user={user} size="md" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{userDisplayName(user)}</div>
                  <div className="truncate text-xs text-[#b9c8d3]">{userSubtitle(user)}</div>
                </div>
              </div>
              <ul className="flex flex-col gap-1 px-3 py-2">
                {items.map((it) => {
                  const active = isActive(pathname, it.href);
                  return (
                    <li key={it.href}>
                      <Link
                        href={it.href}
                        aria-current={active ? "page" : undefined}
                        className={`flex min-h-[44px] items-center gap-3 rounded-md px-3 text-sm ${
                          active ? "bg-brand font-bold text-ink" : "font-semibold text-[#e3ebf1] active:bg-navy-2"
                        }`}
                      >
                        <NavIcon href={it.href} />
                        {it.label}
                      </Link>
                    </li>
                  );
                })}
                <li className="mt-1 border-t border-navy-3 pt-1">
                  <button
                    onClick={() => void logout()}
                    className="flex min-h-[44px] w-full items-center rounded-md px-3 text-left text-sm font-semibold text-[#ffb3c0]"
                  >
                    Đăng xuất
                  </button>
                </li>
              </ul>
            </nav>
          </>
        )}
      </header>
    </>
  );
}
