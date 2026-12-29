'use client'
// GROWTH + ENGAGEMENT (Dec 15). Needs supabase-setup.sql section 24 and the react-icons package (npm install react-icons).
//   StreakCard        Home: study streak (days in a row), this week, level + XP, newest badges
//   BadgesPanel       My Progress: every badge, earned or locked, with how to earn it
//   InviteCard        Home + My Profile: invite friends; 7 free Premium days when a friend finishes their first test
//   claimReferral     Dashboard: links a new student to the friend who invited them (code from sign-up or ?ref= link)
//   SchoolParentCard  My Profile: school (for the school leaderboard) + parent's email/WhatsApp + weekly report switch
//   ParentReportButton  My Progress + My Profile: sends this week's report to the parent on WhatsApp (one tap)
//   GroupBoards       Leaderboards: States and Schools ranked by their students' best JAMB scores (totals only, no names)
// Everything fails quietly: offline, or before the SQL is run, the cards simply show less.
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { jambScore, isCbtMode } from './jambScore'
import { DISPLAY } from './fonts'
import { FaWhatsapp } from 'react-icons/fa6'
import {
  LuFlame, LuTrophy, LuMedal, LuAward, LuCrown, LuZap, LuStar, LuBrain, LuUsers, LuGift, LuCopy, LuCheck, LuLock,
  LuMapPin, LuSchool, LuTarget, LuBookOpen, LuGraduationCap, LuCalendarCheck, LuLightbulb, LuSpellCheck, LuMountain,
  LuRocket, LuSend, LuInfo, LuChevronRight,
} from 'react-icons/lu'

const GOLD = '#D4AF37'
const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v ?? d } catch { return d } }
const errText = e => String(e?.message || e || 'Something went wrong').replace(/^.*?ERROR:\s*/, '')
const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

// true once the page is running in the browser (localStorage and the clock are only read after this)
export function useMounted() { const [m, setM] = useState(false); useEffect(() => setM(true), []); return m }

// ---------- streak ----------
// The server (user_days) is the real record, shared by all the student's phones. The phone also keeps its own record
// (eet_days + exam history + Question/Word of the Day), so the streak still shows before the SQL is run, offline,
// or for days studied before the server started counting. Whichever is higher wins.
const lagosDay = (t = Date.now()) => new Date(t + 3600e3).toISOString().slice(0, 10)
export function rememberDay() {
  try {
    const d = read('eet_days', []), t = lagosDay()
    const list = Array.isArray(d) ? d : []
    if (!list.includes(t)) { list.push(t); while (list.length > 400) list.shift(); localStorage.setItem('eet_days', JSON.stringify(list)) }
  } catch {}
}
export function localStreak() {
  const days = new Set()
  const add = x => { if (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x)) days.add(x) }
  const d = read('eet_days', []); if (Array.isArray(d)) d.forEach(add)
  const res = read('eet_results', []); if (Array.isArray(res)) res.forEach(r => { const id = Number(r?.id); if (id > 1.5e12) days.add(lagosDay(id)) })
  const q = read('eet_qotd', {}); add(q.last); add(q.date)
  const w = read('eet_wotd', {}); add(w?.quiz?.date)
  const day = i => lagosDay(Date.now() - i * 864e5)
  const today = days.has(day(0))
  let current = 0
  for (let i = today ? 0 : 1; days.has(day(i)); i++) current++
  const sorted = [...days].sort()
  let best = 0, run = 0, prev = null
  for (const x of sorted) { run = prev && (Date.parse(x) - Date.parse(prev)) === 864e5 ? run + 1 : 1; best = Math.max(best, run); prev = x }
  return { current, best: Math.max(best, current), total: days.size, today, week: Array.from({ length: 7 }, (_, i) => days.has(day(6 - i))) }
}
const mergeStreak = (a, b) => {
  if (!a) return b; if (!b) return a
  const w = Array.from({ length: 7 }, (_, i) => !!(a.week?.[i] || b.week?.[i]))
  return { current: Math.max(a.current || 0, b.current || 0), best: Math.max(a.best || 0, b.best || 0), total: Math.max(a.total || 0, b.total || 0), today: !!(a.today || b.today), week: w }
}
export function useStreak() {
  const [s, setS] = useState(null)
  useEffect(() => {
    let alive = true
    setS(localStreak())
    supabase.rpc('my_streak').then(r => { if (alive && !r.error && r.data) setS(mergeStreak(r.data, localStreak())) }, () => {})
    const on = e => setS(mergeStreak(e?.detail || null, localStreak()))
    window.addEventListener('eet-streak', on)
    return () => { alive = false; window.removeEventListener('eet-streak', on) }
  }, [])
  return s
}

// ---------- badges + levels ----------
// THE LEVEL LADDER (all levels are shown on /levels). The first six keep their old XP so nobody drops a level.
export const LEVEL_LIST = [
  { xp: 0, name: 'Aspirant', icon: '🌱', tag: 'Every champion starts here.' },
  { xp: 300, name: 'Learner', icon: '📘', tag: 'You have started the journey.' },
  { xp: 900, name: 'Scholar', icon: '🎓', tag: 'Reading is now a habit.' },
  { xp: 2000, name: 'Achiever', icon: '🏅', tag: 'Your hard work is showing.' },
  { xp: 4000, name: 'Elite', icon: '💎', tag: 'Among the most serious students.' },
  { xp: 8000, name: 'Erudite Legend', icon: '🦅', tag: 'A true Erudite Elite.' },
  { xp: 12000, name: 'Grand Scholar', icon: '📜', tag: 'Few students ever get here.' },
  { xp: 18000, name: 'Master', icon: '🧠', tag: 'You know your syllabus inside out.' },
  { xp: 26000, name: 'Grandmaster', icon: '♛', tag: 'Ready for any question JAMB brings.' },
  { xp: 36000, name: 'JAMB Champion', icon: '🏆', tag: 'The 300+ mindset.' },
  { xp: 50000, name: 'Hall of Fame', icon: '👑', tag: 'The very top. Legendary.' },
]
// how XP is earned (shown on /levels and under the badges)
export const XP_RULES = [
  ['Each question answered (any mode: Study, Topic, Quick, Exam, Mock, games)', 5],
  ['Each day you study (streak day)', 25],
  ['Each badge earned', 100],
  ['Each Question of the Day answered', 10],
  ['Each Word of the Day learnt', 5],
  ['Each trivia question answered correctly', 1],
]
const LEVELS = LEVEL_LIST.map(l => [l.xp, l.name])
export function levelOf(xp) {
  let i = 0
  while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1][0]) i++
  const [from, name] = LEVELS[i]
  const to = LEVELS[i + 1]?.[0] ?? from
  return { n: i + 1, name, xp, from, to, pct: to > from ? Math.min(100, Math.round((xp - from) / (to - from) * 100)) : 100, next: LEVELS[i + 1]?.[1] || null }
}

// local = false on the very first render, so the server's HTML and the phone's first render match (no hydration error)
export function computeBadges({ results = /** @type {any[]} */ ([]), streak = /** @type {any} */ (null), profile = /** @type {any} */ (null), referral = /** @type {any} */ (null), local = true }) {
  const qotd = local ? read('eet_qotd', {}) : {}, wotd = local ? read('eet_wotd', { days: [] }) : { days: [] }
  const questions = results.reduce((a, r) => a + (r.total || 0), 0)
  const cbt = results.filter(r => isCbtMode(r.mode))
  const bestJamb = cbt.length ? Math.max(...cbt.map(r => jambScore(r.per, r.score, r.total))) : 0
  const subjects = new Set(results.flatMap(r => Object.keys(r.per || {})))
  const bestStreak = Math.max(streak?.best || 0, qotd.best || 0, qotd.streak || 0)
  const words = wotd.days?.length || 0
  const B = (id, Icon, name, how, got, tone = 'gold') => ({ id, Icon, name, how, got: !!got, tone })
  const list = [
    B('first', LuRocket, 'First Step', 'Finish your first test', results.length >= 1, 'blue'),
    B('streak3', LuFlame, 'Hat-trick', 'Study 3 days in a row', bestStreak >= 3, 'orange'),
    B('streak7', LuFlame, 'On Fire', 'Study 7 days in a row', bestStreak >= 7, 'orange'),
    B('streak30', LuCrown, 'Unstoppable', 'Study 30 days in a row', bestStreak >= 30, 'orange'),
    B('q100', LuTarget, 'Century', 'Answer 100 questions', questions >= 100, 'blue'),
    B('q1000', LuZap, 'Thousand Club', 'Answer 1,000 questions', questions >= 1000, 'blue'),
    B('q5000', LuMountain, 'Question Mountain', 'Answer 5,000 questions', questions >= 5000, 'blue'),
    B('mock', LuGraduationCap, 'Mock Master', 'Finish a full JAMB mock', results.some(r => r.mode === 'mock'), 'navy'),
    B('j200', LuMedal, '200 Club', 'Score 200+ in a JAMB-style paper', bestJamb >= 200, 'gold'),
    B('j250', LuAward, '250 Club', 'Score 250+ in a JAMB-style paper', bestJamb >= 250, 'gold'),
    B('j300', LuTrophy, '300 Club', 'Score 300+ in a JAMB-style paper', bestJamb >= 300, 'gold'),
    B('allround', LuBookOpen, 'All-Rounder', 'Practise 4 different subjects', subjects.size >= 4, 'navy'),
    B('qotd7', LuLightbulb, 'Daily Thinker', 'Answer 7 Questions of the Day', (qotd.total || 0) >= 7, 'green'),
    B('words30', LuSpellCheck, 'Word Smith', 'Learn 30 Words of the Day', words >= 30, 'green'),
    B('days50', LuCalendarCheck, 'Committed', 'Study on 50 different days', (streak?.total || 0) >= 50, 'green'),
    B('school', LuSchool, 'School Pride', 'Add your school on My Profile', !!profile?.school, 'navy'),
    B('invite', LuUsers, 'Team Player', 'Invite a friend who joins', (referral?.invited || 0) >= 1, 'blue'),
  ]
  const earned = list.filter(b => b.got).length
  const trivia = local ? read('eet_trivia', {}) : {}
  const xp = questions * 5 + (streak?.total || 0) * 25 + earned * 100 + (qotd.total || 0) * 10 + words * 5 + (Number(trivia.correct) || 0)
  return { list, earned, xp, level: levelOf(xp), bestJamb, questions }
}
const TONE = {
  gold: 'from-[#F5D76E] to-[#D4AF37] text-[#0A2463]', orange: 'from-orange-400 to-red-500 text-white',
  blue: 'from-sky-400 to-[#1E4DB5] text-white', navy: 'from-[#1E4DB5] to-[#0A2463] text-[#F5D76E]', green: 'from-emerald-400 to-emerald-600 text-white',
}
function BadgeIcon({ b, size = 'w-12 h-12' }) {
  const { Icon } = b
  return b.got
    ? <span className={`${size} shrink-0 rounded-2xl bg-gradient-to-br ${TONE[b.tone]} flex items-center justify-center shadow-md`}><Icon className="w-1/2 h-1/2" aria-hidden="true" /></span>
    : <span className={`${size} shrink-0 rounded-2xl bg-gray-100 text-gray-300 flex items-center justify-center border border-dashed border-gray-300`}><LuLock className="w-2/5 h-2/5" aria-hidden="true" /></span>
}

export function StreakCard({ results = /** @type {any[]} */ ([]), profile = /** @type {any} */ (null), onBadges }) {
  const streak = useStreak()
  const mounted = useMounted()
  const b = useMemo(() => mounted ? computeBadges({ results, streak, profile }) : computeBadges({ results: [], profile, local: false }), [mounted, results, streak, profile])
  const cur = streak?.current || 0
  const week = streak?.week || []
  const t = mounted ? new Date() : new Date(0)
  const letters = Array.from({ length: 7 }, (_, i) => DAY_LETTERS[(t.getDay() - 6 + i + 7) % 7])
  const recent = b.list.filter(x => x.got).slice(-4).reverse()
  // evening and not studied yet: "save your streak" warning (from 6 pm; red from 10 pm)
  const hr = mounted ? t.getHours() : 0
  const danger = mounted && streak && !streak.today && hr >= 18
  return (
    <div className="rounded-2xl bg-white border shadow-sm overflow-hidden">
      {danger && <a href="/study-mode" className={`block px-4 py-2 text-xs font-black text-white ${hr >= 22 ? 'bg-red-600 animate-pulse' : 'bg-[#0A2463]'}`}>
        {cur ? `${hr >= 22 ? '🚨' : '🔥'} Save your ${cur}-day streak! ${hr >= 22 ? `Only ${24 - hr === 1 ? 'minutes' : (24 - hr) + ' hours'} left today.` : 'You haven\u2019t studied today.'} Tap to practise →`
             : `📚 Today isn\u2019t over! Answer a few questions to start your streak →`}
      </a>}
      <div className="grid grid-cols-1">
        <div className="p-4 flex items-center gap-3 text-white" style={{ background: 'linear-gradient(135deg,#F97316,#DC2626)' }}>
          <span className="w-14 h-14 rounded-2xl bg-white/15 flex items-center justify-center"><LuFlame className={`w-8 h-8 ${cur ? 'text-yellow-200' : 'text-white/80'}`} aria-hidden="true" /></span>
          <div>
            <p className="text-3xl font-black leading-none">{cur}<span className="text-sm font-bold ml-1">day{cur === 1 ? '' : 's'}</span></p>
            <p className="text-[11px] text-white/85 mt-1">{streak?.today ? 'Studied today. Streak safe!' : cur ? 'Study today to keep your streak' : 'Study today to start a streak'}</p>
            <div className="flex gap-1 mt-2" aria-label="This week">
              {letters.map((l, i) => <span key={i} title={week[i] ? 'Studied' : 'No study'} className={`w-5 h-5 rounded-md text-[9px] font-black flex items-center justify-center ${week[i] ? 'bg-yellow-300 text-red-700' : 'bg-white/15 text-white/70'}`}>{l}</span>)}
            </div>
          </div>
        </div>
        <div className="p-4 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-black tracking-widest text-[#B8860B]">LEVEL {b.level.n}</p>
            <p className="text-[11px] text-gray-500">{b.xp.toLocaleString()} XP</p>
          </div>
          <p className="font-black text-[#0A2463] text-lg leading-tight" style={DISPLAY}>{b.level.name}</p>
          <div className="w-full h-2 rounded-full bg-gray-100 mt-2 overflow-hidden"><div className="h-2 rounded-full" style={{ width: `${b.level.pct}%`, background: `linear-gradient(90deg,#F5D76E,${GOLD})` }} /></div>
          <p className="text-[10px] text-gray-500 mt-1">{b.level.next ? `${(b.level.to - b.xp).toLocaleString()} XP to ${b.level.next}` : 'Top level reached!'} · <a href="/levels" className="font-black text-[#0A2463] underline">See all {LEVEL_LIST.length} levels</a></p>
          <div className="flex items-center gap-2 mt-3">
            {recent.length ? recent.map(x => <span key={x.id} title={x.name}><BadgeIcon b={x} size="w-9 h-9" /></span>) : <span className="text-[11px] text-gray-500">Finish a test to earn your first badge.</span>}
            <button onClick={onBadges} className="ml-auto text-xs font-black text-[#0A2463] inline-flex items-center gap-0.5 hover:underline">{b.earned}/{b.list.length} badges<LuChevronRight className="w-4 h-4" aria-hidden="true" /></button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function BadgesPanel({ results = /** @type {any[]} */ ([]), profile = /** @type {any} */ (null) }) {
  const streak = useStreak()
  const [referral, setReferral] = useState(null)
  useEffect(() => { supabase.rpc('my_referral').then(r => { if (!r.error) setReferral(r.data) }, () => {}) }, [])
  const mounted = useMounted()
  const b = useMemo(() => mounted ? computeBadges({ results, streak, profile, referral }) : computeBadges({ results: [], profile, local: false }), [mounted, results, streak, profile, referral])
  return (
    <div className="mt-4 bg-white rounded-2xl p-5 shadow-sm border">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <p className="text-[11px] font-black tracking-widest text-[#B8860B]">ACHIEVEMENTS</p>
          <h2 className="font-black text-[#0A2463] text-lg" style={DISPLAY}>My badges · {b.earned}/{b.list.length}</h2>
        </div>
        <div className="text-right">
          <p className="text-xs font-black text-[#0A2463]">Level {b.level.n}: {b.level.name}</p>
          <p className="text-[11px] text-gray-500">{b.xp.toLocaleString()} XP · best streak {streak?.best || 0} day{(streak?.best || 0) === 1 ? '' : 's'}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 mt-4">
        {b.list.map(x => (
          <div key={x.id} className={`flex items-center gap-3 rounded-xl p-2.5 border ${x.got ? 'bg-[#FFFBEA] border-[#F3E7B5]' : 'bg-gray-50 border-gray-100'}`}>
            <BadgeIcon b={x} />
            <div className="min-w-0"><p className={`text-xs font-black ${x.got ? 'text-[#0A2463]' : 'text-gray-500'}`}>{x.name}</p><p className="text-[10px] text-gray-500 leading-snug">{x.how}</p></div>
          </div>
        ))}
      </div>
      <p className="text-[10px] text-gray-400 mt-3">XP: 5 per question answered, 25 per study day, 100 per badge, 10 per Question of the Day, 5 per Word of the Day, 1 per correct trivia answer. <a href="/levels" className="font-black text-[#0A2463] underline">See all {LEVEL_LIST.length} levels →</a></p>
    </div>
  )
}

// ---------- invite a friend ----------
const siteOrigin = () => (process.env.NEXT_PUBLIC_SITE_URL || (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/+$/, '')
export function InviteCard({ compact = false }) {
  const [r, setR] = useState(null)
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => { supabase.rpc('my_referral').then(x => { if (x.error) setErr(errText(x.error)); else setR(x.data) }, e => setErr(errText(e))) }, [])
  const link = r?.code ? `${siteOrigin()}/?ref=${r.code}` : ''
  const msg = `I'm preparing for JAMB on the Erudite TestHub app: real JAMB-style mocks, full lesson notes for all 13 subjects, and daily practice. Join me with my invite code ${r?.code || ''}: ${link}`
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch {} }
  if (err && !r) { if (typeof console !== 'undefined') console.warn('Invite card hidden: ' + err + ' (run supabase-setup.sql section 24)'); return null }   // SQL not run yet: hide quietly
  return (
    <div className="rounded-2xl p-4 text-white shadow-xl border border-[#D4AF37]/50 relative overflow-hidden" style={{ background: 'linear-gradient(135deg,#0A2463,#1E4DB5)' }}>
      <span className="absolute -top-10 -right-10 w-32 h-32 rounded-full blur-3xl opacity-40" style={{ background: GOLD }} />
      <div className="relative flex items-start gap-3">
        <span className="w-12 h-12 shrink-0 rounded-2xl flex items-center justify-center text-[#0A2463] shadow" style={{ background: `linear-gradient(135deg,#F5D76E,${GOLD})` }}><LuGift className="w-6 h-6" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="font-black text-lg leading-tight" style={DISPLAY}>Invite friends, earn free Premium</p>
          <p className="text-xs text-white/80 mt-1">You get <b className="text-[#F5D76E]">7 free Premium days</b> for every friend who signs up with your code and finishes their first test, and <b className="text-[#F5D76E]">20% cash commission</b> when they buy Premium.</p>
        </div>
      </div>
      <div className="relative mt-3 flex items-center gap-2 flex-wrap">
        <span className="font-mono font-black tracking-[0.25em] text-lg bg-white/10 border border-white/25 rounded-xl px-3 py-1.5">{r?.code || '······'}</span>
        <a href={r?.code ? `https://wa.me/?text=${encodeURIComponent(msg)}` : undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!r?.code}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-black bg-[#25D366] hover:bg-[#1EBE5B]"><FaWhatsapp className="w-4 h-4" aria-hidden="true" />Share on WhatsApp</a>
        <button onClick={copy} disabled={!link} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-white/10 border border-white/25 hover:bg-white/20">
          {copied ? <LuCheck className="w-4 h-4" aria-hidden="true" /> : <LuCopy className="w-4 h-4" aria-hidden="true" />}{copied ? 'Copied' : 'Copy link'}</button>
      </div>
      <a href="/referrals" className="relative mt-3 inline-block text-xs font-black text-[#F5D76E] underline">💰 See my friends and earnings →</a>
      {!compact && <p className="relative text-[11px] text-white/75 mt-3">{r ? `${r.invited} friend${r.invited === 1 ? '' : 's'} joined · ${r.rewarded} finished a test · ${r.days} free day${r.days === 1 ? '' : 's'} earned` : 'Loading…'} <span className="text-white/50">(up to 10 rewards a year)</span></p>}
    </div>
  )
}

// Links a brand-new student to the friend who invited them. The code comes from the sign-up form (user_metadata.ref)
// or from an invite link (/?ref=CODE, saved by the login page in localStorage eet_ref). Runs once per account.
export async function claimReferral(user) {
  try {
    if (!user?.id) return
    const doneKey = 'eet_ref_done_' + user.id
    if (localStorage.getItem(doneKey)) return
    const code = String(user.user_metadata?.ref || localStorage.getItem('eet_ref') || '').trim()
    if (!code) return
    const r = await supabase.rpc('claim_referral', { p_code: code })
    if (r.error) return                       // offline or SQL not run: try again next time
    localStorage.setItem(doneKey, String(r.data || 'done'))
    localStorage.removeItem('eet_ref')
  } catch {}
}

// ---------- parent report ----------
const lastWeek = results => results.filter(r => Number(r.id) > Date.now() - 7 * 86400000)
export function weeklyReportText(results = [], name = '', streak = null) {
  const w = lastWeek(results)
  const qs = w.reduce((a, r) => a + (r.total || 0), 0), right = w.reduce((a, r) => a + (r.score || 0), 0)
  const cbt = w.filter(r => isCbtMode(r.mode)).map(r => jambScore(r.per, r.score, r.total))
  const per = {}
  w.forEach(r => Object.entries(r.per || {}).forEach(([s, v]) => { per[s] = per[s] || { s: 0, t: 0 }; per[s].s += v.score || 0; per[s].t += v.total || 0 }))
  const subj = Object.entries(per).filter(([, v]) => v.t).map(([s, v]) => `• ${s}: ${Math.round(v.s / v.t * 100)}% (${v.s}/${v.t})`).join('\n')
  const first = (name || 'Your child').split(' ')[0]
  return [
    `📊 *Weekly JAMB progress report: ${name || 'Student'}*`,
    `_Erudite Elite Tutors CBT app · last 7 days_`, '',
    `📝 Tests and practice: ${w.length}`,
    `❓ Questions answered: ${qs}${qs ? ` (${Math.round(right / qs * 100)}% correct)` : ''}`,
    cbt.length ? `🎯 JAMB-style score: best ${Math.max(...cbt)}/400, average ${Math.round(cbt.reduce((a, b) => a + b, 0) / cbt.length)}/400` : '🎯 No full JAMB-style paper this week',
    `🔥 Study streak: ${streak?.current || 0} day${(streak?.current || 0) === 1 ? '' : 's'} in a row`,
    subj ? `\n*By subject*\n${subj}` : '',
    '', w.length ? `${first} is putting in the work. Please encourage them to keep going!` : `${first} did not practise this week. A short daily practice makes a big difference before JAMB.`,
  ].filter(x => x !== '').join('\n')
}
const waNumber = p => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('0')) d = '234' + d.slice(1); return d.length >= 10 ? d : '' }

export function ParentReportButton({ results = /** @type {any[]} */ ([]), profile = /** @type {any} */ (null), name = '' }) {
  const streak = useStreak()
  const to = waNumber(profile?.parent_phone)
  const text = weeklyReportText(results, name || profile?.full_name, streak)
  return (
    <a href={`https://wa.me/${to}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer"
      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-black bg-[#25D366] hover:bg-[#1EBE5B] text-white">
      <FaWhatsapp className="w-5 h-5" aria-hidden="true" />{to ? 'Send weekly report to my parent' : 'Send my weekly report on WhatsApp'}</a>
  )
}

export function SchoolParentCard({ profile = /** @type {any} */ (null), results = /** @type {any[]} */ ([]), onSaved }) {
  const [f, setF] = useState({ school: '', email: '', phone: '', report: false })
  const [schools, setSchools] = useState([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  useEffect(() => { if (profile) setF({ school: profile.school || '', email: profile.parent_email || '', phone: profile.parent_phone || '', report: !!profile.parent_report }) }, [profile])
  useEffect(() => {
    const q = f.school.trim()
    const t = setTimeout(() => { supabase.rpc('school_list', { p_search: q }).then(r => { if (!r.error) setSchools(r.data || []) }, () => {}) }, 300)
    return () => clearTimeout(t)
  }, [f.school])
  const save = async () => {
    setBusy(true); setMsg('')
    const r = await supabase.rpc('set_my_extras', { p_school: f.school, p_parent_email: f.email, p_parent_phone: f.phone, p_parent_report: f.report }).then(x => x, e => ({ error: e }))
    if (r.error) setMsg('❌ ' + errText(r.error))
    else { setMsg('✅ Saved.'); onSaved && onSaved() }
    setBusy(false)
  }
  return (
    <div className="bg-white rounded-2xl border p-5 space-y-3">
      <p className="font-black text-[#0A2463] text-lg" style={DISPLAY}>School &amp; parent</p>
      <label className="block text-xs font-bold text-gray-600"><span className="inline-flex items-center gap-1.5"><LuSchool className="w-4 h-4" aria-hidden="true" />Your secondary school</span> <span className="font-normal text-gray-400">(puts your school on the School Leaderboard)</span>
        <input list="eet-schools" value={f.school} maxLength={80} onChange={e => setF({ ...f, school: e.target.value })} placeholder="e.g. Kings College, Lagos" className="w-full border rounded-lg px-3 py-2.5 mt-1 text-sm font-normal" />
        <datalist id="eet-schools">{schools.map(s => <option key={s.name} value={s.name} />)}</datalist></label>
      <p className="text-[11px] text-gray-500 -mt-1">Pick your school from the list when it shows, so everyone from your school is counted together.</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block text-xs font-bold text-gray-600">Parent's email
          <input type="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} placeholder="parent@email.com" className="w-full border rounded-lg px-3 py-2.5 mt-1 text-sm font-normal" /></label>
        <label className="block text-xs font-bold text-gray-600">Parent's WhatsApp number
          <input value={f.phone} inputMode="tel" onChange={e => setF({ ...f, phone: e.target.value })} placeholder="0803 123 4567" className="w-full border rounded-lg px-3 py-2.5 mt-1 text-sm font-normal" /></label>
      </div>
      <label className="flex items-start gap-2 text-sm font-bold text-[#0A2463]">
        <input type="checkbox" checked={f.report} onChange={e => setF({ ...f, report: e.target.checked })} className="w-4 h-4 mt-0.5" />
        <span>Send my parent a weekly progress report <span className="block text-[11px] font-normal text-gray-500">Every Sunday evening by email: tests taken, questions answered, JAMB-style scores, study streak and subject scores. You can also send it on WhatsApp any time with the button below.</span></span></label>
      {msg && <p className="text-xs font-bold text-[#0A2463]">{msg}</p>}
      <div className="flex gap-2 flex-wrap">
        <button disabled={busy} onClick={save} className="bg-[#0A2463] text-white font-black px-5 py-2.5 rounded-xl text-sm disabled:opacity-50">{busy ? 'Saving…' : 'Save'}</button>
        <ParentReportButton results={results} profile={{ ...(profile || {}), parent_phone: f.phone }} />
      </div>
    </div>
  )
}

// ---------- school + state leaderboards ----------
export function GroupBoards({ profile = /** @type {any} */ (null), onProfile }) {
  const [kind, setKind] = useState('state')
  const [days, setDays] = useState(30)
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let alive = true; setRows(null); setErr('')
    supabase.rpc('leaderboard_groups', { p_kind: kind, p_days: days }).then(r => { if (!alive) return; if (r.error) setErr(errText(r.error)); else setRows(r.data || []) }, e => alive && setErr(errText(e)))
    return () => { alive = false }
  }, [kind, days])
  const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, '')
  const mine = kind === 'school' ? norm(profile?.school) : norm(profile?.state)
  const medal = i => i === 0 ? 'from-[#F5D76E] to-[#D4AF37] text-[#0A2463]' : i === 1 ? 'from-gray-200 to-gray-400 text-gray-800' : i === 2 ? 'from-amber-500 to-amber-700 text-white' : 'from-[#F5F7FF] to-[#E6EBFA] text-[#0A2463]'
  return (
    <div className="mt-4 bg-white rounded-2xl p-5 shadow-sm border">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="font-black text-[#0A2463] text-lg" style={DISPLAY}>{kind === 'school' ? 'Top schools' : 'Top states'}</h2>
        <div className="flex gap-1.5">
          {[['state', 'States', LuMapPin], ['school', 'Schools', LuSchool]].map(([k, l, I]) => (
            <button key={k} onClick={() => setKind(k)} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black border ${kind === k ? 'bg-[#0A2463] text-white border-[#0A2463]' : 'bg-white text-[#0A2463]'}`}><I className="w-3.5 h-3.5" aria-hidden="true" />{l}</button>))}
          <select value={days} onChange={e => setDays(Number(e.target.value))} className="border rounded-full px-2 text-xs font-bold bg-white" aria-label="Period">
            <option value={30}>Last 30 days</option><option value={90}>Last 3 months</option><option value={365}>Last 12 months</option>
          </select>
        </div>
      </div>
      <p className="text-[11px] text-gray-500 mt-1">Ranked by the average of each student's best JAMB-style score (Full Mock, Exam Mode, Monthly Assessment). Only totals are shown, never names. A school needs 3 students, a state 2.</p>
      {kind === 'school' && !profile?.school && (
        <button onClick={onProfile} className="mt-3 w-full text-left rounded-xl p-3 bg-[#FFF8DC] border border-[#D4AF37] text-xs font-bold text-[#0A2463] inline-flex items-center gap-2"><LuInfo className="w-4 h-4 shrink-0" aria-hidden="true" />Add your school on My Profile to put it on this board.<LuChevronRight className="w-4 h-4 ml-auto" aria-hidden="true" /></button>)}
      <div className="mt-3 space-y-2">
        {err ? <p className="text-xs text-gray-500 py-6 text-center">The leaderboard is not available right now.</p>
          : rows === null ? <p className="text-xs text-gray-500 py-6 text-center">Loading…</p>
          : !rows.length ? <p className="text-xs text-gray-500 py-6 text-center">No {kind === 'school' ? 'school' : 'state'} has enough students with JAMB-style scores yet. Take a Full Mock to get yours on the board!</p>
          : rows.map((g, i) => {
            const me = mine && norm(g.name) === mine
            return (
              <div key={g.name + i} className={`flex items-center gap-3 rounded-xl p-3 border ${me ? 'border-[#D4AF37] bg-[#FFFBEA]' : 'border-gray-100'}`}>
                <span className={`w-9 h-9 shrink-0 rounded-xl bg-gradient-to-br ${medal(i)} flex items-center justify-center font-black text-sm`}>{i < 3 ? <LuTrophy className="w-4 h-4" aria-label={`Rank ${i + 1}`} /> : i + 1}</span>
                <div className="min-w-0 flex-1"><p className="font-bold text-sm text-[#0A2463] truncate">{g.name}{me && <span className="ml-2 text-[10px] font-black bg-[#0A2463] text-white px-2 py-0.5 rounded-full align-middle">YOURS</span>}</p>
                  <p className="text-[11px] text-gray-500">{g.students} student{g.students === 1 ? '' : 's'} · top score {g.top_score}</p></div>
                <p className="text-right"><span className="text-xl font-black text-[#0A2463]">{g.avg_score}</span><span className="block text-[10px] text-gray-400 -mt-0.5">avg /400</span></p>
              </div>)
          })}
      </div>
    </div>
  )
}

// "🔥 Streak saver reminders" switch (supabase-setup.sql section 28). Phone notifications at 10 pm, 11 pm,
// 11:30 pm and 11:50 pm on days the student has not studied. Needs phone notifications switched on (PushToggle).
export function StreakAlertsToggle({ profile = /** @type {any} */ (null), onSaved = /** @type {any} */ (null) }) {
  const [on, setOn] = useState(true)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  useEffect(() => {
    if (profile) { setOn(profile.streak_alerts !== false); return }
    // no profile passed: read my own setting
    supabase.auth.getUser().then(({ data }) => {
      const id = data?.user?.id; if (!id) return
      supabase.from('profiles').select('streak_alerts').eq('id', id).maybeSingle()
        .then(({ data: p }) => { if (p) setOn(p.streak_alerts !== false) }, () => {})
    })
  }, [profile])
  const change = async (v) => {
    setBusy(true); setMsg(''); setOn(v)
    const { error } = await supabase.rpc('set_my_streak_alerts', { p_on: v })
    setBusy(false)
    if (error) { setOn(!v); setMsg(/function|schema/i.test(error.message) ? 'Not ready yet: your tutor must update the app database.' : error.message) }
    else { setMsg(v ? 'Streak reminders are ON 🔥' : 'Streak reminders are off.'); onSaved?.() }
  }
  return (
    <label className="flex items-start gap-2 text-sm font-bold text-[#0A2463]">
      <input type="checkbox" checked={on} disabled={busy} onChange={e => change(e.target.checked)} className="w-4 h-4 mt-0.5" />
      <span>🔥 Remind me to save my streak
        <span className="block text-[11px] font-normal text-gray-500">On days you haven't studied, your phone reminds you at 10 pm, 11 pm, 11:30 pm and 11:50 pm. Needs phone notifications on.</span>
        {msg && <span className="block text-[11px] text-[#B8860B]">{msg}</span>}
      </span>
    </label>
  )
}
