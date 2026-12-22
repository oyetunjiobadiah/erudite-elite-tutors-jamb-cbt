'use client'
// FORMULA BOOK (user, Dec 17): Learning Portal > subject > "🧮 Formula Book" tab.
// Every formula of the subject, grouped by the dashboard topics (app/data/topics.ts), from /public/formulas/<subject>.json:
//   { "subject": "Physics", "sections": [ { "topic": "Motion", "items": [ { "n": "name", "f": "LaTeX", "w": "where ... (may hold $maths$)", "t": "tip" } ] } ] }
// Only subjects with formulas have the tab (FORMULA_SUBJECTS). Free plan: the first 20% of topics; Premium: all.
import { useEffect, useMemo, useState } from 'react'
import MathText from './MathText'
import { usePlayApp } from './playApp'

export const FORMULA_SUBJECTS = ['Mathematics', 'Physics', 'Chemistry', 'Biology', 'Economics', 'Accounting', 'Commerce', 'Geography']
export const hasFormulaBook = (s) => FORMULA_SUBJECTS.includes(s)

export default function FormulaBook({ subject, premium, onOpenTopic, onPremium }) {
  const play = usePlayApp()   // Play Store app: no buy button (Google Play rule)
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState({})
  useEffect(() => {
    setData(null); setErr('')
    fetch(`/formulas/${subject.toLowerCase()}.json`).then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then(setData).catch(() => setErr('The formula book for this subject is not available yet.'))
  }, [subject])

  const sections = data?.sections || []
  const total = sections.reduce((a, s) => a + s.items.length, 0)
  const freeN = Math.max(1, Math.ceil(sections.length * 0.2))
  const needle = q.trim().toLowerCase()
  const shown = useMemo(() => sections.map((s, i) => ({ ...s, i, items: needle ? s.items.filter(it => (s.topic + ' ' + it.n + ' ' + (it.w || '') + ' ' + (it.t || '') + ' ' + it.f).toLowerCase().includes(needle)) : s.items }))
    .filter(s => s.items.length), [sections, needle])

  if (err) return <p className="bg-white rounded-xl p-6 text-center text-sm text-gray-500 mt-3">{err}</p>
  if (!data) return <p className="text-center text-sm text-gray-500 py-10">Opening the {subject} formula book…</p>

  return (
    <div className="mt-3 formula-book">
      <div className="bg-gradient-to-r from-[#0A2463] to-[#6D28D9] text-white rounded-2xl p-5 border-b-4 border-[#D4AF37]">
        <p className="text-[10px] font-black tracking-widest text-[#F5D76E]">FORMULA BOOK</p>
        <h2 className="font-black text-xl">🧮 Every {subject} formula in one place</h2>
        <p className="text-xs text-white/75 mt-1">{total} formulas across {sections.length} topics. Tap a topic to jump to it. Search by name or symbol.</p>
        <div className="flex gap-2 mt-3 print:hidden">
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search e.g. velocity, area, moles…" className="flex-1 min-w-0 rounded-lg px-3 py-2 text-sm text-white placeholder:text-white bg-white/15 border border-white/60 outline-none focus:bg-white/25 focus:border-white" />
          {premium && <button onClick={() => window.print()} className="bg-[#D4AF37] text-[#0A2463] font-black text-xs px-3 rounded-lg">🖨 Print</button>}
        </div>
      </div>
      {!needle && <div className="flex gap-1.5 overflow-x-auto py-3 print:hidden">{sections.map((s, i) => (
        <button key={s.topic} onClick={() => document.getElementById('fb-' + i)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          className={`shrink-0 text-[11px] font-bold px-3 py-1.5 rounded-full border ${!premium && i >= freeN ? 'bg-gray-100 text-gray-400' : 'bg-white text-[#0A2463]'}`}>{!premium && i >= freeN ? '🔒 ' : ''}{s.topic} · {s.items.length}</button>))}</div>}
      {needle && <p className="text-xs text-gray-500 mt-3">{shown.reduce((a, s) => a + s.items.length, 0)} formulas match “{q}”.</p>}
      <div className="space-y-4 mt-1">
        {shown.map(s => {
          const locked = !premium && s.i >= freeN
          const closed = open[s.topic] === false
          return (
            <section key={s.topic} id={'fb-' + s.i} className="bg-white rounded-2xl shadow-sm border scroll-mt-20 break-inside-avoid">
              <div className="flex items-center gap-2 px-4 py-3 border-b">
                <button onClick={() => setOpen(o => ({ ...o, [s.topic]: closed }))} className="flex-1 text-left min-w-0">
                  <p className="text-[10px] font-black text-[#D4AF37]">TOPIC {s.i + 1}</p>
                  <p className="font-black text-[#0A2463] leading-tight">{s.topic} <span className="text-xs text-gray-400 font-bold">({s.items.length})</span></p>
                </button>
                {onOpenTopic && <button onClick={() => onOpenTopic(s.topic)} className="text-[11px] font-bold bg-[#F5F7FF] text-[#0A2463] px-2.5 py-1.5 rounded-lg shrink-0 print:hidden">📘 Lesson</button>}
                <button onClick={() => setOpen(o => ({ ...o, [s.topic]: closed }))} className="text-gray-400 text-sm w-6 print:hidden" aria-label="Show or hide">{closed ? '▸' : '▾'}</button>
              </div>
              {!closed && (locked
                ? <div className="p-5 text-center">
                    <p className="text-3xl">🔒</p>
                    <p className="font-black text-[#0A2463] mt-1">{s.items.length} Premium formulas</p>
                    <p className="text-xs text-gray-500 mt-1">The free plan opens the first {freeN} topic{freeN > 1 ? 's' : ''} of every formula book. Premium opens all of them.</p>
                    {onPremium && !play && <button onClick={onPremium} className="mt-3 bg-[#D4AF37] text-[#0A2463] font-black text-sm px-4 py-2 rounded-xl">⭐ Get Premium</button>}
                  </div>
                : <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3 min-w-0">
                    {s.items.map((it, k) => (
                      <div key={k} className="rounded-xl border border-[#E5E9F5] bg-[#FBFCFF] p-3 break-inside-avoid min-w-0">
                        <p className="text-xs font-black text-[#1E4DB5]">{it.n}</p>
                        <div className={`${(it.f.match(/\\text/g) || []).length > 3 ? 'text-[14px]' : 'text-[17px]'} text-[#0A2463] my-2 overflow-x-auto overflow-y-hidden py-1 max-w-full`}><MathText text={'$\\displaystyle ' + it.f + '$'} /></div>
                        {it.w && <div className="text-[12px] text-gray-600 leading-relaxed"><MathText text={it.w} /></div>}
                        {it.t && <div className="text-[11.5px] text-[#7A5B00] bg-[#FFF8DC] rounded-lg px-2 py-1.5 mt-2 leading-snug"><MathText text={'💡 ' + it.t} /></div>}
                      </div>
                    ))}
                  </div>)}
            </section>
          )
        })}
      </div>
    </div>
  )
}
