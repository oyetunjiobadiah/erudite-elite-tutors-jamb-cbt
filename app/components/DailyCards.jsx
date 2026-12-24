'use client'
// DAILY CARDS on the dashboard Home (replace the old "Ready for your next CBT?" card):
//   QuestionOfTheDay: one real JAMB question a day from the student's own subjects, answered on the card,
//                     instant answer + explanation, 🔥 daily streak, "Practise this topic".
//   WordOfTheDay:     one word a day from /public/words.json (366 words): British (RP) transcription, stress,
//                     part of speech, meaning, example, synonyms, antonyms, 🔊 listen, 1-tap quiz, past 7 words.
// Everyone sees the same question / word on the same day (Lagos date). Progress is kept on the phone:
//   localStorage eet_qotd = { date, subject, pick, correct, streak, last }
//   localStorage eet_wotd = { days: [dates opened], quiz: { date, pick, correct } }
import { useEffect, useMemo, useState } from 'react'
import MathText from './MathText'
import Diagram from './Diagram'
import { withContent } from './contentStore'
import { markActive } from './useProfile'

const L = ['A', 'B', 'C', 'D', 'E']

// Today's date in Lagos as YYYY-MM-DD, and a day number that goes up by 1 every day
export function lagosDate(offsetDays = 0) {
  const d = new Date(Date.now() + 3600e3 + offsetDays * 864e5)   // Lagos = UTC+1, no summer time
  return d.toISOString().slice(0, 10)
}
const dayNumber = (date) => Math.floor(Date.parse(date + 'T00:00:00Z') / 864e5)
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return h >>> 0 }
const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? d } catch { return d } }
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} }

/* ------------------------------------------------------------------ */
/*  QUESTION OF THE DAY                                                */
/* ------------------------------------------------------------------ */
export function QuestionOfTheDay({ subjects = /** @type {any[]} */ ([]), onPractise }) {
  const today = lagosDate()
  const subs = (subjects && subjects.length ? subjects : ['English'])
  const subject = subs[dayNumber(today) % subs.length]
  const [q, setQ] = useState(null)
  const [state, setState] = useState(null)       // saved eet_qotd
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    setQ(null); setFailed(false)
    setState(read('eet_qotd', {}))
    ;(async () => {
      let pool = []
      try { const r = await fetch(`/questions/${subject.toLowerCase()}.json`); if (r.ok) { const j = await r.json(); if (Array.isArray(j)) pool = j } } catch {}
      try { pool = await withContent(pool, subject) } catch {}
      pool = pool.filter(x => x && x.question && Array.isArray(x.options) && x.options.length >= 2 && Number.isInteger(x.correct))
      if (!alive) return
      if (!pool.length) { setFailed(true); return }
      setQ(pool[hash(today + '|' + subject) % pool.length])
    })()
    return () => { alive = false }
  }, [subject, today])

  const done = state && state.date === today && state.subject === subject
  const yesterday = lagosDate(-1)
  const streak = state && (state.last === today || state.last === yesterday) ? (state.streak || 0) : 0

  const answer = (i) => {
    if (done || !q) return
    const correct = i === q.correct
    const prev = read('eet_qotd', {})
    const keep = prev.last === today ? (prev.streak || 1) : prev.last === yesterday ? (prev.streak || 0) + 1 : 1
    const next = { date: today, subject, pick: i, correct, streak: keep, last: today, best: Math.max(prev.best || 0, keep), right: (prev.right || 0) + (correct ? 1 : 0), total: (prev.total || 0) + 1 }
    write('eet_qotd', next); setState(next)
    markActive()
  }

  return (
    <div className="bg-white rounded-xl border-2 border-[#0A2463]/10 shadow-sm overflow-hidden flex flex-col">
      <div className="bg-gradient-to-r from-[#0A2463] to-[#1E4DB5] px-4 py-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[#D4AF37] text-[10px] font-black tracking-widest uppercase">Question of the Day</p>
          <p className="text-white font-bold text-sm truncate">{subject}{q?.topic ? ` · ${q.topic}` : ''}</p>
        </div>
        <div className="text-right shrink-0" title="Days in a row you answered the Question of the Day">
          <p className="text-white font-black text-lg leading-none">🔥 {streak}</p>
          <p className="text-white/70 text-[10px]">day streak</p>
        </div>
      </div>

      <div className="p-4 flex-1">
        {failed ? <p className="text-sm text-gray-500">Today's question could not load. Check your connection and open the dashboard again.</p>
          : !q ? <div className="space-y-2 animate-pulse"><div className="h-4 bg-gray-100 rounded w-5/6" /><div className="h-4 bg-gray-100 rounded w-2/3" /><div className="h-9 bg-gray-100 rounded" /><div className="h-9 bg-gray-100 rounded" /></div>
          : <>
            <div className="text-sm text-gray-900 font-medium leading-relaxed"><MathText text={q.question} /></div>
            {q.diagram && <div className="my-2 max-w-xs"><Diagram data={q.diagram} /></div>}
            <div className="mt-3 grid gap-2">
              {q.options.map((o, i) => {
                const picked = done && state.pick === i
                const isRight = i === q.correct
                const cls = !done ? 'border-gray-200 hover:border-[#0A2463] hover:bg-[#F5F7FF] active:scale-[0.99]'
                  : isRight ? 'border-green-500 bg-green-50' : picked ? 'border-red-500 bg-red-50' : 'border-gray-200 opacity-60'
                return (
                  <button key={i} type="button" disabled={done} onClick={() => answer(i)}
                    className={`w-full text-left border-2 rounded-lg px-3 py-2 text-sm flex gap-2 items-start transition ${cls}`}>
                    <span className={`font-black w-5 shrink-0 ${done && isRight ? 'text-green-700' : done && picked ? 'text-red-600' : 'text-[#0A2463]'}`}>{L[i]}</span>
                    <span className="flex-1 min-w-0"><MathText text={String(o)} /></span>
                    {done && isRight && <span>✅</span>}{done && picked && !isRight && <span>❌</span>}
                  </button>
                )
              })}
            </div>
            {done && <div className="mt-3">
              <p className={`font-black text-sm ${state.correct ? 'text-green-700' : 'text-red-600'}`}>
                {state.correct ? '🎉 Correct! Well done.' : `Not quite. The answer is ${L[q.correct]}.`}
              </p>
              {q.explanation && <div className="mt-2 bg-[#FFF8DC] border border-[#D4AF37] rounded-lg p-3 text-xs text-gray-800 leading-relaxed whitespace-pre-line"><MathText text={q.explanation} /></div>}
              <p className="text-[11px] text-gray-500 mt-2">Come back tomorrow for a new question and keep your 🔥 streak going.{state.total ? ` You have answered ${state.right}/${state.total} correctly so far.` : ''}</p>
            </div>}
          </>}
      </div>

      {q && done && onPractise && q.topic && (
        <div className="px-4 pb-4">
          <button type="button" onClick={() => onPractise(subject, q.topic)} className="w-full bg-[#D4AF37] text-[#0A2463] font-black rounded-lg py-2.5 text-sm">🎯 Practise {q.topic}</button>
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  WORD OF THE DAY                                                    */
/* ------------------------------------------------------------------ */
let WORDS_CACHE = null
async function loadWords() {
  if (WORDS_CACHE) return WORDS_CACHE
  try { const r = await fetch('/words.json'); if (r.ok) { const j = await r.json(); if (Array.isArray(j) && j.length) WORDS_CACHE = j } } catch {}
  return WORDS_CACHE || []
}
const wordFor = (words, date) => words[((dayNumber(date) % words.length) + words.length) % words.length]

function speak(text) {
  try {
    const synth = window.speechSynthesis
    if (!synth) return false
    synth.cancel()
    const u = new SpeechSynthesisUtterance(text)
    const v = synth.getVoices().find(x => /en[-_]GB/i.test(x.lang)) || synth.getVoices().find(x => /^en/i.test(x.lang))
    if (v) u.voice = v
    u.lang = v?.lang || 'en-GB'; u.rate = 0.85
    synth.speak(u)
    return true
  } catch { return false }
}

export function WordOfTheDay() {
  const today = lagosDate()
  const [words, setWords] = useState(null)
  const [st, setSt] = useState({ days: [], quiz: null })
  const [open, setOpen] = useState(false)      // full details
  const [past, setPast] = useState(false)      // last 7 words
  const [canSpeak, setCanSpeak] = useState(false)

  useEffect(() => {
    let alive = true
    loadWords().then(w => { if (alive) setWords(w) })
    const s = read('eet_wotd', { days: [] })
    const days = Array.isArray(s.days) ? s.days : []
    if (!days.includes(today)) { days.push(today); while (days.length > 400) days.shift() }
    const next = { ...s, days }
    write('eet_wotd', next); setSt(next)
    try { setCanSpeak(typeof window !== 'undefined' && 'speechSynthesis' in window) } catch {}
    return () => { alive = false }
  }, [today])

  const w = words && words.length ? wordFor(words, today) : null

  // 1-tap quiz: the right meaning + 3 meanings of other words (same every time today)
  const quiz = useMemo(() => {
    if (!w || !words || words.length < 4) return null
    const n = dayNumber(today), others = []
    for (let k = 1; others.length < 3 && k < 50; k++) {
      const o = words[(n * 7 + k * 53) % words.length]
      if (o.word !== w.word && !others.some(x => x.word === o.word)) others.push(o)
    }
    const opts = [w.meaning, ...others.map(o => o.meaning)]
    const order = [0, 1, 2, 3].sort((a, b) => hash(today + a) - hash(today + b))
    return { options: order.map(i => opts[i]), correct: order.indexOf(0) }
  }, [w, words, today])

  const qz = st.quiz && st.quiz.date === today ? st.quiz : null
  const pick = (i) => {
    if (qz || !quiz) return
    const next = { ...st, quiz: { date: today, pick: i, correct: i === quiz.correct } }
    write('eet_wotd', next); setSt(next); setOpen(true)
    markActive()
  }

  if (words && !words.length) return null   // words file missing: hide the card, never break the dashboard

  const learnt = st.days?.length || 0
  return (
    <div className="bg-white rounded-xl border-2 border-[#D4AF37]/40 shadow-sm overflow-hidden">
      <div className="bg-gradient-to-r from-[#D4AF37] to-[#F0D27A] px-4 py-3 flex items-center justify-between gap-2">
        <p className="text-[#0A2463] text-[10px] font-black tracking-widest uppercase">📘 Word of the Day</p>
        <p className="text-[#0A2463] text-[11px] font-bold" title="Days you have opened the Word of the Day">{learnt} word{learnt === 1 ? '' : 's'} learnt</p>
      </div>

      {!w ? <div className="p-4 space-y-2 animate-pulse"><div className="h-6 bg-gray-100 rounded w-1/2" /><div className="h-4 bg-gray-100 rounded w-3/4" /></div> : (
        <div className="p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-2xl font-black text-[#0A2463] leading-tight break-words" style={{ fontFamily: 'var(--font-display, inherit)' }}>{w.word}</p>
              <p className="text-sm text-gray-600 mt-0.5"><span className="tracking-wide">{w.ipa}</span> · <span className="italic">{w.pos}</span></p>
              <p className="text-[11px] text-gray-500">Stress: <span className="font-bold text-[#0A2463] tracking-wide">{w.stress}</span></p>
            </div>
            <a href={`/dictionary?w=${encodeURIComponent(w.word)}`} title="Open in the dictionary" className="shrink-0 w-10 h-10 rounded-full bg-[#F5F7FF] border border-[#0A2463]/20 text-lg flex items-center justify-center">📖</a>
            {canSpeak && <button type="button" onClick={() => speak(w.word)} aria-label={`Hear how to say ${w.word}`} className="shrink-0 w-10 h-10 rounded-full bg-[#F5F7FF] border border-[#0A2463]/20 text-lg">🔊</button>}
          </div>

          {!qz && quiz ? (
            <div className="mt-3">
              <p className="text-xs font-bold text-gray-700">Quick quiz: what does <span className="uppercase">{w.word}</span> mean?</p>
              <div className="mt-2 grid gap-1.5">
                {quiz.options.map((o, i) => (
                  <button key={i} type="button" onClick={() => pick(i)} className="text-left text-xs border-2 border-gray-200 rounded-lg px-3 py-2 hover:border-[#D4AF37] hover:bg-[#FFF8DC]">
                    <span className="font-black text-[#0A2463] mr-1.5">{L[i]}</span>{o}
                  </button>))}
              </div>
              <button type="button" onClick={() => setOpen(true)} className="mt-2 text-[11px] font-bold text-[#0A2463] underline">Skip quiz, just show me the meaning</button>
            </div>
          ) : null}

          {qz && <p className={`mt-3 text-xs font-black ${qz.correct ? 'text-green-700' : 'text-red-600'}`}>{qz.correct ? '🎉 You got the meaning right!' : '❌ Not quite. Here is the meaning:'}</p>}

          {(open || qz) && (
            <div className="mt-2 space-y-2 text-sm">
              <p className="text-gray-900"><span className="font-bold text-[#0A2463]">Meaning: </span>{w.meaning}</p>
              <p className="text-gray-700 italic border-l-4 border-[#D4AF37] pl-3">“{w.example}”</p>
              <div className="flex flex-wrap gap-1.5 items-center">
                <span className="text-[11px] font-bold text-gray-600 mr-1">Synonyms</span>
                {w.synonyms.map(s => <a key={s} href={`/dictionary?w=${encodeURIComponent(s)}`} className="text-[11px] bg-green-50 text-green-800 border border-green-200 rounded-full px-2 py-0.5">{s}</a>)}
              </div>
              <div className="flex flex-wrap gap-1.5 items-center">
                <span className="text-[11px] font-bold text-gray-600 mr-1">Antonyms</span>
                {w.antonyms.map(s => <span key={s} className="text-[11px] bg-red-50 text-red-800 border border-red-200 rounded-full px-2 py-0.5">{s}</span>)}
              </div>
              <p className="text-[11px] text-gray-500">💡 JAMB tip: in synonym/antonym questions, read the whole sentence first; the word's meaning in context decides the answer.</p>
            </div>
          )}

          <button type="button" onClick={() => setPast(p => !p)} className="mt-3 text-[11px] font-bold text-[#0A2463]">{past ? '▲ Hide' : '▼ See'} the last 7 words</button>
          {past && words && (
            <ul className="mt-2 divide-y border rounded-lg">
              {[1, 2, 3, 4, 5, 6, 7].map(k => { const p = wordFor(words, lagosDate(-k)); return (
                <li key={k} className="px-3 py-2 text-xs"><span className="font-black text-[#0A2463]">{p.word}</span> <span className="text-gray-500">{p.ipa}</span><br /><span className="text-gray-700">{p.meaning}</span></li>) })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
