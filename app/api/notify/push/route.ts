// Send PHONE PUSH NOTIFICATIONS (see ../_push.ts).
// POST { kind: 'test' }                    -> a test message to my own phones
// POST { kind: 'announcement', id }        -> an announcement to everyone it is for (poster or admin; once only)
// POST { kind: 'live', id }                -> a live class to its students (the tutor who posted it, or an admin; once only)
// header Authorization: Bearer <supabase access token>
import { NextResponse } from 'next/server'
import { serverDb, userFromRequest } from '../../paystack/_lib'
import { tooMany, SLOW_DOWN } from '../../_rate'
import { pushReady, sendPush, dropGone, subsOfUsers, type PushSub } from '../_push'

const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status })
const lagosTime = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(iso))

export async function POST(req: Request) {
  try {
    if (!pushReady()) return fail('Phone notifications are not set up yet: add NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY on Netlify, then redeploy.', 503)
    const user = await userFromRequest(req)
    if (!user) return fail('Please log in again.', 401)
    const body: any = await req.json().catch(() => ({}))
    const kind = String(body.kind || '')
    const id = String(body.id || '')
    const db = serverDb()
    if (await tooMany(db, 'push:' + user.id, kind === 'test' ? 5 : 30, kind === 'test' ? 600 : 3600)) return fail(SLOW_DOWN, 429)
    const site = new URL(req.url).origin
    const { data: me } = await db.from('profiles').select('role').eq('id', user.id).maybeSingle()
    const admin = ['admin', 'super_admin'].includes(me?.role || '')

    if (kind === 'test') {
      const subs = await subsOfUsers(db, [user.id])
      if (!subs.length) return fail('This phone has not switched notifications on yet.', 404)
      const r = await sendPush(subs, { title: '✅ Notifications are on', body: 'You will now get class, announcement and Premium reminders on this phone.', url: '/dashboard', tag: 'test' }, site)
      await dropGone(db, r.gone)
      return NextResponse.json({ ok: r.sent > 0, sent: r.sent, failed: r.failed, error: r.sent ? undefined : (r.error || 'The phone did not accept the message.') })
    }

    if (!/^[0-9a-f-]{36}$/i.test(id)) return fail('Unknown item.')
    let subs: PushSub[] = [], msg: any, table = '', countCol = ''

    if (kind === 'announcement') {
      const { data: a } = await db.from('announcements').select('*').eq('id', id).maybeSingle()
      if (!a) return fail('Announcement not found.', 404)
      if (a.created_by !== user.id && !admin) return fail('Only the person who posted it can send it.', 403)
      if (a.expires_at && new Date(a.expires_at) <= new Date()) return fail('This announcement has ended.')
      if (a.starts_at && new Date(a.starts_at) > new Date(Date.now() + 60000)) return fail('This announcement has not started yet.')
      table = 'announcements'; countCol = 'push_count'
      msg = { title: '📢 ' + a.title, body: a.body || 'Tap to read it in the app.', url: '/dashboard', tag: 'ann-' + a.id }
      const { data: claimed } = await db.from(table).update({ pushed_at: new Date().toISOString() }).eq('id', id).is('pushed_at', null).select('id')
      if (!claimed?.length) return fail('This announcement was already sent to phones.', 409)
      const { data, error } = await db.rpc('announcement_push_targets', { p_id: id })
      if (error) { await db.from(table).update({ pushed_at: null }).eq('id', id); return fail('Could not find the phones: ' + error.message, 500) }
      subs = (data as any[]) || []
    } else if (kind === 'live') {
      const { data: c } = await db.from('live_classes').select('*').eq('id', id).maybeSingle()
      if (!c) return fail('Class not found.', 404)
      if (c.created_by !== user.id && !admin) return fail('Only the tutor who posted the class can send it.', 403)
      if (c.ends_at) return fail('This class has ended.')
      table = 'live_classes'
      const now = new Date(c.starts_at).getTime() <= Date.now() + 5 * 60000
      const what = [c.subject, c.topic].filter(Boolean).join(' • ')
      msg = now
        ? { title: '🔴 LIVE now: ' + c.title, body: (what ? what + '. ' : '') + 'Tap to join the class.', url: '/dashboard', tag: 'live-' + c.id }
        : { title: '📅 New live class: ' + c.title, body: (what ? what + ' • ' : '') + 'Starts ' + lagosTime(c.starts_at), url: '/dashboard', tag: 'live-' + c.id }
      const { data: claimed } = await db.from(table).update({ pushed_at: new Date().toISOString() }).eq('id', id).is('pushed_at', null).select('id')
      if (!claimed?.length) return fail('This class was already sent to phones.', 409)
      const { data, error } = await db.rpc('live_push_targets', { p_id: id })
      if (error) { await db.from(table).update({ pushed_at: null }).eq('id', id); return fail('Could not find the phones: ' + error.message, 500) }
      subs = (data as any[]) || []
    } else return fail('Unknown kind.')

    const cap = Math.round(Number(process.env.MAX_PUSH_PER_SEND)) || 5000
    const r = await sendPush(subs.slice(0, cap), msg, site)
    await dropGone(db, r.gone)
    if (r.sent === 0 && r.failed > 0) {
      await db.from(table).update({ pushed_at: null }).eq('id', id)   // nothing went out: allow another try
      return fail('No phone accepted the message: ' + r.error, 502)
    }
    if (countCol) await db.from(table).update({ [countCol]: r.sent }).eq('id', id)
    return NextResponse.json({ ok: true, sent: r.sent, failed: r.failed, phones: subs.length })
  } catch (e: any) {
    return fail(e?.message || 'Something went wrong.', 500)
  }
}
