'use client'
// Phase F - student analytics: JAMB score trend, subject performance, weak / strong topics,
// predicted JAMB score and a "Practise my weak topics" button.
// Data: the student's own results on this device (eet_results); when the online copy (table exam_results)
// has more exams (e.g. a new phone), that is used instead, so progress follows the account.
//   <ProgressSummary results={results} onOpen={() => ...} onPractise={(custom) => ...} />   (dashboard home card)
//   <ProgressPanel   results={results} onPractise={(custom) => ...} onStudyTopic={(subject, topic) => ...} />  (My Progress tab)
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import './offlineAuth'   // keeps students logged in when offline
import { jambScore, isCbtMode, subjectMark } from './jambScore'

const DISPLAY = { fontFamily: 'var(--font-display), Georgia, serif' }
const MIN_TRIES = 3          // a topic needs at least this many answered questions before it is judged
const WEAK_BELOW = 60        // % below this = weak topic
const STRONG_FROM = 80       // % from this = strong topic

const pctOf = (s, t) => Math.round((s || 0) / Math.max(1, t || 0) * 100)
const colour = p => p < 50 ? '#DC2626' : p < 70 ? '#D97706' : '#16A34A'

// ---------- online copy of the student's results (optional) ----------
function useOnlineResults() {
  const [rows, setRows] = useState(null)
  useEffect(() => {
    let off = false
    ;(async () => {
      try {
        const { data: s } = await supabase.auth.getSession()
        const uid = s?.session?.user?.id
        if (!uid) return
        const { data, error } = await supabase.from('exam_results')
          .select('mode, score, total, jamb_score, per_subject, per_topic, created_at')
          .eq('user_id', uid).order('created_at', { ascending: false }).limit(300)
        if (!off && !error && Array.isArray(data)) setRows(data)
      } catch {}
    })()
    return () => { off = true }
  }, [])
  return rows
}

// Turn either source into one list: [{ mode, date, score, total, per, perTopic }]
function normalise(local, online) {
  const fromLocal = (local || []).map(r => {
    let perTopic = null
    if (Array.isArray(r.qs) && r.qs.length) {
      perTopic = {}
      r.qs.forEach((q, i) => {
        if (!q || !q.subject) return
        const k = `${q.subject}|${q.topic || 'General'}`
        perTopic[k] = perTopic[k] || { score: 0, total: 0 }
        perTopic[k].total++
        if (r.ans && r.ans[i] === q.correct) perTopic[k].score++
      })
    }
    return { mode: r.mode, date: r.date || '', ts: r.id || 0, score: r.score || 0, total: r.total || 0, per: r.per || {}, perTopic }
  })
  const fromOnline = (online || []).map(r => ({
    mode: r.mode, date: r.created_at ? new Date(r.created_at).toLocaleDateString() : '', ts: r.created_at ? Date.parse(r.created_at) : 0,
    score: r.score || 0, total: r.total || 0, per: r.per_subject || {}, perTopic: r.per_topic || null, jamb: r.jamb_score,
  }))
  const list = fromOnline.length > fromLocal.length ? fromOnline : fromLocal
  return [...list].sort((a, b) => (b.ts || 0) - (a.ts || 0)) // newest first
}

// ---------- the numbers ----------
export function computeStats(local, online) {
  const list = normalise(local, online)
  const subjects = {}, topics = {}
  let answered = 0
  list.forEach(r => {
    Object.entries(r.per || {}).forEach(([k, v]) => {
      if (!v || !v.total) return
      subjects[k] = subjects[k] || { score: 0, total: 0 }
      subjects[k].score += v.score; subjects[k].total += v.total
      answered += v.total
    })
    Object.entries(r.perTopic || {}).forEach(([k, v]) => {
      if (!v || !v.total) return
      topics[k] = topics[k] || { score: 0, total: 0 }
      topics[k].score += v.score; topics[k].total += v.total
    })
  })
  const topicList = Object.entries(topics).map(([k, v]) => {
    const [subject, ...rest] = k.split('|')
    return { key: k, subject, topic: rest.join('|') || 'General', ...v, pct: pctOf(v.score, v.total) }
  }).filter(t => t.topic && t.topic !== 'General')
  const judged = topicList.filter(t => t.total >= MIN_TRIES)
  const weak = judged.filter(t => t.pct < WEAK_BELOW).sort((a, b) => a.pct - b.pct || b.total - a.total)
  const strong = judged.filter(t => t.pct >= STRONG_FROM).sort((a, b) => b.pct - a.pct || b.total - a.total)

  // JAMB trend: CBT papers only (full mock, Exam Mode, Monthly Assessment), oldest -> newest
  const cbt = list.filter(r => isCbtMode(r.mode)).map(r => ({ date: r.date, jamb: r.jamb ?? jambScore(r.per, r.score, r.total) })).reverse()

  // Predicted JAMB score: the last 5 CBT papers (recent ones count more), blended with the
  // subject-accuracy estimate (average subject % x 4) from every practice question answered.
  const subjPcts = Object.values(subjects).filter(v => v.total >= 10).map(v => v.score / v.total)
  const fromPractice = subjPcts.length ? Math.round(subjPcts.reduce((a, b) => a + b, 0) / subjPcts.length * 400) : null
  let predicted = null
  if (cbt.length || (fromPractice !== null && answered >= 20)) {
    const last = cbt.slice(-5)
    const w = last.map((_, i) => i + 1)
    const fromCbt = last.length ? Math.round(last.reduce((s, r, i) => s + r.jamb * w[i], 0) / w.reduce((a, b) => a + b, 0)) : null
    const score = fromCbt !== null && fromPractice !== null ? Math.round(fromCbt * 0.7 + fromPractice * 0.3) : (fromCbt ?? fromPractice)
    const vals = last.map(r => r.jamb)
    const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : score
    const sd = vals.length > 1 ? Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / (vals.length - 1)) : 25
    const spread = Math.max(15, Math.min(50, Math.round(sd)))
    predicted = {
      score: Math.max(0, Math.min(400, score)), low: Math.max(0, score - spread), high: Math.min(400, score + spread),
      cbtCount: cbt.length, answered,
      sure: cbt.length >= 3 && answered >= 300 ? 'Good' : cbt.length >= 1 && answered >= 100 ? 'Fair' : 'Early',
    }
  }
  return { list, subjects, topicList, weak, strong, cbt, predicted, answered }
}

function useStats(results) {
  const online = useOnlineResults()
  return useMemo(() => computeStats(results, online), [results, online])
}

// Practise the weakest topics in Study Mode (instant corrections), up to 5 topics, about 20 questions in all
export function weakPractice(weak) {
  const top = weak.slice(0, 5)
  const subjects = Array.from(new Set(top.map(t => t.subject)))
  const count = Math.max(5, Math.ceil(20 / Math.max(1, subjects.length)))
  return { subjects, topics: top.map(t => `${t.subject}|${t.topic}`), count, time: 0, weak: true }
}

// ---------- small pieces ----------
function TrendChart({ points }) {
  const pts = points.slice(-12)
  if (!pts.length) return <p className="text-xs text-gray-500 py-6 text-center">Take a Full JAMB Mock or Exam Mode paper to start your JAMB score chart.</p>
  const W = 320, H = 170, L = 34, R = 10, T = 12, B = 24
  const x = i => pts.length === 1 ? (L + W - R) / 2 : L + i * (W - L - R) / (pts.length - 1)
  const y = v => T + (1 - v / 400) * (H - T - B)
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.jamb).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="JAMB score trend">
      {[0, 100, 200, 300, 400].map(v => (
        <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={v === 300 ? '#D4AF37' : '#E5E7EB'} strokeDasharray={v === 300 ? '4 3' : ''} />
          <text x={L - 5} y={y(v) + 3} fontSize="9" textAnchor="end" fill="#6B7280">{v}</text></g>
      ))}
      <text x={W - R} y={y(300) - 3} fontSize="8" textAnchor="end" fill="#B8860B" fontWeight="700">Target 300</text>
      {pts.length > 1 && <path d={`${line} L${x(pts.length - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill="#0A2463" opacity="0.07" />}
      <path d={line} fill="none" stroke="#0A2463" strokeWidth="2.5" strokeLinejoin="round" />
      {pts.map((p, i) => (
        <g key={i}><circle cx={x(i)} cy={y(p.jamb)} r="4" fill="#D4AF37" stroke="#0A2463" strokeWidth="1.5" />
          {(i === pts.length - 1 || pts.length <= 6) && <text x={x(i)} y={y(p.jamb) - 8} fontSize="9" textAnchor="middle" fill="#0A2463" fontWeight="800">{p.jamb}</text>}</g>
      ))}
      <text x={L} y={H - 6} fontSize="8" fill="#6B7280">{pts[0].date}</text>
      {pts.length > 1 && <text x={W - R} y={H - 6} fontSize="8" textAnchor="end" fill="#6B7280">{pts[pts.length - 1].date}</text>}
    </svg>
  )
}

function Bar({ label, pct, sub, onClick, action }) {
  return (
    <div className="py-2">
      <div className="flex justify-between items-baseline gap-2 text-xs">
        <span className="font-bold text-gray-800 min-w-0 truncate">{label}</span>
        <span className="font-black whitespace-nowrap" style={{ color: colour(pct) }}>{pct}%{sub ? <span className="text-gray-400 font-bold"> · {sub}</span> : null}</span>
      </div>
      <div className="flex items-center gap-2 mt-1">
        <div className="flex-1 bg-gray-100 h-2.5 rounded-full overflow-hidden"><div className="h-2.5 rounded-full" style={{ width: `${Math.max(3, pct)}%`, background: colour(pct) }} /></div>
        {onClick && <button onClick={onClick} className="text-[11px] font-bold text-[#0A2463] underline whitespace-nowrap">{action}</button>}
      </div>
    </div>
  )
}

function PredictedBox({ p, dark }) {
  if (!p) return (
    <div className={dark ? 'text-white' : ''}>
      <p className={`text-[11px] font-bold tracking-widest ${dark ? 'text-[#D4AF37]' : 'text-[#B8860B]'}`}>PREDICTED JAMB SCORE</p>
      <p className={`text-sm mt-1 ${dark ? 'text-white/80' : 'text-gray-600'}`}>Answer at least 20 questions (or take one CBT) and your predicted score appears here.</p>
    </div>
  )
  return (
    <div className={dark ? 'text-white' : ''}>
      <p className={`text-[11px] font-bold tracking-widest ${dark ? 'text-[#D4AF37]' : 'text-[#B8860B]'}`}>PREDICTED JAMB SCORE</p>
      <p className="mt-1"><span className="text-4xl font-black" style={DISPLAY}>{p.score}</span><span className={`text-sm font-bold ${dark ? 'text-white/70' : 'text-gray-500'}`}>/400</span></p>
      <p className={`text-[11px] ${dark ? 'text-white/70' : 'text-gray-500'}`}>Likely range {p.low}–{p.high} • Accuracy: <b>{p.sure}</b> ({p.cbtCount} CBT paper{p.cbtCount === 1 ? '' : 's'}, {p.answered} questions)</p>
    </div>
  )
}

// ---------- dashboard home card ----------
export function ProgressSummary({ results, onOpen, onPractise }) {
  const s = useStats(results)
  if (!s.list.length) return null
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4">
      <div className="bg-gradient-to-br from-[#0A2463] to-[#1E4DB5] rounded-xl p-5 shadow-sm border-b-4 border-[#D4AF37]">
        <PredictedBox p={s.predicted} dark />
        <button onClick={onOpen} className="mt-3 bg-white/15 hover:bg-white/25 text-white text-xs font-bold px-3 py-2 rounded-lg">📈 See my full progress ›</button>
      </div>
      <div className="bg-white rounded-xl p-5 shadow-sm border">
        <p className="text-[11px] font-bold tracking-widest text-red-600">⚠️ WEAK TOPICS</p>
        {s.weak.length ? (
          <>
            <div className="mt-1">{s.weak.slice(0, 3).map(t => <Bar key={t.key} label={`${t.topic}`} sub={t.subject} pct={t.pct} />)}</div>
            <button onClick={() => onPractise(weakPractice(s.weak))} className="w-full mt-2 bg-[#D4AF37] text-[#0A2463] font-black py-2.5 rounded-lg text-sm">🎯 Practise my weak topics</button>
          </>
        ) : <p className="text-xs text-gray-500 mt-2">{s.topicList.length ? 'No weak topics yet - every topic you have tried is at 60% or more. Keep it up! 💪' : 'Your weak topics appear here after you answer a few questions on each topic.'}</p>}
      </div>
    </div>
  )
}

// ---------- full "My Progress" tab ----------
export default function ProgressPanel({ results, onPractise, onStudyTopic }) {
  const s = useStats(results)
  const [showAll, setShowAll] = useState(false)
  const subjects = Object.entries(s.subjects).map(([k, v]) => ({ k, ...v, pct: pctOf(v.score, v.total) })).sort((a, b) => b.total - a.total)
  const bySubject = {}
  s.topicList.forEach(t => { (bySubject[t.subject] = bySubject[t.subject] || []).push(t) })

  if (!s.list.length) return (
    <div className="mt-4 bg-white rounded-2xl p-8 shadow-sm border text-center">
      <p className="text-4xl">📈</p>
      <h2 className="font-black text-[#0A2463] text-lg mt-2" style={DISPLAY}>My Progress</h2>
      <p className="text-xs text-gray-500 mt-1">Take a CBT, Study Mode or Practice by Topic session and your charts, weak topics and predicted JAMB score will appear here.</p>
    </div>
  )

  return (
    <div className="mt-4 space-y-4">
      <div className="bg-white rounded-2xl p-5 shadow-sm border">
        <h2 className="font-black text-[#0A2463] text-lg" style={DISPLAY}>My Progress</h2>
        <p className="text-xs text-gray-500">Built from every exam and practice you have taken{s.list.length ? ` (${s.list.length} so far)` : ''}.</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          <div className="bg-[#F5F7FF] rounded-xl p-4"><PredictedBox p={s.predicted} /></div>
          <div className="bg-[#F5F7FF] rounded-xl p-4 grid grid-cols-3 gap-2 text-center">
            <div><p className="text-xl font-black text-[#0A2463]">{s.cbt.length}</p><p className="text-[10px] text-gray-500">CBT papers</p></div>
            <div><p className="text-xl font-black text-[#0A2463]">{s.cbt.length ? Math.max(...s.cbt.map(c => c.jamb)) : '-'}</p><p className="text-[10px] text-gray-500">Best /400</p></div>
            <div><p className="text-xl font-black text-[#0A2463]">{s.answered}</p><p className="text-[10px] text-gray-500">Questions answered</p></div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl p-5 shadow-sm border">
        <h3 className="font-black text-[#0A2463]" style={DISPLAY}>JAMB score trend</h3>
        <p className="text-[11px] text-gray-500 mb-2">Your Full JAMB Mock, Exam Mode and Monthly Assessment scores out of 400 (last 12).</p>
        <TrendChart points={s.cbt} />
      </div>

      <div className="bg-white rounded-2xl p-5 shadow-sm border">
        <h3 className="font-black text-[#0A2463]" style={DISPLAY}>Subject performance</h3>
        <p className="text-[11px] text-gray-500">Percentage of questions you got right in each subject (JAMB mark out of 100).</p>
        <div className="mt-2">{subjects.map(v => <Bar key={v.k} label={v.k} pct={v.pct} sub={`${subjectMark(v)}/100 • ${v.total} Qs`} />)}</div>
      </div>

      <div className="bg-white rounded-2xl p-5 shadow-sm border border-red-100">
        <div className="flex justify-between items-start gap-2 flex-wrap">
          <div><h3 className="font-black text-red-700" style={DISPLAY}>⚠️ Weak topics</h3>
            <p className="text-[11px] text-gray-500">Topics below {WEAK_BELOW}% (at least {MIN_TRIES} questions answered), weakest first.</p></div>
          {s.weak.length > 0 && <button onClick={() => onPractise(weakPractice(s.weak))} className="bg-[#D4AF37] text-[#0A2463] font-black px-4 py-2.5 rounded-lg text-sm">🎯 Practise my weak topics</button>}
        </div>
        {s.weak.length ? <div className="mt-2">{s.weak.slice(0, 10).map(t => <Bar key={t.key} label={t.topic} sub={`${t.subject} • ${t.score}/${t.total}`} pct={t.pct} onClick={() => onStudyTopic(t.subject, t.topic)} action="Practise" />)}</div>
          : <p className="text-xs text-gray-500 mt-2">No weak topics right now. 🎉</p>}
      </div>

      {s.strong.length > 0 && (
        <div className="bg-white rounded-2xl p-5 shadow-sm border border-green-100">
          <h3 className="font-black text-green-700" style={DISPLAY}>💪 Strong topics</h3>
          <p className="text-[11px] text-gray-500">Topics at {STRONG_FROM}% or more.</p>
          <div className="mt-2">{s.strong.slice(0, 8).map(t => <Bar key={t.key} label={t.topic} sub={`${t.subject} • ${t.score}/${t.total}`} pct={t.pct} />)}</div>
        </div>
      )}

      {s.topicList.length > 0 && (
        <div className="bg-white rounded-2xl p-5 shadow-sm border">
          <div className="flex justify-between items-center">
            <h3 className="font-black text-[#0A2463]" style={DISPLAY}>Every topic you have tried</h3>
            <button onClick={() => setShowAll(v => !v)} className="text-xs font-bold text-[#0A2463] underline">{showAll ? 'Hide' : `Show (${s.topicList.length})`}</button>
          </div>
          {showAll && Object.entries(bySubject).map(([sub, ts]) => (
            <div key={sub} className="mt-3">
              <p className="text-[11px] font-black text-[#B8860B] tracking-widest">{sub.toUpperCase()}</p>
              {ts.sort((a, b) => a.pct - b.pct).map(t => <Bar key={t.key} label={t.topic} sub={`${t.score}/${t.total}`} pct={t.pct} onClick={() => onStudyTopic(t.subject, t.topic)} action="Practise" />)}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
