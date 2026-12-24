'use client'
// TEXT PRACTICE - setup page for a literature text or the Use of English reading text (Wounds to Wings).
// Opened from the Literature Library as /text-practice?text=<title>.
// The student picks the part of the book (all, Plot, Characterisation, ...), the number of questions and the time,
// then the exam page starts mode "novel" with custom { subjects, topic, count, time, part }.
import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'   // keeps students logged in when offline
import { TIME_OPTIONS, fmtTime } from '../components/CountTimePicker'
import { LIT_TEXTS } from '../components/LiteratureLibrary'
import { FONT_CLASSES } from '../components/fonts'

const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
const bankFiles = (title: string) => Array.from(new Set([slug(title.replace(/^\s*the\s+/i, '')), slug(title)]))
const COUNTS = [10, 20, 30, 40, 50, 100]

export default function TextPractice() {
  const router = useRouter()
  const [title, setTitle] = useState('')
  const [bank, setBank] = useState<any[] | null>(null)   // null = loading
  const [part, setPart] = useState('')                   // '' = whole book
  const [count, setCount] = useState(20)
  const [time, setTime] = useState(0)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }: any) => { if (!data.session?.user) router.push('/') })
    const t = new URLSearchParams(window.location.search).get('text') || ''
    if (!t) { router.replace('/literature'); return }
    setTitle(t)
    try { const p = JSON.parse(localStorage.getItem('eet_text_pref') || 'null'); if (p) { setCount(p.count || 20); setTime(typeof p.time === 'number' ? p.time : 0) } } catch {}
    ;(async () => {
      for (const f of bankFiles(t)) {
        try { const r = await fetch(`/questions/${f}.json`); if (r.ok) { const d = await r.json(); if (Array.isArray(d) && d.length) { setBank(d); return } } } catch {}
      }
      setBank([])
    })()
  }, [router])

  const info: any = LIT_TEXTS.find((x: any) => x.title === title) || {}
  const parts = useMemo(() => {
    const m: Record<string, number> = {}
    for (const q of bank || []) { const k = q.topic || 'General'; m[k] = (m[k] || 0) + 1 }
    return Object.entries(m).sort((a, b) => b[1] - a[1])
  }, [bank])
  const available = bank === null ? null : part ? (parts.find(p => p[0] === part)?.[1] || 0) : bank.length
  const n = available ? Math.min(count, available) : count
  const isEnglish = title === 'Wounds to Wings'

  const start = () => {
    try { localStorage.setItem('eet_text_pref', JSON.stringify({ count, time })) } catch {}
    const subjects = [isEnglish ? 'English' : 'Literature']
    localStorage.setItem('eet_subjects', JSON.stringify(subjects))
    localStorage.setItem('eet_mode', 'novel')
    localStorage.setItem('eet_custom', JSON.stringify({ subjects, topic: title, isNovel: true, count: n, time, part: part || undefined }))
    const id = String(Date.now())
    localStorage.setItem('eet_pending', id)
    router.push(`/exam?start=${id}`)
  }

  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF] pb-10`}>
      <div className="bg-[#0A2463] text-white px-4 py-3 sticky top-0 z-20 shadow-lg">
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <button onClick={() => router.back()} className="font-bold text-sm">← Back</button>
          <p className="font-black tracking-wide flex-1 text-center pr-10">📚 Practise this text</p>
        </div>
      </div>
      {title && (
        <div className="max-w-3xl mx-auto px-4 mt-4">
          <div className="bg-gradient-to-r from-[#0A2463] to-[#1E4DB5] text-white rounded-2xl p-5 border-b-4 border-[#D4AF37]">
            <p className="text-[#D4AF37] text-xs font-bold tracking-widest">{isEnglish ? 'USE OF ENGLISH • JAMB READING TEXT' : (info.group || 'LITERATURE').toUpperCase()}</p>
            <h1 className="text-xl font-black mt-1 break-words">{title}</h1>
            {info.author && <p className="text-white/80 text-xs mt-0.5">by {info.author}</p>}
            <p className="text-white/70 text-xs mt-2">{bank === null ? 'Checking questions…' : `${bank.length.toLocaleString()} questions on this text`}</p>
            <button onClick={() => router.push(`/read?text=${encodeURIComponent(title)}`)} className="mt-3 text-[11px] font-bold bg-white/15 hover:bg-white/25 px-3 py-1.5 rounded-lg">📖 Read the text</button>
          </div>

          {bank !== null && bank.length === 0 && (
            <div className="bg-white rounded-2xl p-5 mt-4 shadow-sm border text-sm text-gray-600">Questions on this text are not ready yet. You can still read it from the library.</div>
          )}

          {bank !== null && bank.length > 0 && (
            <div className="bg-white rounded-2xl p-5 mt-4 shadow-sm border">
              <p className="font-bold text-sm">Which part of the book?</p>
              <div className="flex flex-wrap gap-2 mt-2">
                <button onClick={() => setPart('')} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${part === '' ? 'bg-[#0A2463] text-white border-[#0A2463]' : 'bg-white'}`}>Whole book ({bank.length})</button>
                {parts.map(([p, k]) => <button key={p} onClick={() => setPart(p)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${part === p ? 'bg-[#0A2463] text-white border-[#0A2463]' : 'bg-white'}`}>{p} ({k})</button>)}
              </div>

              <p className="font-bold text-sm mt-5">Number of questions</p>
              <div className="flex flex-wrap gap-2 mt-2">
                {COUNTS.filter(c => !available || c < available).map(c => <button key={c} onClick={() => setCount(c)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${count === c ? 'bg-[#0A2463] text-white border-[#0A2463]' : 'bg-white'}`}>{c}</button>)}
                {!!available && <button onClick={() => setCount(available)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${count >= available ? 'bg-[#0A2463] text-white border-[#0A2463]' : 'bg-white'}`}>All {available}</button>}
              </div>
              <label className="flex items-center gap-2 mt-2 text-xs text-gray-600">Or type a number:<input type="number" min={1} max={available || 1000} value={count} onChange={e => setCount(Math.max(1, Math.min(available || 1000, Number(e.target.value) || 1)))} className="w-20 border rounded-lg px-2 py-1 text-sm font-bold" /></label>

              <p className="font-bold text-sm mt-5">Time</p>
              <div className="flex flex-wrap gap-2 mt-2">{TIME_OPTIONS.map((t: number) => <button key={t} onClick={() => setTime(t)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${time === t ? 'bg-[#D4AF37] text-[#0A2463] border-[#D4AF37]' : 'bg-white'}`}>{fmtTime(t)}</button>)}</div>
              <label className="flex items-center gap-2 mt-2 text-xs text-gray-600">Or exact minutes:<input type="number" min={0} max={300} value={time} onChange={e => setTime(Math.max(0, Math.min(300, Number(e.target.value) || 0)))} className="w-20 border rounded-lg px-2 py-1 text-sm font-bold" /><span>(0 = untimed)</span></label>

              <button onClick={start} className="w-full mt-6 bg-[#0A2463] text-white font-bold py-3 rounded-xl break-words">Start • {n} questions • {fmtTime(time)}</button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
