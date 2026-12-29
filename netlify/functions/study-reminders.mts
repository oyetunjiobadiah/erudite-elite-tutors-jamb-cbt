// Netlify SCHEDULED FUNCTION: every 15 minutes (Dec 29: fewer runs, fewer Netlify credits) on the live site (next to class-reminders.mts).
// Sends the Study Plan phone reminders: about 5 minutes before (or the student's choice) and at the start time.
// Needs on Netlify: NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SUPABASE_URL.
import { createClient } from '@supabase/supabase-js'
import { pushReady } from '../../app/api/notify/_push'
import { studyReminders } from '../../app/api/notify/_study'

export const config = { schedule: '*/15 * * * *' }

export default async () => {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!pushReady() || !url || !key) return new Response('not configured')
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const sent = await studyReminders(db)
  return new Response(`sent ${sent}`)
}
