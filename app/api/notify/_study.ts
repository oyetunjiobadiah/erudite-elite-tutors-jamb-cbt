// STUDY PLAN reminders (supabase-setup.sql section 25), sent by netlify/functions/study-reminders.mts every 15 minutes
// (Dec 29: was 5; fewer runs use fewer Netlify credits). Reminders go out within about 7 minutes of their time.
//  - "⏰ In 5 minutes: Read Sets" before the start (remind_before minutes; 0 = no early reminder)
//  - "🔔 Time to study: Read Sets" at the start time
// Each reminder is claimed in the database first, so it is sent once even if two runs overlap.
// Repeating items (daily / weekdays / weekly) move on to their next time after the start reminder.
import { sendPush, dropGone, subsOfUsers } from './_push'

const LAGOS_MS = 3600e3 // Lagos is UTC+1 all year (no daylight saving)
const lagosDate = (ms: number) => new Date(ms + LAGOS_MS).toISOString().slice(0, 10)
const lagosTime = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso))

// next time a repeating item comes round, strictly after `afterMs`
export function nextStart(startIso: string, repeat: string, afterMs: number) {
  let t = new Date(startIso).getTime()
  const day = 86400e3
  if (!['daily', 'weekdays', 'weekly'].includes(repeat)) return null
  let guard = 0
  do {
    t += repeat === 'weekly' ? 7 * day : day
    if (repeat === 'weekdays') {
      while ([0, 6].includes(new Date(t + LAGOS_MS).getUTCDay())) t += day
    }
  } while (t <= afterMs && ++guard < 800)
  return new Date(t).toISOString()
}

async function phonesOf(db: any, userIds: string[]) {
  const by: Record<string, any[]> = {}
  for (const s of await subsOfUsers(db, userIds)) (by[s.user_id as string] = by[s.user_id as string] || []).push(s)
  return by
}

export async function studyReminders(db: any, nowMs = Date.now()) {
  let sent = 0
  const HALF = 7.5 * 60e3                                          // runs are 15 minutes apart: send up to 7.5 min early
  const { data: rows } = await db.from('study_sessions')
    .select('id, user_id, title, subject, topic, starts_at, minutes, repeat, remind_before, done_on, soon_sent, start_sent')
    .is('start_sent', null)
    .gte('starts_at', new Date(nowMs - 3 * 86400e3).toISOString())
    .lte('starts_at', new Date(nowMs + 61 * 60e3).toISOString())
    .limit(2000)
  const list: any[] = rows || []
  const phones = await phonesOf(db, [...new Set(list.map(r => r.user_id))])
  const gone: string[] = []
  for (const r of list) {
    const start = new Date(r.starts_at).getTime()
    const doneThatDay = r.done_on && r.done_on === lagosDate(start)
    const what = [r.subject, r.topic].filter(Boolean).join(' • ')
    // 1. early reminder
    if (!r.soon_sent && r.remind_before > 0 && !doneThatDay && start > nowMs && start - r.remind_before * 60e3 <= nowMs + HALF) {
      const { data: c } = await db.from('study_sessions').update({ soon_sent: new Date(nowMs).toISOString() })
        .eq('id', r.id).eq('starts_at', r.starts_at).is('soon_sent', null).select('id')
      if (c?.length && phones[r.user_id]?.length) {
        const mins = Math.max(1, Math.round((start - nowMs) / 60e3))
        const res = await sendPush(phones[r.user_id], { title: `⏰ In ${mins} minute${mins === 1 ? '' : 's'}: ${r.title}`, body: `Starts at ${lagosTime(r.starts_at)} for ${r.minutes} minutes.${what ? ' ' + what + '.' : ''} Get your books ready!`, url: '/study-plan', tag: 'plan-soon-' + r.id })
        sent += res.sent; gone.push(...res.gone)
      }
    }
    // 2. start reminder (or a missed one: older than 20 minutes is skipped silently)
    if (start <= nowMs + HALF) {
      const late = start < nowMs - 20 * 60e3
      const next = nextStart(r.starts_at, r.repeat, Math.max(nowMs, start))
      const upd: any = next ? { starts_at: next, soon_sent: null, start_sent: null } : { start_sent: new Date(nowMs).toISOString() }
      const { data: c } = await db.from('study_sessions').update(upd).eq('id', r.id).eq('starts_at', r.starts_at).is('start_sent', null).select('id')
      if (c?.length && !late && !doneThatDay && phones[r.user_id]?.length) {
        const res = await sendPush(phones[r.user_id], { title: `🔔 Time to study: ${r.title}`, body: `${r.minutes} minutes${what ? ' of ' + what : ''}. Open the app and let's go! 💪`, url: '/study-plan?now=' + r.id, tag: 'plan-start-' + r.id })
        sent += res.sent; gone.push(...res.gone)
      }
    }
  }
  await dropGone(db, gone)
  return sent
}
