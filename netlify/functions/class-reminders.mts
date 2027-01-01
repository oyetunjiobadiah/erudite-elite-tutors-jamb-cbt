// Netlify SCHEDULED FUNCTION: every 15 minutes (Dec 29: fewer runs, fewer Netlify credits) on the live site.
// Put this file at  netlify/functions/class-reminders.mts  (next to daily-reminders.mts).
// A live class that was SCHEDULED ahead of time gets a "starts soon" phone notification about 15 minutes
// before it starts (once only). Classes started "now" were already announced when the tutor started them.
// Needs on Netlify: NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SUPABASE_URL.
import { createClient } from '@supabase/supabase-js'
import { pushReady } from '../../app/api/notify/_push'
import { classReminders } from '../../app/api/notify/_classes'

export const config = { schedule: '*/15 * * * *' }

export default async () => {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!pushReady() || !url || !key) return new Response('not configured')
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const sent = await classReminders(db)
  return new Response(`sent ${sent}`)
}
