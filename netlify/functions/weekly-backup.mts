// Netlify SCHEDULED FUNCTION (Phase L): every Sunday at 02:00 Lagos time, saves a copy of the important tables
// (payments, accounts, tutorial centres, staff questions and notes, results...) into the PRIVATE Supabase
// storage bucket "backups" (supabase-setup.sql section 23). Keeps the newest 8 weeks (BACKUP_KEEP to change).
// Put this file at  netlify/functions/weekly-backup.mts  (next to daily-reminders.mts).
// Needs on Netlify: SUPABASE_SERVICE_ROLE_KEY and NEXT_PUBLIC_SUPABASE_URL (the same keys as payments).
import { createClient } from '@supabase/supabase-js'
import { runBackup } from '../../app/api/_backup'

export const config = { schedule: '0 1 * * 0' }   // 01:00 UTC Sunday = 02:00 in Lagos

export default async () => {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) { console.log('weekly-backup: Supabase keys not set'); return new Response('not configured') }
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const r = await runBackup(db)
  console.log(`weekly-backup ${r.day}: saved ${r.saved.join(', ')}${r.failed.length ? ' | FAILED ' + r.failed.join('; ') : ''} | old backups removed: ${r.removed}`)
  return new Response(`saved ${r.saved.length}, failed ${r.failed.length}`)
}
