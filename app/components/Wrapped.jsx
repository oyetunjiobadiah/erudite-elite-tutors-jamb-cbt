'use client'
// JAMB WRAPPED (Phase O): a Spotify-Wrapped-style story of a student's year of practice.
//   WrappedCard   Home card: countdown until Wrapped opens (after the UTME), then "Open my Wrapped"
//   buildWrapped  works out every number from the student's own history (phone + online)
// The page itself is app/wrapped/page.tsx. The opening date is NEXT_PUBLIC_WRAPPED_OPENS on Netlify
// (e.g. 2027-05-16); tutors and admins can always preview it.
import { useEffect, useState } from 'react'
import { DISPLAY } from './fonts'
import { jambScore, isCbtMode } from './jambScore'

export const WRAPPED_YEAR = 2027
export const WRAPPED_OPENS = (() => {
  const v = (process.env.NEXT_PUBLIC_WRAPPED_OPENS || '').trim()
  const t = v ? new Date(v.length <= 10 ? v + 'T08:00:00+01:00' : v).getTime() : NaN
  return isNaN(t) ? new Date('2027-05-16T08:00:00+01:00').getTime() : t
})()
export const wrappedOpen = (now = Date.now()) => now >= WRAPPED_OPENS

function useNow(ms = 1000) {
  const [now, setNow] = useState(0)
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t) }, [ms])
  return now
}
export function countdownParts(ms) {
  const s = Math.max(0, Math.floor(ms / 1000))
  return { d: Math.floor(s / 86400), h: Math.floor(s % 86400 / 3600), m: Math.floor(s % 3600 / 60), s: s % 60 }
}

export function WrappedCard({ onOpen }) {
  const now = useNow(1000)
  if (!now) return null
  const open = wrappedOpen(now)
  const c = countdownParts(WRAPPED_OPENS - now)
  return (
    <div className="mt-4 rounded-2xl overflow-hidden shadow-xl text-white relative" style={{ background: 'linear-gradient(135deg,#1DB954 0%,#0A2463 45%,#7C3AED 100%)' }}>
      <div className="absolute -right-6 -top-6 w-32 h-32 rounded-full bg-white/10" aria-hidden="true" />
      <div className="absolute right-10 bottom-[-30px] w-24 h-24 rounded-full bg-[#F5D76E]/20" aria-hidden="true" />
      <div className="relative p-5 flex items-center gap-4 flex-wrap">
        <span className="text-5xl">🎁</span>
        <div className="flex-1 min-w-[180px]">
          <p className="text-[10px] font-black tracking-widest text-[#F5D76E]">JAMB WRAPPED {WRAPPED_YEAR}</p>
          <p className="font-black text-xl leading-tight" style={DISPLAY}>{open ? 'Your year of practice is ready!' : 'Your year of practice, wrapped.'}</p>
          <p className="text-xs text-white/80 mt-0.5">{open ? 'Hours studied, questions answered, your best subject, your score journey and your study personality.' : `Unlocks after the ${WRAPPED_YEAR} UTME. Every question you answer now makes it bigger.`}</p>
        </div>
        {open
          ? <button onClick={onOpen} className="bg-white text-[#0A2463] font-black rounded-xl px-5 py-3 shadow-lg">Open my Wrapped ▶</button>
          : <div className="flex gap-1.5" aria-label="Countdown">
              {[['d', 'days'], ['h', 'hrs'], ['m', 'min'], ['s', 'sec']].map(([k, l]) => (
                <div key={k} className="bg-black/25 rounded-xl px-2.5 py-1.5 text-center min-w-[52px]">
                  <p className="font-black text-xl tabular-nums leading-none">{String(c[k]).padStart(2, '0')}</p>
                  <p className="text-[9px] text-white/70 mt-0.5">{l}</p>
                </div>
              ))}
            </div>}
      </div>
    </div>
  )
}

// ---------------- numbers ----------------
const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? d } catch { return d } }
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// rows: [{at (ms), mode, total, score, per {Subject:{score,total}}, secs, jamb}]
export function normaliseLocal(list) {
  return (list || []).map(r => {
    const at = Number(r.at || r.id) || (r.date ? new Date(r.date).getTime() : 0)
    return { at, mode: r.mode, total: r.total || 0, score: r.score || 0, per: r.per || {}, secs: Number(r.secs) || 0, jamb: isCbtMode(r.mode) ? jambScore(r.per, r.score, r.total) : null }
  }).filter(r => r.total > 0)
}
export function normaliseOnline(rows) {
  return (rows || []).map(r => ({ at: new Date(r.created_at).getTime(), mode: r.mode, total: r.total || 0, score: r.score || 0, per: r.per_subject || {}, secs: Number(r.duration_s) || 0, jamb: isCbtMode(r.mode) ? (r.jamb_score ?? jambScore(r.per_subject, r.score, r.total)) : null })).filter(r => r.total > 0)
}

export function buildWrapped({ rows, streak, xp, level, badges, communityAnswers = 0 }) {
  const papers = [...rows].sort((a, b) => a.at - b.at)
  const questions = papers.reduce((a, r) => a + r.total, 0)
  const correct = papers.reduce((a, r) => a + r.score, 0)
  // time: real seconds when saved, otherwise about 40 seconds a question
  const secs = papers.reduce((a, r) => a + (r.secs || r.total * 40), 0)
  const hours = Math.round(secs / 360) / 10
  const subj = {}
  for (const r of papers) for (const [s, v] of Object.entries(r.per || {})) { const x = subj[s] || (subj[s] = { s, score: 0, total: 0 }); x.score += v.score || 0; x.total += v.total || 0 }
  const subjects = Object.values(subj).map(x => ({ ...x, pct: x.total ? Math.round(x.score / x.total * 100) : 0 })).sort((a, b) => b.total - a.total)
  const mostPractised = subjects[0] || null
  const best = [...subjects].filter(x => x.total >= 20).sort((a, b) => b.pct - a.pct)[0] || mostPractised
  const cbt = papers.filter(r => r.jamb != null)
  const firstJamb = cbt[0]?.jamb ?? null, bestJamb = cbt.length ? Math.max(...cbt.map(r => r.jamb)) : null, lastJamb = cbt.length ? cbt[cbt.length - 1].jamb : null
  const mocks = papers.filter(r => r.mode === 'mock').length
  // when do they study?
  const hourCount = Array(24).fill(0), dayCount = Array(7).fill(0)
  for (const r of papers) if (r.at) { const d = new Date(r.at); hourCount[d.getHours()] += r.total; dayCount[d.getDay()] += r.total }
  const topHour = hourCount.indexOf(Math.max(...hourCount))
  const topDay = DOW[dayCount.indexOf(Math.max(...dayCount))]
  const longest = papers.reduce((m, r) => Math.max(m, r.secs || 0), 0)
  const wotd = read('eet_wotd', { days: [] }), qotd = read('eet_qotd', {}), trivia = read('eet_trivia', {})
  const words = wotd.days?.length || 0
  // study personality
  const night = hourCount.slice(21).concat(hourCount.slice(0, 4)).reduce((a, b) => a + b, 0)
  const early = hourCount.slice(4, 8).reduce((a, b) => a + b, 0)
  const avgSession = papers.length ? secs / papers.length : 0
  let persona = { name: 'The Steady Climber', icon: '🧗', line: 'Little by little, every day. That is how mountains are climbed.' }
  if (questions >= 300 && night / questions > 0.4) persona = { name: 'The Night Owl', icon: '🦉', line: 'While others slept, you were solving questions.' }
  else if (questions >= 300 && early / questions > 0.3) persona = { name: 'The Early Bird', icon: '🐦', line: 'You beat the sunrise to your books.' }
  else if (mocks >= 10) persona = { name: 'The Mock Master', icon: '🎯', line: 'You sat so many full mocks that the real thing felt familiar.' }
  else if (subjects.length >= 6) persona = { name: 'The All-Rounder', icon: '🌍', line: 'You explored subject after subject, curious about everything.' }
  else if (avgSession >= 45 * 60) persona = { name: 'The Marathoner', icon: '🏃', line: 'Long, focused sessions. You have serious stamina.' }
  else if (papers.length >= 60) persona = { name: 'The Sprinter', icon: '⚡', line: 'Quick sessions, again and again. Consistency is your superpower.' }
  return {
    papers: papers.length, questions, correct, accuracy: questions ? Math.round(correct / questions * 100) : 0, hours,
    studyDays: streak?.total || 0, bestStreak: streak?.best || 0,
    subjects, mostPractised, best, firstJamb, bestJamb, lastJamb, mocks, cbtCount: cbt.length,
    topHour, topDay, longestMin: Math.round(longest / 60), words, qotd: qotd.total || 0,
    trivia: Number(trivia.answered) || 0, triviaRight: Number(trivia.correct) || 0, communityAnswers,
    xp, level, badges, persona,
    since: papers[0]?.at || null,
  }
}
export const hourLabel = h => { const s = h % 12 || 12; return `${s}${h < 12 ? 'am' : 'pm'}` }

// ---------------- MONTHLY WRAPPED (user, Dec 29) ----------------
// /wrapped?month=YYYY-MM : the same story for one calendar month (Lagos time). A month's Wrapped unlocks when the
// month ends (00:00 on the 1st of the next month); the dashboard card counts down to it and opens last month's.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const lagosParts = (ms) => { const d = new Date(ms + 3600e3); return { y: d.getUTCFullYear(), m: d.getUTCMonth() } }
export const monthKeyOf = (ms) => { const { y, m } = lagosParts(ms); return `${y}-${String(m + 1).padStart(2, '0')}` }
export function monthPeriod(key) {
  const m = /^(\d{4})-(\d{2})$/.exec(key || ''); if (!m) return null
  const y = Number(m[1]), mo = Number(m[2]) - 1; if (mo < 0 || mo > 11) return null
  const start = Date.UTC(y, mo, 1) - 3600e3, end = Date.UTC(y, mo + 1, 1) - 3600e3   // midnight in Lagos (UTC+1)
  return { key, y, m: mo, start, end, short: MONTHS[mo], label: `${MONTHS[mo]} ${y}`, next: MONTHS[(mo + 1) % 12] }
}
export const prevMonthKey = (ms) => { const { y, m } = lagosParts(ms); return m ? `${y}-${String(m).padStart(2, '0')}` : `${y - 1}-12` }
// study days and best streak inside one month, from the practice sessions
export function monthStreak(rows) {
  const days = [...new Set(rows.filter(r => r.at).map(r => new Date(r.at + 3600e3).toISOString().slice(0, 10)))].sort()
  let best = 0, run = 0, prev = null
  for (const d of days) { const t = Date.parse(d); run = prev !== null && t - prev === 864e5 ? run + 1 : 1; best = Math.max(best, run); prev = t }
  return { total: days.length, best }
}
export function practisedToday() {
  try {
    const t = new Date(Date.now() + 3600e3).toISOString().slice(0, 10)
    const days = JSON.parse(localStorage.getItem('eet_days') || '[]')
    return Array.isArray(days) && days.includes(t)
  } catch { return false }
}

export function MonthlyWrappedCard({ onOpen }) {
  const now = useNow(1000)
  const [soFar, setSoFar] = useState(null)
  useEffect(() => {
    if (!now) return
    try {
      const p = monthPeriod(monthKeyOf(Date.now()))
      const rows = normaliseLocal(JSON.parse(localStorage.getItem('eet_results') || '[]')).filter(r => r.at >= p.start && r.at < p.end)
      setSoFar({ q: rows.reduce((a, r) => a + r.total, 0), days: monthStreak(rows).total, today: practisedToday() })
    } catch { setSoFar({ q: 0, days: 0, today: false }) }
  }, [now > 0])  // eslint-disable-line react-hooks/exhaustive-deps
  if (!now) return null
  const cur = monthPeriod(monthKeyOf(now)), last = monthPeriod(prevMonthKey(now))
  const c = countdownParts(cur.end - now)
  return (
    <div className="mt-3 rounded-2xl overflow-hidden shadow-xl text-white relative" style={{ background: 'linear-gradient(135deg,#F97316 0%,#DB2777 50%,#7C3AED 100%)' }}>
      <div className="absolute -left-6 -bottom-8 w-28 h-28 rounded-full bg-white/10" aria-hidden="true" />
      <div className="relative p-5">
        <div className="flex items-center gap-4 flex-wrap">
          <span className="text-5xl">📅</span>
          <div className="flex-1 min-w-[180px]">
            <p className="text-[10px] font-black tracking-widest text-[#FDE68A]">MONTHLY WRAPPED</p>
            <p className="font-black text-xl leading-tight" style={DISPLAY}>Your {cur.short} Wrapped unlocks in</p>
            <p className="text-xs text-white/85 mt-0.5">{soFar ? `So far this month: ${soFar.q.toLocaleString()} questions on ${soFar.days} day${soFar.days === 1 ? '' : 's'}.` : ' '} {soFar && !soFar.today ? 'You have not practised today yet: every question makes it bigger!' : soFar ? 'Great, you practised today! 🔥' : ''}</p>
          </div>
          <div className="flex gap-1.5" aria-label="Countdown">
            {[['d', 'days'], ['h', 'hrs'], ['m', 'min'], ['s', 'sec']].map(([k, l]) => (
              <div key={k} className="bg-black/25 rounded-xl px-2.5 py-1.5 text-center min-w-[52px]">
                <p className="font-black text-xl tabular-nums leading-none">{String(c[k]).padStart(2, '0')}</p>
                <p className="text-[9px] text-white/75 mt-0.5">{l}</p>
              </div>
            ))}
          </div>
        </div>
        <button onClick={() => onOpen(last.key)} className="mt-3 w-full bg-white text-[#9D174D] font-black rounded-xl py-2.5 text-sm shadow">🎁 Open my {last.label} Wrapped ▶</button>
      </div>
    </div>
  )
}
