'use client'
// Corrections for a finished exam: every question with the option the student picked,
// the correct option, and the explanation. Used on the results screen and in Exam History.
// Usage: <ReviewList qs={questions} ans={{0: 2, 1: 0, ...}} />
import { useState } from 'react'
import MathText from './MathText'
import Diagram from './Diagram'

const L = ['A', 'B', 'C', 'D', 'E']

export default function ReviewList({ qs = /** @type {any[]} */ ([]), ans = {} }) {
  const [filter, setFilter] = useState('all')
  const [subject, setSubject] = useState('All')

  const status = (q, i) => ans[i] === undefined || ans[i] === null ? 'skipped' : ans[i] === q.correct ? 'right' : 'wrong'
  const subjects = ['All', ...Array.from(new Set(qs.map(q => q.subject)))]
  const inSubject = qs.map((q, i) => ({ q, i })).filter(x => subject === 'All' || x.q.subject === subject)
  const count = s => inSubject.filter(x => status(x.q, x.i) === s).length
  const shown = inSubject.filter(x => filter === 'all' || status(x.q, x.i) === filter)

  const tabs = [
    { id: 'all', label: `All (${inSubject.length})`, cls: 'bg-[#0A2463] text-white' },
    { id: 'right', label: `✅ Correct (${count('right')})`, cls: 'bg-green-600 text-white' },
    { id: 'wrong', label: `❌ Wrong (${count('wrong')})`, cls: 'bg-red-600 text-white' },
    { id: 'skipped', label: `⚪ Not answered (${count('skipped')})`, cls: 'bg-gray-600 text-white' },
  ]

  if (!qs.length) return <p className="text-xs text-gray-500 text-center py-6">Corrections were not saved for this exam (it was taken before corrections were added to Exam History).</p>

  return (
    <div className="text-left">
      {subjects.length > 2 && (
        <div className="flex gap-1.5 flex-wrap mb-2">
          {subjects.map(s => <button key={s} onClick={() => setSubject(s)} className={`px-3 py-1 rounded-full text-[11px] font-bold border ${subject === s ? 'bg-[#D4AF37] text-[#0A2463] border-[#D4AF37]' : 'bg-white'}`}>{s}</button>)}
        </div>
      )}
      <div className="flex gap-1.5 flex-wrap mb-3">
        {tabs.map(t => <button key={t.id} onClick={() => setFilter(t.id)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${filter === t.id ? t.cls : 'bg-white text-gray-700'}`}>{t.label}</button>)}
      </div>
      {shown.length === 0 && <p className="text-xs text-gray-500 text-center py-6">No questions in this list.</p>}
      <div className="space-y-3">
        {shown.map(({ q, i }) => {
          const st = status(q, i)
          return (
            <div key={i} className={`border-2 rounded-xl p-3 ${st === 'right' ? 'border-green-200' : st === 'wrong' ? 'border-red-200' : 'border-gray-200'}`}>
              <div className="flex justify-between items-start gap-2">
                <p className="text-[11px] font-bold text-[#D4AF37]">Q{i + 1} • {q.subject}{q.topic ? ` • ${q.topic}` : ''}</p>
                <span className={`text-[10px] font-black px-2 py-0.5 rounded-full whitespace-nowrap ${st === 'right' ? 'bg-green-100 text-green-700' : st === 'wrong' ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'}`}>{st === 'right' ? 'CORRECT' : st === 'wrong' ? 'WRONG' : 'NOT ANSWERED'}</span>
              </div>
              <p className="text-sm font-bold text-[#0A2463] mt-1"><MathText text={q.question} /></p>
              {q.diagram && <Diagram data={q.diagram} />}
              <div className="space-y-1.5 mt-2">
                {(q.options || []).map((o, k) => {
                  const isCorrect = k === q.correct, picked = ans[i] === k
                  const cls = isCorrect ? 'bg-green-50 border-green-500 text-green-800' : picked ? 'bg-red-50 border-red-500 text-red-800' : 'bg-white border-gray-200 text-gray-700'
                  return (
                    <div key={k} className={`border-2 rounded-lg px-3 py-2 text-xs font-bold flex justify-between gap-2 ${cls}`}>
                      <span><span className="mr-1">{L[k]}.</span><MathText text={o} /></span>
                      <span className="whitespace-nowrap text-[10px]">{isCorrect && picked ? '✅ Your answer' : isCorrect ? '✅ Correct answer' : picked ? '❌ Your answer' : ''}</span>
                    </div>
                  )
                })}
              </div>
              {q.explanation && <p className="text-xs text-gray-600 mt-2 bg-[#F5F7FF] rounded-lg p-2 whitespace-pre-line">💡 <MathText text={q.explanation} /></p>}
            </div>
          )
        })}
      </div>
    </div>
  )
}
