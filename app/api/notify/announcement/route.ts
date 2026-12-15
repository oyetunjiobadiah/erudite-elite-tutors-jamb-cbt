// Email one announcement to everyone who can see it (same audience rules as the 🔔 bell).
// POST { id }   header Authorization: Bearer <supabase access token>
// Only the person who posted it (or an admin) may send it, and each announcement can be emailed ONCE.
import { NextResponse } from 'next/server'
import { serverDb, userFromRequest } from '../../paystack/_lib'
import { tooMany, SLOW_DOWN } from '../../_rate'
import { emailReady, sendMany, announcementMail, siteUrl } from '../_email'

const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status })

export async function POST(req: Request) {
  try {
    if (!emailReady()) return fail('Emails are not set up yet: add RESEND_API_KEY on Netlify, then redeploy.', 503)
    const user = await userFromRequest(req)
    if (!user) return fail('Please log in again.', 401)
    const body: any = await req.json().catch(() => ({}))
    const id = String(body.id || '')
    if (!/^[0-9a-f-]{36}$/i.test(id)) return fail('Unknown announcement.')
    const db = serverDb()
    if (await tooMany(db, 'email-ann:' + user.id, 20, 3600)) return fail(SLOW_DOWN, 429)
    const { data: a } = await db.from('announcements').select('*').eq('id', id).maybeSingle()
    if (!a) return fail('Announcement not found.', 404)
    const { data: me } = await db.from('profiles').select('role').eq('id', user.id).maybeSingle()
    const admin = ['admin', 'super_admin'].includes(me?.role || '')
    if (a.created_by !== user.id && !admin) return fail('Only the person who posted it can email it.', 403)
    if (a.expires_at && new Date(a.expires_at) <= new Date()) return fail('This announcement has ended.')

    // claim it first, so two clicks can never send it twice
    const { data: claimed } = await db.from('announcements').update({ emailed_at: new Date().toISOString() }).eq('id', id).is('emailed_at', null).select('id')
    if (!claimed?.length) return fail('This announcement was already emailed.', 409)

    const { data: people, error } = await db.rpc('announcement_recipients', { p_id: id })
    if (error) { await db.from('announcements').update({ emailed_at: null }).eq('id', id); return fail('Could not find the readers: ' + error.message, 500) }
    const cap = Math.round(Number(process.env.MAX_EMAILS_PER_SEND)) || 2000
    const list = ((people as any[]) || []).filter(p => p.email).slice(0, cap)
    const site = siteUrl(new URL(req.url).origin)
    const res = await sendMany(list.map(p => announcementMail(a, p, site)))
    if (res.sent === 0 && list.length) {
      await db.from('announcements').update({ emailed_at: null }).eq('id', id)   // nothing went out: allow another try
      return fail('No email could be sent: ' + res.error, 502)
    }
    await db.from('announcements').update({ email_count: res.sent }).eq('id', id)
    return NextResponse.json({ ok: true, sent: res.sent, failed: res.failed, total: list.length, error: res.failed ? res.error : undefined })
  } catch (e: any) {
    return fail(e?.message || 'Something went wrong.', 500)
  }
}
