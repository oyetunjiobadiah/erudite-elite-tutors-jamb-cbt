// Netlify SCHEDULED FUNCTION (Phase J): every hour, marks Monthly Assessment papers whose 2 hours ran out
// without a submit (phone died, tab closed...), using the answers the server saved while the student was writing.
// Put this file at  netlify/functions/finalize-monthly.mts  (next to daily-reminders.mts).
// Dec 24: it also confirms LAST month's cash-prize winners once the month is over (SQL section 35, settle_month_prizes;
// runs once per month: later calls do nothing). Admin > Prizes can do the same by hand.
// Needs on Netlify: SUPABASE_SERVICE_ROLE_KEY and NEXT_PUBLIC_SUPABASE_URL (the same keys as payments).
import { adminDb, finalizeExpired } from '../../app/api/monthly/_paper'

export const config = { schedule: '@hourly' }

export default async () => {
  try {
    const db = adminDb()
    const n = await finalizeExpired(db)
    console.log(`finalize-monthly: marked ${n} paper(s)`)
    // last month in Lagos time, e.g. '2027-01' when it is now February
    const lagos = new Date(Date.now() + 3600 * 1000)
    const prev = new Date(Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth() - 1, 1)).toISOString().slice(0, 7)
    try {
      const { data: w, error } = await db.rpc('settle_month_prizes', { p_month: prev })
      if (error) console.log('finalize-monthly: prizes ' + error.message)
      else if (w) console.log(`finalize-monthly: confirmed ${w} prize winner(s) for ${prev}`)
    } catch {}
    return new Response(`marked ${n}`)
  } catch (e: any) {
    console.log('finalize-monthly: ' + (e?.message || e))
    return new Response('not configured')
  }
}
