'use client'
// Choose the subjects for a quick game (Speed CBT Challenge): any 1 to 4 subjects, starting from the student's combination.
// <SubjectPicker open initial={['English', ...]} title="Speed CBT Challenge" onStart={subjects => ...} onClose={...} />
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { SUBJECTS } from '../data/topics'

/** @param {{ open: boolean, initial?: any[], title?: string, note?: string, max?: number, onStart: (s: string[]) => void, onClose: () => void }} props */
export default function SubjectPicker({ open, initial = [], title = 'Choose your subjects', note = '', max = 4, onStart, onClose }) {
  const [pick, setPick] = useState([])
  useEffect(() => {
    if (!open) return
    let saved = null
    try { saved = JSON.parse(localStorage.getItem('eet_speed_subjects') || 'null') } catch {}
    const start = Array.isArray(saved) && saved.length ? saved : initial
    setPick(start.filter(s => SUBJECTS.some(x => x.name === s)).slice(0, max))
  }, [open])
  if (!open || typeof document === 'undefined') return null
  const toggle = n => setPick(p => p.includes(n) ? p.filter(x => x !== n) : p.length >= max ? p : [...p, n])
  const go = () => { try { localStorage.setItem('eet_speed_subjects', JSON.stringify(pick)) } catch {}; onStart(pick) }
  return createPortal(
    <div className="fixed inset-0 bg-black/60 z-[90] flex items-end sm:items-center justify-center p-3" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="bg-[#0A2463] text-white rounded-t-2xl p-4 flex items-start justify-between">
          <div><p className="font-black text-lg">⚡ {title}</p><p className="text-[11px] text-white/70">{note || `Pick 1 to ${max} subjects. Questions are shared between them.`}</p></div>
          <button onClick={onClose} aria-label="Close" className="text-white/80 font-black text-lg px-2">✕</button>
        </div>
        <div className="p-4">
          <div className="flex flex-wrap gap-2">
            {SUBJECTS.map(s => {
              const on = pick.includes(s.name), full = !on && pick.length >= max
              return <button key={s.name} disabled={full} onClick={() => toggle(s.name)} aria-pressed={on}
                className={`px-3 py-2 rounded-full text-xs font-bold border ${on ? 'bg-[#0A2463] text-white border-[#0A2463]' : full ? 'bg-gray-50 text-gray-300' : 'bg-white text-[#0A2463]'}`}>{s.icon} {s.name}</button>
            })}
          </div>
          <div className="flex gap-2 mt-4">
            <button onClick={() => setPick(initial.slice(0, max))} className="px-3 py-3 border rounded-xl text-xs font-bold">My combination</button>
            <button disabled={!pick.length} onClick={go} className="flex-1 bg-[#D4AF37] text-[#0A2463] font-black py-3 rounded-xl disabled:opacity-40">▶ Start with {pick.length || 0} subject{pick.length === 1 ? '' : 's'}</button>
          </div>
        </div>
      </div>
    </div>, document.body)
}
