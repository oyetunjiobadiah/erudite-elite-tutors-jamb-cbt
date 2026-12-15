// WEEKLY BACKUP of the important tables (Phase L), used by netlify/functions/weekly-backup.mts.
// Each table is saved as <date>/<table>.json.gz in the PRIVATE Supabase storage bucket "backups"
// (supabase-setup.sql section 23). The newest BACKUP_KEEP weeks are kept (default 8); older ones are deleted.
// To restore a table: download the file from Supabase > Storage > backups, unzip it, and import the JSON rows.
import { gzipSync } from 'zlib'

// most important first, so a slow run still saves the money and account tables
export const BACKUP_TABLES: [string, string][] = [
  ['payments', 'id'], ['profiles', 'id'], ['centres', 'id'], ['centre_members', 'centre_id,user_id'], ['centre_keys', 'centre_id'],
  ['centre_plans', 'code'], ['app_meta', 'key'], ['question_bank_extra', 'id'], ['question_edits', 'id'], ['topic_resources', 'id'],
  ['announcements', 'id'], ['live_classes', 'id'], ['monthly_mock_results', 'id'], ['exam_results', 'id'],
]

export async function runBackup(db: any, now = new Date(), deadlineMs = 25000) {
  const started = Date.now()
  const day = now.toISOString().slice(0, 10)
  const saved: string[] = [], failed: string[] = []
  for (const [table, order] of BACKUP_TABLES) {
    if (Date.now() - started > deadlineMs) { failed.push(table + ' (out of time)'); continue }
    try {
      const rows: any[] = []
      for (let from = 0; ; from += 1000) {
        let q = db.from(table).select('*')
        for (const col of order.split(',')) q = q.order(col, { ascending: true })   // a fixed order, so pages never overlap
        const { data, error } = await q.range(from, from + 999)
        if (error) throw new Error(error.message)
        rows.push(...(data || []))
        if (!data || data.length < 1000) break
      }
      const body = gzipSync(Buffer.from(JSON.stringify({ table, saved_at: now.toISOString(), count: rows.length, rows })))
      const { error } = await db.storage.from('backups').upload(`${day}/${table}.json.gz`, body, { contentType: 'application/gzip', upsert: true })
      if (error) throw new Error(error.message)
      saved.push(`${table} (${rows.length})`)
    } catch (e: any) {
      failed.push(`${table}: ${e?.message || e}`)
    }
  }
  // keep only the newest N backup dates
  const keep = Math.max(1, Math.round(Number(process.env.BACKUP_KEEP)) || 8)
  let removed = 0
  try {
    const { data: folders } = await db.storage.from('backups').list('', { limit: 1000 })
    const dates = (folders || []).map((f: any) => f.name).filter((n: string) => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort().reverse()
    for (const old of dates.slice(keep)) {
      const { data: files } = await db.storage.from('backups').list(old, { limit: 1000 })
      const paths = (files || []).map((f: any) => `${old}/${f.name}`)
      if (paths.length) { await db.storage.from('backups').remove(paths); removed++ }
    }
  } catch {}
  return { day, saved, failed, removed }
}
