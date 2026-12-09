"use client";

import type { LandingHighlights } from "../types";

interface FooterSectionProps {
  contact: LandingHighlights["contact"];
}

const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const phoneDigits = (value: string) => value.replace(/[^\d+]/g, "");

export default function FooterSection({ contact }: FooterSectionProps) {
  const organizer = contact.organizer.trim();
  const email = contact.email.trim();
  const phone = contact.phone.trim();
  const tel = phoneDigits(phone);

  return (
    <footer className="ws-footer">
      <div className="ws-container ws-footer-inner">
        <div className="ws-footer-brand">
          <img src="/brand/lermao-logo.png" alt="Logo LerMao" width={50} height={48} loading="lazy" />
          {organizer && <span>Tổ chức bởi {organizer}</span>}
        </div>
        {(email || phone) && (
          <div className="ws-footer-contact">
            {email && (isEmail(email) ? <a href={`mailto:${email}`}>{email}</a> : <span>{email}</span>)}
            {phone && (tel.replace("+", "").length >= 8 ? <a href={`tel:${tel}`}>{phone}</a> : <span>{phone}</span>)}
          </div>
        )}
      </div>
    </footer>
  );
}
