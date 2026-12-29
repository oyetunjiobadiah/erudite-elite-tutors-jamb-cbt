'use client'
// LEARNING PORTAL: Subject -> Topic -> full lesson notes, flashcards and a quick practice.
// Built for teaching on a shared screen (Zoom etc.): Teach Mode = full screen + big text,
// arrow keys move through the lesson one section at a time.
//
// Notes live in /public/notes/{subject}.json (same file names as /public/questions), one entry per topic:
// [{ "topic": "Sets",                         <- must match the topic name in app/data/topics.ts
//    "intro": "One-paragraph overview",
//    "sections": [ { "heading": "...", "text": "paragraph, $maths$ allowed", "points": ["...", "..."],
//                    "example": { "question": "...", "solution": "working" }, "diagram": { "type": "..." } } ],
//    "keyTerms": [ { "term": "...", "meaning": "..." } ],
//    "examTips": [ "..." ] }]
//  EXTENDED (tutorial-pack) fields, all optional, added Dec 2026 to match the Erudite Elite class notes:
//    "coverage": ["syllabus point", ...]                       -> Syllabus Coverage
//    sections[]: "paras": ["p1","p2"], "formula": "..." | ["..."], "table": {headers, rows, caption},
//                "diagrams": [ {type...}, ... ], "examples": [ {question, solution} ], "note": "highlighted key point"
//    "workedExamples": [ {title, question, solution} ]          -> Worked Examples (3 per slide)
//    "practice": [ {question, options[], correct, working} ]    -> JAMB-Style Practice Questions (5 per slide, tap to answer)
//    "videos": [ {topic, search, task} ]                        -> Video References (YouTube search links)
//    "activities": [ {title, steps} ]                           -> Class Activities
//    "assignment": ["..."], "modelAnswers": ["..."]             -> Assignment; Tutor's Marking Guide (tutors only)
// Flashcards are made automatically from the topic's questions in /public/questions/{subject}.json.
import { useEffect, useState, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'   // keeps students logged in when offline
import MathText from '../components/MathText'
import Diagram from '../components/Diagram'
import { SUBJECTS, TOPICS } from '../data/topics'
import DrawBoard from '../components/DrawBoard'
import LiveClassPanel, { LiveBanner, useLiveClasses, isTeacherUser } from '../components/LiveClass'
import { useProfile } from '../components/useProfile'
import { withContent } from '../components/contentStore'
import TopicResources from '../components/TopicResources'
import { PREMIUM_PRICE, naira } from '../components/payments'
import FormulaBook, { hasFormulaBook } from '../components/FormulaBook'
import ClassVideos from '../components/ClassVideos'
import { useNoBuy } from '../components/playApp'
import { usePresence } from '../components/presence'

const file = (subject: string) => subject.toLowerCase()
const getJSON = async (path: string): Promise<any[]> => {
  try { const r = await fetch(path); if (r.ok) { const j = await r.json(); return Array.isArray(j) ? j : [] } } catch {}
  return []
}
const L = ['A', 'B', 'C', 'D', 'E']

export default function Learn() {
  const router = useRouter()
  const play = useNoBuy()   // Play Store app: no buy buttons (Google Play rule); locked items just say they are Premium
  const goPremium = () => { if (play) alert('This is part of Premium. Premium cannot be bought in this app.'); else router.push('/payment') }
  const [subject, setSubject] = useState('')
  const [topic, setTopic] = useState('')
  const [notes, setNotes] = useState<Record<string, any>>({})       // topic -> note (for the chosen subject)
  const [bank, setBank] = useState<any[]>([])                       // question bank of the chosen subject
  const [view, setView] = useState<'notes' | 'cards'>('notes')
  const [step, setStep] = useState(0)                               // section shown in Teach Mode
  const [teach, setTeach] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [cards, setCards] = useState<any[]>([])
  const [ci, setCi] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [user, setUser] = useState<any>(null)
  const [showLive, setShowLive] = useState(false)
  // subject page tabs (user, Dec 17): topics | formula book | recorded classes; allVideos = recordings of every subject
  const [subTab, setSubTab] = useState<'topics' | 'formulas' | 'videos'>('topics')
  usePresence(topic ? `Studying ${subject}: ${topic}`.slice(0, 60) : subject ? `Studying ${subject} 📘` : 'In the Learning Portal')
  const [allVideos, setAllVideos] = useState(false)
  const { classes, live, reload } = useLiveClasses()
  // Roles + Premium come from the profiles table (managed at /admin); the old app_metadata / email checks still work.
  const prof = useProfile(user)
  const teacher = isTeacherUser(user) || prof.staff
  // FLASHCARDS: the first 20% of each topic's cards are free for every student; the rest are Premium.
  // Premium = tutors, app_metadata.premium = true, or profiles.premium_until still in the future (yearly plan).
  const premium = teacher || user?.app_metadata?.premium === true || prof.premium
  const freeCards = Math.max(1, Math.ceil(cards.length * 0.2))
  // who may add class recordings for everyone (global tutors/staff); centre staff add for their own centre
  const teacherAll = isTeacherUser(user) || prof.globalStaff
  const centreNames: Record<string, string> = Object.fromEntries((prof.centres || []).map((c: any) => [c.centre_id, c.name]))
  const lockedCard = !premium && ci >= freeCards

  const wantTopic = useRef('')   // ?topic= from the corrections page
  useEffect(() => {
    supabase.auth.getSession().then(({ data }: any) => { if (!data.session?.user) router.push('/'); else setUser(data.session.user) })
    const q = new URLSearchParams(window.location.search)
    const s = q.get('subject'); if (s && TOPICS[s]) setSubject(s)
    const tp = q.get('topic'); if (s && tp && TOPICS[s]?.includes(tp)) wantTopic.current = tp   // corrections: 'Revise this topic'
    const tb = q.get('tab'); if (tb === 'formulas' || tb === 'videos') { setSubTab(tb); if (!s && tb === 'videos') setAllVideos(true) }
    try { const z = Number(localStorage.getItem('eet_learn_zoom')); if (z) setZoom(z) } catch {}
  }, [router])

  // Load notes + question bank when the subject changes
  useEffect(() => {
    if (!subject) return
    setSubTab(t => (t === 'formulas' && !hasFormulaBook(subject) ? 'topics' : t))
    setLoading(true); setTopic(''); setNotes({}); setBank([])
    // English also gets the Use of English text's own bank (wounds-to-wings.json), tagged with its topic name, for flashcards
    const textBank = subject === 'English'
      ? getJSON('/questions/wounds-to-wings.json').then(t => t.map((q: any) => ({ ...q, topic: q.topic ? `Wounds to Wings - ${q.topic}` : 'Wounds to Wings' })))
      : Promise.resolve([] as any[])
    Promise.all([getJSON(`/notes/${file(subject)}.json`), getJSON(`/questions/${file(subject)}.json`).then(async q => [...(Array.isArray(q) ? q : []), ...(await textBank)])]).then(([n, b]) => {
      const map: Record<string, any> = {}
      n.forEach((x: any) => { if (x?.topic) map[x.topic] = x })
      setNotes(map); setBank(b); setLoading(false)
      // add staff changes (hidden / edited / extra questions) to the flashcards when online
      withContent(Array.isArray(b) ? b : [], subject).then((x: any[]) => setBank(cur => cur === b ? x : cur))
    })
  }, [subject])

  const note = topic ? notes[topic] : null
  const chunk = (a: any[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))
  const we: any[] = note?.workedExamples || []
  const pq: any[] = note?.practice || []
  const allSections: any[] = note ? [
    ...(note.coverage?.length ? [{ heading: 'Syllabus Coverage', points: note.coverage, coverage: true }] : []),
    { heading: 'Introduction', text: note.intro, intro: true },
    ...(note.sections || []),
    ...chunk(we, 3).map((g, i, all) => ({ heading: all.length > 1 ? (g.length > 1 ? `Worked Examples (${i * 3 + 1}-${i * 3 + g.length})` : `Worked Example ${i * 3 + 1}`) : 'Worked Examples', worked: g, start: i * 3 })),
    ...(note.keyTerms?.length ? [{ heading: 'Key Terms', terms: note.keyTerms }] : []),
    ...(note.examTips?.length ? [{ heading: 'JAMB Exam Tips', points: note.examTips, tips: true }] : []),
    ...chunk(pq, 5).map((g, i, all) => ({ heading: all.length > 1 ? (g.length > 1 ? `Practice Questions (${i * 5 + 1}-${i * 5 + g.length})` : `Practice Question ${i * 5 + 1}`) : 'Practice Questions', practice: g, start: i * 5 })),
    ...(note.videos?.length ? [{ heading: 'Video References', videos: note.videos }] : []),
    ...(note.activities?.length ? [{ heading: 'Class Activities', activities: note.activities }] : []),
    ...(note.assignment?.length ? [{ heading: 'Assignment', assignment: note.assignment }] : []),
    ...(teacher && (pq.length || note.modelAnswers?.length) ? [{ heading: "Tutor's Marking Guide", guide: true }] : []),
  ] : []
  // LECTURE NOTES: like the flashcards, the first 20% of each topic's lesson (sections, in order) is free;
  // the rest is Premium (tutors or app_metadata.premium = true). Teach Mode and the full notes view use the same list.
  const freeSecs = Math.max(1, Math.ceil(allSections.length * 0.2))
  const sections: any[] = premium || allSections.length <= freeSecs ? allSections
    : [...allSections.slice(0, freeSecs), { heading: 'Premium lesson', locked: true, free: freeSecs, total: allSections.length }]

  // opened with ?topic= (from corrections): open that topic once its notes and questions have loaded
  useEffect(() => { if (!loading && wantTopic.current && notes[wantTopic.current]) { const t = wantTopic.current; wantTopic.current = ''; openTopic(t) } }, [loading, notes, bank]) // eslint-disable-line
  const openTopic = (t: string) => {
    setTopic(t); setStep(0); setCi(0); setFlipped(false)
    const pool = bank.filter((q: any) => (q.topic || '').toLowerCase().includes(t.toLowerCase()))
    setCards([...pool].sort(() => Math.random() - 0.5).slice(0, 40))
    setView(notes[t] ? 'notes' : 'cards')
    window.scrollTo({ top: 0 })
  }

  const setZ = (z: number) => { const v = Math.max(0.8, Math.min(1.8, Math.round(z * 10) / 10)); setZoom(v); try { localStorage.setItem('eet_learn_zoom', String(v)) } catch {} }
  const toggleTeach = async () => {
    const on = !teach; setTeach(on); setStep(0)
    try { if (on && !document.fullscreenElement) await document.documentElement.requestFullscreen(); if (!on && document.fullscreenElement) await document.exitFullscreen() } catch {}
  }
  useEffect(() => { const h = () => { if (!document.fullscreenElement) setTeach(false) }; document.addEventListener('fullscreenchange', h); return () => document.removeEventListener('fullscreenchange', h) }, [])

  // PHONE BACK BUTTON (Dec 29): every step (subject -> topic) is a page in the phone's history, so the phone's own
  // Back / swipe-back goes topic -> topics list -> all subjects -> dashboard, the same as the buttons in the app.
  const depth = topic ? 2 : (subject || allVideos) ? 1 : 0
  useEffect(() => {
    const cur = Number(window.history.state?.learn || 0)
    for (let d = cur + 1; d <= depth; d++) window.history.pushState({ ...(window.history.state || {}), learn: d }, '')
  }, [depth])
  useEffect(() => {
    const pop = (e: PopStateEvent) => {
      const d = Number(e.state?.learn || 0)
      if (d < 2) { setTopic(''); setTeach(false); try { if (document.fullscreenElement) document.exitFullscreen() } catch {} }
      if (d < 1) { setSubject(''); setAllVideos(false) }
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [])
  // the in-app back buttons go through the history too, so both kinds of Back stay in step
  const backTo = (d: number) => {
    const cur = Number(window.history.state?.learn || 0)
    if (cur > d) window.history.go(d - cur)
    else { if (d < 2) setTopic(''); if (d < 1) { setSubject(''); setAllVideos(false) } }
  }

  // Keyboard: ← → move through sections (Teach Mode) or flashcards; Space / F flips a card; Esc leaves Teach Mode
  const key = useCallback((e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return
    if (view === 'cards' && cards.length) {
      if (e.key === 'ArrowRight') { setCi(i => Math.min(i + 1, cards.length - 1)); setFlipped(false) }
      else if (e.key === 'ArrowLeft') { setCi(i => Math.max(i - 1, 0)); setFlipped(false) }
      else if (e.key === ' ' || e.key.toLowerCase() === 'f') { e.preventDefault(); setFlipped(f => !f) }
    } else if (teach && sections.length) {
      if (e.key === 'ArrowRight' || e.key === 'PageDown') setStep(s => Math.min(s + 1, sections.length - 1))
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') setStep(s => Math.max(s - 1, 0))
    }
  }, [view, cards.length, teach, sections.length])
  useEffect(() => { window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key) }, [key])

  const practise = () => {
    localStorage.setItem('eet_subjects', JSON.stringify([subject])); localStorage.setItem('eet_mode', 'study')
    localStorage.setItem('eet_custom', JSON.stringify({ subjects: [subject], topic, count: 20, time: 0 }))
    const id = String(Date.now())
    localStorage.setItem('eet_pending', id)
    router.push(`/exam?start=${id}`)
  }

  const Section = ({ s }: { s: any }) => s.locked ? (
    <div className="rounded-2xl p-6 text-center shadow-lg border-4 border-[#D4AF37] text-white" style={{ background: 'linear-gradient(135deg,#0A2463,#6D28D9)' }}>
      <p className="text-4xl">🔒</p>
      <p className="font-black text-lg mt-2">Premium lesson</p>
      <p className="text-xs text-white/80 mt-1 max-w-md mx-auto">The first {s.free} of the {s.total} parts of this lesson are free. Upgrade to Premium to unlock the full notes, worked examples, key terms, exam tips and activities for every topic.</p>
      {!play && <button onClick={() => router.push('/payment')} className="mt-4 bg-[#D4AF37] text-[#0A2463] font-black px-5 py-2.5 rounded-xl text-sm">⭐ Get Premium • {naira(PREMIUM_PRICE)} a year</button>}
    </div>
  ) : (
    <div className={`rounded-2xl p-5 border ${s.tips ? 'bg-[#FFF8DC] border-[#D4AF37]' : 'bg-white'}`}>
      <h3 className="font-black text-[#0A2463]" style={{ fontSize: `${1.15 * zoom}rem` }}>{s.heading}</h3>
      {s.text && <p className="mt-2 text-gray-800 leading-relaxed whitespace-pre-line"><MathText text={s.text} /></p>}
      {s.paras?.map((t: string, i: number) => <p key={'p' + i} className="mt-2 text-gray-800 leading-relaxed whitespace-pre-line"><MathText text={t} /></p>)}
      {s.formula && <div className="mt-3 bg-[#EEF2FF] border border-[#0A2463]/20 rounded-lg p-3 space-y-1">{(Array.isArray(s.formula) ? s.formula : [s.formula]).map((f: string, i: number) => <p key={i} className="font-semibold text-[#0A2463] text-center"><MathText text={f} /></p>)}</div>}
      {s.points?.length > 0 && <ul className="mt-2 space-y-1.5 list-disc pl-5 text-gray-800">{s.points.map((p: string, i: number) => <li key={i} className="leading-relaxed"><MathText text={p} /></li>)}</ul>}
      {s.table && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-[0.9em] border-collapse">
            {s.table.headers && <thead><tr>{s.table.headers.map((h: string, i: number) => <th key={i} className="bg-[#0A2463] text-white text-left p-2 border border-[#0A2463]"><MathText text={h} /></th>)}</tr></thead>}
            <tbody>{(s.table.rows || []).map((r: string[], i: number) => <tr key={i} className={i % 2 ? 'bg-[#F5F7FF]' : 'bg-white'}>{r.map((c, j) => <td key={j} className="p-2 border border-gray-200 align-top"><MathText text={String(c)} /></td>)}</tr>)}</tbody>
          </table>
          {s.table.caption && <p className="text-[0.8em] text-gray-500 mt-1">{s.table.caption}</p>}
        </div>
      )}
      {s.note && <div className="mt-3 bg-[#FFF8DC] border-l-4 border-[#D4AF37] rounded-lg p-3 text-gray-800"><b>Key point: </b><MathText text={s.note} /></div>}
      {s.diagram && <div className="mt-3"><Diagram data={s.diagram} /></div>}
      {s.diagrams?.length > 0 && <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">{s.diagrams.map((d: any, i: number) => <div key={i} className="bg-[#F5F7FF] rounded-xl p-2"><Diagram data={d} />{d.caption && <p className="text-[0.8em] text-gray-600 text-center mt-1">{d.caption}</p>}</div>)}</div>}
      {s.example && (
        <div className="mt-3 bg-[#F5F7FF] border-l-4 border-[#0A2463] rounded-lg p-3">
          <p className="font-bold text-[#0A2463] text-[0.9em]">Worked example</p>
          <p className="mt-1"><MathText text={s.example.question} /></p>
          <p className="mt-2 text-gray-700 whitespace-pre-line"><b>Solution: </b><MathText text={s.example.solution} /></p>
        </div>
      )}
      {s.examples?.map((ex: any, i: number) => (
        <div key={'e' + i} className="mt-3 bg-[#F5F7FF] border-l-4 border-[#0A2463] rounded-lg p-3">
          <p className="font-bold text-[#0A2463] text-[0.9em]">Worked example</p>
          <p className="mt-1"><MathText text={ex.question} /></p>
          <p className="mt-2 text-gray-700 whitespace-pre-line"><b>Solution: </b><MathText text={ex.solution} /></p>
        </div>
      ))}
      {s.worked?.map((ex: any, i: number) => (
        <div key={'w' + i} className="mt-3 bg-[#F5F7FF] border-l-4 border-[#0A2463] rounded-lg p-3">
          <p className="font-bold text-[#0A2463] text-[0.95em]">Example {s.start + i + 1}{ex.title ? `: ${ex.title}` : ''}</p>
          <p className="mt-1"><b>Question: </b><MathText text={ex.question} /></p>
          {ex.diagram && <div className="mt-2"><Diagram data={ex.diagram} /></div>}
          <p className="mt-2 text-gray-700 whitespace-pre-line"><b>Solution: </b><MathText text={ex.solution} /></p>
        </div>
      ))}
      {s.practice?.map((q: any, i: number) => <PracticeQ key={'q' + (s.start + i)} n={s.start + i + 1} q={q} />)}
      {s.videos?.length > 0 && (
        <div className="mt-3 space-y-2">
          <p className="text-[0.85em] text-gray-600">Tap a search phrase to open YouTube, then preview the first results before using them in class.</p>
          {s.videos.map((v: any, i: number) => (
            <div key={i} className="bg-[#F5F7FF] rounded-lg p-3">
              <p className="font-bold text-[#0A2463]">{v.topic}</p>
              <a href={`https://www.youtube.com/results?search_query=${encodeURIComponent(v.search)}`} target="_blank" rel="noreferrer" className="text-red-600 font-semibold underline">▶ {v.search}</a>
              {v.task && <p className="text-gray-700 text-[0.9em] mt-1">Task: {v.task}</p>}
            </div>
          ))}
        </div>
      )}
      {s.activities?.map((a: any, i: number) => <div key={'a' + i} className="mt-3 bg-[#F0FDF4] border-l-4 border-green-600 rounded-lg p-3"><p className="font-bold text-green-800">{a.title}</p><p className="text-gray-800 mt-1 whitespace-pre-line"><MathText text={a.steps} /></p></div>)}
      {s.assignment?.length > 0 && <ol className="mt-2 space-y-2 list-decimal pl-5 text-gray-800">{s.assignment.map((t: string, i: number) => <li key={i} className="leading-relaxed"><MathText text={t} /></li>)}</ol>}
      {s.guide && (
        <div className="mt-2 space-y-3">
          {pq.length > 0 && <div><p className="font-bold text-[#0A2463]">Practice questions: answers and working</p>
            <ol className="mt-1 space-y-1 list-decimal pl-5 text-gray-800">{pq.map((q: any, i: number) => <li key={i}><b>{L[q.correct]}.</b> <MathText text={q.working || ''} /></li>)}</ol></div>}
          {note?.modelAnswers?.length > 0 && <div><p className="font-bold text-[#0A2463]">Assignment: model answers</p>
            <ol className="mt-1 space-y-2 list-decimal pl-5 text-gray-800">{note.modelAnswers.map((t: string, i: number) => <li key={i} className="whitespace-pre-line"><MathText text={t} /></li>)}</ol></div>}
        </div>
      )}
      {s.terms?.length > 0 && <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-2">{s.terms.map((t: any, i: number) => <div key={i} className="bg-[#F5F7FF] rounded-lg p-3"><p className="font-bold text-[#0A2463]"><MathText text={t.term} /></p><p className="text-gray-700 text-[0.92em] mt-0.5"><MathText text={t.meaning} /></p></div>)}</div>}
    </div>
  )

  const topics = subject ? (TOPICS[subject] || []).filter(t => t.toLowerCase().includes(search.toLowerCase())) : []
  const countFor = (t: string) => bank.filter((q: any) => (q.topic || '').toLowerCase().includes(t.toLowerCase())).length

  return (
    <div className="min-h-screen bg-[#F5F7FF] pb-10" style={{ fontSize: `${zoom}rem` }}>
      {/* Header (hidden in Teach Mode to give the lesson the whole screen) */}
      {!teach && (
        <div className="bg-[#0A2463] text-white px-4 py-3 sticky top-0 z-20 shadow-lg">
          <div className="max-w-6xl mx-auto flex justify-between items-center gap-2">
            <button onClick={() => router.push('/dashboard')} className="font-bold text-sm">← Dashboard</button>
            <div className="text-center"><p className="font-black tracking-wide">🎓 Learning Portal</p><p className="text-[11px] text-[#D4AF37]">Erudite Elite Tutors</p></div>
            <div className="flex gap-1 items-center">
              <button onClick={() => setShowLive(true)} className={`mr-1 px-3 h-8 rounded-lg text-xs font-black flex items-center gap-1.5 ${live.length ? 'bg-red-600 animate-pulse' : 'bg-white/15'}`}>{live.length ? '● LIVE' : '🎥'} <span className="hidden md:inline">Live Classes</span></button>
              <button onClick={() => setZ(zoom - 0.1)} className="bg-white/15 w-8 h-8 rounded-lg font-black text-sm" title="Smaller text">A-</button>
              <button onClick={() => setZ(zoom + 0.1)} className="bg-white/15 w-8 h-8 rounded-lg font-black" title="Bigger text">A+</button>
            </div>
          </div>
        </div>
      )}

      <div className={`${teach ? 'max-w-5xl' : 'max-w-6xl'} mx-auto px-4`}>
        {!teach && <LiveBanner live={live} onOpen={() => setShowLive(true)} />}
        {/* 1. SUBJECTS */}
        {!subject && (
          <div className="mt-4">
            <div className="bg-gradient-to-r from-[#0A2463] to-[#1E4DB5] text-white rounded-2xl p-5 border-b-4 border-[#D4AF37]">
              <h1 className="font-black text-xl">Choose a Subject</h1>
              <p className="text-white/70 text-xs mt-1">Every JAMB topic has its own lesson: notes, worked examples, key terms, exam tips and flashcards. Use Teach Mode when sharing your screen in a class.</p>
              <div className="flex gap-2 flex-wrap mt-3">
                <button onClick={() => router.push('/challenge')} className="bg-[#D4AF37] text-[#0A2463] font-black text-xs px-3 py-2 rounded-lg">⚔️ Challenge a friend: live academic race</button>
                <button onClick={() => allVideos ? backTo(0) : setAllVideos(true)} className={`font-black text-xs px-3 py-2 rounded-lg ${allVideos ? 'bg-white text-[#0A2463]' : 'bg-white/15 text-white border border-white/40'}`}>{allVideos ? '← Back to subjects' : '🎬 All class recordings'}</button>
              </div>
            </div>
            {allVideos && <ClassVideos premium={premium} canAll={teacherAll} centres={prof.centreStaff} centreNames={centreNames} onPremium={goPremium} />}
            {!allVideos && <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-4">
              {SUBJECTS.map(s => (
                <button key={s.name} onClick={() => setSubject(s.name)} className="bg-white rounded-xl p-4 text-left shadow-sm border-2 border-transparent hover:border-[#D4AF37]">
                  <p className={`text-2xl w-10 h-10 rounded-lg flex items-center justify-center ${s.color}`}>{s.icon}</p>
                  <p className="font-bold text-sm mt-2">{s.name}</p>
                  <p className="text-[11px] text-gray-500">{(TOPICS[s.name] || []).length} topics{hasFormulaBook(s.name) ? ' · 🧮 formulas' : ''}</p>
                </button>
              ))}
            </div>}
          </div>
        )}

        {/* 2. TOPICS of the subject */}
        {subject && !topic && (
          <div className="mt-4">
            <div className="flex items-center gap-2 flex-wrap">
              <button onClick={() => backTo(0)} className="bg-white border px-3 py-1.5 rounded-lg text-xs font-bold">← All subjects</button>
              <button onClick={() => router.push(`/challenge?new=academic&subject=${encodeURIComponent(subject)}`)} className="bg-[#7C3AED] text-white px-3 py-1.5 rounded-lg text-xs font-bold">⚔️ Challenge a friend</button>
              <h1 className="font-black text-[#0A2463] text-lg">{SUBJECTS.find(s => s.name === subject)?.icon} {subject}</h1>
              {subTab === 'topics' && <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search topics..." className="ml-auto border rounded-lg px-3 py-1.5 text-sm w-full md:w-60" />}
            </div>
            <div className="flex gap-1 mt-3 bg-white rounded-xl p-1 shadow-sm overflow-x-auto">
              {([['topics', '📘 Topics & Lessons'], ...(hasFormulaBook(subject) ? [['formulas', '🧮 Formula Book']] : []), ['videos', '🎬 Class Videos']] as [string, string][]).map(([k, label]) => (
                <button key={k} onClick={() => setSubTab(k as any)} className={`flex-1 shrink-0 whitespace-nowrap text-xs font-black px-3 py-2 rounded-lg ${subTab === k ? 'bg-[#0A2463] text-white' : 'text-[#0A2463]'}`}>{label}</button>))}
            </div>
            {subTab === 'formulas' && <FormulaBook subject={subject} premium={premium} onOpenTopic={(t: string) => openTopic(t)} onPremium={play ? undefined : goPremium} />}
            {subTab === 'videos' && <ClassVideos subject={subject} premium={premium} canAll={teacherAll} centres={prof.centreStaff} centreNames={centreNames} onPremium={goPremium} />}
            {subTab !== 'topics' ? null : loading ? <p className="text-center text-sm text-gray-500 py-10">Loading {subject}...</p> : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mt-3">
                {topics.map((t, i) => {
                  const has = !!notes[t], n = countFor(t)
                  return (
                    <button key={t} onClick={() => openTopic(t)} className="bg-white rounded-xl p-4 text-left shadow-sm border-2 border-transparent hover:border-[#D4AF37]">
                      <p className="text-[11px] font-bold text-[#D4AF37]">TOPIC {(TOPICS[subject] || []).indexOf(t) + 1}</p>
                      <p className="font-bold text-sm text-[#0A2463] mt-0.5">{t}</p>
                      <div className="flex gap-1.5 mt-2 flex-wrap">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${has ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>{has ? '📘 Notes ready' : '📘 Notes coming soon'}</span>
                        {n > 0 && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FFF8DC] text-[#0A2463]">🃏 {Math.min(n, 40)} flashcards</span>}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* 3. THE LESSON */}
        {subject && topic && (
          <div className="mt-4">
            <div className={`flex items-center gap-2 flex-wrap ${teach ? 'pt-2' : ''}`}>
              {!teach && <button onClick={() => backTo(1)} className="bg-white border px-3 py-1.5 rounded-lg text-xs font-bold">← {subject} topics</button>}
              <div className="flex-1 min-w-[200px]">
                <p className="text-[11px] font-bold text-[#D4AF37]">{subject.toUpperCase()}</p>
                <h1 className="font-black text-[#0A2463]" style={{ fontSize: `${1.4 * zoom}rem` }}>{topic}</h1>
              </div>
              <div className="flex gap-1.5 flex-wrap">
                <button onClick={() => setView('notes')} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${view === 'notes' ? 'bg-[#0A2463] text-white' : 'bg-white'}`}>📘 Notes</button>
                <button onClick={() => { setView('cards'); setFlipped(false) }} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${view === 'cards' ? 'bg-[#0A2463] text-white' : 'bg-white'}`}>🃏 Flashcards</button>
                <button onClick={toggleTeach} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${teach ? 'bg-red-600 text-white' : 'bg-[#D4AF37] text-[#0A2463] border-[#D4AF37]'}`}>{teach ? '✕ Exit Teach Mode' : '🖥 Teach Mode'}</button>
                {teach && <><button onClick={() => setZ(zoom - 0.1)} className="bg-white border w-8 rounded-lg font-black text-xs">A-</button><button onClick={() => setZ(zoom + 0.1)} className="bg-white border w-8 rounded-lg font-black">A+</button></>}
                {!teach && <button onClick={practise} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-green-600 text-white">✍ Practise this topic</button>}
                {!teach && <button onClick={() => router.push(`/challenge?new=academic&subject=${encodeURIComponent(subject)}&topic=${encodeURIComponent(topic)}`)} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#7C3AED] text-white">⚔️ Challenge a friend</button>}
                {teacher && <button onClick={() => setShowLive(true)} className="px-3 py-1.5 rounded-lg text-xs font-black text-white shadow-md" style={{ background: 'linear-gradient(120deg,#DC2626,#9333EA)' }}>🔴 Start Live Class</button>}
              </div>
            </div>

            {view === 'notes' && !teach && <TopicResources subject={subject} topic={topic} />}
            {view === 'notes' && (!note ? (
              <div className="bg-white rounded-2xl p-6 mt-4 text-center border">
                <p className="text-4xl">📘</p>
                <p className="font-bold mt-2">Lesson notes for {topic} are coming soon.</p>
                <p className="text-xs text-gray-500 mt-1">Meanwhile, use the Flashcards and Practise buttons above.</p>
              </div>
            ) : teach ? (
              // Teach Mode: one section at a time, big and clean for screen sharing
              <div className="mt-4">
                <DrawBoard pageKey={`${subject}|${topic}|${step}`} />
                <div className="flex gap-1 mb-3">{sections.map((_, i) => <button key={i} onClick={() => setStep(i)} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-[#D4AF37]' : 'bg-gray-300'}`} />)}</div>
                <Section s={sections[step]} />
                <div className="flex gap-2 mt-4">
                  <button disabled={step === 0} onClick={() => setStep(step - 1)} className="flex-1 bg-white border py-3 rounded-xl font-bold disabled:opacity-40">← Previous</button>
                  <span className="self-center text-xs font-bold text-gray-500 px-2">{step + 1} / {sections.length}</span>
                  <button disabled={step === sections.length - 1} onClick={() => setStep(step + 1)} className="flex-1 bg-[#0A2463] text-white py-3 rounded-xl font-bold disabled:opacity-40">Next →</button>
                </div>
                <p className="text-center text-[11px] text-gray-400 mt-2 mb-24">Keyboard: ← → to move between sections, Esc to leave full screen. Use the ✏️ Marker below to write on the screen.</p>
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-1 lg:grid-cols-[220px_1fr] gap-4">
                <div className="hidden lg:block">
                  <div className="bg-white rounded-xl border p-3 sticky top-20">
                    <p className="text-[11px] font-bold text-gray-500 mb-1">IN THIS LESSON</p>
                    {sections.map((s, i) => <a key={i} href={`#sec-${i}`} className="block text-xs font-bold text-[#0A2463] py-1 hover:underline">{s.heading}</a>)}
                  </div>
                </div>
                <div className="space-y-3">{sections.map((s, i) => <div key={i} id={`sec-${i}`} className="scroll-mt-20"><Section s={s} /></div>)}</div>
              </div>
            ))}

            {view === 'cards' && (cards.length === 0 ? (
              <div className="bg-white rounded-2xl p-6 mt-4 text-center border"><p className="text-4xl">🃏</p><p className="font-bold mt-2">No flashcards for this topic yet.</p></div>
            ) : (
              <div className="mt-4 max-w-3xl mx-auto">
                {/* marker on flashcards: show the working on a card; each card side keeps its own drawing */}
                <DrawBoard key={`cards|${subject}|${topic}`} pageKey={`cards|${subject}|${topic}|${ci}|${flipped ? 'a' : 'q'}`} startOpen={teach} />
                {lockedCard ? (
                  <div className="w-full min-h-[260px] rounded-2xl p-6 text-center shadow-lg border-4 border-[#D4AF37] text-white flex flex-col items-center justify-center" style={{ background: 'linear-gradient(135deg,#0A2463,#6D28D9)' }}>
                    <p className="text-[11px] font-bold text-[#D4AF37]">CARD {ci + 1} OF {cards.length}</p>
                    <p className="text-4xl mt-2">🔒</p>
                    <p className="font-black text-lg mt-2">Premium flashcard</p>
                    <p className="text-xs text-white/80 mt-1 max-w-sm">Cards 1–{freeCards} of this topic are free. Upgrade to Premium to unlock all {cards.length} flashcards in every topic.</p>
                    <div className="mt-4 flex flex-wrap gap-2 justify-center">{!play && <button onClick={() => router.push('/payment')} className="bg-[#D4AF37] text-[#0A2463] font-black px-4 py-2 rounded-xl text-sm">⭐ Get Premium • {naira(PREMIUM_PRICE)} a year</button>}<button onClick={() => { setCi(0); setFlipped(false) }} className="border border-white/60 text-white font-bold px-4 py-2 rounded-xl text-sm">Back to the free cards</button></div>
                  </div>
                ) : (
                <button onClick={() => setFlipped(!flipped)} className={`w-full min-h-[260px] rounded-2xl p-6 text-left shadow-lg border-4 transition-colors ${flipped ? 'bg-[#0A2463] text-white border-[#D4AF37]' : 'bg-white border-[#0A2463]'}`}>
                  <p className={`text-[11px] font-bold ${flipped ? 'text-[#D4AF37]' : 'text-[#D4AF37]'}`}>CARD {ci + 1} OF {cards.length} • {flipped ? 'ANSWER' : 'QUESTION - tap to flip'}</p>
                  {!flipped ? (
                    <div className="mt-3">
                      <p className="font-bold text-[#0A2463] leading-relaxed" style={{ fontSize: `${1.1 * zoom}rem` }}><MathText text={cards[ci].question} /></p>
                      {cards[ci].diagram && <Diagram data={cards[ci].diagram} />}
                      <div className="mt-3 space-y-1">{(cards[ci].options || []).map((o: string, k: number) => <p key={k} className="text-gray-700"><b>{L[k]}.</b> <MathText text={o} /></p>)}</div>
                    </div>
                  ) : (
                    <div className="mt-3">
                      <p className="font-black" style={{ fontSize: `${1.2 * zoom}rem` }}>{L[cards[ci].correct]}. <MathText text={cards[ci].options?.[cards[ci].correct] || ''} /></p>
                      {cards[ci].explanation && <p className="mt-3 text-white/90 leading-relaxed whitespace-pre-line">💡 <MathText text={cards[ci].explanation} /></p>}
                    </div>
                  )}
                </button>
                )}
                {!premium && <p className="text-center text-[11px] font-bold text-[#0A2463] mt-2">🆓 {freeCards} free of {cards.length} cards • 🔒 {cards.length - freeCards} Premium</p>}
                <div className="flex gap-2 mt-3">
                  <button disabled={ci === 0} onClick={() => { setCi(ci - 1); setFlipped(false) }} className="flex-1 bg-white border py-3 rounded-xl font-bold disabled:opacity-40">← Previous</button>
                  <button disabled={lockedCard} onClick={() => setFlipped(!flipped)} className="flex-1 bg-[#D4AF37] text-[#0A2463] py-3 rounded-xl font-bold disabled:opacity-40">{flipped ? 'Show question' : 'Flip card'}</button>
                  <button disabled={ci === cards.length - 1} onClick={() => { setCi(ci + 1); setFlipped(false) }} className="flex-1 bg-[#0A2463] text-white py-3 rounded-xl font-bold disabled:opacity-40">Next →</button>
                </div>
                <p className="text-center text-[11px] text-gray-400 mt-2">Keyboard: ← → to move, Space to flip</p>
                <div className="h-28" aria-hidden="true" />{/* room to scroll the buttons above the marker toolbar */}
              </div>
            ))}
          </div>
        )}
      </div>
      <LiveClassPanel open={showLive} onClose={() => setShowLive(false)} user={user} classes={classes} reload={reload} isTutor={teacher}
        defaultSubject={subject} defaultTopic={topic}
        onStarted={() => { setShowLive(false); if (topic && notes[topic]) { setView('notes'); if (!teach) toggleTeach() } }} />
    </div>
  )
}

// One JAMB-style practice question: tap an option to see if it is right, with the working.
function PracticeQ({ n, q }: { n: number; q: any }) {
  const [pick, setPick] = useState<number | null>(null)
  return (
    <div className="mt-3 bg-white border rounded-xl p-3">
      <p className="font-semibold text-gray-900"><b>{n}.</b> <MathText text={q.question} /></p>
      {q.diagram && <div className="mt-2"><Diagram data={q.diagram} /></div>}
      <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-1.5">
        {(q.options || []).map((o: string, i: number) => {
          const shown = pick !== null
          const cls = !shown ? 'bg-[#F5F7FF] hover:bg-[#E0E7FF]' : i === q.correct ? 'bg-green-100 border-green-600' : i === pick ? 'bg-red-100 border-red-500' : 'bg-[#F5F7FF] opacity-70'
          return <button key={i} disabled={shown} onClick={() => setPick(i)} className={`text-left px-3 py-2 rounded-lg border ${cls}`}><b>{L[i]}.</b> <MathText text={o} /></button>
        })}
      </div>
      {pick !== null && <p className={`mt-2 text-[0.9em] ${pick === q.correct ? 'text-green-700' : 'text-red-700'}`}><b>{pick === q.correct ? 'Correct.' : `Answer: ${L[q.correct]}.`}</b> <span className="text-gray-700"><MathText text={q.working || ''} /></span></p>}
    </div>
  )
}
