// Netlify SCHEDULED FUNCTION: runs by itself every morning at 8:00 (Lagos time) on the live site.
// Put this file at  netlify/functions/daily-reminders.mts  (the netlify folder sits next to the app folder, NOT inside it).
// It emails (through Resend):
//   - students whose Premium ends within 7 days, and those whose Premium ended in the last 2 days (once each)
//   - all students the day before the Monthly Assessment, and on the day itself (once each)
// Needs on Netlify: RESEND_API_KEY, SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SUPABASE_URL (EMAIL_FROM for your own domain).
// PHONE NOTIFICATIONS (Phase K): the same reminders also go to phones that switched notifications on, when
// NEXT_PUBLIC_VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY are set (works even without the email keys).
// Switch the Monthly Assessment emails off with EMAIL_MONTHLY_REMINDER=off (they go to every student, so they use many emails).
import { createClient } from '@supabase/supabase-js'
import { emailReady, sendMany, siteUrl, premiumSoonMail, premiumEndedMail, monthlyMail, type Mail } from '../../app/api/notify/_email'
import { pushReady, sendPush, dropGone, subsOfUsers } from '../../app/api/notify/_push'

export const config = { schedule: '0 7 * * *' }   // 07:00 UTC = 08:00 in Lagos

// today's date in Lagos as {y, m (1-12), d} and the number of days in this month
const lagosToday = () => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).split('-').map(Number)
  return { y: p[0], m: p[1], d: p[2], last: new Date(Date.UTC(p[0], p[1], 0)).getUTCDate() }
}

export default async () => {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key || (!emailReady() && !pushReady())) { console.log('daily-reminders: emails or Supabase keys not set; nothing sent'); return new Response('not configured') }
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const pushed = pushReady() ? await phoneReminders(db) : 0
  if (!emailReady()) { console.log(`daily-reminders: ${pushed} phone notification(s); emails not set up`); return new Response(`pushed ${pushed}`) }
  const site = siteUrl()
  const now = Date.now(), DAY = 86400000
  const out: Mail[] = []

  // claim (kind, user, key) rows first; only the rows that were NEW come back, so nobody gets the same reminder twice
  const claim = async (kind: string, rows: { user_id: string; key: string }[]) => {
    if (!rows.length) return new Set<string>()
    const got = new Set<string>()
    for (let i = 0; i < rows.length; i += 500) {
      const { data } = await db.from('email_log').upsert(rows.slice(i, i + 500).map(r => ({ kind, ...r })), { onConflict: 'kind,user_id,key', ignoreDuplicates: true }).select('user_id')
      for (const r of data || []) got.add(r.user_id)
    }
    return got
  }

  // 1. Premium ending soon / just ended (own Premium only; staff never expire)
  const { data: soon } = await db.from('profiles').select('id, email, full_name, premium_until, trial_until, role, email_ok')
    .gt('premium_until', new Date(now - 2 * DAY).toISOString()).lt('premium_until', new Date(now + 7 * DAY).toISOString())
  const students = (soon || []).filter((p: any) => p.email && p.email_ok !== false && !['teacher', 'admin', 'super_admin'].includes(p.role))
  const ending = students.filter((p: any) => new Date(p.premium_until).getTime() > now)
  const ended = students.filter((p: any) => new Date(p.premium_until).getTime() <= now)
  const okSoon = await claim('premium_soon', ending.map((p: any) => ({ user_id: p.id, key: String(p.premium_until).slice(0, 10) })))
  const okEnded = await claim('premium_ended', ended.map((p: any) => ({ user_id: p.id, key: String(p.premium_until).slice(0, 10) })))
  for (const p of ending) if (okSoon.has(p.id)) out.push(premiumSoonMail(p, site))
  for (const p of ended) if (okEnded.has(p.id)) out.push(premiumEndedMail(p, site))

  // 2. Monthly Assessment: the day before the last day of the month, and the last day itself
  const t = lagosToday()
  const when = t.d === t.last ? 'today' : t.d === t.last - 1 ? 'tomorrow' : null
  if (when && (process.env.EMAIL_MONTHLY_REMINDER || 'on') !== 'off') {
    const all: any[] = []
    for (let from = 0; ; from += 1000) {
      const { data } = await db.from('profiles').select('id, email, full_name, role, email_ok').eq('role', 'student').eq('email_ok', true).range(from, from + 999)
      all.push(...(data || []))
      if (!data || data.length < 1000) break
    }
    const ready = all.filter(p => p.email)
    const ok = await claim('monthly', ready.map(p => ({ user_id: p.id, key: `${t.y}-${String(t.m).padStart(2, '0')}-${when}` })))
    for (const p of ready) if (ok.has(p.id)) out.push(monthlyMail(p, when, site))
  }

  const res = await sendMany(out)
  console.log(`daily-reminders: ${res.sent} sent, ${res.failed} failed${res.error ? ' (' + res.error + ')' : ''}; ${pushed} phone notification(s)`)
  return new Response(`sent ${res.sent}, failed ${res.failed}, pushed ${pushed}`)
}

// The same reminders as phone notifications (only to phones that switched notifications on; once each, logged in email_log
// under the kinds push_premium_soon / push_premium_ended / push_monthly).
async function phoneReminders(db: any) {
  const now = Date.now(), DAY = 86400000
  let sent = 0
  const { data: phones } = await db.from('push_subscriptions').select('user_id')
  const withPhone = [...new Set(((phones as any[]) || []).map(p => p.user_id))]
  if (!withPhone.length) return 0
  const people: any[] = []
  for (let k = 0; k < withPhone.length; k += 300) {
    const { data } = await db.from('profiles').select('id, role, premium_until, trial_until').in('id', withPhone.slice(k, k + 300))
    people.push(...(data || []))
  }
  const students = people.filter(p => !['teacher', 'admin', 'super_admin'].includes(p.role))
  const claim = async (kind: string, rows: { user_id: string; key: string }[]) => {
    const got = new Set<string>()
    for (let i = 0; i < rows.length; i += 500) {
      const { data } = await db.from('email_log').upsert(rows.slice(i, i + 500).map(r => ({ kind, ...r })), { onConflict: 'kind,user_id,key', ignoreDuplicates: true }).select('user_id')
      for (const r of data || []) got.add(r.user_id)
    }
    return got
  }
  const send = async (ids: string[], msg: { title: string; body: string; url: string; tag: string }) => {
    if (!ids.length) return
    const r = await sendPush(await subsOfUsers(db, ids), msg)
    await dropGone(db, r.gone)
    sent += r.sent
  }
  const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso))
  const isTrial = (p: any) => p.trial_until && p.premium_until && String(p.trial_until).slice(0, 16) === String(p.premium_until).slice(0, 16)

  // 1. Premium ending within 7 days / ended in the last 2 days
  const inWindow = students.filter(p => p.premium_until && new Date(p.premium_until).getTime() > now - 2 * DAY && new Date(p.premium_until).getTime() < now + 7 * DAY)
  const ending = inWindow.filter(p => new Date(p.premium_until).getTime() > now)
  const ended = inWindow.filter(p => new Date(p.premium_until).getTime() <= now)
  const okSoon = await claim('push_premium_soon', ending.map(p => ({ user_id: p.id, key: String(p.premium_until).slice(0, 10) })))
  const okEnded = await claim('push_premium_ended', ended.map(p => ({ user_id: p.id, key: String(p.premium_until).slice(0, 10) })))
  for (const p of ending.filter(p => okSoon.has(p.id))) {
    await send([p.id], { title: isTrial(p) ? '🎁 Your free Premium trial ends soon' : '⭐ Your Premium ends soon', body: `It ends on ${day(p.premium_until)}. Get Premium to keep every lesson, flashcard and mock exam.`, url: '/payment', tag: 'premium' })
  }
  const endedIds = ended.filter(p => okEnded.has(p.id)).map(p => p.id)
  await send(endedIds, { title: '⭐ Your Premium has ended', body: 'Tap to renew and unlock all lessons, flashcards and mock exams again.', url: '/payment', tag: 'premium' })

  // 2. Monthly Assessment: the day before the last day of the month, and the last day itself
  const t = lagosToday()
  const when = t.d === t.last ? 'today' : t.d === t.last - 1 ? 'tomorrow' : null
  if (when) {
    const ok = await claim('push_monthly', students.map(p => ({ user_id: p.id, key: `${t.y}-${String(t.m).padStart(2, '0')}-${when}` })))
    await send(students.filter(p => ok.has(p.id)).map(p => p.id), when === 'tomorrow'
      ? { title: '📝 Monthly Assessment is TOMORROW', body: 'One attempt, full JAMB paper, live leaderboard. Revise your weak topics today!', url: '/dashboard', tag: 'monthly' }
      : { title: '📝 Monthly Assessment is OPEN today', body: 'You have until midnight. Start your paper from the dashboard. Good luck!', url: '/dashboard', tag: 'monthly' })
  }
  return sent
}
