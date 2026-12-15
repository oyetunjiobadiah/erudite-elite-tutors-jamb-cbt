// Netlify SCHEDULED FUNCTION (Phase J): every hour, marks Monthly Assessment papers whose 2 hours ran out
// without a submit (phone died, tab closed...), using the answers the server saved while the student was writing.
// Put this file at  netlify/functions/finalize-monthly.mts  (next to daily-reminders.mts).
// Needs on Netlify: SUPABASE_SERVICE_ROLE_KEY and NEXT_PUBLIC_SUPABASE_URL (the same keys as payments).
import { adminDb, finalizeExpired } from '../../app/api/monthly/_paper'

export const config = { schedule: '@hourly' }

export default async () => {
  try {
    const n = await finalizeExpired(adminDb())
    console.log(`finalize-monthly: marked ${n} paper(s)`)
    return new Response(`marked ${n}`)
  } catch (e: any) {
    console.log('finalize-monthly: ' + (e?.message || e))
    return new Response('not configured')
  }
}
