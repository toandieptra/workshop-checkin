"use client";

import DetailsButton from "../DetailsButton";
import FadeIn from "../FadeIn";
import type { LandingHighlights } from "../types";

interface HighlightsSectionProps {
  highlights: LandingHighlights;
}

/**
 * Lưới ảnh điểm nổi bật: mỗi thẻ lấy ảnh đầu tiên (tỉ lệ 4:5), tiêu đề đậm và
 * mô tả ngắn, không khung thẻ. Liên kết "xem chi tiết" chỉ hiện khi thẻ có
 * đường dẫn riêng.
 */
export default function HighlightsSection({ highlights }: HighlightsSectionProps) {
  const cards = highlights.cards.slice(0, 4);
  if (!cards.length) return null;

  return (
    <section id="highlights" className="ws-container ws-highlights" aria-labelledby="highlights-title">
      <FadeIn y={24}>
        <h2 id="highlights-title" className="ws-h2">{highlights.heading}</h2>
      </FadeIn>

      <ul className="ws-photo-grid" data-count={cards.length}>
        {cards.map((card, index) => {
          const image = card.images.find((item) => item.url);
          return (
            <li key={`${index}-${card.title}`}>
              <figure className="ws-photo">
                {image && (
                  <img
                    src={image.url}
                    alt={image.alt || ""}
                    width={800}
                    height={1000}
                    loading="lazy"
                  />
                )}
                <figcaption className="ws-photo-caption">
                  <h3 className="ws-photo-title">{card.title}</h3>
                  {card.description && <p className="ws-photo-desc">{card.description}</p>}
                  {card.ctaHref && <DetailsButton label={card.ctaLabel} href={card.ctaHref} />}
                </figcaption>
              </figure>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
