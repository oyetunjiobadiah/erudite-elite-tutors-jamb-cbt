'use client'
// Exam corrections in a real "exam hall" view (opened from Exam History): one question at a time,
// subject tabs, question palette and the same layout as the exam page, but read-only.
// The student's answer, the correct answer and the explanation are shown on every question.
// Address: /corrections?id=<exam id from eet_results>
import { Suspense, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import MathText from '../components/MathText'
import Diagram from '../components/Diagram'
import { jambScore, isCbtMode, subjectMark } from '../components/jambScore'
import { FONT_CLASSES, DISPLAY } from '../components/fonts'
import { TOPICS } from '../data/topics'

const L = ['A', 'B', 'C', 'D', 'E']

function Corrections() {
  const router = useRouter()
  const params = useSearchParams()
  const id = params.get('id') || ''
  const [exam, setExam] = useState<any>(null)
  const [ready, setReady] = useState(false)
  const [idx, setIdx] = useState(0)
  const [filter, setFilter] = useState<'all' | 'right' | 'wrong' | 'skipped'>('all')
  const [showPalette, setShowPalette] = useState(false)

  useEffect(() => {
    try {
      const list = JSON.parse(localStorage.getItem('eet_results') || '[]')
      setExam(list.find((r: any) => String(r.id) === id) || null)
    } catch { setExam(null) }
    setReady(true)
  }, [id])

  const qs: any[] = exam?.qs || []
  const ans: any = exam?.ans || {}
  const status = (i: number) => ans[i] === undefined || ans[i] === null ? 'skipped' : ans[i] === qs[i]?.correct ? 'right' : 'wrong'
  const list = useMemo(() => qs.map((_, i) => i).filter(i => filter === 'all' || status(i) === filter), [qs, ans, filter]) // eslint-disable-line
  const pos = Math.max(0, list.indexOf(idx))
  const go = (i: number) => { if (i >= 0 && i < qs.length) setIdx(i) }
  const next = () => { if (pos < list.length - 1) go(list[pos + 1]) }
  const prev = () => { if (pos > 0) go(list[pos - 1]) }

  // keep the current question inside the chosen filter
  useEffect(() => { if (list.length && !list.includes(idx)) setIdx(list[0]) }, [list]) // eslint-disable-line

  // PC shortcuts, as in the exam: N / → next, P / O / ← previous
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return
      const key = e.key.toLowerCase()
      if (key === 'n' || e.key === 'ArrowRight') next()
      else if (key === 'p' || key === 'o' || e.key === 'ArrowLeft') prev()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })

  const back = () => router.push('/exam-history')

  if (!ready) return <div className="min-h-screen flex items-center justify-center bg-[#F5F7FF] text-[#0A2463] font-bold">Opening corrections...</div>
  if (!exam || !qs.length) return (
    <div className={`${FONT_CLASSES} min-h-screen flex flex-col items-center justify-center bg-[#F5F7FF] p-6 text-center`}>
      <p className="text-4xl">📭</p>
      <p className="font-bold text-[#0A2463] mt-2">{exam ? 'Corrections were not saved for this exam.' : 'This exam was not found on this device.'}</p>
      <p className="text-xs text-gray-500 mt-1 max-w-xs">{exam ? 'Only your newest exams keep their full corrections; older ones keep just the score.' : 'Corrections are kept on the phone or computer where the exam was taken.'}</p>
      <button onClick={back} className="mt-4 bg-[#0A2463] text-white px-4 py-2 rounded-lg font-bold text-sm">← Back to Exam History</button>
    </div>
  )

  const cbt = isCbtMode(exam.mode)
  const jamb = jambScore(exam.per, exam.score, exam.total)
  const subjects: string[] = Array.from(new Set(qs.map(q => q.subject)))
  const cur = qs[idx] || qs[0]
  const st = status(idx)
  const counts = { right: 0, wrong: 0, skipped: 0 } as any
  qs.forEach((_, i) => counts[status(i)]++)

  const palCls = (i: number) => {
    const s = status(i)
    const base = s === 'right' ? 'bg-green-500 text-white' : s === 'wrong' ? 'bg-red-500 text-white' : 'bg-gray-200 text-gray-700'
    return `${base} ${i === idx ? 'ring-2 ring-offset-1 ring-[#0A2463]' : ''} ${list.includes(i) ? '' : 'opacity-30'}`
  }

  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF] pb-6`}>
      {/* exam-hall header */}
      <div className="bg-[#0A2463] text-white px-4 py-3 sticky top-0 z-20 shadow-lg">
        <div className="max-w-5xl mx-auto flex justify-between items-center gap-2">
          <button onClick={back} className="font-bold text-sm whitespace-nowrap">← Exit</button>
          <div className="text-center min-w-0">
            <p className="font-bold text-sm truncate">CORRECTIONS • {exam.mode === 'centre' ? 'TUTORIAL TEST' : String(exam.mode || '').toUpperCase()} {cbt ? 'EXAM' : ''}</p>
            <p className="text-[11px] text-white/70 truncate">{cur.subject}{cur.topic ? ` • ${cur.topic}` : ''} - Q{idx + 1}/{qs.length}</p>
          </div>
          <div className="font-black px-3 py-1 rounded-lg bg-[#D4AF37] text-[#0A2463] whitespace-nowrap text-sm">{cbt ? `${jamb}/400` : `${exam.score}/${exam.total}`}</div>
        </div>
        <div className="max-w-5xl mx-auto flex gap-1 mt-2 overflow-x-auto">
          {subjects.map(s => {
            const v = exam.per?.[s]
            return (
              <button key={s} onClick={() => { const f = qs.findIndex((q, i) => q.subject === s && list.includes(i)); if (f >= 0) setIdx(f) }}
                className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap ${s === cur.subject ? 'bg-[#D4AF37] text-[#0A2463]' : 'bg-white/15'}`}>
                {s}{v ? ` ${cbt ? subjectMark(v) + '/100' : v.score + '/' + v.total}` : ''}
              </button>
            )
          })}
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 mt-4">
        {/* score summary */}
        <div className="bg-white rounded-2xl p-4 shadow-sm border flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold text-[#D4AF37] tracking-widest">REVIEW ONLY • ANSWERS CANNOT BE CHANGED</p>
            <p className="font-black text-[#0A2463]" style={DISPLAY}>{exam.subject}</p>
            <p className="text-[11px] text-gray-500">{exam.date}{exam.time ? ` ${exam.time}` : ''}{exam.topic ? ` • ${exam.topic}` : ''}</p>
          </div>
          <div className="text-right">
            {cbt
              ? <><p className="text-2xl font-black text-[#0A2463]">{jamb}<span className="text-sm text-gray-500">/400</span></p><p className="text-[11px] text-gray-500">{exam.score} of {exam.total} correct</p>{exam.leaves > 0 && <p className="text-[11px] font-bold text-red-700">Left the screen {exam.leaves}×</p>}</>
              : <><p className="text-2xl font-black text-[#0A2463]">{exam.score}<span className="text-sm text-gray-500">/{exam.total}</span></p><p className="text-[11px] text-gray-500">{Math.round(exam.score / Math.max(1, exam.total) * 100)}%</p></>}
          </div>
        </div>

        {/* filters + tools, like the exam toolbar */}
        <div className="flex gap-2 my-3 flex-wrap">
          {([['all', `All (${qs.length})`, 'bg-[#0A2463] text-white'], ['right', `✅ Correct (${counts.right})`, 'bg-green-600 text-white'], ['wrong', `❌ Wrong (${counts.wrong})`, 'bg-red-600 text-white'], ['skipped', `⚪ Not answered (${counts.skipped})`, 'bg-gray-600 text-white']] as const).map(([f, label, cls]) => (
            <button key={f} onClick={() => setFilter(f)} disabled={f !== 'all' && counts[f] === 0}
              className={`px-3 py-2 rounded-lg text-xs font-bold border disabled:opacity-40 ${filter === f ? cls : 'bg-white text-gray-700'}`}>{label}</button>
          ))}
          <button onClick={() => setShowPalette(!showPalette)} className="ml-auto bg-white border px-3 py-2 rounded-lg text-xs font-bold">🔢 Palette {pos + 1}/{list.length}</button>
        </div>

        {showPalette && (
          <div className="bg-white rounded-xl p-4 border mb-3">
            <div className="flex gap-3 text-[11px] font-bold mb-2 flex-wrap"><span>🟢 Correct</span><span>🔴 Wrong</span><span>⚪ Not answered</span></div>
            <div className="flex flex-wrap gap-1.5">
              {qs.map((_, i) => <button key={i} onClick={() => { setIdx(i); if (!list.includes(i)) setFilter('all'); setShowPalette(false) }} className={`w-9 h-9 rounded-lg text-xs font-bold ${palCls(i)}`}>{i + 1}</button>)}
            </div>
          </div>
        )}

        {/* the question, exactly as in the exam */}
        <div className="bg-white rounded-2xl p-5 shadow-sm border">
          <div className="flex justify-between items-start gap-2">
            <p className="text-[11px] font-bold text-[#D4AF37] tracking-widest">{cur.subject}{cur.topic ? ` • ${cur.topic}` : ''} • Q{idx + 1} OF {qs.length}</p>
            <span className={`text-[10px] font-black px-2 py-0.5 rounded-full whitespace-nowrap ${st === 'right' ? 'bg-green-100 text-green-700' : st === 'wrong' ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'}`}>{st === 'right' ? 'CORRECT' : st === 'wrong' ? 'WRONG' : 'NOT ANSWERED'}</span>
          </div>
          <p className="font-bold text-[#0A2463] mt-2 leading-relaxed"><MathText text={cur.question} /></p>
          {cur.diagram && <Diagram data={cur.diagram} />}
          <div className="space-y-2 mt-4">
            {(cur.options || []).map((o: string, k: number) => {
              const isCorrect = k === cur.correct, picked = ans[idx] === k
              const cls = isCorrect ? 'bg-green-50 border-green-500 text-green-900' : picked ? 'bg-red-50 border-red-500 text-red-900' : 'bg-white border-gray-200 text-gray-700'
              return (
                <div key={k} className={`w-full border-2 rounded-xl px-4 py-3 text-sm font-semibold flex items-start gap-3 ${cls}`}>
                  <span className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-xs font-black ${isCorrect ? 'bg-green-600 text-white' : picked ? 'bg-red-600 text-white' : 'bg-[#F5F7FF] text-[#0A2463]'}`}>{L[k]}</span>
                  <span className="flex-1 pt-0.5"><MathText text={o} /></span>
                  <span className="whitespace-nowrap text-[10px] font-black pt-1">{isCorrect && picked ? '✅ Your answer' : isCorrect ? '✅ Correct answer' : picked ? '❌ Your answer' : ''}</span>
                </div>
              )
            })}
          </div>
          {st === 'skipped' && <p className="text-xs font-bold text-gray-500 mt-3">You did not answer this question.</p>}
          {cur.explanation && (
            <div className="mt-4 bg-[#FFF8DC] border border-[#D4AF37] rounded-xl p-3">
              <p className="text-[11px] font-black text-[#0A2463] tracking-widest mb-1">💡 EXPLANATION</p>
              <p className="text-sm text-gray-800 leading-relaxed whitespace-pre-line"><MathText text={cur.explanation} /></p>
            </div>
          )}
          {(() => {   // 📘 open this question's topic in the Learning Portal (lesson notes, worked examples, flashcards)
            const list: string[] = TOPICS[cur.subject] || []
            const t = list.filter(x => String(cur.topic || '').toLowerCase().includes(x.toLowerCase())).sort((a, b) => b.length - a.length)[0]
            return t ? <a href={`/learn?subject=${encodeURIComponent(cur.subject)}&topic=${encodeURIComponent(t)}`} className="inline-block mt-3 text-xs font-black text-[#0A2463] bg-white border-2 border-[#0A2463] rounded-lg px-3 py-2">📘 Revise this topic: {t}</a> : null
          })()}
          {(() => {   // 🤖 ask the AI tutor about this question (SQL section 38 / app/tutor)
            const L = 'ABCDE', opts: string[] = cur.options || []
            const ctx = [`Subject: ${cur.subject}${cur.topic ? ' - ' + cur.topic : ''}`, `Question: ${cur.question}`, ...opts.map((o, k) => `${L[k]}. ${o}`),
              typeof cur.correct === 'number' && cur.correct >= 0 ? `Correct answer: ${L[cur.correct]}` : '', typeof ans[idx] === 'number' ? `I chose: ${L[ans[idx]]}` : 'I did not answer it.',
              cur.explanation ? `App explanation: ${cur.explanation}` : ''].filter(Boolean).join('\n').slice(0, 2800)
            return <a href={`/tutor?ctx=${encodeURIComponent(ctx)}`} className="inline-block mt-3 ml-2 text-xs font-black text-white rounded-lg px-3 py-2" style={{ background: 'linear-gradient(120deg,#4338CA,#7C3AED)' }}>🤖 Ask Erudite AI about this</a>
          })()}
        </div>

        <div className="flex gap-2 mt-4">
          <button onClick={prev} disabled={pos <= 0} className="flex-1 bg-white border-2 border-[#0A2463] text-[#0A2463] font-bold py-3 rounded-xl disabled:opacity-40">← Previous (P)</button>
          <button onClick={next} disabled={pos >= list.length - 1} className="flex-1 bg-[#0A2463] text-white font-bold py-3 rounded-xl disabled:opacity-40">Next (N) →</button>
        </div>
        <div className="hidden md:block bg-[#FFF8DC] border border-[#D4AF37] rounded-lg p-2 text-[11px] text-center font-bold mt-3">⌨️ PC Shortcuts: N / → = Next | P / O / ← = Previous</div>
        <button onClick={back} className="w-full mt-3 text-sm font-bold text-[#0A2463] underline">Back to Exam History</button>
      </div>
    </div>
  )
}

export default function CorrectionsPage() {
  return <Suspense fallback={<div className="min-h-screen bg-[#F5F7FF]" />}><Corrections /></Suspense>
}
