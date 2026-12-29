'use client'
// GAMES ZONE (extra games). /games?g=blitz | climb | match
// All three use the real question banks in /public/questions, so play = revision.
//  - blitz: True-or-False Blitz. A question with ONE suggested answer: is it right? 60 seconds, streak bonus.
//  - climb: Scholar's Climb. Questions get more valuable level by level; 3 lives, one "Remove 2" and one "Skip".
//  - match: Memory Match. Flip cards to pair each short question with its answer.
// Best scores are kept on the device (localStorage key eet_game_best).
import { useEffect, useRef, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'   // keeps students logged in when offline
import MathText from '../components/MathText'
import { SUBJECTS } from '../data/topics'
import { withContent } from '../components/contentStore'
import { useProfile } from '../components/useProfile'
import { claimPlay, useFreeLimits, PlaysLeft, LimitModal } from '../components/freeLimits'
import { usePresence, logGame } from '../components/presence'

const GAMES: Record<string, { title: string, icon: string, desc: string }> = {
  blitz: { title: 'True or False Blitz', icon: '⚡', desc: 'A question and ONE suggested answer. Is it right? Beat the 60-second clock. Streaks multiply your points.' },
  climb: { title: "Scholar's Climb", icon: '🏔️', desc: 'Climb 15 levels; each level is worth more. 3 lives, plus one "Remove 2" and one "Skip" help.' },
  match: { title: 'Memory Match', icon: '🧠', desc: 'Flip two cards at a time and pair each question with its answer, in as few moves as possible.' },
}
const L = ['A', 'B', 'C', 'D', 'E']
const shuffle = <T,>(a: T[]) => [...a].sort(() => Math.random() - 0.5)
const getBest = (k: string) => { try { return JSON.parse(localStorage.getItem('eet_game_best') || '{}')[k] || 0 } catch { return 0 } }
const setBest = (k: string, v: number) => { try { const b = JSON.parse(localStorage.getItem('eet_game_best') || '{}'); if (v > (b[k] || 0)) { b[k] = v; localStorage.setItem('eet_game_best', JSON.stringify(b)) } } catch {} }

export default function Games() {
  const router = useRouter()
  usePresence('Playing in the Games Zone')
  const [game, setGame] = useState('')
  const [subject, setSubject] = useState('Mathematics')
  const [bank, setBank] = useState<any[]>([])
  const [phase, setPhase] = useState<'menu' | 'play' | 'over'>('menu')
  const [best, setBestState] = useState(0)
  const [user, setUser] = useState<any>(null)
  const prof = useProfile(user)
  const [limTick, setLimTick] = useState(0)
  const lim = useFreeLimits(prof.premium, limTick)
  const [limitGame, setLimitGame] = useState('')
  const [starting, setStarting] = useState(false)
  // free plan: 3 plays of each game a day (Premium unlimited)
  const playNow = async () => {
    if (starting) return
    setStarting(true)
    const r = await claimPlay(game, prof.premium)
    setStarting(false); setLimTick(t => t + 1)
    if (!r.ok) { setLimitGame(game); return }
    setPhase('play')
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data }: any) => { if (!data.session?.user) router.push('/'); else setUser(data.session.user) })
    const q = new URLSearchParams(window.location.search)
    const g = q.get('g') || ''; setGame(GAMES[g] ? g : 'blitz')
    logGame(GAMES[g] ? g : 'blitz', 'visit')
    try { const s = JSON.parse(localStorage.getItem('eet_game_subject') || 'null'); if (s) setSubject(s) } catch {}
  }, [router])
  useEffect(() => {
    if (!subject) return
    fetch(`/questions/${subject.toLowerCase()}.json`).then(r => r.ok ? r.json() : []).then((j: any) => withContent(Array.isArray(j) ? j : [], subject)).then(j => setBank(Array.isArray(j) ? j.filter((q: any) => q.question && Array.isArray(q.options) && q.options[q.correct] !== undefined) : [])).catch(() => setBank([]))
    try { localStorage.setItem('eet_game_subject', JSON.stringify(subject)) } catch {}
  }, [subject])
  useEffect(() => { if (game) setBestState(getBest(`${game}|${subject}`)) }, [game, subject, phase])

  const finish = (score: number) => { setBest(`${game}|${subject}`, score); setPhase('over'); setLast(score) }
  const [last, setLast] = useState(0)
  const info = GAMES[game]
  if (!info) return null

  return (
    <div className="min-h-screen pb-10" style={{ background: 'linear-gradient(160deg,#0A2463 0%,#1E4DB5 45%,#6D28D9 100%)' }}>
      <div className="px-4 py-3 sticky top-0 z-20 bg-black/20 backdrop-blur text-white">
        <div className="max-w-3xl mx-auto flex items-center justify-between">
          <button onClick={() => phase === 'play' ? (confirm('Leave this game?') && setPhase('menu')) : router.replace('/dashboard')} className="font-bold text-sm">← {phase === 'play' ? 'Quit game' : 'Dashboard'}</button>
          <p className="font-black">{info.icon} {info.title}</p>
          <p className="text-xs font-bold text-[#D4AF37]">Best: {best}</p>
        </div>
      </div>
      <LimitModal game={limitGame} onClose={() => setLimitGame('')} onPremium={() => router.push('/payment')} />
      <div className="max-w-3xl mx-auto px-4 mt-5">
        {phase === 'menu' && (
          <div className="bg-white rounded-3xl p-6 shadow-2xl text-center">
            <p className="text-6xl">{info.icon}</p>
            <h1 className="text-2xl font-black text-[#0A2463] mt-2">{info.title}</h1>
            <p className="text-sm text-gray-600 mt-2">{info.desc}</p>
            <p className="font-bold text-sm mt-5">Choose a subject</p>
            <div className="flex flex-wrap gap-2 justify-center mt-2">{SUBJECTS.map(s => <button key={s.name} onClick={() => setSubject(s.name)} className={`px-3 py-1.5 rounded-full text-xs font-bold border ${subject === s.name ? 'bg-[#0A2463] text-white' : 'bg-white'}`}>{s.icon} {s.name}</button>)}</div>
            <button disabled={bank.length < 12 || starting} onClick={playNow} className="mt-6 w-full py-4 rounded-2xl font-black text-lg text-white shadow-xl disabled:opacity-40" style={{ background: 'linear-gradient(120deg,#D4AF37,#F97316 50%,#DC2626)' }}>{bank.length < 12 ? 'No questions for this subject yet' : '▶ PLAY'}</button>
            <PlaysLeft lim={lim} game={game} />
            <div className="flex gap-2 justify-center mt-4 flex-wrap">{Object.entries(GAMES).filter(([k]) => k !== game).map(([k, g]) => <button key={k} onClick={() => { setGame(k); window.history.replaceState(null, '', `?g=${k}`) }} className="text-xs font-bold bg-[#F5F7FF] px-3 py-1.5 rounded-full">{g.icon} {g.title}</button>)}</div>
          </div>
        )}
        {phase === 'play' && game === 'blitz' && <Blitz bank={bank} onEnd={finish} />}
        {phase === 'play' && game === 'climb' && <Climb bank={bank} onEnd={finish} />}
        {phase === 'play' && game === 'match' && <Match bank={bank} onEnd={finish} />}
        {phase === 'over' && (
          <div className="bg-white rounded-3xl p-6 shadow-2xl text-center">
            <p className="text-6xl">{last >= best && last > 0 ? '🏆' : '🎉'}</p>
            <p className="text-xs font-black tracking-widest text-[#D4AF37] mt-2">GAME OVER • {subject.toUpperCase()}</p>
            <p className="text-5xl font-black text-[#0A2463] mt-2">{last}</p>
            <p className="text-sm text-gray-500">{last >= best && last > 0 ? 'New best score!' : `Your best: ${best}`}</p>
            <div className="flex gap-2 mt-6">
              <button onClick={playNow} disabled={starting} className="flex-1 py-3 rounded-xl font-black text-white" style={{ background: 'linear-gradient(120deg,#D4AF37,#F97316)' }}>Play again</button>
              <button onClick={() => setPhase('menu')} className="flex-1 py-3 rounded-xl font-bold bg-[#F5F7FF] text-[#0A2463]">Change game</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ---------- TRUE OR FALSE BLITZ ----------
function Blitz({ bank, onEnd }: { bank: any[], onEnd: (s: number) => void }) {
  const make = useCallback(() => {
    const q = bank[Math.floor(Math.random() * bank.length)]
    const truth = Math.random() < 0.5
    const wrongs = q.options.map((_: any, i: number) => i).filter((i: number) => i !== q.correct)
    const shown = truth ? q.correct : wrongs[Math.floor(Math.random() * wrongs.length)]
    return { q, shown, truth }
  }, [bank])
  const [card, setCard] = useState(make)
  const [time, setTime] = useState(60)
  const [score, setScore] = useState(0)
  const [streak, setStreak] = useState(0)
  const [flash, setFlash] = useState<'' | 'ok' | 'no'>('')
  const scoreRef = useRef(0); scoreRef.current = score
  const endRef = useRef(onEnd); endRef.current = onEnd
  useEffect(() => { const t = setInterval(() => setTime(v => { if (v <= 1) { clearInterval(t); setTimeout(() => endRef.current(scoreRef.current), 0); return 0 } return v - 1 }), 1000); return () => clearInterval(t) }, [])
  const answer = (sayTrue: boolean) => {
    if (time <= 0) return
    if (sayTrue === card.truth) { const st = streak + 1; setStreak(st); setScore(s => s + 10 * Math.min(5, 1 + Math.floor(st / 3))); setFlash('ok') }
    else { setStreak(0); setFlash('no'); setTime(t => Math.max(0, t - 3)) }
    setTimeout(() => setFlash(''), 250); setCard(make())
  }
  useEffect(() => { const k = (e: KeyboardEvent) => { const x = e.key.toLowerCase(); if (x === 't' || e.key === 'ArrowLeft') answer(true); if (x === 'f' || e.key === 'ArrowRight') answer(false) }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) })
  const mult = Math.min(5, 1 + Math.floor(streak / 3))
  return (
    <div>
      <div className="flex gap-2 text-white text-center">
        <div className="flex-1 bg-white/15 rounded-2xl py-2"><p className="text-[10px] font-bold">TIME</p><p className={`text-2xl font-black ${time <= 10 ? 'text-red-300 animate-pulse' : ''}`}>{time}s</p></div>
        <div className="flex-1 bg-white/15 rounded-2xl py-2"><p className="text-[10px] font-bold">SCORE</p><p className="text-2xl font-black text-[#D4AF37]">{score}</p></div>
        <div className="flex-1 bg-white/15 rounded-2xl py-2"><p className="text-[10px] font-bold">STREAK</p><p className="text-2xl font-black">🔥{streak} <span className="text-sm">x{mult}</span></p></div>
      </div>
      <div className={`bg-white rounded-3xl p-6 mt-4 shadow-2xl transition-all ${flash === 'ok' ? 'ring-8 ring-green-400' : flash === 'no' ? 'ring-8 ring-red-400' : ''}`}>
        <p className="text-[11px] font-black text-[#D4AF37]">{card.q.topic}</p>
        <p className="font-bold text-[#0A2463] text-lg mt-1 leading-relaxed"><MathText text={card.q.question} /></p>
        <div className="mt-4 bg-[#F5F7FF] border-2 border-dashed border-[#0A2463] rounded-2xl p-4">
          <p className="text-[11px] font-bold text-gray-500">SUGGESTED ANSWER</p>
          <p className="font-black text-xl text-[#0A2463] mt-1"><MathText text={card.q.options[card.shown]} /></p>
        </div>
      </div>
      <div className="flex gap-3 mt-4">
        <button onClick={() => answer(true)} className="flex-1 py-5 rounded-2xl text-white font-black text-xl shadow-xl bg-gradient-to-br from-green-400 to-green-700 active:scale-95">✓ TRUE</button>
        <button onClick={() => answer(false)} className="flex-1 py-5 rounded-2xl text-white font-black text-xl shadow-xl bg-gradient-to-br from-red-400 to-red-700 active:scale-95">✗ FALSE</button>
      </div>
      <p className="text-center text-white/60 text-[11px] mt-2">Keys: T / ← = True, F / → = False. A wrong answer costs 3 seconds.</p>
    </div>
  )
}

// ---------- SCHOLAR'S CLIMB ----------
const POINTS = [100, 200, 300, 500, 800, 1200, 1700, 2300, 3000, 4000, 5500, 7500, 10000, 15000, 25000]
function Climb({ bank, onEnd }: { bank: any[], onEnd: (s: number) => void }) {
  const [qs] = useState(() => shuffle(bank).slice(0, 40))
  const [qi, setQi] = useState(0)
  const [level, setLevel] = useState(0)
  const [lives, setLives] = useState(3)
  const [score, setScore] = useState(0)
  const [hidden, setHidden] = useState<number[]>([])
  const [usedRemove, setUsedRemove] = useState(false)
  const [usedSkip, setUsedSkip] = useState(false)
  const [picked, setPicked] = useState<number | null>(null)
  const q = qs[qi % qs.length]
  const next = () => { setQi(i => i + 1); setHidden([]); setPicked(null) }
  const choose = (i: number) => {
    if (picked !== null) return
    setPicked(i)
    const right = i === q.correct
    setTimeout(() => {
      if (right) {
        const ns = score + POINTS[level]; setScore(ns)
        if (level === POINTS.length - 1) { onEnd(ns); return }
        setLevel(l => l + 1); next()
      } else {
        const nl = lives - 1; setLives(nl)
        if (nl <= 0) { onEnd(score); return }
        next()
      }
    }, 900)
  }
  const remove2 = () => { const w = shuffle<number>(q.options.map((_: any, i: number) => i).filter((i: number) => i !== q.correct)).slice(0, 2); setHidden(w); setUsedRemove(true) }
  return (
    <div className="grid grid-cols-1 md:grid-cols-[1fr_170px] gap-4">
      <div>
        <div className="flex gap-2 text-white">
          <div className="flex-1 bg-white/15 rounded-2xl py-2 text-center"><p className="text-[10px] font-bold">LEVEL</p><p className="text-2xl font-black">{level + 1}/15</p></div>
          <div className="flex-1 bg-white/15 rounded-2xl py-2 text-center"><p className="text-[10px] font-bold">POINTS</p><p className="text-2xl font-black text-[#D4AF37]">{score}</p></div>
          <div className="flex-1 bg-white/15 rounded-2xl py-2 text-center"><p className="text-[10px] font-bold">LIVES</p><p className="text-2xl">{'❤️'.repeat(lives)}{'🤍'.repeat(3 - lives)}</p></div>
        </div>
        <div className="bg-white rounded-3xl p-5 mt-4 shadow-2xl">
          <p className="text-[11px] font-black text-[#D4AF37]">FOR {POINTS[level].toLocaleString()} POINTS • {q.topic}</p>
          <p className="font-bold text-[#0A2463] text-lg mt-1 leading-relaxed"><MathText text={q.question} /></p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mt-4">
            {q.options.map((o: string, i: number) => hidden.includes(i) ? <div key={i} className="rounded-2xl border-2 border-dashed border-gray-200 py-3" /> : (
              <button key={i} onClick={() => choose(i)} className={`text-left px-4 py-3 rounded-2xl border-2 font-bold text-sm transition-all ${picked === null ? 'border-[#0A2463]/20 hover:border-[#D4AF37] hover:bg-[#FFF8DC]' : i === q.correct ? 'bg-green-500 text-white border-green-600' : picked === i ? 'bg-red-500 text-white border-red-600' : 'opacity-50'}`}>
                <span className="text-[#D4AF37] mr-2">{L[i]}</span><MathText text={o} />
              </button>
            ))}
          </div>
          <div className="flex gap-2 mt-4">
            <button disabled={usedRemove || picked !== null} onClick={remove2} className="flex-1 py-2.5 rounded-xl font-black text-sm text-white disabled:opacity-30" style={{ background: 'linear-gradient(120deg,#9333EA,#2563EB)' }}>✂️ Remove 2</button>
            <button disabled={usedSkip || picked !== null} onClick={() => { setUsedSkip(true); next() }} className="flex-1 py-2.5 rounded-xl font-black text-sm text-white disabled:opacity-30" style={{ background: 'linear-gradient(120deg,#F97316,#DC2626)' }}>⏭ Skip</button>
            <button disabled={picked !== null} onClick={() => onEnd(score)} className="flex-1 py-2.5 rounded-xl font-bold text-sm bg-[#F5F7FF] text-[#0A2463]">🏁 Stop & keep {score}</button>
          </div>
        </div>
      </div>
      <div className="bg-white/10 rounded-3xl p-3 text-white text-xs font-bold space-y-1 order-first md:order-none">
        {[...POINTS].map((p, i) => ({ p, i })).reverse().map(({ p, i }) => <div key={i} className={`flex justify-between px-3 py-1 rounded-lg ${i === level ? 'bg-[#D4AF37] text-[#0A2463]' : i < level ? 'text-white/50' : ''}`}><span>{i + 1}</span><span>{p.toLocaleString()}</span></div>)}
      </div>
    </div>
  )
}

// ---------- MEMORY MATCH ----------
function Match({ bank, onEnd }: { bank: any[], onEnd: (s: number) => void }) {
  const [cards] = useState(() => {
    const short = shuffle(bank.filter(q => String(q.question).length <= 90 && String(q.options[q.correct]).length <= 40))
    const pairs = (short.length >= 6 ? short : shuffle(bank)).slice(0, 6)
    return shuffle(pairs.flatMap((q, id) => [{ id, side: 'q', text: q.question }, { id, side: 'a', text: q.options[q.correct] }]))
  })
  const [open, setOpen] = useState<number[]>([])
  const [done, setDone] = useState<number[]>([])
  const [moves, setMoves] = useState(0)
  const [secs, setSecs] = useState(0)
  useEffect(() => { const t = setInterval(() => setSecs(s => s + 1), 1000); return () => clearInterval(t) }, [])
  const flip = (i: number) => {
    if (open.length === 2 || open.includes(i) || done.includes(cards[i].id)) return
    const o = [...open, i]; setOpen(o)
    if (o.length === 2) {
      setMoves(m => m + 1)
      const [a, b] = o
      if (cards[a].id === cards[b].id && cards[a].side !== cards[b].side) {
        const d = [...done, cards[a].id]; setDone(d); setOpen([])
        if (d.length === 6) setTimeout(() => onEnd(Math.max(100, 1000 - (moves + 1 - 6) * 40 - secs * 3)), 600)
      } else setTimeout(() => setOpen([]), 1100)
    }
  }
  return (
    <div>
      <div className="flex gap-2 text-white text-center">
        <div className="flex-1 bg-white/15 rounded-2xl py-2"><p className="text-[10px] font-bold">PAIRS</p><p className="text-2xl font-black text-[#D4AF37]">{done.length}/6</p></div>
        <div className="flex-1 bg-white/15 rounded-2xl py-2"><p className="text-[10px] font-bold">MOVES</p><p className="text-2xl font-black">{moves}</p></div>
        <div className="flex-1 bg-white/15 rounded-2xl py-2"><p className="text-[10px] font-bold">TIME</p><p className="text-2xl font-black">{secs}s</p></div>
      </div>
      <div className="grid grid-cols-3 md:grid-cols-4 gap-2 mt-4">
        {cards.map((c, i) => {
          const shown = open.includes(i) || done.includes(c.id)
          return (
            <button key={i} onClick={() => flip(i)} className={`min-h-[110px] rounded-2xl p-2 text-[11px] font-bold shadow-xl transition-all ${done.includes(c.id) ? 'bg-green-100 text-green-800 ring-2 ring-green-400' : shown ? (c.side === 'q' ? 'bg-white text-[#0A2463]' : 'bg-[#FFF8DC] text-[#0A2463] ring-2 ring-[#D4AF37]') : 'text-white text-3xl'}`} style={shown ? {} : { background: 'linear-gradient(135deg,#D4AF37,#F97316 45%,#9333EA)' }}>
              {shown ? <><span className="block text-[9px] text-[#D4AF37] mb-1">{c.side === 'q' ? 'QUESTION' : 'ANSWER'}</span><MathText text={c.text} /></> : '?'}
            </button>
          )
        })}
      </div>
      <p className="text-center text-white/60 text-[11px] mt-2">Match each QUESTION card with its ANSWER card.</p>
    </div>
  )
}
