"use client";

import type { LandingImage } from "../types";

interface MarqueeSectionProps {
  images: LandingImage[];
}

/**
 * Dải ảnh nguyên liệu trên nền navy: cuộn ngang, mỗi ảnh 280×350 kèm chú thích
 * lấy từ alt text. Ảnh không có alt thì không hiện chú thích.
 */
export default function MarqueeSection({ images }: MarqueeSectionProps) {
  const items = images.filter((image) => image.url);
  if (!items.length) return null;

  return (
    <section id="marquee" className="ws-strip-section" aria-labelledby="marquee-title">
      <div className="ws-container ws-strip-head">
        <h2 id="marquee-title" className="ws-h2">Nguyên liệu bạn sẽ được cầm tận tay</h2>
        <p>Mứt, siro và topping LerMao dùng ngay, đúng loại các quán đang bán chạy.</p>
      </div>
      <ul
        className="ws-strip"
        role="list"
        tabIndex={0}
        aria-label="Ảnh nguyên liệu, cuộn ngang để xem thêm"
      >
        {items.map((image, index) => {
          const caption = image.alt?.trim();
          return (
            <li key={`${index}-${image.url}`} className="ws-strip-cell">
              <figure className="ws-strip-item">
                <img
                  src={image.url}
                  alt=""
                  width={280}
                  height={350}
                  loading="lazy"
                />
                {caption && <figcaption>{caption}</figcaption>}
              </figure>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
