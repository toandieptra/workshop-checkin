"use client";

import FadeIn from "../FadeIn";
import type { LandingAbout } from "../types";

interface AboutSectionProps {
  about: LandingAbout;
  outcomes: string[];
}

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.4}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

/**
 * Giới thiệu + kết quả mang về: tiêu đề và mô tả bên trái, danh sách kết quả
 * (highlights.outcomes) bên phải với dấu tick đỏ, phân cách bằng đường kẻ 1px.
 */
export default function AboutSection({ about, outcomes }: AboutSectionProps) {
  const items = outcomes.filter((item) => item.trim()).slice(0, 4);

  return (
    <section
      id="about"
      className={`ws-container ws-about${items.length ? "" : " ws-about-single"}`}
      aria-labelledby="about-title"
    >
      <FadeIn y={24} className="ws-about-copy">
        <h2 id="about-title" className="ws-h2">{about.heading}</h2>
        {about.description && <p className="ws-about-text">{about.description}</p>}
      </FadeIn>

      {items.length > 0 && (
        <ul className="ws-checklist">
          {items.map((item) => (
            <li key={item}>
              <CheckIcon />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
