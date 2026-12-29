'use client'
// ADMIN > REPORTS > GAMES (user, Dec 29): how often a student (or, with no student, everybody) visits and plays the
// games. Data: admin_game_report() in supabase-setup.sql section 40 (counted from Dec 29; Premium plays included).
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { GAME_NAMES } from './freeLimits'

const NAMES = { ...GAME_NAMES, zone: 'Games Zone (visits)' }
const fmt = d => d ? new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '—'

export default function GamesReport({ userId, name }) {
  const [days, setDays] = useState(30)
  const [r, setR] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let alive = true
    setR(null); setErr('')
    supabase.rpc('admin_game_report', { p_user: userId || null, p_days: days }).then(({ data, error }) => {
      if (!alive) return
      if (error) setErr(/admin_game_report|function/i.test(error.message || '') ? 'Run section 40 of supabase-setup.sql to switch on the games report.' : error.message)
      else setR(data)
    }, () => alive && setErr('Could not load the games report.'))
    return () => { alive = false }
  }, [userId, days])
  const max = r ? Math.max(1, ...(r.series || []).map(x => x.plays)) : 1
  const fav = r?.games?.filter(g => g.game !== 'zone' && g.plays > 0)[0]
  return (
    <div className="bg-white rounded-xl border p-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="font-black text-[#0A2463]">🎮 Games activity {userId ? `– ${name || 'student'}` : '– all students'}</p>
        <select value={days} onChange={e => setDays(Number(e.target.value))} className="border rounded-lg px-2 py-1 text-xs font-bold">
          {[7, 30, 90, 365].map(d => <option key={d} value={d}>Last {d} days</option>)}
        </select>
      </div>
      {err ? <p className="text-xs text-gray-500 mt-2">{err}</p> : !r ? <p className="text-xs text-gray-500 mt-2">Loading…</p> : <>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 text-center">
          <div className="bg-[#F5F7FF] rounded-lg py-2"><p className="text-xl font-black text-[#0A2463]">{Number(r.visits).toLocaleString()}</p><p className="text-[10px] font-bold text-gray-500">Visits</p></div>
          <div className="bg-[#F5F7FF] rounded-lg py-2"><p className="text-xl font-black text-[#0A2463]">{Number(r.plays).toLocaleString()}</p><p className="text-[10px] font-bold text-gray-500">Games played</p></div>
          {userId
            ? <div className="bg-[#F5F7FF] rounded-lg py-2"><p className="text-xl font-black text-[#0A2463]">{r.daysPlayed}</p><p className="text-[10px] font-bold text-gray-500">Days with games</p></div>
            : <div className="bg-[#F5F7FF] rounded-lg py-2"><p className="text-xl font-black text-[#0A2463]">{Number(r.players).toLocaleString()}</p><p className="text-[10px] font-bold text-gray-500">Students who played</p></div>}
          <div className="bg-[#F5F7FF] rounded-lg py-2"><p className="text-xl font-black text-[#0A2463]">{fmt(r.last)}</p><p className="text-[10px] font-bold text-gray-500">Last game activity</p></div>
        </div>
        {fav && <p className="text-xs text-gray-600 mt-2">⭐ Favourite game: <b>{NAMES[fav.game] || fav.game}</b> ({fav.plays} plays) · All-time plays: {Number(r.allTimePlays).toLocaleString()}</p>}
        <p className="text-xs font-bold text-gray-500 mt-3 mb-1">Games played per day (last {Math.min(30, r.days)} days)</p>
        <div className="flex items-end gap-0.5 h-20 border-b border-l px-1">
          {(r.series || []).map((x, i) => <div key={i} title={`${fmt(x.day)}: ${x.plays} plays`} className="flex-1 rounded-t bg-[#7C3AED]" style={{ height: `${x.plays ? Math.max(4, x.plays / max * 100) : 0}%` }} />)}
        </div>
        <div className="mt-3 divide-y">
          {(r.games || []).length === 0 && <p className="text-xs text-gray-500 py-2">No game visits in this period.</p>}
          {(r.games || []).map(g => (
            <div key={g.game} className="flex items-center gap-2 py-1.5 text-xs">
              <span className="flex-1 min-w-0 truncate font-bold">{NAMES[g.game] || g.game}</span>
              <span className="text-gray-600 shrink-0">{g.visits} visits</span>
              <span className="font-black text-[#0A2463] shrink-0 w-16 text-right">{g.plays} plays</span>
              {!userId && <span className="text-gray-500 shrink-0 w-20 text-right">{g.players} students</span>}
              <span className="text-gray-400 shrink-0 w-14 text-right">{fmt(g.last)}</span>
            </div>
          ))}
        </div>
        <p className="text-[10px] text-gray-400 mt-2">Counted from 29 Dec 2026 (when this report was added).</p>
      </>}
    </div>
  )
}
