'use client'
// QUICK PRACTICE - setup page (opened from the dashboard card "Customize and Start").
// The student picks a subject, the number of questions and the time, then starts mode "quick".
// The exam is opened with router.replace, so this setup page is not left behind in the history:
// leaving the exam always lands on the main dashboard.
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'   // keeps students logged in when offline
import { SUBJECTS } from '../data/topics'

const COUNTS = [10, 20, 40, 60, 80, 100]
const TIMES = [10, 20, 35, 60, 120, 240]
const tLabel = (t: number) => t >= 60 ? `${t / 60} hr${t > 60 ? 's' : ''}` : `${t} mins`

export default function QuickPractice() {
  const router = useRouter()
  const [subject, setSubject] = useState('Mathematics')
  const [count, setCount] = useState(20)
  const [time, setTime] = useState(35)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }: any) => { if (!data.session?.user) router.push('/') })
    try { const p = JSON.parse(localStorage.getItem('eet_quick_pref') || 'null'); if (p) { setSubject(p.subject); setCount(p.count); setTime(p.time) } } catch {}
  }, [router])

  const start = () => {
    try { localStorage.setItem('eet_quick_pref', JSON.stringify({ subject, count, time })) } catch {}
    const c = { subjects: [subject], count, time }
    localStorage.setItem('eet_subjects', JSON.stringify([subject]))
    localStorage.setItem('eet_mode', 'quick')
    localStorage.setItem('eet_custom', JSON.stringify(c))
    const id = String(Date.now())
    localStorage.setItem('eet_pending', id)
    router.replace(`/exam?start=${id}`)
  }

  return (
    <div className="min-h-screen bg-[#F5F7FF] flex flex-col">
      <div className="bg-[#0A2463] text-white px-4 py-3 shadow-lg">
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <button onClick={() => router.push('/dashboard')} className="font-bold text-sm">← Dashboard</button>
          <p className="font-black tracking-wide flex-1 text-center pr-16">⚡ Quick Practice</p>
        </div>
      </div>
      {/* the card is centred on the screen, so nothing needs scrolling */}
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl p-5 w-full max-w-md shadow-xl border-2 border-[#D4AF37]">
          <h1 className="font-black text-[#0A2463] text-lg">Customize Quick Practice</h1>
          <p className="text-xs text-gray-500">You choose everything yourself</p>
          <p className="font-bold text-sm mt-4">1. Subject</p>
          <select value={subject} onChange={e => setSubject(e.target.value)} className="w-full border rounded-lg px-3 py-2.5 mt-1 text-sm font-bold">
            {SUBJECTS.map(s => <option key={s.name}>{s.name}</option>)}
          </select>
          <p className="font-bold text-sm mt-3">2. No. of Questions (up to 100)</p>
          <div className="flex flex-wrap gap-2 mt-1">{COUNTS.map(n => <button key={n} onClick={() => setCount(n)} className={`px-4 py-2 rounded-lg text-sm font-bold border ${count === n ? 'bg-[#0A2463] text-white' : 'bg-white'}`}>{n}</button>)}</div>
          <p className="font-bold text-sm mt-3">3. Time (up to 4 hours)</p>
          <div className="flex flex-wrap gap-2 mt-1">{TIMES.map(t => <button key={t} onClick={() => setTime(t)} className={`px-3 py-2 rounded-lg text-sm font-bold border ${time === t ? 'bg-[#D4AF37] text-[#0A2463]' : 'bg-white'}`}>{tLabel(t)}</button>)}</div>
          <button onClick={start} className="w-full mt-5 bg-[#0A2463] text-white font-bold py-3 rounded-xl">Start {subject} - {count} Qs - {tLabel(time)}</button>
          <button onClick={() => router.push('/dashboard')} className="w-full mt-2 text-xs text-gray-500 py-2">Cancel</button>
        </div>
      </div>
    </div>
  )
}
