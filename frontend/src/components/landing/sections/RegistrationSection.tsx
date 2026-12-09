"use client";

import type { ReactNode } from "react";
import RegistrationButton from "../RegistrationButton";
import type { HeroMeta } from "./HeroSection";

interface RegistrationSectionProps {
  meta: HeroMeta;
  ctaLabel: string;
  onRegister: () => void;
  registration?: ReactNode;
}

/**
 * Khối đăng ký trên nền xanh trời: thông tin buổi học (thời gian, địa điểm) bên
 * trái, form đăng ký nhúng trong khung trắng bên phải. Khi không có form (xem
 * trước trong builder) thì hiện nút đăng ký thay cho khung form.
 */
export default function RegistrationSection({
  meta,
  ctaLabel,
  onRegister,
  registration,
}: RegistrationSectionProps) {
  const timeLabel = [meta.time, meta.date].filter(Boolean).join(", ");
  const mapUrl = meta.location
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(meta.location)}`
    : "";

  return (
    <section
      id="register"
      tabIndex={-1}
      className="ws-register"
      aria-labelledby="register-title"
    >
      <div className={`ws-container ws-register-inner${registration ? "" : " ws-register-single"}`}>
        <div className="ws-register-info">
          <h2 id="register-title" className="ws-h2">Giữ chỗ tham gia workshop</h2>
          {(timeLabel || meta.location || meta.format) && (
            <dl className="ws-event-details">
              {timeLabel && (
                <>
                  <dt>Thời gian</dt>
                  <dd>{timeLabel}</dd>
                </>
              )}
              {meta.location && (
                <>
                  <dt>Địa điểm</dt>
                  <dd>{meta.location}</dd>
                </>
              )}
              {meta.format && (
                <>
                  <dt>Hình thức</dt>
                  <dd>{meta.format}</dd>
                </>
              )}
            </dl>
          )}
          {mapUrl && (
            <a className="ws-map-link" href={mapUrl} target="_blank" rel="noreferrer">
              Xem đường đi trên bản đồ
            </a>
          )}
          {!registration && <RegistrationButton label={ctaLabel} onClick={onRegister} />}
        </div>

        {registration && (
          <div className="ws-register-panel" aria-label="Form đăng ký tham gia workshop">
            {registration}
          </div>
        )}
      </div>
    </section>
  );
}
