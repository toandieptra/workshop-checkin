import Link from "next/link";

export default function Home() {
  const links = [
    { href: "/admin", title: "Quản trị", desc: "Khách mời, workshop, form đăng ký, khảo sát và quà tặng" },
    { href: "/welcome", title: "Màn hình chào", desc: "Mở trên TV tại sự kiện để khách quét mã tự check-in" },
    { href: "/admin/thong-ke", title: "Thống kê", desc: "Tổng hợp khách theo workshop, nguồn và mô hình kinh doanh" },
  ];
  return (
    <main className="flex min-h-[var(--admin-vh)] flex-col items-center justify-center gap-10 bg-brand-gold px-5 py-12 text-navy">
      <div className="flex flex-col items-center gap-4 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element -- logo tĩnh */}
        <img src="/brand/lermao-logo.png" alt="Logo LerMao" className="h-24 w-24 object-contain" />
        <h1 className="text-[clamp(2.25rem,6vw,3.5rem)] font-extrabold leading-none tracking-tight">LerMao Workshop</h1>
        <p className="max-w-md text-lg font-medium">Quản lý đăng ký, check-in và quà tặng cho các buổi workshop của Hi Sweetie Việt Nam.</p>
      </div>
      <nav aria-label="Lối vào" className="flex w-full max-w-md flex-col overflow-hidden rounded-lg bg-white">
        {links.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className="flex min-h-[72px] flex-col justify-center gap-1 border-b border-line px-5 py-4 transition-colors last:border-b-0 hover:bg-cyan-50"
          >
            <span className="text-lg font-bold text-navy">{l.title}</span>
            <span className="text-sm text-muted">{l.desc}</span>
          </Link>
        ))}
      </nav>
    </main>
  );
}
