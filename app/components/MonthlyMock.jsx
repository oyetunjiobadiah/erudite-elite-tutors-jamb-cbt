'use client'
// MONTHLY ASSESSMENT: a Full JAMB Mock (4 subjects, 2 hours) open ONLY on the last day of each month
// (00:00 to 23:59, device time), ONE attempt per student per month, ranked on a shared leaderboard.
// Supabase table "monthly_mock_results" (see supabase-setup.sql): a row is created when the student starts
// (so the attempt is used even if they leave), and the score is filled in when the paper is submitted.
import { useEffect, useState, useCallback } from 'react'
import { supabase } from '../../lib/supabase'
import { usePlayApp } from './playApp'
import './offlineAuth'   // keeps students logged in when offline

export const monthInfo = (now = new Date()) => {
  const y = now.getFullYear(), m = now.getMonth()
  const lastDay = new Date(y, m + 1, 0).getDate()
  const start = new Date(y, m, lastDay, 0, 0, 0)
  const end = new Date(y, m + 1, 1, 0, 0, 0)
  const key = `${y}-${String(m + 1).padStart(2, '0')}`
  const label = start.toLocaleDateString([], { month: 'long', year: 'numeric' })
  return { key, label, start, end, isOpen: now >= start && now < end }
}
const pad = n => String(n).padStart(2, '0')
const split = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return { d: Math.floor(s / 86400), h: Math.floor(s % 86400 / 3600), m: Math.floor(s % 3600 / 60), s: s % 60 } }

// Has this user already used this month's attempt? (local flag first, then Supabase)
export const checkAttempt = async (userId, key) => {
  try { if (localStorage.getItem(`eet_monthly_${key}`)) return true } catch {}
  if (!userId) return false
  try {
    const { data, error } = await supabase.from('monthly_mock_results').select('id').eq('user_id', userId).eq('month', key).limit(1)
    if (!error && data?.length) { try { localStorage.setItem(`eet_monthly_${key}`, 'started') } catch {}; return true }
  } catch {}
  return false
}

// Phase J: the SERVER sets, times and marks the Monthly Assessment (app/api/monthly/route.ts).
// monthlyApi('start' | 'save' | 'submit', {...}) -> the JSON answer, or { ok:false, offline:true } with no connection.
export const monthlyApi = async (action, payload = {}) => {
  try {
    const { data } = await supabase.auth.getSession()
    const token = data?.session?.access_token
    if (!token) return { ok: false, error: 'Please log in again.', status: 401 }
    const r = await fetch('/api/monthly', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ action, ...payload }) })
    const j = await r.json().catch(() => ({}))
    return { ...j, ok: r.ok && j?.ok !== false, status: r.status, error: j?.error }
  } catch { return { ok: false, offline: true, error: 'No internet connection.' } }
}

// Start (or resume) this month's paper on the server. Returns 'ok' | 'taken' | 'offline' | an error message
export const reserveAttempt = async (user, username, key, subjects) => {
  const r = await monthlyApi('start', { subjects })
  if (r.offline) return 'offline'
  if (r.done || r.status === 409) { try { localStorage.setItem(`eet_monthly_${key}`, 'done') } catch {}; return 'taken' }
  if (!r.ok) return r.error || 'Could not start the Monthly Assessment. Try again.'
  try { localStorage.setItem(`eet_monthly_${key}`, 'started') } catch {}
  return 'ok'
}

// A paper submitted while offline: send it again (the server marks it once; its saved answers count if time is up)
export const flushMonthlyQueue = async () => {
  try {
    const row = JSON.parse(localStorage.getItem('eet_monthly_queue') || 'null'); if (!row) return
    if (!row.answers) { localStorage.removeItem('eet_monthly_queue'); return }   // old-style entry: the server marks it by itself now
    const r = await monthlyApi('submit', { answers: row.answers })
    if (r.ok || (r.status && r.status < 500 && r.status !== 401)) localStorage.removeItem('eet_monthly_queue')
  } catch {}
}


// ---- Monthly cash prizes (SQL section 35): Premium members only; hidden in the Google Play app (Play rules on cash contests)
export const naira = n => '₦' + Number(n || 0).toLocaleString()
const PLACE = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th']
export function usePrizeInfo(month) {
  const [info, setInfo] = useState(null)
  useEffect(() => { let a = true; supabase.rpc('monthly_prize_info', { p_month: month }).then(({ data }) => { if (a) setInfo(data || null) }, () => {}); return () => { a = false } }, [month])
  return info
}
export function PrizeLine({ month, light }) {
  const play = usePlayApp()
  const info = usePrizeInfo(month)
  const amts = (info?.amounts || []).filter(x => x > 0)
  if (play || !info || !info.active || !amts.length) return null
  return (
    <a href="/prize" className={`block mt-3 rounded-xl px-3 py-2 text-[11px] font-bold ${light ? 'bg-[#FFF8DC] text-[#0A2463] border border-[#D4AF37]' : 'bg-white/15 text-white'}`}>
      💰 Cash prizes this month: {amts.map((a, i) => `${PLACE[i]} ${naira(a)}`).join(' • ')} <span className="opacity-80">— for Premium members. How it works ›</span>
    </a>
  )
}
function PrizeBoard({ month }) {
  const play = usePlayApp()
  const [b, setB] = useState(null)
  useEffect(() => { let a = true; setB(null); supabase.rpc('monthly_prize_board', { p_month: month }).then(({ data }) => { if (a) setB(data || null) }, () => {}); return () => { a = false } }, [month])
  const amts = (b?.info?.amounts || []).filter(x => x > 0)
  if (play || !b || !b.info?.active || !amts.length) return null
  const list = b.payouts?.length ? b.payouts.map(p => ({ rank: p.rank, username: p.username, prize: p.amount, status: p.status }))
    : (b.rows || []).slice(0, amts.length).map(r => ({ rank: r.rank, username: r.username, score: r.jamb_score, prize: amts[r.rank - 1], me: r.me }))
  return (
    <div className="bg-white rounded-2xl shadow-sm border mt-3 p-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="font-black text-[#0A2463] text-sm">💰 {b.final ? 'Prize winners' : 'Prize standings (live)'}</p>
        <a href="/prize" className="text-[11px] font-bold text-[#1E4DB5]">Rules & my prizes ›</a>
      </div>
      <p className="text-[11px] text-gray-500 mt-0.5">Only Premium members compete for the cash prizes: {amts.map((a, i) => `${PLACE[i]} ${naira(a)}`).join(', ')}.</p>
      {list.length === 0 ? <p className="text-xs text-gray-500 mt-3">No Premium member has finished this paper yet.</p> :
        <div className="mt-2 divide-y">{list.map(r => (
          <div key={r.rank} className={`flex items-center gap-3 py-2 ${r.me ? 'bg-[#FFF8DC] rounded-lg px-2' : ''}`}>
            <span className="text-xl w-8 text-center">{['🥇', '🥈', '🥉'][r.rank - 1] || r.rank}</span>
            <span className="flex-1 min-w-0 font-bold text-sm text-[#0A2463] break-words">{r.username}{r.me ? ' (You)' : ''}</span>
            {r.score != null && <span className="text-xs text-gray-500">{r.score}/400</span>}
            <span className="font-black text-sm text-green-700 whitespace-nowrap">{naira(r.prize)}{r.status === 'paid' ? ' ✓' : ''}</span>
          </div>))}</div>}
      {b.me && <p className="text-[11px] font-bold text-[#0A2463] mt-2">Your prize position: #{b.me.rank}</p>}
      {b.my_eligible === false && <p className="text-[11px] text-amber-700 mt-2">Your paper this month is not in the prize draw (cash prizes are for Premium members). Your score still counts on the leaderboard below.</p>}
    </div>
  )
}

export function MonthlyCard({ userId, ready, onStart, onLeaderboard }) {
  const [now, setNow] = useState(new Date())
  const [attempted, setAttempted] = useState(false)
  const info = monthInfo(now)
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t) }, [])
  useEffect(() => { checkAttempt(userId, info.key).then(setAttempted) }, [userId, info.key])
  const left = split((info.isOpen ? info.end : info.start) - now)
  const box = (v, l) => <div className="bg-white/15 rounded-xl px-2 py-2 min-w-[54px] text-center"><p className="text-2xl md:text-3xl font-black tabular-nums">{pad(v)}</p><p className="text-[9px] font-bold tracking-widest text-white/70">{l}</p></div>
  return (
    <div className="rounded-2xl p-5 text-white shadow-xl border-b-4 border-[#D4AF37] h-full" style={{ background: 'linear-gradient(135deg,#0A2463,#1E4DB5 60%,#6D28D9)' }}>
      <div className="flex justify-between items-start gap-2 flex-wrap">
        <div>
          <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">🏆 MONTHLY ASSESSMENT</p>
          <p className="font-black text-lg leading-tight">Full JAMB Mock - {info.label}</p>
          <p className="text-[11px] text-white/70 mt-0.5">4 subjects • 2 hours • last day of the month only • one attempt</p>
        </div>
        <span className={`text-[10px] font-black px-2 py-1 rounded-full ${attempted ? 'bg-green-500' : info.isOpen ? 'bg-red-600 animate-pulse' : 'bg-white/20'}`}>{attempted ? '✓ ATTEMPTED' : info.isOpen ? '● OPEN NOW' : '🔒 LOCKED'}</span>
      </div>
      <PrizeLine month={info.key} />
      <p className="text-[11px] font-bold mt-3 text-white/80">{attempted ? 'You have used this month\'s attempt. See where you rank!' : info.isOpen ? 'Closes in' : `Opens ${info.start.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })} in`}</p>
      {!attempted && <div className="flex gap-1.5 mt-1.5">{box(left.d, 'DAYS')}{box(left.h, 'HRS')}{box(left.m, 'MINS')}{box(left.s, 'SECS')}</div>}
      <div className="flex gap-2 mt-4 flex-wrap">
        <button onClick={() => onStart(info)} disabled={!info.isOpen || attempted}
          className={`flex-1 min-w-[150px] font-black py-2.5 rounded-xl text-sm ${info.isOpen && !attempted ? 'bg-[#D4AF37] text-[#0A2463] shadow-lg' : 'bg-white/20 text-white/70 cursor-not-allowed'}`}>
          {attempted ? '✓ Done this month' : !info.isOpen ? '🔒 Opens on the last day' : ready ? '▶ Start Monthly Mock' : '▶ Start (select 4 subjects first)'}
        </button>
        <button onClick={onLeaderboard} className="px-4 py-2.5 rounded-xl text-sm font-bold bg-white text-[#0A2463]">📊 Leaderboard</button>
      </div>
    </div>
  )
}

export function Leaderboard({ userId }) {
  const play = usePlayApp()
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return monthInfo(d) })
  const [key, setKey] = useState(months[0].key)
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    setRows(null); setErr('')
    try {
      const { data, error } = await supabase.from('monthly_mock_results').select('user_id,username,score,total,jamb_score,finished_at,prize_eligible')
        .eq('month', key).not('jamb_score', 'is', null).order('jamb_score', { ascending: false }).order('finished_at', { ascending: true }).limit(200)
      if (error) throw error
      setRows(data || [])
    } catch { setErr('Could not load the leaderboard. Check your internet connection.'); setRows([]) }
  }, [key])
  useEffect(() => { load() }, [load])
  const medal = i => i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}`
  const mine = rows?.findIndex(r => r.user_id === userId) ?? -1
  return (
    <div className="mt-4">
      <div className="rounded-2xl p-5 text-white shadow-xl" style={{ background: 'linear-gradient(135deg,#0A2463,#6D28D9)' }}>
        <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">MONTHLY ASSESSMENT</p>
        <h2 className="font-black text-xl">🏆 Leaderboard</h2>
        <p className="text-xs text-white/70">All students ranked by JAMB score (out of 400). Ties go to whoever finished first.</p>
        <div className="flex gap-1.5 flex-wrap mt-3">{months.map(m => <button key={m.key} onClick={() => setKey(m.key)} className={`px-3 py-1 rounded-full text-[11px] font-bold ${key === m.key ? 'bg-[#D4AF37] text-[#0A2463]' : 'bg-white/15'}`}>{m.label}</button>)}</div>
        {mine >= 0 && <p className="mt-3 text-sm font-black">Your position: #{mine + 1} of {rows.length}</p>}
      </div>
      <PrizeBoard month={key} />
      <div className="bg-white rounded-2xl shadow-sm border mt-3 overflow-hidden">
        {rows === null ? <p className="p-6 text-center text-xs text-gray-500">Loading...</p> : err ? <p className="p-6 text-center text-xs text-red-600">{err}</p> : rows.length === 0 ? <p className="p-6 text-center text-xs text-gray-500">No results yet for this month.</p> :
          rows.map((r, i) => (
            <div key={i} className={`flex items-center gap-3 px-4 py-3 border-b last:border-0 ${r.user_id === userId ? 'bg-[#FFF8DC]' : i < 3 ? 'bg-[#F5F7FF]' : ''}`}>
              <span className={`w-9 text-center font-black ${i < 3 ? 'text-2xl' : 'text-sm text-gray-500'}`}>{medal(i)}</span>
              <span className="w-9 h-9 rounded-full bg-[#0A2463] text-[#D4AF37] font-black text-xs flex items-center justify-center">{String(r.username || '?').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()}</span>
              <span className="flex-1 min-w-0 font-bold text-sm text-[#0A2463] truncate">{r.username}{r.user_id === userId ? ' (You)' : ''}{r.prize_eligible && !play ? <span title="Premium: in the prize draw" className="ml-1 text-[10px] font-black text-[#B8860B]">💰</span> : null}</span>
              <span className="text-right"><span className="block font-black text-[#0A2463]">{r.jamb_score}/400</span><span className="text-[10px] text-gray-500">{r.score}/{r.total} correct</span></span>
            </div>
          ))}
      </div>
    </div>
  )
}
