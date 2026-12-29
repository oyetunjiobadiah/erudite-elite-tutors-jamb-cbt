'use client'
// TRIVIA MANIA (Phase O) at /trivia (Games Zone). General knowledge, nature, space, history, Nigeria & Africa,
// sport, music, mysteries, fun facts... Questions live in /public/trivia (index.json + t01.json, t02.json, ...).
// NO REPEATS: every question a student has been shown is remembered (a bitset: localStorage eet_trivia, synced to
// the table trivia_progress, supabase-setup.sql section 27), so nobody sees a question twice until the whole bank is used.
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'   // keeps students logged in when offline
import { FONT_CLASSES, DISPLAY } from '../components/fonts'
import { markActive, useProfile } from '../components/useProfile'
import { claimPlay, useFreeLimits, PlaysLeft, LimitModal } from '../components/freeLimits'
import { usePresence, logGame } from '../components/presence'

type Q = { id: number; c: number; q: string; o: string[]; a: number; f: string }
type Index = { total: number; maxId: number; cats: string[]; counts: Record<string, number>; files: { f: string; ids: Record<string, number[]> }[] }
type Prog = { seen: string; answered: number; correct: number; best_round: number; best_streak: number; rounds: number }

const ROUND = 10, SECONDS = 20          // Quick Play
const COUNT_OPTS = [5, 10, 15, 20, 30, 50], TIME_OPTS = [10, 15, 20, 30, 45, 60]
const L = ['A', 'B', 'C', 'D']
const CAT_ICON: Record<string, string> = {
  'General Knowledge': '🌐', 'Science & Discoveries': '🔬', 'Nature & Animals': '🦁', 'Space & Universe': '🚀', 'Human Body & Health': '🫀',
  'History': '🏛️', 'Geography & World': '🗺️', 'Nigeria & Africa': '🇳🇬', 'Sports': '⚽', 'Arts, Music & Movies': '🎬',
  'Technology & Inventions': '💡', 'Language & Words': '🔤', 'Food & Culture': '🍲', 'Mysteries & Wonders': '🗿', 'Fun Facts': '🤯', 'Current Affairs': '📰', 'Brain Teasers': '🧩',
}
// ---- bitset helpers (base64) ----
const toBits = (b64: string, max: number) => {
  const out = new Uint8Array(Math.ceil((max + 1) / 8))
  try { const bin = atob(b64 || ''); for (let i = 0; i < bin.length && i < out.length; i++) out[i] = bin.charCodeAt(i) } catch {}
  return out
}
const fromBits = (u: Uint8Array) => { let s = ''; let end = u.length; while (end > 0 && !u[end - 1]) end--; for (let i = 0; i < end; i++) s += String.fromCharCode(u[i]); return btoa(s) }
const has = (u: Uint8Array, id: number) => !!(u[id >> 3] & (1 << (id & 7)))
const put = (u: Uint8Array, id: number) => { u[id >> 3] |= 1 << (id & 7) }
const orBits = (a: string, b: string, max: number) => { const x = toBits(a, max), y = toBits(b, max); for (let i = 0; i < x.length; i++) x[i] |= y[i]; return fromBits(x) }
const blank: Prog = { seen: '', answered: 0, correct: 0, best_round: 0, best_streak: 0, rounds: 0 }
const readLocal = (): Prog => { try { return { ...blank, ...JSON.parse(localStorage.getItem('eet_trivia') || '{}') } } catch { return { ...blank } } }
const pickRandom = <T,>(arr: T[], n: number) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a.slice(0, n) }

export default function TriviaPage() {
  const router = useRouter()
  useEffect(() => { logGame('trivia', 'visit') }, [])
  usePresence('Playing Trivia Mania 🌍')
  const [user, setUser] = useState<any>(null)
  const [idx, setIdx] = useState<Index | null>(null)
  const [err, setErr] = useState('')
  const [prog, setProg] = useState<Prog>(blank)
  const [cat, setCat] = useState(-1)                       // -1 = mix of everything
  const [phase, setPhase] = useState<'menu' | 'loading' | 'play' | 'over'>('menu')
  const [qs, setQs] = useState<Q[]>([])
  const [i, setI] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [left, setLeft] = useState(SECONDS)
  const [score, setScore] = useState(0)
  const [streak, setStreak] = useState(0)
  const [roundBest, setRoundBest] = useState(0)
  const [right, setRight] = useState(0)
  const [hidden, setHidden] = useState<number[]>([])
  const [fiftyUsed, setFiftyUsed] = useState(false)
  const [newBest, setNewBest] = useState(false)
  // round settings (Dec 29): Quick Play = 10 questions x 20 s; Custom = the student's own count and time
  const [nQ, setNQ] = useState(ROUND)
  const [secs, setSecs] = useState(SECONDS)
  const [custom, setCustom] = useState(false)
  useEffect(() => { try { const c = JSON.parse(localStorage.getItem('eet_trivia_setup') || '{}'); if (COUNT_OPTS.includes(c.n)) setNQ(c.n); if (TIME_OPTS.includes(c.s)) setSecs(c.s) } catch {} }, [])
  // phone Back during / after a round returns to the Trivia menu (not the Games Zone)
  useEffect(() => {
    if (phase !== 'play' && phase !== 'over') return
    if (!window.history.state?.trivia) window.history.pushState({ ...(window.history.state || {}), trivia: 1 }, '')
    const back = () => {
      if (phaseRef.current === 'play' && !skipAsk.current && !confirm('Leave this round? Questions already shown will not come back.')) {
        window.history.pushState({ ...(window.history.state || {}), trivia: 1 }, ''); return
      }
      skipAsk.current = false; setPhase('menu')
    }
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [phase])
  const toMenu = () => { if (window.history.state?.trivia) { skipAsk.current = true; window.history.back() } else setPhase('menu') }
  const prof = useProfile(user)
  const [limTick, setLimTick] = useState(0)
  const lim = useFreeLimits(prof.premium, limTick)
  const [limitOpen, setLimitOpen] = useState(false)
  const files = useRef<Record<string, Q[]>>({})
  const roundSecs = useRef(SECONDS)
  const phaseRef = useRef(phase); phaseRef.current = phase
  const skipAsk = useRef(false)
  const deadline = useRef(0)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }: any) => { const u = data.session?.user; if (!u) router.push('/'); else setUser(u) })
    setProg(readLocal())
    fetch('/trivia/index.json').then(r => r.ok ? r.json() : Promise.reject(new Error('missing'))).then(setIdx).catch(() => setErr('Trivia questions could not load. Check your connection and try again.'))
  }, [router])

  // merge the online record (other phones) with this phone's
  useEffect(() => {
    if (!user || !idx) return
    supabase.from('trivia_progress').select('*').maybeSingle().then(({ data, error }: any) => {
      if (error || !data) return
      const loc = readLocal()
      const merged: Prog = { seen: orBits(loc.seen, data.seen || '', idx.maxId), answered: Math.max(loc.answered, data.answered || 0), correct: Math.max(loc.correct, data.correct || 0), best_round: Math.max(loc.best_round, data.best_round || 0), best_streak: Math.max(loc.best_streak, data.best_streak || 0), rounds: Math.max(loc.rounds, data.rounds || 0) }
      try { localStorage.setItem('eet_trivia', JSON.stringify(merged)) } catch {}
      setProg(merged)
    }, () => {})
  }, [user, idx])

  const save = (p: Prog, online: boolean) => {
    setProg(p)
    try { localStorage.setItem('eet_trivia', JSON.stringify(p)) } catch {}
    if (online && user) supabase.from('trivia_progress').upsert({ user_id: user.id, ...p, updated_at: new Date().toISOString() }).then(() => {}, () => {})
  }

  const bits = idx ? toBits(prog.seen, idx.maxId) : new Uint8Array(0)
  const unseenIn = (c: number) => {
    if (!idx) return [] as { id: number; f: string }[]
    const out: { id: number; f: string }[] = []
    for (const file of idx.files) for (const [k, ids] of Object.entries(file.ids)) if (c < 0 || Number(k) === c) for (const id of ids) if (!has(bits, id)) out.push({ id, f: file.f })
    return out
  }
  const seenCount = idx ? idx.files.reduce((a, file) => a + Object.values(file.ids).flat().filter(id => has(bits, id)).length, 0) : 0
  const leftAll = idx ? idx.total - seenCount : 0

  const start = async (quick?: boolean) => {
    if (!idx) return
    const n = quick ? ROUND : nQ, sec = quick ? SECONDS : secs
    roundSecs.current = sec
    if (!quick) try { localStorage.setItem('eet_trivia_setup', JSON.stringify({ n: nQ, s: secs })) } catch {}
    const pool = unseenIn(cat)
    if (!pool.length) return
    // free plan: 3 rounds a day (Premium unlimited)
    if (phase === 'loading') return
    setPhase('loading')
    const claim = await claimPlay('trivia', prof.premium)
    setLimTick(t => t + 1)
    if (!claim.ok) { setPhase(phase === 'over' ? 'over' : 'menu'); setLimitOpen(true); return }
    const chosen = pickRandom(pool, n)
    try {
      for (const f of [...new Set(chosen.map(c => c.f))]) if (!files.current[f]) files.current[f] = await fetch('/trivia/' + f).then(r => r.json())
    } catch { setErr('Could not load the questions. Check your connection.'); setPhase('menu'); return }
    const list = chosen.map(c => files.current[c.f].find(q => q.id === c.id)).filter(Boolean) as Q[]
    // remember them as seen straight away (leaving mid-round still counts: no repeats)
    const u = toBits(prog.seen, idx.maxId); list.forEach(q => put(u, q.id))
    save({ ...prog, seen: fromBits(u) }, false)
    setQs(list); setI(0); setPicked(null); setScore(0); setStreak(0); setRoundBest(0); setRight(0); setHidden([]); setFiftyUsed(false)
    deadline.current = Date.now() + sec * 1000; setLeft(sec)
    setPhase('play')
  }

  // timer (wall clock, so a backgrounded tab cannot pause it)
  useEffect(() => {
    if (phase !== 'play' || picked !== null) return
    const t = setInterval(() => {
      const s = Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000))
      setLeft(s)
      if (s <= 0) answer(-1)
    }, 250)
    return () => clearInterval(t)
  }, [phase, picked, i]) // eslint-disable-line react-hooks/exhaustive-deps

  const answer = (k: number) => {
    if (picked !== null || !qs[i]) return
    setPicked(k)
    const ok = k === qs[i].a
    if (ok) {
      const st = streak + 1
      const mult = st >= 6 ? 3 : st >= 3 ? 2 : 1
      setScore(s => s + (100 + left * 5) * mult); setStreak(st); setRoundBest(b => Math.max(b, st)); setRight(r => r + 1)
      try { navigator.vibrate?.(30) } catch {}
    } else { setStreak(0); try { navigator.vibrate?.([60, 40, 60]) } catch {} }
  }
  const next = () => {
    if (i + 1 >= qs.length) {
      const p: Prog = { ...prog, answered: prog.answered + qs.length, correct: prog.correct + right, best_round: Math.max(prog.best_round, score), best_streak: Math.max(prog.best_streak, roundBest), rounds: prog.rounds + 1 }
      setNewBest(score > prog.best_round); save(p, true); markActive()
      setPhase('over'); return
    }
    setI(i + 1); setPicked(null); setHidden([]); deadline.current = Date.now() + roundSecs.current * 1000; setLeft(roundSecs.current)
  }
  const fifty = () => {
    if (fiftyUsed || picked !== null) return
    const q = qs[i]; const wrong = [0, 1, 2, 3].filter(k => k !== q.a)
    setHidden(pickRandom(wrong, 2)); setFiftyUsed(true)
  }
  const resetCat = () => {
    if (!idx || !confirm('Start this category again? Questions you have already seen here can come back.')) return
    const u = toBits(prog.seen, idx.maxId)
    for (const file of idx.files) for (const [k, ids] of Object.entries(file.ids)) if (cat < 0 || Number(k) === cat) for (const id of ids) u[id >> 3] &= ~(1 << (id & 7))
    save({ ...prog, seen: fromBits(u) }, true)
  }

  const q = qs[i]
  const acc = prog.answered ? Math.round(prog.correct / prog.answered * 100) : 0
  const pool = idx ? unseenIn(cat).length : 0

  return (
    <div className={`${FONT_CLASSES} min-h-screen pb-16`} style={{ background: 'linear-gradient(160deg,#0A2463 0%,#3B0764 55%,#831843 100%)' }}>
      <div className="px-4 py-4 text-white">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-2">
          <p className="font-black text-lg" style={DISPLAY}>🌍 Trivia Mania</p>
          <button onClick={() => phase === 'play' ? (confirm('Leave this round? Questions already shown will not come back.') && toMenu()) : phase === 'over' ? toMenu() : router.push('/games-zone')} className="bg-white/10 border border-white/30 px-3 py-1.5 rounded-lg text-xs font-bold">{phase === 'play' ? '✕ Quit round' : phase === 'over' ? '← Trivia Mania' : '← Games Zone'}</button>
        </div>
      </div>
      <div className="max-w-xl mx-auto px-4">
        <LimitModal game={limitOpen ? 'trivia' : ''} onClose={() => setLimitOpen(false)} onPremium={() => router.push('/payment')} />
        {err && <p className="bg-red-50 text-red-700 font-bold text-sm rounded-xl px-3 py-2 mb-3">{err}</p>}

        {phase === 'menu' && <>
          <div className="rounded-3xl bg-white/10 border border-white/20 text-white p-5 backdrop-blur">
            <p className="text-[11px] font-black tracking-widest text-[#F5D76E]">{idx ? `${idx.total.toLocaleString()} QUESTIONS • NEVER REPEATED` : 'LOADING…'}</p>
            <p className="font-black text-2xl mt-1 leading-tight" style={DISPLAY}>How much do you really know about the world? 🧩 Now with Brain Teasers!</p>
            <p className="text-sm text-white/75 mt-1">Quick Play: {ROUND} questions, {SECONDS} seconds each, or set your own round. Faster answers score more; streaks multiply your points. One 50:50 per round.</p>
            <div className="grid grid-cols-4 gap-2 mt-4 text-center">
              <div className="bg-white/10 rounded-xl py-2"><p className="font-black">{prog.answered.toLocaleString()}</p><p className="text-[9px] text-white/70">answered</p></div>
              <div className="bg-white/10 rounded-xl py-2"><p className="font-black">{acc}%</p><p className="text-[9px] text-white/70">correct</p></div>
              <div className="bg-white/10 rounded-xl py-2"><p className="font-black">{prog.best_round.toLocaleString()}</p><p className="text-[9px] text-white/70">best round</p></div>
              <div className="bg-white/10 rounded-xl py-2"><p className="font-black">{prog.best_streak}</p><p className="text-[9px] text-white/70">best streak</p></div>
            </div>
            {idx && <>
              <div className="w-full h-2 rounded-full bg-white/15 mt-4 overflow-hidden"><div className="h-2 rounded-full bg-[#F5D76E]" style={{ width: `${Math.min(100, seenCount / Math.max(1, idx.total) * 100)}%` }} /></div>
              <p className="text-[11px] text-white/70 mt-1">You have seen {seenCount.toLocaleString()} of {idx.total.toLocaleString()} questions • {leftAll.toLocaleString()} new ones left</p>
            </>}
          </div>

          <p className="text-white font-black mt-5 mb-2" style={DISPLAY}>Pick a category</p>
          <div className="grid grid-cols-2 gap-2">
            {idx && [-1, ...idx.cats.map((_, k) => k).filter(k => idx.counts[idx.cats[k]])].map(k => {
              const name = k < 0 ? 'Mix of everything' : idx.cats[k]
              const n = unseenIn(k).length
              return (
                <button key={k} onClick={() => setCat(k)} className={`text-left rounded-2xl p-3 border transition ${cat === k ? 'bg-[#F5D76E] text-[#0A2463] border-[#F5D76E] scale-[1.02]' : 'bg-white/10 text-white border-white/15'}`}>
                  <p className="text-xl">{k < 0 ? '🎲' : CAT_ICON[name] || '❓'}</p>
                  <p className="font-black text-sm leading-tight mt-1">{name}</p>
                  <p className={`text-[10px] ${cat === k ? 'text-[#0A2463]/70' : 'text-white/60'}`}>{n.toLocaleString()} new</p>
                </button>
              )
            })}
          </div>
          {idx && (pool > 0
            ? <div className="mt-5">
                <button onClick={() => start(true)} className="w-full bg-[#F5D76E] text-[#0A2463] font-black text-lg rounded-2xl py-4 shadow-xl active:scale-[0.98]">⚡ Quick Play <span className="text-sm font-bold">({Math.min(ROUND, pool)} questions · {SECONDS}s)</span></button>
                <button onClick={() => setCustom(c => !c)} className="w-full mt-2 bg-white/10 border border-white/30 text-white font-black rounded-2xl py-3 text-sm">⚙️ Set my own round {custom ? '▲' : '▼'}</button>
                {custom && <div className="mt-2 rounded-2xl bg-white/10 border border-white/20 p-4 text-white">
                  <p className="text-xs font-black text-[#F5D76E]">Number of questions</p>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 mt-2">{COUNT_OPTS.map(n => <button key={n} onClick={() => setNQ(n)} className={`rounded-xl py-2 font-black text-sm ${nQ === n ? 'bg-[#F5D76E] text-[#0A2463]' : 'bg-white/10'}`}>{n}</button>)}</div>
                  <p className="text-xs font-black text-[#F5D76E] mt-4">Time for each question</p>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 mt-2">{TIME_OPTS.map(t => <button key={t} onClick={() => setSecs(t)} className={`rounded-xl py-2 font-black text-sm ${secs === t ? 'bg-[#F5D76E] text-[#0A2463]' : 'bg-white/10'}`}>{t}s</button>)}</div>
                  <p className="text-[11px] text-white/70 mt-3">About {Math.ceil(Math.min(nQ, pool) * secs / 60)} min at most.</p>
                  <button onClick={() => start(false)} className="w-full mt-3 bg-[#F5D76E] text-[#0A2463] font-black rounded-xl py-3">▶ Play {Math.min(nQ, pool)} questions · {secs}s each</button>
                </div>}
              </div>
            : <div className="mt-5 bg-white rounded-2xl p-4 text-center"><p className="font-black text-[#0A2463]">🎉 You have answered every question here!</p><p className="text-xs text-gray-600 mt-1">New questions are added often. Try another category, or start this one again.</p><button onClick={resetCat} className="mt-3 text-sm font-black bg-[#0A2463] text-white rounded-xl px-4 py-2">Start this category again</button></div>)}
          <div className="text-center"><PlaysLeft lim={lim} game="trivia" dark /></div>
          <button onClick={() => router.push('/challenge?new=trivia')} className="w-full mt-3 bg-white/10 border-2 border-[#F5D76E] text-[#F5D76E] font-black rounded-2xl py-3.5 active:scale-[0.98]">⚔️ Challenge a friend (live race, up to 1,000 players)</button>
        </>}

        {phase === 'loading' && <p className="text-center text-white/80 py-20 font-bold">Shuffling questions…</p>}

        {phase === 'play' && q && (
          <div className="text-white">
            <div className="flex items-center justify-between text-xs font-bold">
              <span>Question {i + 1}/{qs.length}</span>
              <span className="bg-white/10 rounded-full px-3 py-1">⭐ {score.toLocaleString()}</span>
              <span className={streak >= 3 ? 'text-[#F5D76E]' : ''}>🔥 {streak}{streak >= 6 ? ' ×3' : streak >= 3 ? ' ×2' : ''}</span>
            </div>
            <div className="w-full h-2 rounded-full bg-white/15 mt-2 overflow-hidden"><div className={`h-2 rounded-full transition-all duration-300 ${left <= 5 ? 'bg-red-400' : 'bg-[#F5D76E]'}`} style={{ width: `${picked !== null ? 0 : left / roundSecs.current * 100}%` }} /></div>
            <div className="bg-white text-[#0A2463] rounded-3xl p-5 mt-4 shadow-2xl">
              <p className="text-[11px] font-black text-[#B8860B]">{CAT_ICON[idx?.cats[q.c] || ''] || '❓'} {idx?.cats[q.c]}</p>
              <p className="font-black text-lg leading-snug mt-1">{q.q}</p>
              <div className="mt-4 space-y-2">
                {q.o.map((o, k) => {
                  if (hidden.includes(k)) return <div key={k} className="rounded-xl border border-dashed border-gray-200 py-3 px-3 text-sm text-gray-300">{L[k]}.</div>
                  const show = picked !== null
                  const cls = !show ? 'bg-[#F5F7FF] border-[#E0E7FF] hover:border-[#0A2463]' : k === q.a ? 'bg-green-500 text-white border-green-500' : k === picked ? 'bg-red-500 text-white border-red-500' : 'bg-gray-50 border-gray-100 text-gray-400'
                  return <button key={k} disabled={show} onClick={() => answer(k)} className={`w-full text-left rounded-xl border-2 py-3 px-3 text-sm font-bold flex gap-2 ${cls}`}><span className="font-black">{L[k]}.</span><span>{o}</span></button>
                })}
              </div>
              {picked !== null && <div className="mt-4 rounded-xl bg-[#FFFBEA] border border-[#F3E7B5] p-3">
                <p className="font-black text-sm">{picked === q.a ? '✅ Correct!' : picked < 0 ? '⏱️ Time up!' : '❌ Not quite.'} <span className="font-bold text-gray-600">The answer is {L[q.a]}. {q.o[q.a]}</span></p>
                <p className="text-sm text-gray-700 mt-1">🤯 {q.f}</p>
              </div>}
            </div>
            <div className="flex gap-2 mt-4">
              {picked === null
                ? <button onClick={fifty} disabled={fiftyUsed} className="flex-1 bg-white/10 border border-white/25 rounded-xl py-3 font-black text-sm disabled:opacity-40">½ 50:50 {fiftyUsed ? '(used)' : ''}</button>
                : <button onClick={next} className="flex-1 bg-[#F5D76E] text-[#0A2463] rounded-xl py-3 font-black">{i + 1 >= qs.length ? 'See my score 🏁' : 'Next question →'}</button>}
            </div>
          </div>
        )}

        {phase === 'over' && (
          <div className="bg-white rounded-3xl p-6 text-center shadow-2xl">
            <p className="text-5xl">{right >= qs.length * 0.9 ? '🏆' : right >= qs.length * 0.7 ? '🌟' : right >= qs.length * 0.5 ? '👏' : '💪'}</p>
            <p className="font-black text-[#0A2463] text-2xl mt-2" style={DISPLAY}>{right}/{qs.length} correct</p>
            <p className="text-3xl font-black text-[#B8860B] mt-1">{score.toLocaleString()} pts</p>
            {newBest && <p className="text-xs font-black text-green-700 mt-1">🎉 New personal best!</p>}
            <p className="text-xs text-gray-500 mt-2">Best streak this round: {roundBest} • +{right} XP</p>
            <button onClick={() => start(qs.length === ROUND && roundSecs.current === SECONDS)} disabled={!pool} className="w-full mt-5 bg-[#0A2463] text-white font-black rounded-xl py-3 disabled:opacity-50">▶ Play another round</button>
            <PlaysLeft lim={lim} game="trivia" />
            <button onClick={toMenu} className="w-full mt-2 text-sm font-bold text-gray-600 py-2">← Back to Trivia Mania (change category or round)</button>
          </div>
        )}
      </div>
    </div>
  )
}
