'use client'
// MY STUDY PLAN (Phase O) at /study-plan (menu: "🗓️ My Study Plan").
// A student plans what to read and when (once, every day, weekdays or every week). The server sends a phone
// notification about 5 minutes before (student's choice) and another at the start time
// (netlify/functions/study-reminders.mts + supabase-setup.sql section 25). While this page is open it also
// rings in the app at the start time. Web apps cannot ring like a real phone alarm: the reminder is a notification.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'   // keeps students logged in when offline
import { FONT_CLASSES, DISPLAY } from '../components/fonts'
import { StreakAlertsToggle } from '../components/Engage'
import { PushToggle, PwaSetup } from '../components/pwa'
import { SUBJECTS, TOPICS } from '../data/topics'
import { usePresence } from '../components/presence'

type Item = { id: string; title: string; subject: string | null; topic: string | null; note: string | null; starts_at: string; minutes: number; repeat: string; remind_before: number; done_on: string | null }

const REPEAT: Record<string, string> = { none: 'Once', daily: 'Every day', weekdays: 'Mon to Fri', weekly: 'Every week' }
const LENGTHS = [15, 30, 45, 60, 90, 120, 180]
const BEFORE = [0, 5, 10, 15, 30, 60]
const errText = (e: any) => String(e?.message || e || 'Something went wrong').replace(/^.*?ERROR:\s*/, '')
const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const hm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`
const clock = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const dayName = (d: Date, today: Date) => {
  const diff = Math.round((new Date(ymd(d)).getTime() - new Date(ymd(today)).getTime()) / 86400e3)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  if (diff === -1) return 'Yesterday'
  return d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })
}
const lagosDate = (ms: number) => new Date(ms + 3600e3).toISOString().slice(0, 10)
const SUBJECT_ICON: Record<string, string> = Object.fromEntries(SUBJECTS.map((s: any) => [s.name, s.icon]))
const COLORS: Record<string, string> = { English: '#2563EB', Mathematics: '#CA8A04', Physics: '#7C3AED', Chemistry: '#16A34A', Biology: '#059669', Economics: '#EA580C', Government: '#DC2626', Literature: '#DB2777', CRS: '#D97706', IRS: '#0D9488', Accounting: '#65A30D', Commerce: '#0284C7', Geography: '#0891B2' }

// short "ding ding" with the phone's speaker (no sound file needed)
function ring() {
  try {
    const AC: any = (window as any).AudioContext || (window as any).webkitAudioContext
    const ctx = new AC()
    ;[0, 0.35, 0.7, 1.4, 1.75, 2.1].forEach((t: number) => {
      const o = ctx.createOscillator(), g = ctx.createGain()
      o.type = 'sine'; o.frequency.value = t % 0.7 < 0.3 ? 880 : 660
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t)
      g.gain.exponentialRampToValueAtTime(0.35, ctx.currentTime + t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.3)
      o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.32)
    })
    setTimeout(() => ctx.close?.(), 3000)
  } catch {}
  try { navigator.vibrate?.([400, 150, 400, 150, 600]) } catch {}
}

const blank = () => {
  const d = new Date(Date.now() + 60 * 60e3); d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0)
  return { id: '', title: '', subject: '', topic: '', note: '', date: ymd(d), time: hm(d), minutes: 60, repeat: 'none', remind_before: 5 }
}

export default function StudyPlanPage() {
  const router = useRouter()
  usePresence('Planning studies')
  const [user, setUser] = useState<any>(null)
  const [items, setItems] = useState<Item[] | null>(null)
  const [err, setErr] = useState('')
  const [form, setForm] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState<number>(0)
  const [alarm, setAlarm] = useState<Item | null>(null)
  const [mounted, setMounted] = useState(false)
  const rang = useRef<Record<string, boolean>>({})

  useEffect(() => {
    setMounted(true); setNow(Date.now())
    supabase.auth.getSession().then(({ data }: any) => {
      const u = data.session?.user
      if (!u) { router.push('/'); return }
      setUser(u)
    })
    try { rang.current = JSON.parse(localStorage.getItem('eet_plan_rang') || '{}') } catch {}
    const t = setInterval(() => setNow(Date.now()), 15000)
    return () => clearInterval(t)
  }, [router])

  const load = async () => {
    const { data, error } = await supabase.from('study_sessions').select('*').order('starts_at', { ascending: true })
    if (error) { setErr(/study_sessions/.test(error.message) ? 'The Study Plan is not switched on yet: the admin needs to run the latest supabase-setup.sql (section 25).' : errText(error)); setItems([]); return }
    setErr(''); setItems((data as Item[]) || [])
  }
  useEffect(() => { if (user) load() }, [user]) // eslint-disable-line react-hooks/exhaustive-deps

  // open from a notification: /study-plan?now=<id>
  useEffect(() => {
    if (!items || !mounted) return
    const id = new URLSearchParams(window.location.search).get('now')
    const it = id && items.find(x => x.id === id)
    if (it) setAlarm(it)
  }, [items, mounted])

  // ring in the app at the start time while this page is open (once per item and time)
  useEffect(() => {
    if (!items || !now) return
    for (const it of items) {
      const t = new Date(it.starts_at).getTime()
      const key = it.id + '@' + it.starts_at
      if (t <= now && now - t < 90e3 && !rang.current[key] && it.done_on !== lagosDate(t)) {
        rang.current[key] = true
        try { const keep = Object.fromEntries(Object.entries(rang.current).slice(-60)); localStorage.setItem('eet_plan_rang', JSON.stringify(keep)) } catch {}
        setAlarm(it); ring()
      }
    }
  }, [now, items])

  const save = async () => {
    if (!form) return
    const title = String(form.title || '').trim() || [form.subject, form.topic].filter(Boolean).join(': ')
    if (!title) { setErr('Write what you will read (or pick a subject).'); return }
    const start = new Date(`${form.date}T${form.time}`)
    if (isNaN(start.getTime())) { setErr('Pick a date and time.'); return }
    if (form.repeat === 'none' && start.getTime() < Date.now() - 60e3) { setErr('That time has passed. Pick a time later than now.'); return }
    setBusy(true); setErr('')
    const row: any = { title: title.slice(0, 120), subject: form.subject || null, topic: form.topic || null, note: String(form.note || '').trim().slice(0, 500) || null, starts_at: start.toISOString(), minutes: Number(form.minutes), repeat: form.repeat, remind_before: Number(form.remind_before) }
    const { error } = form.id ? await supabase.from('study_sessions').update(row).eq('id', form.id) : await supabase.from('study_sessions').insert(row)
    setBusy(false)
    if (error) { setErr(errText(error)); return }
    setForm(null); load()
  }
  const remove = async (it: Item) => {
    if (!confirm(`Delete "${it.title}" from your plan?`)) return
    const { error } = await supabase.from('study_sessions').delete().eq('id', it.id)
    if (error) setErr(errText(error)); else load()
  }
  const markDone = async (it: Item, done: boolean) => {
    const day = lagosDate(Math.min(Date.now(), new Date(it.starts_at).getTime() + it.minutes * 60e3))
    const { error } = await supabase.from('study_sessions').update({ done_on: done ? day : null }).eq('id', it.id)
    if (error) setErr(errText(error)); else load()
  }
  const edit = (it: Item) => {
    const d = new Date(it.starts_at)
    setForm({ id: it.id, title: it.title, subject: it.subject || '', topic: it.topic || '', note: it.note || '', date: ymd(d), time: hm(d), minutes: it.minutes, repeat: it.repeat, remind_before: it.remind_before })
  }
  const study = (it: Item) => {
    try { localStorage.setItem('eet_last_plan', it.id) } catch {}
    router.push(it.subject ? `/learn?subject=${encodeURIComponent(it.subject)}` : '/learn')
  }

  // ---------- derived ----------
  const today = mounted ? new Date(now || Date.now()) : new Date(0)
  const groups = useMemo(() => {
    const out: { label: string; list: Item[] }[] = []
    if (!items) return out
    const upcoming = items.filter(it => new Date(it.starts_at).getTime() + it.minutes * 60e3 > (now || 0) || it.repeat !== 'none')
    for (const it of upcoming) {
      const label = dayName(new Date(it.starts_at), today)
      let g = out.find(x => x.label === label)
      if (!g) { g = { label, list: [] }; out.push(g) }
      g.list.push(it)
    }
    return out
  }, [items, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const past = (items || []).filter(it => it.repeat === 'none' && new Date(it.starts_at).getTime() + it.minutes * 60e3 <= (now || 0)).reverse()

  // this week's strip (7 days from today) with planned minutes
  const week = useMemo(() => {
    const days: { d: Date; mins: number; n: number }[] = []
    if (!mounted) return days
    for (let k = 0; k < 7; k++) { const d = new Date(today); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + k); days.push({ d, mins: 0, n: 0 }) }
    for (const it of items || []) {
      const base = new Date(it.starts_at)
      for (const day of days) {
        const wd = day.d.getDay()
        const same = ymd(base) === ymd(day.d)
        const hits = same || (new Date(ymd(day.d)) > new Date(ymd(base)) && (it.repeat === 'daily' || (it.repeat === 'weekdays' && wd > 0 && wd < 6) || (it.repeat === 'weekly' && base.getDay() === wd)))
        if (hits) { day.mins += it.minutes; day.n++ }
      }
    }
    return days
  }, [items, mounted, now]) // eslint-disable-line react-hooks/exhaustive-deps
  const weekMins = week.reduce((a, b) => a + b.mins, 0)
  const doneCount = (items || []).filter(it => !!it.done_on).length
  const nextUp = (items || []).find(it => new Date(it.starts_at).getTime() > (now || 0))

  const status = (it: Item) => {
    const t = new Date(it.starts_at).getTime(), end = t + it.minutes * 60e3
    if (it.done_on && it.done_on === lagosDate(t)) return { text: '✓ Done', cls: 'bg-green-100 text-green-800' }
    if (now >= t && now < end) return { text: '● Now', cls: 'bg-red-600 text-white animate-pulse' }
    const mins = Math.round((t - now) / 60e3)
    if (mins > 0 && mins < 60) return { text: `in ${mins} min`, cls: 'bg-[#FFF8DC] text-[#8a6d00]' }
    if (mins >= 60 && mins < 24 * 60) return { text: `in ${Math.floor(mins / 60)} h ${mins % 60 ? (mins % 60) + ' min' : ''}`, cls: 'bg-blue-50 text-blue-800' }
    return null
  }

  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF] pb-20`}>
      <PwaSetup />
      <div className="bg-[#0A2463] text-white px-4 py-4 sticky top-0 z-20 shadow-lg">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-2">
          <p className="font-black text-lg" style={DISPLAY}>🗓️ My Study Plan</p>
          <button onClick={() => router.push('/dashboard')} className="bg-white/10 border border-white/30 px-3 py-1.5 rounded-lg text-xs font-bold">← Dashboard</button>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 mt-4 space-y-4">
        {/* hero */}
        <div className="rounded-2xl p-5 text-white shadow-xl border-b-4 border-[#D4AF37] bg-gradient-to-br from-[#0A2463] via-[#1E3A8A] to-[#6D28D9]">
          <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">PLAN IT • READ IT • OWN IT</p>
          <p className="font-black text-2xl mt-1 leading-tight" style={DISPLAY}>Decide what to read, and when.</p>
          <p className="text-sm text-white/80 mt-1">We’ll remind you on your phone before it starts and again when it’s time.</p>
          <div className="grid grid-cols-3 gap-2 mt-4 text-center">
            <div className="bg-white/10 rounded-xl py-2"><p className="font-black text-xl">{Math.round(weekMins / 6) / 10}</p><p className="text-[10px] text-white/70">hours planned (7 days)</p></div>
            <div className="bg-white/10 rounded-xl py-2"><p className="font-black text-xl">{(items || []).length}</p><p className="text-[10px] text-white/70">items in your plan</p></div>
            <div className="bg-white/10 rounded-xl py-2"><p className="font-black text-xl">{doneCount}</p><p className="text-[10px] text-white/70">ticked as done</p></div>
          </div>
          {nextUp && mounted && <p className="mt-3 text-xs bg-[#D4AF37] text-[#0A2463] font-bold rounded-lg px-3 py-2">⏭️ Next: <b>{nextUp.title}</b> • {dayName(new Date(nextUp.starts_at), today)} at {clock(new Date(nextUp.starts_at))}</p>}
          <button onClick={() => { setErr(''); setForm(blank()) }} className="mt-4 w-full bg-white text-[#0A2463] font-black rounded-xl py-3 shadow">＋ Add to my plan</button>
        </div>

        <PushToggle />
        <div className="bg-white rounded-2xl shadow p-3"><StreakAlertsToggle /></div>
        <p className="text-[11px] text-gray-500 -mt-2">On iPhone, reminders only arrive after you add the app to your Home Screen (Share → Add to Home Screen). Reminders are phone notifications; they come even when the app is closed, but they do not ring like an alarm clock.</p>

        {err && <p className="text-sm font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{err}</p>}

        {/* week strip */}
        {mounted && <div className="bg-white rounded-2xl shadow p-3">
          <p className="font-black text-[#0A2463] text-sm mb-2">This week</p>
          <div className="grid grid-cols-7 gap-1.5">
            {week.map((w, k) => (
              <div key={k} className={`rounded-xl text-center py-2 ${k === 0 ? 'bg-[#0A2463] text-white' : 'bg-[#F5F7FF] text-[#0A2463]'}`}>
                <p className="text-[10px] font-bold opacity-80">{w.d.toLocaleDateString([], { weekday: 'short' })}</p>
                <p className="font-black text-sm">{w.d.getDate()}</p>
                <div className="h-1.5 mx-2 mt-1 rounded-full bg-black/10 overflow-hidden"><div className="h-full rounded-full bg-[#D4AF37]" style={{ width: Math.min(100, w.mins / 1.8) + '%' }} /></div>
                <p className="text-[9px] mt-1 opacity-80">{w.mins ? `${Math.round(w.mins / 6) / 10}h` : '–'}</p>
              </div>
            ))}
          </div>
        </div>}

        {/* plan */}
        {items === null ? <p className="text-center text-sm text-gray-500 py-8">Loading your plan…</p>
          : !items.length && !err ? (
            <div className="bg-white rounded-2xl shadow p-6 text-center">
              <p className="text-4xl">📒</p>
              <p className="font-black text-[#0A2463] mt-2" style={DISPLAY}>Your plan is empty</p>
              <p className="text-sm text-gray-600 mt-1">Start small: one topic today, one tomorrow. Students who plan study more.</p>
              <button onClick={() => setForm(blank())} className="mt-4 bg-[#0A2463] text-white font-black rounded-xl px-5 py-2.5">＋ Plan my first session</button>
            </div>
          ) : groups.map(g => (
            <div key={g.label}>
              <p className="font-black text-[#0A2463] text-sm mb-2 mt-2" style={DISPLAY}>{g.label}</p>
              <div className="space-y-2">
                {g.list.map(it => {
                  const st = mounted ? status(it) : null
                  const s = new Date(it.starts_at), e = new Date(s.getTime() + it.minutes * 60e3)
                  const col = (it.subject && COLORS[it.subject]) || '#0A2463'
                  const done = !!it.done_on && it.done_on === lagosDate(s.getTime())
                  return (
                    <div key={it.id} className={`bg-white rounded-2xl shadow-sm border overflow-hidden flex ${done ? 'opacity-70' : ''}`}>
                      <div className="w-1.5 shrink-0" style={{ background: col }} />
                      <div className="p-3 flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-gray-500">{mounted ? `${clock(s)} – ${clock(e)}` : ''} • {it.minutes} min {it.repeat !== 'none' && <span className="ml-1 text-[10px] bg-purple-50 text-purple-700 font-black rounded px-1.5 py-0.5">🔁 {REPEAT[it.repeat]}</span>}</p>
                            <p className={`font-black text-[#0A2463] leading-snug mt-0.5 ${done ? 'line-through' : ''}`}>{it.subject ? (SUBJECT_ICON[it.subject] || '📘') + ' ' : ''}{it.title}</p>
                            {(it.subject || it.topic) && <p className="text-xs text-gray-600 truncate">{[it.subject, it.topic].filter(Boolean).join(' • ')}</p>}
                            {it.note && <p className="text-xs text-gray-500 mt-1 italic">“{it.note}”</p>}
                            <p className="text-[10px] text-gray-400 mt-1">{it.remind_before ? `🔔 Reminder ${it.remind_before} min before + at the start` : '🔔 Reminder at the start'}</p>
                          </div>
                          {st && <span className={`text-[10px] font-black rounded-full px-2 py-1 whitespace-nowrap ${st.cls}`}>{st.text}</span>}
                        </div>
                        <div className="flex gap-1.5 mt-2 flex-wrap">
                          <button onClick={() => study(it)} className="text-xs font-black bg-[#0A2463] text-white rounded-lg px-3 py-1.5">📖 Study now</button>
                          <button onClick={() => markDone(it, !done)} className={`text-xs font-bold rounded-lg px-3 py-1.5 border ${done ? 'bg-white border-gray-300' : 'bg-green-600 text-white border-green-600'}`}>{done ? 'Undo' : '✓ Done'}</button>
                          <button onClick={() => edit(it)} className="text-xs font-bold rounded-lg px-3 py-1.5 border border-gray-300 bg-white">✏️ Edit</button>
                          <button onClick={() => remove(it)} className="text-xs font-bold rounded-lg px-3 py-1.5 border border-red-200 text-red-700 bg-white">Delete</button>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}

        {past.length > 0 && <details className="bg-white rounded-2xl shadow p-3">
          <summary className="font-black text-sm text-[#0A2463] cursor-pointer">Past sessions ({past.length})</summary>
          <div className="mt-2 divide-y">
            {past.slice(0, 40).map(it => (
              <div key={it.id} className="py-2 flex items-center justify-between gap-2">
                <div className="min-w-0"><p className={`text-sm font-bold text-[#0A2463] truncate ${it.done_on ? 'line-through' : ''}`}>{it.title}</p><p className="text-[11px] text-gray-500">{mounted ? new Date(it.starts_at).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''} • {it.done_on ? '✓ done' : 'not ticked'}</p></div>
                <div className="flex gap-1.5 shrink-0">
                  {!it.done_on && <button onClick={() => markDone(it, true)} className="text-[11px] font-bold rounded-lg px-2 py-1 bg-green-600 text-white">✓ Done</button>}
                  <button onClick={() => remove(it)} className="text-[11px] font-bold rounded-lg px-2 py-1 border border-red-200 text-red-700">Delete</button>
                </div>
              </div>
            ))}
          </div>
        </details>}
      </div>

      {/* add / edit sheet */}
      {form && mounted && createPortal(
        <div className={`${FONT_CLASSES} fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center`} onClick={() => setForm(null)}>
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl max-h-[92dvh] overflow-y-auto p-5" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between"><p className="font-black text-[#0A2463] text-lg" style={DISPLAY}>{form.id ? 'Edit session' : 'Add to my plan'}</p><button onClick={() => setForm(null)} className="text-2xl leading-none text-gray-400" aria-label="Close">×</button></div>
            <label className="block text-xs font-bold text-gray-600 mt-3">What will you read or do?</label>
            <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} maxLength={120} placeholder="e.g. Read Sets notes + 20 practice questions" className="w-full border rounded-xl px-3 py-2.5 text-sm mt-1 outline-none focus:border-[#0A2463]" />
            <div className="grid grid-cols-2 gap-2 mt-3">
              <div><label className="block text-xs font-bold text-gray-600">Subject</label>
                <select value={form.subject} onChange={e => setForm({ ...form, subject: e.target.value, topic: '' })} className="w-full border rounded-xl px-2 py-2.5 text-sm mt-1 bg-white">
                  <option value="">Any / other</option>{SUBJECTS.map((s: any) => <option key={s.name} value={s.name}>{s.icon} {s.name}</option>)}
                </select></div>
              <div><label className="block text-xs font-bold text-gray-600">Topic</label>
                <select value={form.topic} disabled={!form.subject} onChange={e => setForm({ ...form, topic: e.target.value })} className="w-full border rounded-xl px-2 py-2.5 text-sm mt-1 bg-white disabled:bg-gray-50">
                  <option value="">Any topic</option>{(TOPICS[form.subject] || []).map((t: string) => <option key={t} value={t}>{t}</option>)}
                </select></div>
              <div><label className="block text-xs font-bold text-gray-600">Date</label><input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className="w-full border rounded-xl px-2 py-2.5 text-sm mt-1" /></div>
              <div><label className="block text-xs font-bold text-gray-600">Start time</label><input type="time" value={form.time} onChange={e => setForm({ ...form, time: e.target.value })} className="w-full border rounded-xl px-2 py-2.5 text-sm mt-1" /></div>
            </div>
            <label className="block text-xs font-bold text-gray-600 mt-3">How long?</label>
            <div className="flex gap-1.5 flex-wrap mt-1">{LENGTHS.map(m => <button key={m} type="button" onClick={() => setForm({ ...form, minutes: m })} className={`text-xs font-bold rounded-lg px-3 py-1.5 border ${form.minutes === m ? 'bg-[#0A2463] text-white border-[#0A2463]' : 'bg-white border-gray-300'}`}>{m < 60 ? m + ' min' : m / 60 + ' h'}</button>)}</div>
            <label className="block text-xs font-bold text-gray-600 mt-3">Repeat</label>
            <div className="flex gap-1.5 flex-wrap mt-1">{Object.entries(REPEAT).map(([k, v]) => <button key={k} type="button" onClick={() => setForm({ ...form, repeat: k })} className={`text-xs font-bold rounded-lg px-3 py-1.5 border ${form.repeat === k ? 'bg-purple-700 text-white border-purple-700' : 'bg-white border-gray-300'}`}>{v}</button>)}</div>
            <label className="block text-xs font-bold text-gray-600 mt-3">Early reminder</label>
            <div className="flex gap-1.5 flex-wrap mt-1">{BEFORE.map(m => <button key={m} type="button" onClick={() => setForm({ ...form, remind_before: m })} className={`text-xs font-bold rounded-lg px-3 py-1.5 border ${form.remind_before === m ? 'bg-[#D4AF37] text-[#0A2463] border-[#D4AF37]' : 'bg-white border-gray-300'}`}>{m ? `${m} min before` : 'Only at the start'}</button>)}</div>
            <label className="block text-xs font-bold text-gray-600 mt-3">Note to yourself (optional)</label>
            <input value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} maxLength={500} placeholder="e.g. Focus on Venn diagram word problems" className="w-full border rounded-xl px-3 py-2.5 text-sm mt-1 outline-none focus:border-[#0A2463]" />
            {err && <p className="text-xs font-bold text-red-700 mt-2">{err}</p>}
            <button disabled={busy} onClick={save} className="w-full mt-4 bg-gradient-to-r from-[#0A2463] to-[#1E4DB5] text-white font-black rounded-xl py-3 disabled:opacity-50">{busy ? 'Saving…' : form.id ? 'Save changes' : '＋ Add to my plan'}</button>
          </div>
        </div>, document.body)}

      {/* in-app alarm */}
      {alarm && mounted && createPortal(
        <div className={`${FONT_CLASSES} fixed inset-0 z-[60] bg-[#0A2463]/90 flex items-center justify-center p-4`}>
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full text-center shadow-2xl">
            <p className="text-6xl animate-bounce">⏰</p>
            <p className="text-[11px] font-black tracking-widest text-[#B8860B] mt-2">IT’S STUDY TIME</p>
            <p className="font-black text-2xl text-[#0A2463] mt-1" style={DISPLAY}>{alarm.title}</p>
            <p className="text-sm text-gray-600 mt-1">{[alarm.subject, alarm.topic].filter(Boolean).join(' • ')}{alarm.subject ? ' • ' : ''}{alarm.minutes} minutes</p>
            {alarm.note && <p className="text-xs text-gray-500 italic mt-1">“{alarm.note}”</p>}
            <button onClick={() => { const a = alarm; setAlarm(null); study(a) }} className="w-full mt-5 bg-[#0A2463] text-white font-black rounded-xl py-3">📖 Start studying</button>
            <button onClick={() => setAlarm(null)} className="w-full mt-2 text-sm font-bold text-gray-500 py-2">Later</button>
          </div>
        </div>, document.body)}
    </div>
  )
}
