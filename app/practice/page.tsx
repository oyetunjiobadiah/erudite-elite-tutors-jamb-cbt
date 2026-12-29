'use client'
// PRACTICE BY TOPIC - setup page. Opened from the dashboard (Practice by Topic) as /practice?subject=...&topic=...
// The student picks the number of questions and the time, then starts mode "topic".
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'   // keeps students logged in when offline
import CountTimePicker, { fmtTime } from '../components/CountTimePicker'
import { SUBJECTS, TOPICS } from '../data/topics'
import { withContent } from '../components/contentStore'
import { setTextGroup, setTextQuestions } from '../components/setTexts'
import { usePresence } from '../components/presence'

export default function Practice() {
  const router = useRouter()
  usePresence('Practising questions')
  const [subject, setSubject] = useState('')
  const [topic, setTopic] = useState('')
  const [count, setCount] = useState(20)
  const [time, setTime] = useState(20)
  const [available, setAvailable] = useState<number | null>(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }: any) => { if (!data.session?.user) router.push('/') })
    const q = new URLSearchParams(window.location.search)
    const s = q.get('subject') || '', t = q.get('topic') || ''
    if (!TOPICS[s]) { router.replace('/dashboard'); return }
    setSubject(s); setTopic(TOPICS[s].includes(t) ? t : TOPICS[s][0])
    try { const p = JSON.parse(localStorage.getItem('eet_practice_pref') || 'null'); if (p) { setCount(p.count); setTime(p.time) } } catch {}
  }, [router])

  // How many questions exist for this topic (so the student knows the maximum)
  useEffect(() => {
    if (!subject || !topic) return
    setAvailable(null)
    const group = setTextGroup(subject, topic)   // Literature set-text topics count the questions of their books too
    fetch(`/questions/${subject.toLowerCase()}.json`).then(r => r.ok ? r.json() : []).then((all: any[]) => withContent(Array.isArray(all) ? all : [], subject)).then(async (all: any[]) => {
      const here = Array.isArray(all) ? all.filter(q => (q.topic || '').toLowerCase().includes(topic.toLowerCase())).length : 0
      setAvailable(here + (group ? (await setTextQuestions(group)).length : 0))
    }).catch(() => setAvailable(0))
  }, [subject, topic])

  const start = () => {
    try { localStorage.setItem('eet_practice_pref', JSON.stringify({ count, time })) } catch {}
    localStorage.setItem('eet_subjects', JSON.stringify([subject]))
    localStorage.setItem('eet_mode', 'topic')
    localStorage.setItem('eet_custom', JSON.stringify({ subjects: [subject], topic, count, time }))
    const id = String(Date.now())
    localStorage.setItem('eet_pending', id)
    router.push(`/exam?start=${id}`)
  }

  const icon = SUBJECTS.find(s => s.name === subject)?.icon || '🎯'
  return (
    <div className="min-h-screen bg-[#F5F7FF] pb-10">
      <div className="bg-[#0A2463] text-white px-4 py-3 sticky top-0 z-20 shadow-lg">
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <button onClick={() => router.back()} className="font-bold text-sm">← Back</button>
          <p className="font-black tracking-wide flex-1 text-center pr-10">🎯 Practice by Topic</p>
        </div>
      </div>
      {subject && (
        <div className="max-w-3xl mx-auto px-4 mt-4">
          <div className="bg-gradient-to-r from-[#0A2463] to-[#1E4DB5] text-white rounded-2xl p-5 border-b-4 border-[#D4AF37]">
            <p className="text-[#D4AF37] text-xs font-bold tracking-widest">{icon} {subject.toUpperCase()}</p>
            <h1 className="text-xl font-black mt-1">{topic}</h1>
            <p className="text-white/70 text-xs mt-1">{available === null ? 'Checking questions...' : `${available} questions available in this topic`}</p>
          </div>
          <div className="bg-white rounded-2xl p-5 mt-4 shadow-sm border">
            <p className="font-bold text-sm">Topic</p>
            <select value={topic} onChange={e => setTopic(e.target.value)} className="w-full border rounded-lg px-3 py-2.5 mt-1 text-sm font-bold">
              {(TOPICS[subject] || []).map(t => <option key={t}>{t}</option>)}
            </select>
            <CountTimePicker count={count} setCount={setCount} time={time} setTime={setTime} />
            {available !== null && available > 0 && count > available && <p className="text-[11px] text-amber-700 font-bold mt-3">Only {available} questions exist for this topic, so you will get all {available}.</p>}
            <button onClick={start} disabled={available === 0} className="w-full mt-5 bg-[#0A2463] text-white font-bold py-3 rounded-xl disabled:opacity-40">{available === 0 ? 'No questions in this topic yet' : `Start ${topic} - ${count} Qs - ${fmtTime(time)}`}</button>
          </div>
        </div>
      )}
    </div>
  )
}
