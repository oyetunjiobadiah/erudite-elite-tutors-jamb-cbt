// Emails through Resend (https://resend.com). SERVER ONLY: never imported by browser code.
// Environment variables (Netlify -> Site configuration -> Environment variables):
//   RESEND_API_KEY   re_...  (SECRET: never NEXT_PUBLIC_)
//   EMAIL_FROM       e.g.  Erudite Elite Tutors <noreply@yourdomain.com>  (the domain must be verified in Resend).
//                    Without it, Resend's test sender onboarding@resend.dev is used, which only delivers to YOUR OWN Resend login email.
//   NEXT_PUBLIC_SITE_URL  optional, e.g. https://your-site.netlify.app  (Netlify also sets URL automatically)
//   MAX_EMAILS_PER_SEND   optional, default 2000 (safety cap for one announcement)

export const emailReady = () => !!process.env.RESEND_API_KEY
const FROM = () => process.env.EMAIL_FROM || 'Erudite Elite Tutors <onboarding@resend.dev>'
export const siteUrl = (fallback = '') => (process.env.NEXT_PUBLIC_SITE_URL || process.env.URL || fallback || '').replace(/\/+$/, '')

const esc = (s: any) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as any)[c])
const firstName = (n?: string | null) => (String(n || '').trim().split(/\s+/)[0] || '')

export type Mail = { to: string; subject: string; html: string; text: string }

// One branded email: heading, paragraphs, optional button, footer with how to stop emails.
export function layout(o: { name?: string | null; heading: string; paras: string[]; button?: { label: string; url: string } | null; site: string; optional?: boolean }) {
  const hi = firstName(o.name) ? `Hello ${esc(firstName(o.name))},` : 'Hello,'
  const paras = o.paras.filter(Boolean)
  const btn = o.button?.url ? `<p style="margin:24px 0"><a href="${esc(o.button.url)}" style="background:#0A2463;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:10px;display:inline-block">${esc(o.button.label)}</a></p>` : ''
  const stop = o.optional && o.site ? `<br>Don't want these emails? Switch them off on <a href="${esc(o.site)}/profile" style="color:#0A2463">My Profile</a>.` : ''
  const html = `<!doctype html><html><body style="margin:0;background:#F5F7FF;font-family:Arial,Helvetica,sans-serif;color:#1f2937">
<div style="max-width:560px;margin:0 auto;padding:20px">
 <div style="background:#0A2463;border-radius:16px 16px 0 0;padding:18px 22px;border-bottom:4px solid #D4AF37">
  <div style="color:#ffffff;font-size:18px;font-weight:bold">Erudite Elite Tutors</div>
  <div style="color:#D4AF37;font-size:12px;font-style:italic">Knowledge Today, Excellence Forever</div>
 </div>
 <div style="background:#ffffff;border-radius:0 0 16px 16px;padding:22px">
  <p style="margin:0 0 12px">${hi}</p>
  <h2 style="margin:0 0 12px;color:#0A2463;font-size:20px">${esc(o.heading)}</h2>
  ${paras.map(p => `<p style="margin:0 0 12px;line-height:1.55;white-space:pre-line">${esc(p)}</p>`).join('')}
  ${btn}
 </div>
 <p style="font-size:11px;color:#6b7280;text-align:center;margin:14px 0">You get this email because you have an Erudite Elite Tutors account.${stop}</p>
</div></body></html>`
  const text = [hi, '', o.heading, '', ...paras.flatMap(p => [p, '']), o.button?.url ? `${o.button.label}: ${o.button.url}` : '', '', '— Erudite Elite Tutors',
    o.optional && o.site ? `Stop these emails: ${o.site}/profile` : ''].filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n')
  return { html, text }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

// Sends many emails, 100 per request (Resend batch API), politely spaced. Never throws: returns counts.
export async function sendMany(mails: Mail[]) {
  const key = process.env.RESEND_API_KEY
  if (!key) return { sent: 0, failed: mails.length, error: 'Emails are not set up yet (RESEND_API_KEY missing on the server).' }
  let sent = 0, failed = 0, error = ''
  for (let i = 0; i < mails.length; i += 100) {
    const chunk = mails.slice(i, i + 100).map(m => ({ from: FROM(), to: [m.to], subject: m.subject, html: m.html, text: m.text }))
    try {
      const r = await fetch('https://api.resend.com/emails/batch', {
        method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(chunk), cache: 'no-store',
      })
      if (r.ok) sent += chunk.length
      else { failed += chunk.length; const j: any = await r.json().catch(() => ({})); error = j?.message || `Resend error ${r.status}` }
    } catch (e: any) { failed += chunk.length; error = e?.message || 'Network error' }
    if (i + 100 < mails.length) await sleep(600)
  }
  return { sent, failed, error }
}

export async function sendOne(m: Mail) { return sendMany([m]) }

// ---- ready-made emails ----
const naira = (n: number) => 'N' + Math.round(n).toLocaleString('en-NG')
const day = (d: any) => d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' }) : ''

export function announcementMail(a: any, r: { email: string; full_name?: string | null }, site: string): Mail {
  const link = a.link ? (String(a.link).startsWith('/') ? site + a.link : a.link) : (site ? site + '/dashboard' : '')
  const { html, text } = layout({ name: r.full_name, heading: a.title, paras: [a.body || ''], button: link ? { label: a.link ? 'Open' : 'Open the app', url: link } : null, site, optional: true })
  return { to: r.email, subject: '📢 ' + a.title, html, text }
}

export function receiptMail(p: any, name: string | null | undefined, site: string): Mail {
  const what = p.purpose === 'centre' ? `Tutorial subscription${p.plan ? ' (' + p.plan + ' plan)' : ''}` : 'Student Premium (1 year)'
  const { html, text } = layout({
    name, heading: 'Payment received ✅', site, optional: false,
    paras: [`Thank you! We received your payment of ${naira(Number(p.amount_kobo || 0) / 100)}.`,
      `For: ${what}\nReference: ${p.reference}\nDate: ${day(p.paid_at || new Date())}${p.valid_until ? `\nActive until: ${day(p.valid_until)}` : ''}`,
      'Keep this email as your receipt. You can also print it from the Premium page in the app.'],
    button: site ? { label: 'Open my receipt', url: site + '/payment' } : null,
  })
  return { to: p.email, subject: 'Your Erudite Elite payment receipt', html, text }
}

const isTrial = (r: { premium_until: string; trial_until?: string | null }) => !!r.trial_until && new Date(r.trial_until).getTime() === new Date(r.premium_until).getTime()

export function premiumSoonMail(r: { email: string; full_name?: string | null; premium_until: string; trial_until?: string | null }, site: string): Mail {
  const days = Math.max(0, Math.ceil((new Date(r.premium_until).getTime() - Date.now()) / 86400000))
  if (isTrial(r)) {
    const t = layout({
      name: r.full_name, heading: `Your free Premium trial ends in ${days} day${days === 1 ? '' : 's'}`, site, optional: true,
      paras: [`Your 1-month free trial ends on ${day(r.premium_until)}.`, 'Get Premium for a full year to keep every lesson note, flashcard and Premium practice. If you pay now, the year is added after your free days, so you lose nothing.'],
      button: site ? { label: 'Get Premium', url: site + '/payment' } : null,
    })
    return { to: r.email, subject: '🎁 Your free Premium trial ends soon', html: t.html, text: t.text }
  }
  const { html, text } = layout({
    name: r.full_name, heading: `Your Premium ends in ${days} day${days === 1 ? '' : 's'}`, site, optional: true,
    paras: [`Your Premium access ends on ${day(r.premium_until)}.`, 'Renew now to keep all the lesson notes, flashcards and Premium practice. The new year is added to the days you have left, so you lose nothing by renewing early.'],
    button: site ? { label: 'Renew Premium', url: site + '/payment' } : null,
  })
  return { to: r.email, subject: '⭐ Your Premium ends soon', html, text }
}

export function premiumEndedMail(r: { email: string; full_name?: string | null; premium_until: string; trial_until?: string | null }, site: string): Mail {
  if (isTrial(r)) {
    const t = layout({
      name: r.full_name, heading: 'Your free Premium trial has ended', site, optional: true,
      paras: [`Your 1-month free trial ended on ${day(r.premium_until)}. Your progress and exam history are safe, and the first 20% of every topic stays free.`, 'Get Premium for a year to unlock everything again.'],
      button: site ? { label: 'Get Premium', url: site + '/payment' } : null,
    })
    return { to: r.email, subject: 'Your free Premium trial has ended', html: t.html, text: t.text }
  }
  const { html, text } = layout({
    name: r.full_name, heading: 'Your Premium has ended', site, optional: true,
    paras: [`Your Premium access ended on ${day(r.premium_until)}. Your progress and exam history are safe.`, 'Renew to unlock the full lesson notes and flashcards again.'],
    button: site ? { label: 'Renew Premium', url: site + '/payment' } : null,
  })
  return { to: r.email, subject: 'Your Premium has ended', html, text }
}

export function monthlyMail(r: { email: string; full_name?: string | null }, when: 'tomorrow' | 'today', site: string): Mail {
  const { html, text } = layout({
    name: r.full_name, heading: when === 'today' ? 'The Monthly Assessment is open today' : 'The Monthly Assessment is tomorrow', site, optional: true,
    paras: [when === 'today' ? 'Today is the last day of the month: the Monthly Assessment (a full JAMB mock) is open until midnight. You have ONE attempt, so find a quiet place and enough time (2 hours).' : 'Tomorrow is the last day of the month: the Monthly Assessment (a full JAMB mock) opens for one day only. You get ONE attempt. Rest well and be ready!',
      'Your score goes on the leaderboard.'],
    button: site ? { label: 'Open the app', url: site + '/dashboard' } : null,
  })
  return { to: r.email, subject: when === 'today' ? '📝 Monthly Assessment is open today' : '📝 Monthly Assessment is tomorrow', html, text }
}

// Weekly report to a student's parent (netlify/functions/weekly-parent-report.mts; the student switches it on at My Profile)
export function parentReportMail(r: { parent_email: string; full_name?: string | null; papers: number; questions: number; correct: number; best_jamb?: number | null; avg_jamb?: number | null; study_days: number; streak?: any; per_subject?: any }, site: string): Mail {
  const name = (r.full_name || 'Your child').trim()
  const first = name.split(' ')[0]
  const acc = r.questions ? Math.round(Number(r.correct) / Number(r.questions) * 100) : 0
  const subj = Object.entries(r.per_subject || {}).filter(([, v]: any) => v && v.total > 0)
    .map(([s, v]: any) => `${s}: ${Math.round(v.score / v.total * 100)}% (${v.score}/${v.total})`).join('\n')
  const paras = [
    `Here is ${first}'s JAMB preparation for the last 7 days on the Erudite Elite Tutors CBT app.`,
    `Tests and practice sessions: ${r.papers}\nQuestions answered: ${r.questions}${r.questions ? ` (${acc}% correct)` : ''}\nDays studied: ${r.study_days} of 7\nStudy streak: ${r.streak?.current || 0} day(s) in a row` +
      (r.best_jamb != null ? `\nBest JAMB-style score: ${r.best_jamb}/400 (average ${r.avg_jamb}/400)` : ''),
    subj ? `By subject:\n${subj}` : '',
    r.papers ? `${first} is putting in the work. A word of encouragement from you goes a long way!` : `${first} did not practise this week. Even 30 minutes a day makes a big difference before JAMB, so please encourage them.`,
    `You get this report because ${first} added your email on their profile. ${first} can switch it off at any time on My Profile.`,
  ]
  const { html, text } = layout({ name: null, heading: `${name}: weekly JAMB progress report`, paras, site, button: site ? { label: 'Open the CBT app', url: site } : null })
  return { to: r.parent_email, subject: `📊 ${first}'s weekly JAMB progress report`, html, text }
}
