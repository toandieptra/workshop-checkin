"use client";

import type { ReactNode } from "react";
import AboutSection from "./sections/AboutSection";
import FooterSection from "./sections/FooterSection";
import HeroSection, { type HeroMeta } from "./sections/HeroSection";
import HighlightsSection from "./sections/HighlightsSection";
import MarqueeSection from "./sections/MarqueeSection";
import ProgramSection from "./sections/ProgramSection";
import RegistrationSection from "./sections/RegistrationSection";
import type { LandingContent } from "./types";

interface LandingRendererProps {
  content: LandingContent;
  meta: HeroMeta;
  onRegister: () => void;
  registration?: ReactNode;
}

/**
 * Renderer dùng chung cho trang công khai và preview trong builder.
 * Nhận nội dung đã chuẩn hoá (LandingContent) — không tự fetch dữ liệu.
 * Thứ tự: hero vàng → dải ảnh navy → giới thiệu/kết quả → lịch trình →
 * ảnh nổi bật → đăng ký (xanh trời) → footer navy.
 */
export default function LandingRenderer({
  content,
  meta,
  onRegister,
  registration,
}: LandingRendererProps) {
  return (
    <>
      <HeroSection hero={content.hero} meta={meta} onRegister={onRegister} />
      <MarqueeSection images={content.marquee.images} />
      <AboutSection about={content.about} outcomes={content.highlights.outcomes} />
      <ProgramSection program={content.program} />
      <HighlightsSection highlights={content.highlights} />
      <RegistrationSection
        meta={meta}
        ctaLabel={content.highlights.ctaLabel}
        onRegister={onRegister}
        registration={registration}
      />
      <FooterSection contact={content.highlights.contact} />
    </>
  );
}
