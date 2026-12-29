'use client'
// CHALLENGE A FRIEND (Dec 17) at /challenge
// A student creates a live race (Trivia or an Academic sprint), chooses HOW MANY QUESTIONS and seconds per question,
// gets a 6-letter CODE and shares it (WhatsApp). Friends enter the code to join the lobby (up to 1,000 players).
// Dec 19: questions arrive by BROADCAST (topic challenge:<room>) 1.5 s early with their start time, so every phone shows
// them at the same moment (server-clock offset). Scoring: 4+ players 10 / 7.5 / 5 for the first three correct, 2-3 players 10 for the first.
// When the host presses Start the room locks (nobody new can join). Everyone gets the same question at the same
// time; the FIRST correct answer wins the round (1 point) and ends it for everybody. One try per question.
// Server side: supabase-setup.sql section 29 (create/join/start/answer/tick/challenge_state, challenge_leaderboard).
// Links: /challenge?code=ABC123 (join)  /challenge?new=trivia | ?new=academic&subject=Physics&topic=Motion (create)
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'   // keeps students logged in when offline
import { FONT_CLASSES, DISPLAY } from '../components/fonts'
import { markActive, useProfile } from '../components/useProfile'
import { useFreeLimits } from '../components/freeLimits'
import { useNoBuy } from '../components/playApp'
import { SUBJECTS, TOPICS } from '../data/topics'
import { withContent } from '../components/contentStore'
import MathText from '../components/MathText'
import Diagram from '../components/Diagram'
import { usePresence, logGame } from '../components/presence'

const COUNTS = [5, 10, 15, 20, 30, 40, 50]
const TRIVIA_SECS = [10, 15, 20, 30]
const ACAD_SECS = [15, 20, 30, 45, 60]
const L = ['A', 'B', 'C', 'D', 'E']
const shuffle = <T,>(arr: T[]) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }
const fileOf = (s: string) => s.toLowerCase()
const pts = (n: any) => { const v = Number(n) || 0; return `${v} pt${v === 1 ? '' : 's'}` }
const errMsg = (e: any) => String(e?.message || e || 'Something went wrong').replace(/^.*?ERROR:\s*/, '')

type View = 'home' | 'create' | 'room' | 'board'

function Shell({ view, msg, onBack, children }: { view: string; msg: string; onBack: () => void; children: any }) {
  const play = useNoBuy()   // Play Store app: no buy button (Google Play rule)
  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-gradient-to-b from-[#0A2463] via-[#1E3A8A] to-[#3B0764] text-white`}>
      <div className="max-w-2xl mx-auto px-4 py-4">
        <div className="flex items-center justify-between gap-2">
          <button onClick={onBack} className="text-sm text-white/80 font-bold">← {view === 'home' ? 'Games Zone' : 'Back'}</button>
          <p className="font-black text-lg" style={DISPLAY}>⚔️ Challenge a Friend</p>
          <span className="w-16" />
        </div>
        {msg && (msg.startsWith('FREE_LIMIT:')
          ? <div className="mt-3 bg-white text-[#0A2463] rounded-2xl p-4 text-center shadow-xl" role="alert">
              <p className="text-3xl">🔒</p>
              <p className="font-black mt-1">You've used today's free challenge</p>
              <p className="text-sm text-gray-600 mt-1">{msg.replace('FREE_LIMIT:', '').trim()}</p>
              {!play && <a href="/payment" className="block w-full mt-3 bg-[#D4AF37] text-[#0A2463] font-black rounded-xl py-3">⭐ Get Premium</a>}
            </div>
          : <p className="mt-3 bg-red-500/90 rounded-xl px-3 py-2 text-sm font-bold" role="alert">{msg}</p>)}
        {children}
      </div>
    </div>
  )
}
function Avatar({ p, size = 40 }: { p: any; size?: number }) {
  return p.avatar
    ? <img src={p.avatar} alt="" className="rounded-full object-cover border-2 border-white/40" style={{ width: size, height: size }} />
    : <span className="rounded-full bg-[#D4AF37] text-[#0A2463] font-black flex items-center justify-center" style={{ width: size, height: size, fontSize: size * 0.42 }}>{(p.name || '?').slice(0, 1).toUpperCase()}</span>
}
function Chip({ on, children, onClick }: any) {
  return <button onClick={onClick} className={`px-3 py-2 rounded-xl text-sm font-bold border ${on ? 'bg-[#D4AF37] text-[#0A2463] border-[#D4AF37]' : 'bg-white/10 border-white/20'}`}>{children}</button>
}

export default function ChallengePage() {
  const router = useRouter()
  useEffect(() => { logGame('challenge', 'visit') }, [])
  usePresence('In a Challenge a Friend race ⚔️')
  const [user, setUser] = useState<any>(null)
  const prof = useProfile(user)
  const [view, setView] = useState<View>('home')
  const lim = useFreeLimits(prof.premium, view === 'home' ? 1 : 0)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  // create form
  const [kind, setKind] = useState<'trivia' | 'academic'>('trivia')
  const [cats, setCats] = useState<string[]>([])
  const [cat, setCat] = useState(-1)
  const [subject, setSubject] = useState('Mathematics')
  const [topic, setTopic] = useState('')
  const [count, setCount] = useState(10)
  const [secs, setSecs] = useState(15)
  // join
  const [code, setCode] = useState('')
  // live room
  const [roomId, setRoomId] = useState('')
  const [st, setSt] = useState<any>(null)
  const [now, setNow] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [feedback, setFeedback] = useState<any>(null)
  const [copied, setCopied] = useState(false)
  const [board, setBoard] = useState<any[] | null>(null)
  const offset = useRef(0)              // server clock minus phone clock (ms)
  const bestRtt = useRef(1e9)           // round trip of the best clock reading
  const live = useRef(false)            // broadcast channel connected
  const tickDelay = useRef(3000 + Math.random() * 3000)   // other phones step in only if the host's phone is late
  const lastTick = useRef('')
  const loadingState = useRef(false)
  const doneMarked = useRef('')
  const stRef = useRef<any>(null)

  // ---------- start-up: session, links (?code= / ?new=), my open room ----------
  useEffect(() => {
    const p = new URLSearchParams(window.location.search)
    const c = (p.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
    supabase.auth.getSession().then(async ({ data }: any) => {
      const u = data.session?.user
      if (!u) { if (c) try { localStorage.setItem('eet_join_code', c) } catch {}; router.push('/'); return }
      setUser(u)
      let saved = ''
      try { saved = localStorage.getItem('eet_join_code') || ''; localStorage.removeItem('eet_join_code') } catch {}
      const nw = p.get('new')
      if (c || saved) { setCode(c || saved); join(c || saved) }
      else if (nw === 'trivia' || nw === 'academic') {
        setKind(nw); setSecs(nw === 'trivia' ? 15 : 30)
        const s = p.get('subject') || ''
        if (TOPICS[s]) { setSubject(s); const t = p.get('topic') || ''; setTopic(TOPICS[s].includes(t) ? t : '') }
        setView('create')
      } else {
        const { data: open } = await supabase.rpc('my_open_challenge')
        if (open) { setRoomId(open); setView('room') }
      }
    })
    fetch('/trivia/index.json').then(r => r.ok ? r.json() : null).then(j => j && setCats(j.cats || [])).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---------- room state: live updates + steady refresh ----------
  const refresh = async () => {
    if (!roomId || loadingState.current) return
    loadingState.current = true
    const t0 = Date.now()
    const { data, error } = await supabase.rpc('challenge_state', { p_room: roomId })
    loadingState.current = false
    if (error) { setMsg(errMsg(error)); setRoomId(''); setSt(null); setView('home'); return }
    const t1 = Date.now()
    // keep the best (shortest round trip) clock reading: questions must start at the same moment on every phone
    const rtt = t1 - t0
    if (rtt <= bestRtt.current + 150) { offset.current = new Date(data.now).getTime() - (t0 + t1) / 2; bestRtt.current = Math.min(bestRtt.current, rtt) }
    const old = stRef.current
    // a broadcast may already have moved us to a newer question: never go backwards
    if (old && old.id === data.id && old.status === 'live' && data.status === 'live' && (old.cur > data.cur || (old.cur === data.cur && old.phase === 'reveal' && data.phase === 'question'))) return
    if (!old || old.id !== data.id || old.cur !== data.cur || old.status !== data.status) { setPicked(data.mine ? data.mine.choice : null); setFeedback(null) }
    if (old && old.id === data.id && old.cur === data.cur && !data.item && old.item) data.item = old.item
    stRef.current = data
    setSt(data)
  }
  // merge a broadcast (q = next question, reveal = answer + top 10, finish = game over) into the screen
  const applyPush = (ev: string, p: any) => {
    const old = stRef.current
    if (!old || old.id !== p.room) return
    if (ev === 'q') {
      if (old.status === 'live' && p.cur < old.cur) return
      if (old.cur !== p.cur || old.status !== 'live') { setPicked(null); setFeedback(null) }
      const next = { ...old, status: 'live', cur: p.cur, phase: 'question', reveal: null, reveal_at: null, q_started_at: p.q_started_at, item: p.item, answered: 0, mine: null, ...(p.places ? { places: p.places } : {}), ...(p.count ? { count: p.count } : {}) }
      stRef.current = next; setSt(next)
    } else if (ev === 'reveal') {
      if (p.cur !== old.cur) return
      const next = { ...old, phase: 'reveal', reveal: p.reveal, reveal_at: p.reveal_at, answered: p.answered, players: p.top || old.players }
      stRef.current = next; setSt(next)
    } else if (ev === 'finish') {
      setTimeout(refresh, Math.random() * 3000)   // spread 1,000 phones over 3 s
    }
  }
  useEffect(() => {
    if (!roomId) return
    bestRtt.current = 1e9
    refresh()
    // one broadcast channel for the room (no per-row change feeds: they do not scale to 1,000 players)
    const ch = supabase.channel('challenge:' + roomId)
      .on('broadcast', { event: 'q' }, (m: any) => applyPush('q', m.payload))
      .on('broadcast', { event: 'reveal' }, (m: any) => applyPush('reveal', m.payload))
      .on('broadcast', { event: 'finish' }, (m: any) => applyPush('finish', m.payload))
      .subscribe((status: string) => { live.current = status === 'SUBSCRIBED' })
    // light refresh: often while broadcasts are not connected, rarely when they are; random gaps so 1,000 phones never ask together
    let stop = false, to: any
    const loop = () => {
      if (stop) return
      const s = stRef.current, big = (s?.count || 0) > 100
      const base = !live.current ? 2500 : s?.status === 'live' ? 9000 : big ? 6000 : 3000
      to = setTimeout(async () => { await refresh(); loop() }, base + Math.random() * 2000)
    }
    loop()
    return () => { stop = true; clearTimeout(to); live.current = false; supabase.removeChannel(ch) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId])

  // clock (server time) + moving the game on when time is up
  useEffect(() => {
    const iv = setInterval(() => {
      const t = Date.now() + offset.current
      setNow(t)
      if (!st || st.status !== 'live') return
      const late = st.host ? 0 : tickDelay.current
      const due = st.phase === 'question'
        ? t > new Date(st.q_started_at).getTime() + (st.secs + 1.2) * 1000 + late
        : t > new Date(st.reveal_at).getTime() + 4200 + late
      const key = st.cur + st.phase
      if (due && lastTick.current !== key + Math.floor(t / 1500)) {
        lastTick.current = key + Math.floor(t / 1500)
        supabase.rpc('tick_challenge', { p_room: st.id, p_q: st.cur }).then(() => { if (st.host || !live.current) refresh() }, () => {})
      }
    }, 250)
    return () => clearInterval(iv)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st])

  // count a finished game as a study day (streak)
  useEffect(() => {
    if (st?.status === 'finished' && doneMarked.current !== st.id) { doneMarked.current = st.id; markActive() }
  }, [st])

  // ---------- actions ----------
  const buildTrivia = async () => {
    const idx = await fetch('/trivia/index.json').then(r => r.json())
    const pool: { id: number; f: string }[] = []
    for (const file of idx.files) for (const [k, ids] of Object.entries(file.ids as Record<string, number[]>)) if (cat < 0 || Number(k) === cat) for (const id of ids) pool.push({ id, f: file.f })
    const chosen = shuffle(pool).slice(0, count)
    const need = Array.from(new Set(chosen.map(x => x.f)))
    const byId: Record<number, any> = {}
    for (const f of need) { const arr = await fetch('/trivia/' + f).then(r => r.json()); for (const q of arr) byId[q.id] = q }
    const qs = chosen.map(x => byId[x.id]).filter(Boolean)
    return {
      title: 'Trivia race · ' + (cat < 0 ? 'Mixed' : (idx.cats[cat] || 'Trivia')),
      items: qs.map(q => ({ q: q.q, o: q.o, c: idx.cats[q.c] || '' })),
      answers: qs.map(q => ({ a: q.a, e: q.f || '' })),
    }
  }
  const buildAcademic = async () => {
    const r = await fetch(`/questions/${fileOf(subject)}.json`)
    let pool: any[] = r.ok ? await r.json() : []
    try { pool = await withContent(pool, subject) } catch {}
    pool = pool.filter(q => q && q.question && Array.isArray(q.options) && q.options.length >= 2 && Number.isInteger(q.correct) && (!topic || String(q.topic || '').includes(topic)))
    const qs = shuffle(pool).slice(0, count)
    return {
      title: subject + ' sprint · ' + (topic || 'All topics'),
      items: qs.map(q => ({ q: q.question, o: q.options, d: q.diagram || undefined, t: q.topic || '' })),
      answers: qs.map(q => ({ a: q.correct, e: q.explanation || '' })),
    }
  }
  const create = async () => {
    setBusy(true); setMsg('')
    try {
      const b = kind === 'trivia' ? await buildTrivia() : await buildAcademic()
      if (b.items.length < 3) throw new Error('Not enough questions here yet. Choose another topic.')
      const { data, error } = await supabase.rpc('create_challenge', { p_kind: kind, p_title: b.title, p_items: b.items, p_answers: b.answers, p_secs: secs })
      if (error) throw error
      setRoomId(data.id); setSt(null); setView('room'); logGame('challenge', 'play')
    } catch (e) { setMsg(errMsg(e)) }
    setBusy(false)
  }
  const join = async (c?: string) => {
    const k = (c ?? code).toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (k.length !== 6) { setMsg('The code has 6 letters and numbers, e.g. K7PX2M.'); return }
    setBusy(true); setMsg('')
    const { data, error } = await supabase.rpc('join_challenge', { p_code: k })
    setBusy(false)
    if (error) { setMsg(errMsg(error)); setView('home'); return }
    setRoomId(data); setSt(null); setView('room'); logGame('challenge', 'play')
  }
  const start = async () => {
    setBusy(true); setMsg('')
    const { error } = await supabase.rpc('start_challenge', { p_room: roomId })
    setBusy(false)
    if (error) setMsg(errMsg(error)); else refresh()
  }
  const leave = async () => {
    if (st && st.status === 'live' && !confirm('Leave this challenge? You cannot come back in.')) return
    if (st && st.status === 'lobby') await supabase.rpc('leave_challenge', { p_room: roomId })
    setRoomId(''); setSt(null); setView('home'); setMsg('')
  }
  const answer = async (i: number) => {
    if (!st || picked !== null || st.phase !== 'question') return
    setPicked(i)
    const { data, error } = await supabase.rpc('answer_challenge', { p_room: st.id, p_q: st.cur, p_choice: i })
    if (error) { setMsg(errMsg(error)); return }
    setFeedback(data)
    if (data && data.score != null && stRef.current) { const next = { ...stRef.current, me_row: { ...(stRef.current.me_row || {}), score: data.score } }; stRef.current = next; setSt(next) }
    if (!live.current) refresh()
  }
  const shareLink = () => (typeof window !== 'undefined' ? window.location.origin : '') + '/challenge?code=' + (st?.code || '')
  const whatsapp = () => {
    const text = `⚔️ I challenge you! Join my ${st?.title || 'challenge'} on Erudite Elite CBT.\nCode: ${st?.code}\nTap to join: ${shareLink()}\nBe quick, it starts soon!`
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank')
  }
  const copy = () => { try { navigator.clipboard.writeText(st?.code || ''); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch {} }
  const openBoard = async () => {
    setView('board'); setBoard(null)
    const { data } = await supabase.rpc('challenge_leaderboard', { p_days: 30 })
    setBoard(data || [])
  }

  // ---------- UI ----------
  const goBack = () => (view === 'room' ? leave() : view === 'home' ? router.push('/games-zone') : setView('home'))

  if (!user) return <Shell view={view} msg={msg} onBack={goBack}><p className="mt-10 text-center text-white/70">Loading…</p></Shell>

  // HOME
  if (view === 'home') return (
    <Shell view={view} msg={msg} onBack={goBack}>
      <div className="mt-5 rounded-3xl p-5 bg-white/10 border border-white/15">
        <p className="text-4xl">⚔️🏆</p>
        <h1 className="text-2xl font-black mt-2" style={DISPLAY}>Race your friends, live</h1>
        <p className="text-sm text-white/75 mt-1">Same question, same time, up to 1,000 players with one code. 4+ players: the first three correct answers score 10, 7.5 and 5. 2-3 players: the first correct answer scores 10.</p>
      </div>
      <div className="mt-4 bg-white text-[#0A2463] rounded-2xl p-4">
        <p className="font-black">Got a code?</p>
        <div className="flex gap-2 mt-2">
          <input value={code} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} onKeyDown={e => e.key === 'Enter' && join()} placeholder="e.g. K7PX2M" aria-label="Challenge code" className="flex-1 min-w-0 border-2 rounded-xl px-3 py-3 text-xl font-black tracking-[0.3em] uppercase outline-none focus:border-[#D4AF37]" />
          <button onClick={() => join()} disabled={busy} className="bg-[#0A2463] text-white font-black rounded-xl px-5 disabled:opacity-50">Join</button>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
        <button onClick={() => { setKind('trivia'); setSecs(15); setView('create') }} className="text-left rounded-2xl p-4 shadow-lg" style={{ background: 'linear-gradient(135deg,#7C3AED,#DB2777)' }}>
          <p className="text-3xl">🌍</p><p className="font-black text-lg mt-1">Trivia race</p><p className="text-xs text-white/80">General knowledge, Nigeria, space, sport, music and more.</p>
        </button>
        <button onClick={() => { setKind('academic'); setSecs(30); setView('create') }} className="text-left rounded-2xl p-4 shadow-lg" style={{ background: 'linear-gradient(135deg,#0E7490,#1D4ED8)' }}>
          <p className="text-3xl">📚</p><p className="font-black text-lg mt-1">Academic sprint</p><p className="text-xs text-white/80">Real JAMB questions. Pick a subject and topic.</p>
        </button>
      </div>
      {lim && !lim.premium && lim.challengesLeft != null && <p className={`mt-3 text-center text-xs font-bold rounded-xl py-2 ${lim.challengesLeft > 0 ? 'bg-white/10 text-[#F5D76E]' : 'bg-red-500/80 text-white'}`}>{lim.challengesLeft > 0 ? '🎮 Free plan: you have 1 challenge today' : <>🔒 Today's free challenge is used. <a href="/payment" className="underline">Get Premium</a> for unlimited.</>}</p>}
      <button onClick={openBoard} className="w-full mt-3 rounded-2xl p-4 bg-white/10 border border-white/20 font-black">🏆 Challenge leaderboard (last 30 days)</button>
      <div className="mt-4 text-xs text-white/70 bg-white/5 rounded-2xl p-4 leading-relaxed">
        <p className="font-black text-white/90 mb-1">How it works</p>
        1. Create a challenge and choose how many questions. 2. Share the code on WhatsApp. 3. Friends join with the code.
        4. Press Start: the room locks, so late comers cannot join. 5. First correct answer wins each round. One try per question!
        6. Free plan: 1 challenge a day (hosting or joining). Premium: unlimited.
      </div>
    </Shell>
  )

  // CREATE
  if (view === 'create') return (
    <Shell view={view} msg={msg} onBack={goBack}>
      <div className="mt-4 bg-white text-[#0A2463] rounded-2xl p-4 space-y-4">
        <div className="flex gap-2">
          <Chip on={kind === 'trivia'} onClick={() => { setKind('trivia'); setSecs(15) }}>🌍 Trivia race</Chip>
          <Chip on={kind === 'academic'} onClick={() => { setKind('academic'); setSecs(30) }}>📚 Academic sprint</Chip>
        </div>
        {kind === 'trivia' ? (
          <label className="block"><span className="text-xs font-black text-gray-500">Category</span>
            <select value={cat} onChange={e => setCat(Number(e.target.value))} className="w-full mt-1 border-2 rounded-xl px-3 py-2.5 font-bold">
              <option value={-1}>🎲 Mixed (all categories)</option>
              {cats.map((c, i) => <option key={c} value={i}>{c}</option>)}
            </select></label>
        ) : (<>
          <label className="block"><span className="text-xs font-black text-gray-500">Subject</span>
            <select value={subject} onChange={e => { setSubject(e.target.value); setTopic('') }} className="w-full mt-1 border-2 rounded-xl px-3 py-2.5 font-bold">
              {SUBJECTS.map((s: any) => <option key={s.name} value={s.name}>{s.icon} {s.name}</option>)}
            </select></label>
          <label className="block"><span className="text-xs font-black text-gray-500">Topic</span>
            <select value={topic} onChange={e => setTopic(e.target.value)} className="w-full mt-1 border-2 rounded-xl px-3 py-2.5 font-bold">
              <option value="">All topics (random)</option>
              {(TOPICS[subject] || []).map((t: string) => <option key={t} value={t}>{t}</option>)}
            </select></label>
        </>)}
        <div><p className="text-xs font-black text-gray-500">How many questions?</p>
          <div className="flex flex-wrap gap-2 mt-1">{COUNTS.map(n => <button key={n} onClick={() => setCount(n)} className={`w-12 py-2 rounded-xl font-black border-2 ${count === n ? 'bg-[#0A2463] text-white border-[#0A2463]' : 'border-gray-200'}`}>{n}</button>)}</div></div>
        <div><p className="text-xs font-black text-gray-500">Seconds per question</p>
          <div className="flex flex-wrap gap-2 mt-1">{(kind === 'trivia' ? TRIVIA_SECS : ACAD_SECS).map(n => <button key={n} onClick={() => setSecs(n)} className={`px-3 py-2 rounded-xl font-black border-2 ${secs === n ? 'bg-[#0A2463] text-white border-[#0A2463]' : 'border-gray-200'}`}>{n}s</button>)}</div></div>
        <button onClick={create} disabled={busy} className="w-full bg-[#D4AF37] text-[#0A2463] font-black rounded-xl py-3.5 text-lg disabled:opacity-60">{busy ? 'Setting up…' : 'Create challenge & get code'}</button>
      </div>
    </Shell>
  )

  // LEADERBOARD
  if (view === 'board') return (
    <Shell view={view} msg={msg} onBack={goBack}>
      <div className="mt-4 bg-white text-[#0A2463] rounded-2xl p-4">
        <p className="font-black text-lg" style={DISPLAY}>🏆 Top challengers · 30 days</p>
        <p className="text-xs text-gray-500">A win = top score in a finished challenge with 2 or more players.</p>
        {!board ? <p className="mt-4 text-sm text-gray-500">Loading…</p> : !board.length ? <p className="mt-4 text-sm text-gray-500">No finished challenges yet. Be the first!</p> :
          <ol className="mt-3 divide-y">{board.map((r: any, i: number) => (
            <li key={i} className={`flex items-center gap-3 py-2 ${r.me ? 'bg-[#FFF8DC] -mx-2 px-2 rounded-lg' : ''}`}>
              <span className="w-7 text-center font-black">{i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</span>
              <Avatar p={{ name: r.name, avatar: r.avatar_url }} size={32} />
              <span className="flex-1 min-w-0 truncate font-bold">{r.name}{r.me ? ' (you)' : ''}</span>
              <span className="text-xs text-gray-500 text-right"><b className="text-[#0A2463] text-sm">{r.wins}</b> wins<br />{r.games} games · {pts(Number(r.rounds))}</span>
            </li>))}</ol>}
      </div>
    </Shell>
  )

  // ROOM
  if (!st) return <Shell view={view} msg={msg} onBack={goBack}><p className="mt-10 text-center text-white/70">Opening the challenge…</p></Shell>
  const players: any[] = st.players || []
  const nPlayers: number = st.count || players.length
  const meRank: number = st.me_row?.rank || players.findIndex(p => p.id === st.me) + 1
  const myScore = st.me_row?.score ?? players.find(p => p.id === st.me)?.score ?? 0
  const places: number = st.places || (nPlayers >= 4 ? 3 : 1)

  const left = st.expires_at && now ? Math.max(0, Math.floor((new Date(st.expires_at).getTime() - now) / 1000)) : null
  const expired = st.status === 'expired' || (st.status === 'lobby' && left === 0)
  if (st.status === 'lobby' || st.status === 'cancelled' || st.status === 'expired') return (
    <Shell view={view} msg={msg} onBack={goBack}>
      {st.status === 'cancelled' ? <p className="mt-6 bg-white/10 rounded-2xl p-5 text-center">The host closed this challenge. <button onClick={() => { setRoomId(''); setSt(null); setView('home') }} className="underline font-bold">Back</button></p>
      : expired ? <div className="mt-6 bg-white/10 rounded-2xl p-5 text-center">
          <p className="text-4xl">⌛</p>
          <p className="font-black mt-2">Code {st.code} has expired</p>
          <p className="text-sm text-white/70 mt-1">Challenge codes last 30 minutes. {st.host ? 'Make a new challenge and share the new code.' : 'Ask your friend for a new code.'}</p>
          <button onClick={() => { setRoomId(''); setSt(null); setView('home') }} className="mt-4 bg-[#D4AF37] text-[#0A2463] font-black rounded-xl px-5 py-3">{st.host ? 'Make a new challenge' : 'Back'}</button>
        </div> : <>
        <div className="mt-4 rounded-3xl bg-white text-[#0A2463] p-5 text-center">
          <p className="text-xs font-black text-gray-500">{st.title} · {st.n} questions · {st.secs}s each</p>
          <p className="text-xs font-black text-gray-500 mt-3">CHALLENGE CODE</p>
          <button onClick={copy} className="text-5xl font-black tracking-[0.2em] mt-1" aria-label="Copy code">{st.code}</button>
          <p className="text-xs text-gray-400">{copied ? 'Copied!' : 'Tap the code to copy'}</p>
          {left != null && <p className={`text-xs font-bold mt-1 ${left < 300 ? 'text-red-600' : 'text-gray-500'}`}>⏳ Code expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</p>}
          <button onClick={whatsapp} className="w-full mt-3 bg-[#25D366] text-white font-black rounded-xl py-3">Share on WhatsApp</button>
        </div>
        <div className="mt-4 bg-white/10 rounded-2xl p-4">
          <p className="font-black">Players ({nPlayers.toLocaleString()}/{Number(st.max || 1000).toLocaleString()})</p>
          <p className="text-[11px] text-white/60">{nPlayers >= 4 ? 'Points: 1st correct 10 · 2nd 7.5 · 3rd 5' : 'Points: first correct answer 10 (with 4+ players: 10 · 7.5 · 5)'}</p>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 mt-3">{players.slice(0, 60).map(p => (
            <div key={p.id} className="text-center"><div className="flex justify-center"><Avatar p={p} size={48} /></div><p className="text-xs font-bold mt-1 truncate">{p.name}{p.host ? ' 👑' : ''}</p></div>))}</div>
          {nPlayers > 60 && <p className="text-xs text-white/70 text-center mt-3">…and {(nPlayers - Math.min(60, players.length)).toLocaleString()} more</p>}
        </div>
        {st.host
          ? <button onClick={start} disabled={busy || nPlayers < 2} className="w-full mt-4 bg-[#D4AF37] text-[#0A2463] font-black rounded-xl py-4 text-lg disabled:opacity-50">{nPlayers < 2 ? 'Waiting for friends to join…' : `Start now (${nPlayers.toLocaleString()} players)`}</button>
          : <p className="mt-4 text-center text-white/80 animate-pulse">Waiting for {st.host_name} to start…</p>}
        <p className="text-center text-[11px] text-white/50 mt-2">Once the game starts, nobody else can join. Codes last 30 minutes.</p>
      </>}
    </Shell>
  )

  if (st.status === 'finished') {
    const top = players.slice(0, 3)
    const shareRes = () => {
      const text = `⚔️ ${st.title}: I finished ${meRank}${['st', 'nd', 'rd'][meRank - 1] || 'th'} of ${nPlayers} with ${pts(myScore)} on Erudite TestHub! Think you can beat me?`
      window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank')
    }
    return (
      <Shell view={view} msg={msg} onBack={goBack}>
        <div className="mt-4 text-center">
          <p className="text-5xl">🏆</p>
          <h2 className="text-2xl font-black" style={DISPLAY}>{players[0]?.id === st.me ? 'You won!' : `${players[0]?.name || ''} wins!`}</h2>
          <p className="text-sm text-white/70">{st.title} · you came {meRank} of {nPlayers.toLocaleString()} · {pts(myScore)}</p>
        </div>
        <div className="flex items-end justify-center gap-3 mt-5">{[1, 0, 2].map(i => top[i] && (
          <div key={i} className="text-center w-24">
            <div className="flex justify-center"><Avatar p={top[i]} size={i === 0 ? 64 : 48} /></div>
            <p className="text-xs font-bold truncate mt-1">{top[i].name}</p>
            <div className={`mt-1 rounded-t-xl font-black flex flex-col items-center justify-center ${i === 0 ? 'h-24 bg-[#D4AF37] text-[#0A2463]' : i === 1 ? 'h-16 bg-gray-300 text-[#0A2463]' : 'h-12 bg-amber-700'}`}><span className="text-xl">{['🥇', '🥈', '🥉'][i]}</span><span className="text-sm">{pts(top[i].score)}</span></div>
          </div>))}</div>
        <ol className="mt-4 bg-white text-[#0A2463] rounded-2xl divide-y">{players.map((p, i) => (
          <li key={p.id} className={`flex items-center gap-3 px-3 py-2 ${p.id === st.me ? 'bg-[#FFF8DC]' : ''}`}>
            <span className="w-6 font-black text-center">{i + 1}</span><Avatar p={p} size={30} />
            <span className="flex-1 min-w-0 truncate font-bold">{p.name}{p.id === st.me ? ' (you)' : ''}</span>
            <span className="text-sm font-black">{pts(p.score)}</span>
          </li>))}</ol>
        {meRank > players.length && <p className="mt-2 text-center text-sm text-[#F5D76E] font-bold">You: #{meRank} of {nPlayers.toLocaleString()} with {pts(myScore)}</p>}
        <div className="grid grid-cols-2 gap-2 mt-4">
          <button onClick={shareRes} className="bg-[#25D366] font-black rounded-xl py-3">Share result</button>
          <button onClick={() => { setRoomId(''); setSt(null); setView('create') }} className="bg-[#D4AF37] text-[#0A2463] font-black rounded-xl py-3">New challenge</button>
        </div>
        <button onClick={openBoard} className="w-full mt-2 bg-white/10 font-bold rounded-xl py-3">🏆 Challenge leaderboard</button>
      </Shell>
    )
  }

  // LIVE
  const startMs = new Date(st.q_started_at).getTime()
  const waiting = now > 0 && now < startMs
  const leftMs = Math.max(0, startMs + st.secs * 1000 - now)
  const item = st.item
  const rv = st.phase === 'reveal' ? st.reveal : null
  const pct = Math.min(100, Math.max(0, (leftMs / (st.secs * 1000)) * 100))
  return (
    <Shell view={view} msg={msg} onBack={goBack}>
      <div className="mt-3 flex items-center justify-between text-xs font-bold text-white/80">
        <span>Question {st.cur + 1} of {st.n}</span>
        <span>{meRank ? `You: ${pts(myScore)} · #${meRank}` : ''}</span>
      </div>
      {waiting || !item ? (
        <div className="mt-16 text-center"><p className="text-white/70 font-bold">Get ready…</p><p className="text-7xl font-black mt-2" style={DISPLAY}>{Math.max(1, Math.ceil((startMs - now) / 1000)) || ''}</p></div>
      ) : (<>
        <div className="mt-2 h-2 rounded-full bg-white/15 overflow-hidden"><div className={`h-full transition-[width] duration-200 ${pct < 30 ? 'bg-red-400' : 'bg-[#D4AF37]'}`} style={{ width: (rv ? 0 : pct) + '%' }} /></div>
        <div className="mt-3 bg-white text-[#0A2463] rounded-2xl p-4">
          {(item.c || item.t) && <p className="text-[11px] font-black text-gray-400 uppercase">{item.c || item.t}</p>}
          <div className="font-bold text-lg leading-snug">{st.kind === 'academic' ? <MathText text={item.q} /> : item.q}</div>
          {item.d && <div className="mt-2"><Diagram data={item.d} /></div>}
        </div>
        <div className="grid grid-cols-1 gap-2 mt-3">{(item.o || []).map((o: string, i: number) => {
          const isRight = rv && rv.a === i
          const isMine = picked === i
          const cls = rv ? (isRight ? 'bg-green-500 border-green-300' : isMine ? 'bg-red-500/80 border-red-300' : 'bg-white/5 border-white/10 opacity-60')
            : isMine ? 'bg-[#D4AF37] text-[#0A2463] border-[#D4AF37]' : picked !== null ? 'bg-white/5 border-white/10 opacity-60' : 'bg-white/10 border-white/25 active:scale-[0.99]'
          return <button key={i} onClick={() => answer(i)} disabled={picked !== null || !!rv} className={`text-left rounded-xl border-2 px-3 py-3 font-bold flex gap-3 ${cls}`}>
            <span className="font-black">{L[i]}</span><span className="flex-1">{st.kind === 'academic' ? <MathText text={o} /> : o}</span></button>
        })}</div>
        <div className="mt-3 min-h-[3rem] text-center">
          {rv ? (
            <div className="bg-white/10 rounded-2xl p-3">
              {Array.isArray(rv.winners) && rv.winners.length > 1 ? (
                <div className="space-y-0.5">{rv.winners.map((w: any, i: number) => (
                  <p key={w.id} className={`font-black ${i === 0 ? 'text-lg' : 'text-sm'} ${w.id === st.me ? 'text-[#F5D76E]' : ''}`}>{['🥇', '🥈', '🥉'][i]} {w.id === st.me ? 'You' : w.name} +{Number(w.pts)} <span className="font-bold text-white/60 text-xs">({((w.ms || 0) / 1000).toFixed(1)}s)</span></p>))}</div>
              ) : <p className="font-black text-lg">{rv.winner ? (rv.winner_id === st.me ? `⚡ You got it first! +${Number(rv.winners?.[0]?.pts) || 10}` : `⚡ ${rv.winner} got it first (${((rv.ms || 0) / 1000).toFixed(1)}s)`) : rv.timeout ? "⏰ Time up! Nobody got it." : '😬 Nobody got it right.'}</p>}
              {rv.e && <div className="text-sm text-white/80 mt-1">{st.kind === 'academic' ? <MathText text={String(rv.e)} /> : String(rv.e)}</div>}
              <p className="text-[11px] text-white/50 mt-1">{st.cur + 1 < st.n ? 'Next question coming…' : 'Final results coming…'}</p>
            </div>
          ) : picked !== null ? (
            <p className="font-bold text-white/80">{!feedback ? 'Checking…' : feedback.late ? '⏱️ Too late, this round has ended.' : feedback.ok === false ? '❌ Wrong! Watch the others race…' : Number(feedback.pts) > 0 ? `✅ Correct! You came ${['1st', '2nd', '3rd'][feedback.rank - 1] || ''}: +${Number(feedback.pts)}` : `✅ Correct, but ${places} ${places === 1 ? 'person was' : 'people were'} faster.`}</p>
          ) : <p className="text-3xl font-black">{Math.ceil(leftMs / 1000)}s</p>}
          <p className="text-[11px] text-white/50 mt-1">{(st.answered || 0).toLocaleString()}/{nPlayers.toLocaleString()} answered{places === 3 ? ' · 10 · 7.5 · 5 points' : ''}</p>
        </div>
      </>)}
      <div className="mt-3 bg-white/10 rounded-2xl p-3">
        <p className="text-xs font-black text-white/70 mb-2">Scoreboard</p>
        {players.slice(0, 5).map((p, i) => (
          <div key={p.id} className={`flex items-center gap-2 py-1 ${p.id === st.me ? 'text-[#F5D76E]' : ''}`}>
            <span className="w-5 text-xs font-black">{i + 1}</span><Avatar p={p} size={24} />
            <span className="flex-1 min-w-0 truncate text-sm font-bold">{p.name}</span><span className="text-sm font-black">{Number(p.score)}</span>
          </div>))}
        {meRank > 5 && <p className="text-xs text-[#F5D76E] mt-1">You are #{meRank} of {nPlayers.toLocaleString()} with {pts(myScore)}</p>}
      </div>
    </Shell>
  )
}
