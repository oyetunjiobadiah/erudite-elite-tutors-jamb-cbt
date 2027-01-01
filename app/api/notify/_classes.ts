// "Class starts soon" phone reminders for live classes scheduled ahead of time
// (used by netlify/functions/class-reminders.mts every 15 minutes; the 2-20 minute window below is longer than 15, so no class is missed).
import { sendPush, dropGone } from './_push'

const lagosTime = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso))

export async function classReminders(db: any, nowMs = Date.now()) {
  let sent = 0
  const { data: soon } = await db.from('live_classes').select('id, title, subject, topic, starts_at, created_at')
    .is('ends_at', null).is('reminded_at', null)
    .gt('starts_at', new Date(nowMs + 2 * 60000).toISOString()).lte('starts_at', new Date(nowMs + 20 * 60000).toISOString())
  for (const c of soon || []) {
    // posted less than 25 minutes before it starts: the "new class" message is still fresh, so no second message
    if (new Date(c.starts_at).getTime() - new Date(c.created_at).getTime() < 25 * 60000) continue
    const { data: claimed } = await db.from('live_classes').update({ reminded_at: new Date(nowMs).toISOString() }).eq('id', c.id).is('reminded_at', null).select('id')
    if (!claimed?.length) continue
    const { data: subs } = await db.rpc('live_push_targets', { p_id: c.id })
    const what = [c.subject, c.topic].filter(Boolean).join(' • ')
    const r = await sendPush((subs as any[]) || [], { title: `⏰ Class at ${lagosTime(c.starts_at)}: ${c.title}`, body: (what ? what + '. ' : '') + 'Get ready, the Join button appears on your dashboard.', url: '/dashboard', tag: 'live-' + c.id })
    await dropGone(db, r.gone)
    sent += r.sent
  }
  return sent
}
