// Netlify SCHEDULED FUNCTION: every Sunday at 6 pm (Lagos time) it emails each parent a weekly progress report,
// for students who switched "Send my parent a weekly progress report" on at My Profile (supabase-setup.sql section 24).
// Put this file at  netlify/functions/weekly-parent-report.mts  (next to daily-reminders.mts).
// Needs on Netlify: RESEND_API_KEY, SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SUPABASE_URL (EMAIL_FROM for your own domain).
// Each parent gets at most one report per week (email_log kind 'parent_week'). Switch all of them off with PARENT_REPORTS=off.
import { createClient } from '@supabase/supabase-js'
import { emailReady, sendMany, siteUrl, parentReportMail, type Mail } from '../../app/api/notify/_email'

export const config = { schedule: '0 17 * * 0' }   // 17:00 UTC Sunday = 18:00 in Lagos

export default async () => {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if ((process.env.PARENT_REPORTS || '').toLowerCase() === 'off') return new Response('parent reports switched off')
  if (!url || !key || !emailReady()) { console.log('weekly-parent-report: email or Supabase keys not set; nothing sent'); return new Response('not configured') }
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const week = new Date().toISOString().slice(0, 10)
  const { data: rows, error } = await db.rpc('parent_report_rows')
  if (error) { console.log('weekly-parent-report:', error.message); return new Response('error') }
  const site = siteUrl()
  const mails: Mail[] = [], logs: any[] = []
  for (const r of (rows || []) as any[]) {
    if (!r.parent_email) continue
    const { data: seen } = await db.from('email_log').select('key').eq('kind', 'parent_week').eq('user_id', r.user_id).eq('key', week).maybeSingle()
    if (seen) continue
    mails.push(parentReportMail(r, site)); logs.push({ kind: 'parent_week', user_id: r.user_id, key: week })
  }
  if (!mails.length) return new Response('nothing to send')
  const res = await sendMany(mails)
  if (res.sent) await db.from('email_log').upsert(logs.slice(0, res.sent), { onConflict: 'kind,user_id,key', ignoreDuplicates: true })
  console.log(`weekly-parent-report: sent ${res.sent}, failed ${res.failed} ${res.error || ''}`)
  return new Response(`sent ${res.sent}`)
}
