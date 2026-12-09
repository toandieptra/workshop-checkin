"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { PERMISSIONS } from "@/lib/permissions";
import QRCode from "react-qr-code";

interface GuestQrProps {
  guestId: string;
  guestName: string;
  workshopId: string;
  workshopName?: string;
  compact?: boolean;
}

function safeFileName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase() || "khach-moi";
}

export function buildGuestQrPayload(workshopId: string, guestId: string): string {
  return `WORKSHOP_CHECKIN:v1:${workshopId}:${guestId}`;
}

export default function GuestQr({
  guestId,
  guestName,
  workshopId,
  workshopName = "Workshop",
  compact = false,
}: GuestQrProps) {
  const { canForWorkshop } = useAuth();
  const canRead = canForWorkshop(PERMISSIONS.guestsView, workshopId);
  const [open, setOpen] = useState(false);
  const qrRef = useRef<HTMLDivElement>(null);
  const payload = buildGuestQrPayload(workshopId, guestId);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => { setOpen(false); }, [guestId, workshopId, canRead]);

  const downloadQr = () => {
    if (!canRead) return;
    const svg = qrRef.current?.querySelector("svg");
    if (!svg) return;

    const width = 960;
    const qrSize = 720;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = 960;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const svgData = new XMLSerializer().serializeToString(svg);
    const image = new Image();
    const objectUrl = URL.createObjectURL(new Blob([svgData], { type: "image/svg+xml;charset=utf-8" }));
    image.onload = () => {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, (width - qrSize) / 2, 50, qrSize, qrSize);
      URL.revokeObjectURL(objectUrl);

      ctx.fillStyle = "#162D3C";
      ctx.textAlign = "center";
      ctx.font = "700 42px sans-serif";
      ctx.fillText(guestName, width / 2, 835, width - 80);
      ctx.fillStyle = "#667577";
      ctx.font = "28px sans-serif";
      ctx.fillText(workshopName, width / 2, 885, width - 80);

      const link = document.createElement("a");
      link.href = canvas.toDataURL("image/png");
      link.download = `qr-${safeFileName(guestName)}.png`;
      link.click();
    };
    image.src = objectUrl;
  };

  if (!canRead) return null;

  return (
    <>
      <div className={compact ? "flex flex-col items-center gap-1.5" : ""}>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={compact
            ? "min-h-10 rounded-md border border-line px-3 text-xs font-semibold text-brand-teal"
            : "inline-flex items-center justify-center gap-1 h-10 px-3 rounded-md border border-line text-brand-teal font-semibold text-xs bg-surface active:bg-cyan-pale"}
          aria-label={`Xem QR của ${guestName}`}
        >
          {compact ? "Xem QR" : "QR khách"}
        </button>
      </div>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`QR của ${guestName}`}
          onClick={() => setOpen(false)}
        >
          <div className="w-full max-w-sm bg-surface rounded-lg border border-line p-5 text-center" onClick={(event) => event.stopPropagation()}>
            <h3 className="font-heading font-bold text-lg text-brand-teal">{guestName}</h3>
            <p className="text-xs text-muted mt-1">{workshopName}</p>
            <p className="text-xs font-semibold text-brand-link mt-2">QR dành cho nhân viên check-in</p>
            {/* Chỉ vẽ QR khi mở hộp thoại; nút "Tải QR" lấy SVG từ chính khung này.
                Trước đây mỗi thẻ khách luôn vẽ sẵn một QR ẩn, khiến danh sách dài render rất chậm. */}
            <div ref={qrRef} className="inline-block bg-white p-4 border border-line rounded-lg mt-4">
              <QRCode value={payload} size={240} level="M" />
            </div>
            <p className="text-xs text-muted mt-2">Khách đưa mã này cho nhân viên tại quầy. Mã không dùng để tự check-in.</p>
            <div className="grid grid-cols-2 gap-2 mt-4">
              <button type="button" onClick={() => setOpen(false)} className="h-10 rounded-md border border-line text-sm text-brand-teal">
                Đóng
              </button>
              <button type="button" onClick={downloadQr} className="h-10 rounded-md border border-brand bg-brand text-brand-teal text-sm font-bold">
                Tải QR
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
