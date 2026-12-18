// Netlify SCHEDULED FUNCTION: runs every 10 minutes from 9 pm to 11:59 pm UTC (10 pm to 12:59 am Lagos).
// Sends the "🔥 Save your streak!" phone notifications at 10:00 pm, 11:00 pm, 11:30 pm and 11:50 pm Lagos time
// to students who have not studied today (see app/api/notify/_streak.ts). Other runs do nothing.
// Needs on Netlify: NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SUPABASE_URL.
// To stop them for everyone: set STREAK_REMINDERS=off.
import { createClient } from '@supabase/supabase-js'
import { pushReady } from '../../app/api/notify/_push'
import { streakReminders } from '../../app/api/notify/_streak'

export const config = { schedule: '*/10 21,22 * * *' }

export default async () => {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (process.env.STREAK_REMINDERS === 'off') return new Response('off')
  if (!pushReady() || !url || !key) return new Response('not configured')
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const r = await streakReminders(db)
  return new Response(`slot ${r.slot} sent ${r.sent}`)
}
