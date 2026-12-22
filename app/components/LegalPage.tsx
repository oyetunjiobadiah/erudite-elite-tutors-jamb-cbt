// Shared layout for the Privacy Policy (/privacy) and Terms of Use (/terms) pages (Phase L).
// Contact details come from Netlify environment variables (optional):
//   NEXT_PUBLIC_SUPPORT_EMAIL  e.g. support@yourdomain.com
//   NEXT_PUBLIC_SUPPORT_PHONE  e.g. 0803 123 4567 (WhatsApp)
import Link from 'next/link'
import type React from 'react'
import { FONT_CLASSES, DISPLAY } from './fonts'

export const LEGAL_UPDATED = '13 December 2026'

export function contactLine() {
  const email = (process.env.NEXT_PUBLIC_SUPPORT_EMAIL || '').trim()
  const phone = (process.env.NEXT_PUBLIC_SUPPORT_PHONE || '').trim()
  const parts = [email && `email ${email}`, phone && `call or WhatsApp ${phone}`].filter(Boolean)
  return parts.length
    ? `Contact Erudite Elite Tutors: ${parts.join(', or ')}.`
    : 'Contact Erudite Elite Tutors through your tutor, at our centre in Lagos, or through the contact details on our website.'
}

export type LegalSection = { h: string; p?: string[]; list?: string[] }

export default function LegalPage({ title, intro, sections, other, children }: { title: string; intro: string; sections: LegalSection[]; other: { href: string; label: string }; children?: React.ReactNode }) {
  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF] text-gray-800`}>
      <div className="bg-[#0A2463] text-white px-4 py-4 sticky top-0 z-10 shadow">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
          <p className="font-black text-lg" style={DISPLAY}>{title}</p>
          <Link href="/dashboard" className="text-xs font-bold bg-white/15 border border-white/20 rounded-lg px-3 py-2 whitespace-nowrap">← Back to app</Link>
        </div>
      </div>
      <div className="max-w-3xl mx-auto px-4 py-6">
        <div className="bg-white rounded-2xl shadow p-5 sm:p-7 border-t-4 border-[#D4AF37]">
          <p className="text-[11px] font-bold text-gray-500">Erudite Elite Tutors • Last updated {LEGAL_UPDATED}</p>
          <p className="text-sm text-gray-700 mt-3 leading-relaxed">{intro}</p>
          {sections.map((s, i) => (
            <section key={i} className="mt-6">
              <h2 className="font-black text-[#0A2463] text-base" style={DISPLAY}>{i + 1}. {s.h}</h2>
              {(s.p || []).map((t, k) => <p key={k} className="text-sm text-gray-700 mt-2 leading-relaxed">{t}</p>)}
              {s.list && <ul className="list-disc pl-5 mt-2 space-y-1.5 text-sm text-gray-700 leading-relaxed">{s.list.map((t, k) => <li key={k}>{t}</li>)}</ul>}
            </section>
          ))}
          {children && <div className="mt-6">{children}</div>}
          <div className="mt-8 pt-4 border-t text-sm flex flex-wrap gap-3 items-center">
            <Link href={other.href} className="font-bold text-[#0A2463] underline">{other.label}</Link>
            <span className="text-gray-300">•</span>
            <Link href="/dashboard" className="font-bold text-[#0A2463] underline">Back to the app</Link>
          </div>
        </div>
        <p className="text-center text-[11px] text-gray-400 mt-6">Erudite Elite Tutors - Knowledge Today, Excellence Forever</p>
      </div>
    </div>
  )
}
