// STREAK SAVER reminders (supabase-setup.sql section 28), sent by netlify/functions/streak-reminders.mts.
// Duolingo-style nudges at 10:00 pm, 11:00 pm, 11:30 pm and 11:50 pm (Lagos) to students who have NOT studied today.
// Each nudge is claimed in email_log first (kind push_streak_<slot>, key = Lagos date), so it goes once even if runs overlap.
// The moment a student studies (any question, Question of the Day or Word of the Day quiz) they drop off the list.
import { sendPush, dropGone, subsOfUsers } from './_push'

const LAGOS_MS = 3600e3 // Lagos is UTC+1 all year
export type Slot = 's22' | 's23' | 's2330' | 's2350'

// which slot (if any) the current time belongs to; the function runs every 10 minutes from 9 pm to 11:59 pm UTC+1
export function slotNow(ms = Date.now()): Slot | null {
  const d = new Date(ms + LAGOS_MS), h = d.getUTCHours(), m = d.getUTCMinutes()
  if (h === 22 && m < 10) return 's22'
  if (h === 23 && m < 10) return 's23'
  if (h === 23 && m >= 30 && m < 40) return 's2330'
  if (h === 23 && m >= 50) return 's2350'
  return null
}
export const lagosDate = (ms = Date.now()) => new Date(ms + LAGOS_MS).toISOString().slice(0, 10)

const pick = <T,>(a: T[], seed: number) => a[Math.abs(seed) % a.length]
const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h }

// the message for one student (streak = days in a row ending yesterday; 0 = no streak to lose)
export function streakMessage(slot: Slot, streak: number, name: string, seed = 0) {
  const n = (name || '').trim() || 'Scholar'
  const d = `${streak} day${streak === 1 ? '' : 's'}`, dd = `${streak}-day`
  if (streak <= 0) {
    const M: Record<Slot, [string, string][]> = {
      s22: [[`📚 ${n}, today isn't over yet!`, 'Answer just 5 questions and start a brand-new streak tonight. 🔥'],
            ['🌙 One small step tonight?', 'A 2-minute Question of the Day is enough to start your streak. Your future self will thank you.']],
      s23: [['⏳ 1 hour left in today', `${n}, will today pass without a single question? Start your streak now.`],
            ['😢 Your books miss you', "Just one quick practice before midnight. Let's start that streak!"]],
      s2330: [['⚡ 30 minutes left!', "Quick! One Word of the Day or 5 questions and today counts. Don't let it slip."]],
      s2350: [['🚨 10 minutes to midnight!', `${n}, a single question now starts your streak. Go go go!`]],
    }
    const [title, body] = pick(M[slot], seed)
    return { title, body }
  }
  const M: Record<Slot, [string, string][]> = {
    s22: [[`🔥 Save your ${dd} streak!`, `${n}, you haven't studied today. A few questions keep your fire burning.`],
          [`🔥 Your ${dd} streak is waiting…`, "Don't let it break tonight. 5 quick questions is all it takes."],
          [`📚 ${n}, keep the streak alive!`, `${d} in a row! Don't stop now; JAMB rewards consistency.`]],
    s23: [[`😟 Your ${dd} streak is in danger!`, `Only 1 hour left. Will you really let ${d} of hard work disappear?`],
          ['⏳ 1 hour to midnight', `${n}, come back now! Your ${dd} streak ends at 12 am if you don't study.`],
          [`💔 Don't break my heart, ${n}!`, `Your ${dd} streak is crying for you. One quick practice saves it.`]],
    s2330: [[`⚡ 30 minutes to save your ${dd} streak!`, 'Quick: one Question of the Day or Word of the Day counts. Hurry!'],
            [`😱 Your ${dd} streak is almost gone!`, `${n}, will today pass without studying? 30 minutes left!`]],
    s2350: [['🚨 LAST CALL: 10 minutes left!', `Your ${dd} streak dies at midnight. One question saves it. NOW, ${n}!`],
            [`🆘 ${n}, your streak is about to break!`, `10 minutes left to keep your ${dd} streak. Tap here and answer one question.`]],
  }
  const [title, body] = pick(M[slot], seed)
  return { title, body }
}

export async function streakReminders(db: any, ms = Date.now(), force?: Slot) {
  const slot = force || slotNow(ms)
  if (!slot) return { slot: null, sent: 0 }
  const day = lagosDate(ms)
  const { data: targets, error } = await db.rpc('streak_save_targets')
  if (error || !targets?.length) return { slot, sent: 0 }
  // claim each student for this slot tonight (once only)
  const kind = 'push_streak_' + slot
  const claimed = new Set<string>()
  for (let i = 0; i < targets.length; i += 500) {
    const rows = targets.slice(i, i + 500).map((t: any) => ({ kind, user_id: t.user_id, key: day }))
    const { data } = await db.from('email_log').upsert(rows, { onConflict: 'kind,user_id,key', ignoreDuplicates: true }).select('user_id')
    for (const r of data || []) claimed.add(r.user_id)
  }
  const list = targets.filter((t: any) => claimed.has(t.user_id))
  if (!list.length) return { slot, sent: 0 }
  const by: Record<string, any[]> = {}
  for (const s of await subsOfUsers(db, list.map((t: any) => t.user_id))) (by[s.user_id as string] = by[s.user_id as string] || []).push(s)
  let sent = 0; const gone: string[] = []
  for (const t of list) {
    const phones = by[t.user_id]; if (!phones?.length) continue
    const m = streakMessage(slot, Number(t.streak) || 0, t.name || '', hash(t.user_id + day))
    const res = await sendPush(phones, { ...m, url: '/dashboard?streak=1', tag: 'streak-save' })
    sent += res.sent; gone.push(...res.gone)
  }
  if (gone.length) await dropGone(db, gone)
  return { slot, sent }
}
