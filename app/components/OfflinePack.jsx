'use client'
// USE WITHOUT INTERNET (Dec 18). Saves the app pages + question banks + lesson notes on the phone (via public/sw.js),
// so a student on a bad network can open the dashboard, study notes, flashcards, practice, exams (not the Monthly
// Assessment), games and the formula book. Results made offline upload by themselves later (useProfile flushResults).
import { useEffect, useState } from 'react'
import { SUBJECTS } from '../data/topics'

// pages a student uses offline (dashboard tabs share one page, but each address is saved so it opens directly)
const PAGES = ['/', '/dashboard', '/study-mode', '/practice-by-topic', '/exam-history', '/my-progress', '/literature', '/games-zone',
  '/leaderboard', '/jamb-syllabus', '/erudite-elite-tutors', '/learn', '/exam', '/practice', '/quick-practice', '/corrections',
  '/games', '/trivia', '/levels', '/profile', '/offline-mode', '/offline.html']
const SET_TEXTS = ['wounds-to-wings', 'a-man-for-all-seasons', 'an-inspector-calls', 'antony-and-cleopatra', 'marriage-of-anansewa',
  'nun-s-priest-s-tale-shortened', 'path-of-lucas-the-journey-he-endured', 'redemption-road', 'she-walks-in-beauty',
  'so-the-path-does-not-die', 'to-kill-a-mockingbird']
const FORMULAS = ['mathematics', 'physics', 'chemistry', 'biology', 'economics', 'accounting', 'commerce', 'geography']
// rough size of question bank + notes (+ formula book) per subject, in MB
const MB = { english: 1.0, mathematics: 1.8, physics: 2.2, chemistry: 1.1, biology: 1.1, economics: 1.0, government: 1.4, literature: 0.4,
  crs: 2.1, irs: 1.4, accounting: 1.3, commerce: 1.2, geography: 1.3 }
const EXTRA_MB = 3.5   // pages + app code + set texts + words + trivia

function dataFor(subjects) {
  const out = ['/words.json', '/trivia/index.json', '/trivia/t01.json', '/trivia/t02.json', '/trivia/t03.json', '/trivia/t04.json', '/trivia/t05.json', '/trivia/t06.json']
  for (const s of subjects) {
    const f = s.toLowerCase()
    out.push(`/questions/${f}.json`, `/notes/${f}.json`)
    if (FORMULAS.includes(f)) out.push(`/formulas/${f}.json`)
    if (f === 'english') out.push('/questions/wounds-to-wings.json')
    if (f === 'literature') SET_TEXTS.forEach(t => out.push(`/questions/${t}.json`))
  }
  return [...new Set(out)]
}
const mySubjects = () => { try { const c = JSON.parse(localStorage.getItem('eet_combo') || 'null'); if (Array.isArray(c) && c.length) return c } catch {} return ['English'] }
const sizeOf = (subs) => Math.round(subs.reduce((t, s) => t + (MB[s.toLowerCase()] || 1.2), EXTRA_MB))

export function useOnline() {
  const [on, setOn] = useState(true)
  useEffect(() => {
    const f = () => setOn(navigator.onLine !== false)
    f(); window.addEventListener('online', f); window.addEventListener('offline', f)
    return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f) }
  }, [])
  return on
}

export function OfflineBanner() {
  const on = useOnline()
  if (on) return null
  return (
    <div className="bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold rounded-xl px-3 py-2 my-2 text-center">
      📴 You are offline. Notes, flashcards, practice and exams you saved still work; your results upload when the internet is back.
    </div>
  )
}

export default function OfflinePack() {
  const [subs, setSubs] = useState(['English'])
  const [state, setState] = useState({ busy: false, done: 0, total: 0, msg: '' })
  const [saved, setSaved] = useState('')
  const online = useOnline()
  useEffect(() => { setSubs(mySubjects()); try { setSaved(localStorage.getItem('eet_offline_saved') || '') } catch {} }, [])

  const run = async (list) => {
    if (!('serviceWorker' in navigator)) { setState({ busy: false, done: 0, total: 0, msg: '❌ This browser cannot save the app for offline use. Try Chrome.' }); return }
    if (!online) { setState({ busy: false, done: 0, total: 0, msg: '❌ Connect to the internet (Wi-Fi is best) to download, then use it offline.' }); return }
    setState({ busy: true, done: 0, total: 1, msg: '' })
    try {
      // the offline helper (sw.js) is normally set up by the dashboard; set it up here too, and never wait for ever
      if (!(await navigator.serviceWorker.getRegistration())) await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 15000))])
      const sw = reg && reg.active
      if (!sw) throw new Error('not ready')
      const ch = new MessageChannel()
      const result = await new Promise((resolve) => {
        ch.port1.onmessage = (ev) => {
          const d = ev.data || {}
          if (d.type === 'eet-offline-progress') setState(s => ({ ...s, done: d.done, total: d.total }))
          if (d.type === 'eet-offline-done') resolve(d)
        }
        sw.postMessage({ type: 'eet-offline', pages: PAGES, data: dataFor(list) }, [ch.port2])
        setTimeout(() => resolve({ timeout: true }), 10 * 60 * 1000)   // safety net: never spin for ever
      })
      const when = new Date().toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' })
      const label = `${list.join(', ')} • saved ${when}`
      try { localStorage.setItem('eet_offline_saved', label) } catch {}
      setSaved(label)
      setState({ busy: false, done: 0, total: 0, msg: result.timeout ? '⚠️ The download is taking too long. Try again on a better network.' : result.local ? 'ℹ️ Offline saving is switched off on localhost (test it on the live site).' : result.failed > 2 ? `⚠️ Saved, but ${result.failed} files could not be downloaded. Tap again on a better network.` : '✅ Saved! You can now use these subjects without internet.' })
    } catch {
      setState({ busy: false, done: 0, total: 0, msg: '❌ Could not save. Close and reopen the app, then try again.' })
    }
  }
  const all = SUBJECTS.map(s => s.name)
  const pct = state.total ? Math.round(state.done * 100 / state.total) : 0
  return (
    <div className="bg-white rounded-2xl border p-5">
      <p className="font-black text-[#0A2463] text-lg">📥 Use without internet</p>
      <p className="text-xs text-gray-600 mt-1">Download once on Wi-Fi or good data. Then, even with no network, you can open your dashboard, read lesson notes, use flashcards and the formula book, practise, write mock exams and play games. Exam results upload by themselves when the internet is back.</p>
      <p className="text-[11px] text-gray-500 mt-1">Needs internet: Monthly Assessment, Live Classes, Community, Challenge a Friend, payments.</p>
      {saved && <p className="text-[11px] font-bold text-green-700 mt-2">✓ On this phone: {saved}</p>}
      {state.busy ? (
        <div className="mt-3">
          <div className="h-3 bg-gray-100 rounded-full overflow-hidden"><div className="h-full bg-[#D4AF37] transition-all" style={{ width: pct + '%' }} /></div>
          <p className="text-xs font-bold text-[#0A2463] mt-1">Downloading… {pct}% (keep this page open)</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">
          <button onClick={() => run(subs)} className="bg-[#0A2463] text-white font-black text-sm py-3 rounded-xl">My subjects (about {sizeOf(subs)} MB)<span className="block text-[10px] font-normal opacity-80">{subs.join(', ')}</span></button>
          <button onClick={() => run(all)} className="border-2 border-[#0A2463] text-[#0A2463] font-black text-sm py-3 rounded-xl">All 13 subjects (about {sizeOf(all)} MB)<span className="block text-[10px] font-normal opacity-70">Best on Wi-Fi</span></button>
        </div>
      )}
      {state.msg && <p className="text-xs font-bold text-[#0A2463] mt-2">{state.msg}</p>}
    </div>
  )
}
