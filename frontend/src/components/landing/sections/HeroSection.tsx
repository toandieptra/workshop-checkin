"use client";

import { useEffect, useRef } from "react";
import RegistrationButton from "../RegistrationButton";
import { DEFAULT_HERO_IMAGE, type LandingHero } from "../types";

export interface HeroMeta {
  date?: string;
  time?: string;
  location?: string;
  format?: string;
}

interface HeroSectionProps {
  hero: LandingHero;
  meta: HeroMeta;
  onRegister: () => void;
}

const MASCOT_IMAGE = "/brand/lermao-fruits.webp";
const MASCOT_ALT = "Gấu LerMao giữa các loại trái cây";

/**
 * Tách tiêu đề thành phần chính + một cụm biểu cảm (SVN Cookies) ở nửa sau,
 * theo dấu phẩy / hai chấm / gạch nối có khoảng trắng đầu tiên. Không tách được
 * thì trả về nguyên tiêu đề.
 */
function splitTitle(title: string): [string, string | null] {
  const match = title.match(/^(.*?\S)(\s*[,:]\s+|\s+[–—-]\s+)(\S[\s\S]*)$/);
  if (!match) return [title, null];
  const [, head, separator, tail] = match;
  if (tail.trim().length < 3 || tail.length > 48) return [title, null];
  return [`${head}${separator.trimEnd()} `, tail];
}

export default function HeroSection({ hero, meta, onRegister }: HeroSectionProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Thu nhỏ tiêu đề nếu một từ quá dài vẫn tràn ngang sau khi xuống dòng.
  useEffect(() => {
    const fit = () => {
      const el = headingRef.current;
      const wrapper = el?.parentElement;
      if (!el || !wrapper) return;
      el.style.fontSize = "";
      if (window.innerWidth <= 700) return;
      const available = wrapper.clientWidth;
      const natural = el.scrollWidth;
      if (!available || !natural || natural <= available) return;
      const current = parseFloat(window.getComputedStyle(el).fontSize);
      if (!Number.isFinite(current)) return;
      const next = Math.floor(current * (available / natural) * 100) / 100;
      el.style.fontSize = `${next}px`;
    };
    fit();
    document.fonts?.ready?.then(fit).catch(() => {});
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [hero.displayTitle]);

  const [titleHead, titleScript] = splitTitle(hero.displayTitle);
  const metaLine = [[meta.time, meta.date].filter(Boolean).join(", "), meta.location]
    .filter(Boolean)
    .join(" tại ");
  const useMascot = !hero.image.url || hero.image.url === DEFAULT_HERO_IMAGE;
  const imageSrc = useMascot ? MASCOT_IMAGE : hero.image.url;
  const imageAlt = useMascot ? MASCOT_ALT : hero.image.alt || "";

  return (
    <section id="hero" className="ws-hero">
      <header className="ws-container ws-hero-header">
        <a className="ws-brand" href="#hero">
          <img src="/brand/lermao-logo.png" alt="Logo LerMao" width={56} height={54} />
          <span>LerMao Workshop</span>
        </a>
        <nav className="ws-hero-nav" aria-label="Mục lục">
          <a href="#program">Chương trình</a>
          <a href="#about">Bạn mang về gì</a>
          <a href="#register">Đăng ký</a>
        </nav>
      </header>

      <div className="ws-container ws-hero-body">
        <h1 ref={headingRef} className="ws-hero-title">
          {titleScript ? (
            <>
              {titleHead}
              <span className="ws-hero-script">{titleScript}</span>
            </>
          ) : (
            hero.displayTitle
          )}
        </h1>

        {(hero.tagline || metaLine) && (
          <div className="ws-hero-copy">
            {hero.tagline && <p className="ws-hero-lead">{hero.tagline}</p>}
            {metaLine && <p className="ws-hero-meta">{metaLine}</p>}
          </div>
        )}

        <RegistrationButton label={hero.ctaLabel} onClick={onRegister} />

        <div className={`ws-hero-figure ${useMascot ? "ws-hero-figure-mascot" : "ws-hero-figure-custom"}`}>
          <img
            src={imageSrc}
            alt={imageAlt}
            width={useMascot ? 1558 : 1024}
            height={useMascot ? 1195 : 1024}
            fetchPriority="high"
          />
        </div>
      </div>
    </section>
  );
}
