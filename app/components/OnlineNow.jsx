'use client'
// COMMUNITY > ONLINE (user, Dec 29): how many students are using the app right now, the student's own row first,
// then up to 100 others with what they are doing ("Studying Physics", "Playing Trivia Mania") or when they were
// last here ("3 min ago"). Data: who_is_online() in supabase-setup.sql section 40, refreshed every 30 seconds.
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { seenAgo } from './presence'

const initials = n => (n || 'S').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('')
const COLORS = ['#0A2463', '#7C3AED', '#0E7490', '#B45309', '#BE185D', '#15803D', '#1D4ED8', '#9333EA']
const colorOf = n => COLORS[[...(n || '')].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length]
const ROLE = { super_admin: 'Admin', admin: 'Admin', teacher: 'Tutor' }

function Row({ p, me, now }) {
  return (
    <div className={`flex items-center gap-3 px-3 py-2.5 ${me ? 'bg-[#FFF8DC] rounded-xl border border-[#D4AF37]' : ''}`}>
      <div className="relative shrink-0">
        <div className="w-10 h-10 rounded-full text-white font-black text-sm flex items-center justify-center" style={{ background: colorOf(p.name) }}>{initials(p.name)}</div>
        <span className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-white ${p.online ? 'bg-green-500' : 'bg-gray-300'}`} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-black text-sm text-[#0A2463] truncate">{p.name}{me ? ' (you)' : ''}{ROLE[p.role] ? <span className="ml-1.5 text-[9px] font-black bg-[#0A2463] text-white rounded px-1.5 py-0.5 align-middle">{ROLE[p.role]}</span> : null}</p>
        <p className="text-xs text-gray-600 truncate">{p.activity || 'Using Erudite TestHub'}</p>
      </div>
      <span className={`text-[11px] font-bold shrink-0 ${p.online ? 'text-green-700' : 'text-gray-400'}`}>{p.online ? '● Online' : seenAgo(p.seen_at, now)}</span>
    </div>
  )
}

export default function OnlineNow() {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [now, setNow] = useState(0)
  useEffect(() => {
    let alive = true
    const load = () => supabase.rpc('who_is_online', { p_limit: 100 }).then(({ data, error }) => {
      if (!alive) return
      if (error) setErr(/who_is_online|function/i.test(error.message || '') ? 'Online list is not switched on yet (run section 40 of supabase-setup.sql).' : 'Could not load who is online. Check your connection.')
      else { setErr(''); setData(data); setNow(Date.now()) }
    }, () => alive && setErr('Could not load who is online. Check your connection.'))
    load()
    const t = setInterval(load, 30e3)
    return () => { alive = false; clearInterval(t) }
  }, [])
  if (err) return <div className="bg-white rounded-2xl shadow p-5 text-sm text-gray-600">{err}</div>
  if (!data) return <p className="text-center text-sm text-gray-500 py-8">Loading who is online…</p>
  const people = data.people || []
  const onlineOthers = people.filter(p => p.online)
  const recent = people.filter(p => !p.online)
  return (
    <div className="space-y-3">
      <div className="bg-gradient-to-r from-[#065F46] to-[#15803D] text-white rounded-2xl p-4 shadow">
        <p className="text-xs font-black tracking-widest text-white/80">ONLINE NOW</p>
        <p className="text-3xl font-black mt-1">🟢 {Number(data.online || 0).toLocaleString()} <span className="text-base font-bold">student{data.online === 1 ? '' : 's'} studying</span></p>
        <p className="text-xs text-white/80 mt-1">Updates every 30 seconds. Keep practising: everyone can see you are working hard! 💪</p>
      </div>
      <div className="bg-white rounded-2xl shadow p-2">
        {data.me && <Row p={data.me} me now={now} />}
        {onlineOthers.length > 0 && <p className="text-[11px] font-black text-gray-500 px-3 pt-3 pb-1">ONLINE ({onlineOthers.length})</p>}
        <div className="divide-y">{onlineOthers.map((p, i) => <Row key={'o' + i} p={p} now={now} />)}</div>
        {recent.length > 0 && <p className="text-[11px] font-black text-gray-500 px-3 pt-4 pb-1">RECENTLY ACTIVE</p>}
        <div className="divide-y">{recent.map((p, i) => <Row key={'r' + i} p={p} now={now} />)}</div>
        {!people.length && <p className="text-center text-sm text-gray-500 py-6">Nobody else is online right now. Be the first to start practising! 🚀</p>}
      </div>
    </div>
  )
}
