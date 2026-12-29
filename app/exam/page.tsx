'use client'
import { useEffect, useState, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import MathText from "../components/MathText"
import Diagram from "../components/Diagram"
import ReviewList from "../components/ReviewList"
import { saveResultOnline } from '../components/useProfile'
import { jambScore, isCbtMode, subjectMark } from '../components/jambScore'
import { withContent } from '../components/contentStore'
import { setTextGroup, setTextQuestions } from '../components/setTexts'
import { monthlyApi } from '../components/MonthlyMock'
import { supabase } from '../../lib/supabase'
import { usePresence } from '../components/presence'

const MAX_LEAVES = 3, MAX_AWAY_S = 60   // anti-cheat: auto-submit on the 3rd exit or after 60 s away
const FALLBACK: any = {
  English: [{ q: 'Choose antonym of ANCIENT:', o: ['old', 'modern', 'past', 'aged'], c: 1, t: 'Vocabulary', e: 'Ancient = old, opposite = modern' }],
  Mathematics: [{ q: 'Solve: x+5=12', o: ['5', '7', '17', '6'], c: 1, t: 'Number & Numeration', e: 'x=7' }]
}

// Fetch a question file; returns [] if missing or invalid (never throws)
const fetchQuestions = async (file: string): Promise<any[]> => {
  try {
    const r = await fetch(`/questions/${file}.json`)
    if (r.ok) {
      const j = await r.json()
      return Array.isArray(j) ? j : []
    }
  } catch {}
  return []
}

// "Wounds to Wings" -> ["wounds-to-wings"]; a leading "The" is dropped, e.g. "The X" -> ["x", "the-x"]
// The JAMB Use of English reading text (changed from The Lekki Headmaster). Its bank: /questions/wounds-to-wings.json
const USE_OF_ENGLISH_TEXT = 'Wounds to Wings'

const novelFiles = (title: string) => {
  const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return Array.from(new Set([slug(title.replace(/^\s*the\s+/i, '')), slug(title)]))
}

// Monthly Assessment (mode "monthly"): the end-of-month Full JAMB Mock, one attempt per user per month.
// Phase J: the SERVER sets the paper (no answers on the phone), runs the clock and marks it (app/api/monthly).

// Session keys: eet_session = { key, qs } (the exact shuffled questions), eet_time = seconds left
const clearSession = () => {
  localStorage.removeItem('eet_session'); localStorage.removeItem('eet_time')
  localStorage.removeItem('eet_ans'); localStorage.removeItem('eet_marked')
  localStorage.removeItem('eet_leaves')
}

// Every launch has its own id (?start=<id>). An exam that was exited or submitted is recorded in eet_ended,
// so the Back button (or Next.js bringing back a kept-alive page) can never reopen it.
const startId = () => { try { return new URLSearchParams(window.location.search).get('start') || '' } catch { return '' } }
const markEnded = (id: string) => {
  if (!id) return
  try { const l = JSON.parse(localStorage.getItem('eet_ended') || '[]'); if (!l.includes(id)) l.unshift(id); localStorage.setItem('eet_ended', JSON.stringify(l.slice(0, 50))) } catch {}
}
const isEnded = (id: string) => { try { return !!id && JSON.parse(localStorage.getItem('eet_ended') || '[]').includes(id) } catch { return false } }

export default function Exam() {
  const router = useRouter()
  usePresence('Writing a CBT practice paper')
  const [subjects, setSubjects] = useState<string[]>(['English', 'Mathematics'])
  const [mode, setMode] = useState('mock')
  const [custom, setCustom] = useState<any>(null)
  const [qs, setQs] = useState<any[]>([])
  const [idx, setIdx] = useState(0)
  const [ans, setAns] = useState<Record<number, number>>({})
  const [marked, setMarked] = useState<Record<number, boolean>>({})
  const [time, setTime] = useState(7200)
  const [showCalc, setShowCalc] = useState(false)
  const [calc, setCalc] = useState('')
  const [finished, setFinished] = useState(false)
  const [showPalette, setShowPalette] = useState(false)
  const [loading, setLoading] = useState(true)
  const [marking, setMarking] = useState(false)          // Monthly Assessment: waiting for the server to mark the paper
  const markingRef = useRef(false)
  // CBT papers (mock / exam / monthly): how many times the student left the exam screen (other tab / app)
  const [leaves, setLeaves] = useState(0)
  const [leftNotice, setLeftNotice] = useState(false)
  const [autoMsg, setAutoMsg] = useState('')
  const timeRef = useRef(time)
  timeRef.current = time

  // LOAD + SHUFFLE + FILTER (or RESUME the same exam after a page refresh)
  useEffect(() => {
    // React (StrictMode in development, and Next.js 16 when it shows a kept-alive page again) can run this
    // effect twice. A run whose effect was cleaned up stops before touching state, so only the live run loads.
    let cancelled = false
    const sid = startId()
    const load = async () => {
      if (isEnded(sid)) { router.replace('/dashboard'); return }
      // Always start a fresh screen at Question 1. Next.js 16 can keep a visited page alive in the
      // background, so without this a new exam would open at the question where the last one stopped.
      setLoading(true); setFinished(false); setIdx(0)
      setShowCalc(false); setShowPalette(false); setCalc('')
      let s = JSON.parse(localStorage.getItem('eet_subjects') || '["English","Mathematics"]')
      const m = localStorage.getItem('eet_mode') || 'mock'
      const c = JSON.parse(localStorage.getItem('eet_custom') || 'null')
      const topic = c?.topic || ''
      // Novel practice: the Literature Novels tab (mode "novel"), or a novel title picked as a topic in Study / Practice by Topic
      const isNovel = !!topic && (m === 'novel' || c?.isNovel === true)
      if (isNovel) s = [topic] // novel practice is its own "subject" (own palette tab + score line)
      setSubjects(s); setMode(m); setCustom(c)
      // Use of English reading text (USE_OF_ENGLISH_TEXT) share of the English paper in a full mock (dashboard "INCLUDED"/"OFF" toggle)
      let withNovel = true
      try { withNovel = JSON.parse(localStorage.getItem('eet_novel') ?? 'true') !== false } catch {}

      const isGame = m.startsWith('game')
      const duration = (m === 'mock' || m === 'monthly') ? 7200 : m === 'exam' ? 2100 : m === 'quick' ? (c?.time || 35) * 60
        : isGame ? (c?.time || 5) * 60
        // Study Mode / Practice by Topic: the student picks the time on the dashboard (0 = untimed)
        : (m === 'study' || m === 'topic') ? (c?.time ? c.time * 60 : (m === 'study' || c?.time === 0 ? 999999 : 7200))
        // Literature / reading-text practice set up on /text-practice (time 0 = untimed); older launches keep 2 hours
        : (m === 'novel' && typeof c?.time === 'number') ? (c.time ? c.time * 60 : 999999)
        : 7200

      // Resume only if the saved session is for exactly this exam setup.
      // Otherwise wipe old answers so they can't land on different (reshuffled) questions.
      const key = JSON.stringify({ s, m, c, withNovel })
      let saved: any = null
      try { saved = JSON.parse(localStorage.getItem('eet_session') || 'null') } catch {}

      // TUTORIAL MOCK TEST (mode "centre", Dec 22): set by the student's tutorial (My Tutorial > Classroom).
      // Like the Monthly Assessment: the server sends the paper WITHOUT answers, keeps the clock and marks it.
      if (m === 'centre') {
        const back = `/tutorial/class?c=${c?.centre || ''}&tab=tests`
        const pending = localStorage.getItem('eet_pending')
        const resuming = !!saved && saved.key === key && (!saved.start || !sid || saved.start === sid)
        if (!c?.centreMock || (!resuming && (!pending || (pending !== '1' && pending !== sid)))) { router.replace(c?.centre ? back : '/dashboard'); return }
        const { data: r, error } = await supabase.rpc('start_centre_mock', { p_mock: c.centreMock })
        if (cancelled) return
        localStorage.removeItem('eet_pending')
        if (error || !r?.ok) {
          alert(/fetch|network/i.test(String(error?.message || '')) ? 'No internet connection. Tutorial tests need the internet to open.' : String(error?.message || 'Could not open this test.').replace(/^.*?ERROR:\s*/, ''))
          router.replace(back); return
        }
        if (r.done) { clearSession(); markEnded(sid); alert('You have already submitted this test.'); router.replace(back); return }
        const list = (r.questions || []).map((q: any) => ({ ...q, correct: -1, explanation: '' }))
        let a: any = r.answers || {}
        if (resuming) {
          try { a = { ...a, ...JSON.parse(localStorage.getItem('eet_ans') || '{}') } } catch {}
          try { setMarked(JSON.parse(localStorage.getItem('eet_marked') || '{}')) } catch {}
        } else { clearSession(); setMarked({}) }
        setAns(Object.fromEntries(Object.entries(a).map(([k, v]) => [Number(k), Number(v)])))
        setSubjects(Array.from(new Set(list.map((q: any) => q.subject))) as string[])
        setTime(r.remaining)
        try { localStorage.setItem('eet_session', JSON.stringify({ key, start: sid, qs: list, t0: Date.now() })) } catch {}
        localStorage.setItem('eet_time', String(r.remaining))
        setLeaves(resuming ? Number(localStorage.getItem('eet_leaves')) || 0 : 0)
        setQs(list); setLoading(false)
        return
      }
      // MONTHLY ASSESSMENT: the server gives the paper WITHOUT answers and the time left on ITS clock.
      // Asking again (refresh) returns the same paper and the real time left, so the timer cannot be reset.
      if (m === 'monthly') {
        const pending = localStorage.getItem('eet_pending')
        const resuming = !!saved && saved.key === key && (!saved.start || !sid || saved.start === sid)
        if (!resuming && (!pending || (pending !== '1' && pending !== sid))) { router.replace('/dashboard'); return }
        const r: any = await monthlyApi('start', { subjects: s })
        if (cancelled) return
        localStorage.removeItem('eet_pending')
        if (!r.ok) {
          alert(r.offline ? 'No internet connection. The Monthly Assessment needs the internet to open.' : (r.error || 'Could not open the Monthly Assessment.'))
          router.replace('/dashboard'); return
        }
        if (r.done) {
          try { localStorage.setItem(`eet_monthly_${r.month}`, 'done') } catch {}
          clearSession(); markEnded(sid)
          alert("Your Monthly Assessment for this month has already been submitted. Check the leaderboard!")
          router.replace('/dashboard'); return
        }
        const list = (r.questions || []).map((q: any) => ({ ...q, correct: -1, explanation: '' }))
        let a: any = r.answers || {}
        if (resuming) {
          try { a = { ...a, ...JSON.parse(localStorage.getItem('eet_ans') || '{}') } } catch {}
          try { setMarked(JSON.parse(localStorage.getItem('eet_marked') || '{}')) } catch {}
        } else { clearSession(); setMarked({}) }
        setAns(Object.fromEntries(Object.entries(a).map(([k, v]) => [Number(k), Number(v)])))
        setCustom({ ...(c || {}), month: r.month })
        setTime(r.remaining)
        try { localStorage.setItem('eet_session', JSON.stringify({ key, start: sid, qs: list })) } catch {}
        localStorage.setItem('eet_time', String(r.remaining))
        setLeaves(resuming ? Number(localStorage.getItem('eet_leaves')) || 0 : 0)
        setQs(list); setLoading(false)
        return
      }
      if (saved && saved.key === key && (!saved.start || !sid || saved.start === sid) && Array.isArray(saved.qs) && saved.qs.length) {
        setQs(saved.qs)
        setAns(JSON.parse(localStorage.getItem('eet_ans') || '{}'))
        setMarked(JSON.parse(localStorage.getItem('eet_marked') || '{}'))
        const left = Number(localStorage.getItem('eet_time'))
        setTime(left > 0 ? left : duration)
        setLeaves(Number(localStorage.getItem('eet_leaves')) || 0)
        setLoading(false)
        return
      }
      // A new exam only starts when launched from the app (dashboard / Learning Portal set eet_pending).
      // Reaching /exam with the Back button after leaving an exam goes back to the dashboard instead
      // of silently starting the last exam (or game) again.
      const pending = localStorage.getItem('eet_pending')
      if (!pending || (pending !== '1' && pending !== sid)) { router.replace('/dashboard'); return }
      // eet_pending is removed only after the questions are loaded, so a repeated run of this effect still finds it
      clearSession()
      setAns({}); setMarked({}); setLeaves(0); setLeftNotice(false)

      let all: any[] = []
      if (isNovel) {
        // 1) the novel's own question bank, e.g. /questions/wounds-to-wings.json
        let pool: any[] = []
        for (const f of novelFiles(topic)) {
          pool = await fetchQuestions(f)
          if (pool.length) break
        }
        // 2) fallback: questions tagged "novel": "<title>" inside english.json / literature.json
        if (!pool.length) {
          for (const f of ['english', 'literature']) {
            const p = await fetchQuestions(f)
            pool.push(...p.filter((q: any) => (q.novel || '').toLowerCase() === topic.toLowerCase()))
          }
        }
        // /text-practice can narrow the book to one part (Plot, Characterisation, Themes, ...)
        if (c?.part) { const part = String(c.part).toLowerCase(); const only = pool.filter((q: any) => (q.topic || '').toLowerCase() === part); if (only.length) pool = only }
        pool = [...pool].sort(() => Math.random() - 0.5)
        all = pool.slice(0, c?.count || 20).map((q: any) => ({
          subject: topic, topic: q.topic || '', novel: topic,
          question: q.question, options: q.options, correct: q.correct, explanation: q.explanation || '',
          diagram: q.diagram || null
        }))
      } else {
        for (const sub of s) {
          let pool: any[] = await fetchQuestions(sub.toLowerCase())
          // staff changes made in the app (hidden / edited / extra questions); offline = built-in questions only
          pool = await withContent(pool, sub)
          if (!pool.length) {
            pool = (FALLBACK[sub] || FALLBACK['Mathematics']).map((x: any) => ({
              subject: sub, topic: x.t, question: x.q, options: x.o, correct: x.c, explanation: x.e, novel: ''
            }))
          }
          if (topic) {
            pool = pool.filter((q: any) =>
              (q.topic || '').toLowerCase().includes(topic.toLowerCase()) ||
              (q.novel || '').toLowerCase() === topic.toLowerCase() ||
              (q.topic || '').toLowerCase() === topic.toLowerCase()
            )
          }
          // Literature set-text topics (e.g. "Drama Texts - African"): the questions of the books in that group
          const setGroup = setTextGroup(sub, topic)
          if (setGroup) pool = [...pool, ...(await setTextQuestions(setGroup))]
          // English topic "Wounds to Wings" (Study Mode / Practice by Topic / Learning Portal): the text's own bank
          if (sub === 'English' && topic && topic.toLowerCase() === USE_OF_ENGLISH_TEXT.toLowerCase()) {
            for (const f of novelFiles(USE_OF_ENGLISH_TEXT)) {
              const tq = await fetchQuestions(f)
              if (tq.length) { pool = [...pool, ...tq.map((q: any) => ({ ...q, topic: q.topic ? `${USE_OF_ENGLISH_TEXT} - ${q.topic}` : USE_OF_ENGLISH_TEXT, novel: USE_OF_ENGLISH_TEXT }))]; break }
            }
          }
          // "Practise my weak topics" (My Progress): only the listed topics of this subject, "Subject|Topic"
          if (Array.isArray(c?.topics) && c.topics.length) {
            const mine = c.topics.filter((t: string) => t.startsWith(sub + '|')).map((t: string) => t.slice(sub.length + 1).toLowerCase())
            pool = pool.filter((q: any) => mine.includes((q.topic || '').toLowerCase()))
          }
          pool = [...pool].sort(() => Math.random() - 0.5)
          let need = 40
          if (sub === 'English') need = 60
          if (m === 'mock' || m === 'monthly') need = sub === 'English' ? 60 : 40
          if (m === 'quick' || m === 'exam' || isGame) need = Math.ceil((c?.count || 20) / s.length)
          if (m === 'study' || m === 'topic' || m === 'novel') need = c?.count || 20
          // Full mock English = 50 English + 10 from the Use of English reading text (its own bank), like the real UTME
          let novelQs: any[] = []
          if ((m === 'mock' || m === 'monthly') && sub === 'English' && withNovel && !topic) {
            let textQs: any[] = []
            for (const f of novelFiles(USE_OF_ENGLISH_TEXT)) { textQs = await fetchQuestions(f); if (textQs.length) break }
            const picked = [...textQs].sort(() => Math.random() - 0.5).slice(0, 10)
            novelQs = (picked.map((q: any) => ({
              subject: sub, topic: q.topic ? `${USE_OF_ENGLISH_TEXT} - ${q.topic}` : USE_OF_ENGLISH_TEXT, novel: USE_OF_ENGLISH_TEXT,
              question: q.question, options: q.options, correct: q.correct, explanation: q.explanation || '',
              diagram: q.diagram || null
            })))
            need -= picked.length // if the novel bank is short/missing, English fills the rest
          }
          all.push(...pool.slice(0, need).map((q: any) => ({
            subject: sub, topic: q.topic || '', novel: q.novel || '',
            question: q.question, options: q.options, correct: q.correct, explanation: q.explanation || '',
            diagram: q.diagram || null
          })))
          all.push(...novelQs) // novel questions come after the other English questions
        }
      }

      if (cancelled) return
      localStorage.removeItem('eet_pending')
      setTime(duration)
      if (all.length) {
        try { localStorage.setItem('eet_session', JSON.stringify({ key, start: sid, qs: all, t0: Date.now() })) } catch {}
        localStorage.setItem('eet_time', String(duration))
      }
      setQs(all); setLoading(false)
    }
    load()
    return () => { cancelled = true }
  }, [])

  // Persist progress (skipped while loading so a restore is never overwritten)
  useEffect(() => { if (!loading && !finished) localStorage.setItem('eet_ans', JSON.stringify(ans)) }, [ans, loading, finished])
  useEffect(() => { if (!loading && !finished) localStorage.setItem('eet_marked', JSON.stringify(marked)) }, [marked, loading, finished])
  useEffect(() => { if (!loading && !finished && qs.length) localStorage.setItem('eet_time', String(time)) }, [time, loading, finished, qs.length])

  // Record a finished paper (history on the phone, summary online) and show the result screen
  const record = (qs: any[], ans: Record<number, number>) => {
    let score = 0
    const per: any = {}
    qs.forEach((q, i) => {
      if (!per[q.subject]) per[q.subject] = { score: 0, total: 0 }
      per[q.subject].total++
      if (ans[i] === q.correct) { score++; per[q.subject].score++ }
    })
    const prev = JSON.parse(localStorage.getItem('eet_results') || '[]')
    // time spent on the paper (JAMB Wrapped "hours practised"); capped at 4 hours, unknown = 0
    let secs = 0
    try { const t0 = Number(JSON.parse(localStorage.getItem('eet_session') || '{}').t0); if (t0 > 0) secs = Math.max(0, Math.min(4 * 3600, Math.round((Date.now() - t0) / 1000))) } catch {}
    // Each history entry keeps the questions and the student's answers, so Exam History can show corrections.
    // Only the newest 25 keep their questions (localStorage is small); older entries keep just the score.
    const examId = Date.now()
    prev.unshift({ id: examId, subject: subjects.join(' + '), mode, topic: custom?.topic || custom?.title || (custom?.weak ? 'My weak topics' : ''), score, total: qs.length, date: new Date().toLocaleDateString(), time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), per, qs, ans, ...(secs ? { secs, at: examId } : { at: examId }), ...(isCbtMode(mode) ? { leaves } : {}) })
    let keep = 25
    while (true) {
      const list = prev.map((r: any, i: number) => i < keep ? r : (({ qs, ans, ...rest }: any) => rest)(r))
      try { localStorage.setItem('eet_results', JSON.stringify(list)); break }
      catch { if (keep <= 0) break; keep = Math.floor(keep / 2) }
    }
    localStorage.setItem('eet_last_result', JSON.stringify({ id: examId, mode, score, total: qs.length, per, qs, ans, ...(isCbtMode(mode) ? { leaves } : {}) }))
    // Also save a summary online (table exam_results) for tutor reports, progress charts and weak topics.
    // Fire-and-forget: offline or any error changes nothing for the student.
    const perTopic: Record<string, { score: number, total: number }> = {}
    qs.forEach((q: any, i: number) => {
      const k = `${q.subject}|${q.topic || 'General'}`
      if (!perTopic[k]) perTopic[k] = { score: 0, total: 0 }
      perTopic[k].total++
      if (ans[i] === q.correct) perTopic[k].score++
    })
    saveResultOnline({ mode, subjects, topic: custom?.topic || custom?.title || (custom?.weak ? 'My weak topics' : ''), score, total: qs.length,
      jamb_score: jambScore(per, score, qs.length), per_subject: per, per_topic: perTopic, ...(secs ? { duration_s: secs } : {}) })
    if (mode === 'monthly' && custom?.month) {
      try { localStorage.setItem(`eet_monthly_${custom.month}`, 'done') } catch {}
    }
    clearSession()
    markEnded(startId())
    setFinished(true)
  }

  const submit = useCallback(() => {
    if (mode === 'centre') {
      // TUTORIAL TEST: the server marks it; corrections come back now, or after the test closes (tutor's choice)
      if (markingRef.current) return
      markingRef.current = true; setMarking(true)
      ;(async () => {
        const back = `/tutorial/class?c=${custom?.centre || ''}&tab=tests`
        const { data: r, error } = await supabase.rpc('submit_centre_mock', { p_mock: custom?.centreMock, p_answers: ans, p_leaves: leaves })
        if (error || !r?.done) {
          markingRef.current = false; setMarking(false)
          alert('Could not reach the server to submit. Your answers were being saved as you wrote. Check your internet and press Submit again.')
          return
        }
        if (r.hidden) {
          clearSession(); markEnded(startId())
          const when = r.opens_review ? new Date(r.opens_review).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''
          alert(`✅ Submitted! Your score: ${r.score}/${r.total} (${Math.round((r.score / Math.max(1, r.total)) * 100)}%).\n\nCorrections open when the test closes${when ? ' (' + when + ')' : ''}. Find them in your Classroom.`)
          router.replace(back); return
        }
        const full = (r.questions || []).map((q: any, i: number) => ({ ...q, correct: r.key?.[i]?.correct ?? -1, explanation: r.key?.[i]?.explanation || '' }))
        const a: Record<number, number> = Object.fromEntries(Object.entries(r.answers || {}).map(([k, v]) => [Number(k), Number(v)]))
        setQs(full); setAns(a); setMarking(false)
        record(full, a)
      })()
      return
    }
    if (mode !== 'monthly') { record(qs, ans); return }
    // MONTHLY: the server marks the paper and only then sends the answers and explanations for corrections
    if (markingRef.current) return
    markingRef.current = true; setMarking(true)
    ;(async () => {
      const r: any = await monthlyApi('submit', { answers: ans })
      if (!r.ok || !r.done) {
        // offline: the server already has the answers saved while writing; send this copy again later
        try { localStorage.setItem('eet_monthly_queue', JSON.stringify({ month: custom?.month, answers: ans })) } catch {}
        try { if (custom?.month) localStorage.setItem(`eet_monthly_${custom.month}`, 'done') } catch {}
        clearSession(); markEnded(startId())
        alert('Your answers are saved. Your result will appear on the leaderboard when you are back online.')
        router.replace('/dashboard'); return
      }
      const full = (r.questions || []).map((q: any, i: number) => ({ ...q, correct: r.key?.[i]?.correct ?? -1, explanation: r.key?.[i]?.explanation || '' }))
      const a: Record<number, number> = Object.fromEntries(Object.entries(r.answers || {}).map(([k, v]) => [Number(k), Number(v)]))
      setQs(full); setAns(a); setMarking(false)
      record(full, a)
    })()
  }, [qs, ans, subjects, mode, custom, leaves])

  // MONTHLY + TUTORIAL TEST: keep the answers on the server while the student writes (every few seconds after a change)
  useEffect(() => {
    if ((mode !== 'monthly' && mode !== 'centre') || loading || finished || !qs.length) return
    const t = setTimeout(() => {
      if (mode === 'centre') supabase.rpc('save_centre_mock_answers', { p_mock: custom?.centreMock, p_answers: ans, p_leaves: leaves }).then(() => {}, () => {})
      else monthlyApi('save', { answers: ans })
    }, 4000)
    return () => clearTimeout(t)
  }, [ans, mode, loading, finished, qs.length])

  // Leaving mid-exam abandons it, so the next exam always starts clean
  // Exit warning for EVERY mode (mock, exam, quick, study, topic, novel, games).
  // The Monthly Assessment cannot be abandoned and retaken: leaving it submits it.
  const exit = () => {
    if (!finished && qs.length) {
      if (mode === 'monthly') { if (!confirm('Leave the Monthly Assessment? Your paper will be SUBMITTED now and you cannot retake it this month.')) return; submit(); return }
      if (mode === 'centre') { if (!confirm('Leave this tutorial test? Your paper will be SUBMITTED now (one attempt only).')) return; submit(); return }
      if (!confirm('Exit this exam? Your answers will not be saved.')) return
      clearSession()
    }
    markEnded(startId())
    router.replace('/dashboard')
  }

  // Phone / browser Back button during an exam: ask first, exactly like the Exit button.
  useEffect(() => {
    if (loading || finished || !qs.length) return
    const guard = () => { try { window.history.pushState({ ...(window.history.state || {}), eetGuard: true }, '', window.location.href) } catch {} }
    guard()
    const onPop = () => {
      const msg = mode === 'monthly' ? 'Leave the Monthly Assessment? Your paper will be SUBMITTED now and you cannot retake it this month.'
        : mode === 'centre' ? 'Leave this tutorial test? Your paper will be SUBMITTED now (one attempt only).' : 'Exit this exam? Your answers will not be saved.'
      if (confirm(msg)) {
        if (mode === 'monthly' || mode === 'centre') { submit(); return }
        clearSession(); markEnded(startId()); router.replace('/dashboard')
      } else guard()
    }
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('popstate', onPop)
    window.addEventListener('beforeunload', onUnload)
    return () => { window.removeEventListener('popstate', onPop); window.removeEventListener('beforeunload', onUnload) }
  }, [loading, finished, qs.length, mode, submit, router])

  useEffect(() => {
    if (finished || !qs.length) return
    // Timed papers follow the real clock (deadline), so switching to another tab or app - where phones
    // slow down or pause page timers - can never stop the exam time. Untimed study keeps the old counter.
    const timed = timeRef.current < 900000
    const end = Date.now() + timeRef.current * 1000
    const t = setInterval(() => setTime(v => {
      const next = timed ? Math.max(0, Math.ceil((end - Date.now()) / 1000)) : v - 1
      if (next <= 0) { clearInterval(t); submit(); return 0 }
      return next
    }), 1000)
    return () => clearInterval(t)
  }, [finished, qs, submit])

  // CBT papers: count every time the student leaves the exam screen and warn them when they come back
  // (in the real JAMB hall there are no other tabs). The count is kept with the result in Exam History.
  // ANTI-CHEAT (Dec 29): a browser cannot stop anyone minimising or switching tabs, so the paper is SUBMITTED
  // automatically on the 3rd time the student leaves it, or when they stay away for more than 60 seconds at once.
  const hiddenAt = useRef(0)
  const submitRef = useRef(submit); submitRef.current = submit
  const leavesRef = useRef(leaves); leavesRef.current = leaves
  useEffect(() => {
    if (loading || finished || !qs.length || !(isCbtMode(mode) || mode === 'centre')) return
    const auto = (why: string) => { setAutoMsg(why); setLeftNotice(false); submitRef.current() }
    const onVis = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt.current = Date.now()
        const v = leavesRef.current + 1
        leavesRef.current = v; setLeaves(v)
        try { localStorage.setItem('eet_leaves', String(v)) } catch {}
        setLeftNotice(true)
        if (v >= MAX_LEAVES) auto(`You left the exam screen ${v} times, so your paper was submitted automatically.`)
        return
      }
      const away = hiddenAt.current ? (Date.now() - hiddenAt.current) / 1000 : 0
      hiddenAt.current = 0
      if (away > MAX_AWAY_S) auto(`You were away from the exam screen for ${Math.round(away)} seconds, so your paper was submitted automatically.`)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [loading, finished, qs.length, mode])

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (finished) return
      const k = e.key.toLowerCase()
      if (k === 'n' || e.key === 'ArrowRight') setIdx(v => Math.min(v + 1, qs.length - 1))
      else if (k === 'p' || k === 'o' || e.key === 'ArrowLeft') setIdx(v => Math.max(v - 1, 0))
      else if (['a', 'b', 'c', 'd', 'e'].includes(k)) {
        const map: any = { a: 0, b: 1, c: 2, d: 3, e: 4 }
        if (qs[idx]?.options?.[map[k]]) setAns(a => ({ ...a, [idx]: map[k] }))
      }
      else if (k === 'm') setMarked(m => ({ ...m, [idx]: !m[idx] }))
      else if (k === 's') { if (confirm('Submit examination now?')) submit() }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [finished, qs, idx, submit])

  const cur = qs[idx]
  const fmt = (s: number) => {
    if (s > 900000) return 'Untimed'
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
    return `${h > 0 ? h + ':' : ''}${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
  }

  if (loading) return <div className="p-10 text-center">Loading rugged question bank...</div>

  if (!qs.length && typeof navigator !== 'undefined' && navigator.onLine === false) return (
    <div className="p-10 text-center">
      <p className="font-bold">📴 You are offline, and this subject is not saved on your phone yet.</p>
      <p className="text-sm text-gray-600 mt-1">Connect to the internet, or next time download it first: menu → 📥 Use offline.</p>
      <button onClick={() => router.replace('/dashboard')} className="mt-4 bg-[#0A2463] text-white px-4 py-2 rounded-lg">Back to Dashboard</button>
    </div>
  )
  if (!qs.length) return (
    <div className="p-10 text-center">
      <p className="font-bold">No questions for this topic yet.</p>
      <p className="text-sm text-gray-600 mt-1">Your tutors are still adding them. Please choose another topic for now.</p>
      <p className="text-[11px] text-gray-400 mt-2">
        {mode === 'novel' && custom?.topic
          ? <>Add them to /public/questions/{novelFiles(custom.topic)[0]}.json</>
          : <>Add them to /public/questions/{subjects[0]?.toLowerCase()}.json with topic = "{custom?.topic}"</>}
      </p>
      <button onClick={() => router.replace('/dashboard')} className="mt-4 bg-[#0A2463] text-white px-4 py-2 rounded-lg">Back to Dashboard</button>
    </div>
  )

  if (marking && !finished) return (
    <div className="min-h-screen bg-[#F5F7FF] flex items-center justify-center p-6 text-center">
      <div><div className="w-10 h-10 border-4 border-[#0A2463] border-t-transparent rounded-full animate-spin mx-auto" /><p className="mt-3 font-bold text-[#0A2463]">Marking your paper…</p><p className="text-xs text-gray-500">Please wait, do not close this page.</p></div>
    </div>
  )

  if (finished) {
    const sc = JSON.parse(localStorage.getItem('eet_last_result') || '{"score":0,"total":1,"per":{}}')
    const pct = Math.round(sc.score / sc.total * 100)
    const jamb = jambScore(sc.per, sc.score, sc.total)
    const cbt = isCbtMode(sc.mode || mode)
    return (
      <div className="min-h-screen bg-[#F5F7FF] p-4">
        <div className="max-w-2xl mx-auto bg-white rounded-2xl p-6 text-center shadow">
          <p className="text-4xl">🏆</p>
          <h1 className="text-2xl font-black text-[#0A2463] mt-2">Exam Completed!</h1>
          {cbt
            ? <><p className="text-5xl font-black text-[#D4AF37] mt-4">{jamb}/400</p>
                <p className="font-bold">JAMB score • {sc.score} of {sc.total} correct ({pct}%)</p>
                {autoMsg && <p className="text-xs font-black text-red-700 mt-1">🚫 {autoMsg}</p>}{sc.leaves > 0 && <p className="text-xs font-bold text-red-700 mt-1">⚠️ You left the exam screen {sc.leaves} time{sc.leaves > 1 ? 's' : ''}. Stay on the paper in the real exam.</p>}</>
            : <><p className="text-5xl font-black text-[#D4AF37] mt-4">{sc.score}/{sc.total}</p>
                <p className="font-bold">{pct}% - JAMB Equivalent: {jamb}/400</p></>}
          <div className="text-left mt-4 space-y-2">
            {Object.entries(sc.per).map(([k, v]: any) => (
              <div key={k} className="flex justify-between bg-[#F5F7FF] p-3 rounded-lg">
                <span className="font-bold text-sm">{k}</span>
                <span className="font-black">{cbt ? <>{subjectMark(v)}/100 <span className="text-[11px] text-gray-500 font-bold">({v.score}/{v.total})</span></> : `${v.score}/${v.total}`}</span>
              </div>
            ))}
          </div>
          {sc.id && <button onClick={() => { markEnded(startId()); router.replace('/corrections?id=' + sc.id) }} className="w-full mt-5 bg-[#D4AF37] text-[#0A2463] font-black py-3 rounded-xl">📝 Review corrections in exam view</button>}
          <h2 className="font-bold text-left mt-6 mb-2">Corrections</h2>
          <p className="text-[11px] text-gray-500 text-left mb-2">These corrections are also saved in Exam History on your dashboard.</p>
          <ReviewList qs={sc.qs} ans={sc.ans} />
          <button onClick={() => { markEnded(startId()); router.replace('/dashboard') }} className="w-full mt-5 bg-[#0A2463] text-white font-bold py-3 rounded-xl">Back to Dashboard</button>
        </div>
      </div>
    )
  }

  const isStudy = mode === 'study'
  const chosen = ans[idx]

  const cbtPaper = isCbtMode(mode) || mode === 'centre'   // tutorial tests get the same exam-hall rules
  const noCopy = (e: any) => { if (cbtPaper) e.preventDefault() }

  return (
    <div className={`min-h-screen bg-[#F5F7FF] pb-6 ${cbtPaper ? 'select-none' : ''}`} onCopy={noCopy} onCut={noCopy} onContextMenu={noCopy}>
      {cbtPaper && leftNotice && (
        <div role="alert" className="fixed inset-x-0 top-0 z-50 p-3">
          <div className="max-w-md mx-auto bg-red-600 text-white rounded-xl shadow-lg p-3 text-sm">
            <p className="font-black">⚠️ You left the exam screen ({leaves} time{leaves > 1 ? 's' : ''})</p>
            <p className="text-xs mt-1 text-white/90">Your time kept running. In the real JAMB hall you cannot leave the paper, so stay on this screen.</p>
            <p className="text-xs mt-1 font-black">{leaves >= MAX_LEAVES - 1 ? `Last warning: leave once more and your paper will be submitted.` : `After ${MAX_LEAVES} times (or ${MAX_AWAY_S} seconds away), your paper is submitted automatically.`}</p>
            <button onClick={() => setLeftNotice(false)} className="mt-2 bg-white text-red-700 font-black text-xs px-3 py-1.5 rounded-lg">Back to my paper</button>
          </div>
        </div>
      )}
      <div className="bg-[#0A2463] text-white px-4 py-3 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto flex justify-between items-center">
          <button onClick={exit} className="font-bold text-sm">← Exit</button>
          <div className="text-center">
            <p className="font-bold text-sm">{mode === 'monthly' ? 'MONTHLY ASSESSMENT' : mode === 'centre' ? String(custom?.title || 'Tutorial test').toUpperCase() : `${mode.toUpperCase()} EXAM`}</p>
            <p className="text-[11px] text-white/70">{cur.subject} {cur.topic ? `• ${cur.topic}` : ''} - Q{idx + 1}/{qs.length}</p>
          </div>
          <div className={`font-black px-3 py-1 rounded-lg ${time < 300 ? 'bg-red-600 animate-pulse' : 'bg-[#D4AF37] text-[#0A2463]'}`}>{fmt(time)}</div>
        </div>
        <div className="max-w-5xl mx-auto flex gap-1 mt-2 overflow-x-auto">
          {subjects.map(s => (
            <button key={s} onClick={() => { const f = qs.findIndex(q => q.subject === s); if (f >= 0) setIdx(f) }} className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap ${s === cur.subject ? 'bg-[#D4AF37] text-[#0A2463]' : 'bg-white/15'}`}>{s}</button>
          ))}
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 mt-4">
        <div className="bg-[#FFF8DC] border border-[#D4AF37] rounded-lg p-2 text-[11px] text-center font-bold mb-3 hidden md:block">⌨️ PC Shortcuts: N = Next | P / O = Previous | A B C D E = Options | M = Mark for Review | S = Submit | ← → = Navigate</div>

        <div className="flex gap-2 mb-3 flex-wrap">
          <button onClick={() => setShowCalc(!showCalc)} className="bg-white border px-3 py-2 rounded-lg text-xs font-bold">🧮 Calculator</button>
          <button onClick={() => setShowPalette(!showPalette)} className="bg-white border px-3 py-2 rounded-lg text-xs font-bold">🔢 Palette {idx + 1}/{qs.length}</button>
          <button onClick={() => setMarked(m => ({ ...m, [idx]: !m[idx] }))} className={`px-3 py-2 rounded-lg text-xs font-bold ${marked[idx] ? 'bg-purple-600 text-white' : 'bg-purple-100 text-purple-700'}`}>{marked[idx] ? '★ Marked - Tap to Unmark' : '☆ Mark for Review (M)'}</button>
          <button onClick={() => { if (confirm('Submit examination now?')) submit() }} className="ml-auto bg-green-600 text-white px-4 py-2 rounded-lg text-xs font-bold">Submit (S) ✓</button>
        </div>

        {showCalc && (
          <div className="bg-white rounded-xl p-4 border mb-3">
            <input value={calc} readOnly className="w-full border rounded-lg px-3 py-2 font-black text-right" />
            <div className="grid grid-cols-4 gap-2 mt-2">
              {['7', '8', '9', '/', '4', '5', '6', '*', '1', '2', '3', '-', '0', '.', '=', '+'].map(k => (
                <button key={k} onClick={() => { if (k === '=') { try { setCalc(String(eval(calc))) } catch { setCalc('Error') } } else setCalc(calc + k) }} className="bg-[#F5F7FF] py-2 rounded-lg font-bold">{k}</button>
              ))}
              <button onClick={() => setCalc('')} className="col-span-4 bg-red-100 py-2 rounded-lg font-bold text-red-600">Clear</button>
            </div>
          </div>
        )}

        {showPalette && (
          <div className="bg-white rounded-xl p-4 border mb-3">
            <div className="flex gap-3 text-[11px] font-bold mb-2 flex-wrap"><span>🟢 Answered</span><span>🟣 Marked</span><span>⚪ Not Answered</span><span>🔵 Current</span></div>
            <div className="flex flex-wrap gap-1.5">
              {qs.map((q, i) => (
                <button key={i} onClick={() => { setIdx(i); setShowPalette(false) }} className={`w-9 h-9 rounded-lg text-xs font-bold ${i === idx ? 'bg-[#0A2463] text-white ring-2 ring-[#D4AF37]' : marked[i] ? 'bg-purple-600 text-white' : ans[i] !== undefined ? 'bg-green-500 text-white' : 'bg-gray-100'}`}>{i + 1}</button>
              ))}
            </div>
          </div>
        )}

        <div className="bg-white rounded-2xl p-5 shadow-sm border">
          <p className="text-[11px] font-bold text-[#D4AF37] tracking-widest">{cur.subject} {cur.topic ? `• ${cur.topic}` : ''} • Q{idx + 1} OF {qs.length} {marked[idx] ? '• ★ MARKED FOR REVIEW' : ''}</p>
          <p className="font-bold text-[#0A2463] mt-2 leading-relaxed"><MathText text={cur.question} /></p>
          {cur.diagram && <Diagram data={cur.diagram} />}
          <div className="space-y-2 mt-4">
            {cur.options.map((o: string, i: number) => (
              <button key={i} onClick={() => setAns({ ...ans, [idx]: i })} className={`w-full text-left p-3 rounded-xl border-2 text-sm font-bold ${chosen === i ? 'bg-[#0A2463] text-white border-[#0A2463]' : 'bg-white border-gray-200'}`}>
                <span className="mr-2">{['A', 'B', 'C', 'D', 'E'][i]}.</span><MathText text={o} />
                <span className="float-right text-[10px] opacity-60 hidden md:inline">Press {['A', 'B', 'C', 'D', 'E'][i]}</span>
              </button>
            ))}
          </div>

          {isStudy && chosen !== undefined && (
            <div className={`mt-4 p-3 rounded-xl text-sm font-bold ${chosen === cur.correct ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
              {chosen === cur.correct ? '✅ Correct!' : <>❌ Wrong. Correct: <MathText text={cur.options[cur.correct]} /></>}
              <p className="text-xs font-normal mt-1 text-gray-700 whitespace-pre-line">💡 <MathText text={cur.explanation} /></p>
            </div>
          )}

          <div className="flex gap-2 mt-5">
            <button disabled={idx === 0} onClick={() => setIdx(idx - 1)} className="flex-1 bg-gray-100 py-3 rounded-xl font-bold disabled:opacity-40">← Previous (P / O)</button>
            <button disabled={idx === qs.length - 1} onClick={() => setIdx(idx + 1)} className="flex-1 bg-[#0A2463] text-white py-3 rounded-xl font-bold disabled:opacity-40">Next (N) →</button>
          </div>
        </div>

        <div className="flex gap-2 mt-3 flex-wrap">
          {subjects.map(s => {
            const total = qs.filter(q => q.subject === s).length
            const done = qs.filter((q, i) => q.subject === s && ans[i] !== undefined).length
            const mk = qs.filter((q, i) => q.subject === s && marked[i]).length
            return <div key={s} className="flex-1 bg-white rounded-lg p-2 text-center border min-w-[100px]"><p className="text-[10px] font-bold">{s}</p><p className="text-xs font-black text-[#0A2463]">{done}/{total} answered {mk ? `• ${mk} marked` : ''}</p></div>
          })}
        </div>
      </div>
    </div>
  )
}
