'use client'
// MY JAMB WRAPPED (Phase O) at /wrapped: story slides of the student's year of practice (tap to go on).
// Opens on NEXT_PUBLIC_WRAPPED_OPENS (after the UTME; default 16 May 2027). Before that students see a countdown;
// tutors and admins can preview. The last slide can be saved or shared as a picture (made on the phone, nothing uploaded).
// MONTHLY WRAPPED (Dec 29): /wrapped?month=YYYY-MM tells the same story for one month; it unlocks when the month ends.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'   // keeps students logged in when offline
import { FONT_CLASSES, DISPLAY } from '../components/fonts'
import { useProfile } from '../components/useProfile'
import { useStreak, computeBadges } from '../components/Engage'
import { WRAPPED_OPENS, WRAPPED_YEAR, wrappedOpen, countdownParts, buildWrapped, normaliseLocal, normaliseOnline, hourLabel, monthPeriod, monthStreak, prevMonthKey } from '../components/Wrapped'

const BG = [
  'linear-gradient(160deg,#1DB954,#0A2463)', 'linear-gradient(160deg,#F97316,#DC2626)', 'linear-gradient(160deg,#7C3AED,#0A2463)',
  'linear-gradient(160deg,#0EA5E9,#1E3A8A)', 'linear-gradient(160deg,#D4AF37,#B45309)', 'linear-gradient(160deg,#EC4899,#7C3AED)',
  'linear-gradient(160deg,#10B981,#065F46)', 'linear-gradient(160deg,#0A2463,#000000)', 'linear-gradient(160deg,#F43F5E,#7C2D12)',
]
const SLIDE_MS = 7000

function CountUp({ to, run, suffix = '' }: { to: number; run: boolean; suffix?: string }) {
  const [v, setV] = useState(0)
  useEffect(() => {
    if (!run) { setV(0); return }
    let raf = 0; const t0 = performance.now(), dur = 1400
    const tick = (t: number) => { const p = Math.min(1, (t - t0) / dur); setV(Math.round(to * (1 - Math.pow(1 - p, 3)))); if (p < 1) raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [to, run])
  return <>{v.toLocaleString()}{suffix}</>
}

export default function WrappedPage() {
  const router = useRouter()
  const [user, setUser] = useState<any>(null)
  const prof = useProfile(user)
  const streak = useStreak()
  const [local, setLocal] = useState<any[]>([])
  const [online, setOnline] = useState<any[] | null>(null)
  const [community, setCommunity] = useState(0)
  const [now, setNow] = useState(0)
  const [i, setI] = useState(-1)                     // -1 = cover
  const [paused, setPaused] = useState(false)
  const [msg, setMsg] = useState('')
  const timer = useRef<any>(null)
  const [month, setMonth] = useState<any>(null)        // monthPeriod() for ?month=, null = the year's Wrapped
  useEffect(() => { setMonth(monthPeriod(new URLSearchParams(window.location.search).get('month') || '')) }, [])
  const title = month ? `${month.label} Wrapped` : `JAMB Wrapped ${WRAPPED_YEAR}`

  useEffect(() => {
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    supabase.auth.getSession().then(({ data }: any) => { const u = data.session?.user; if (!u) router.push('/'); else setUser(u) })
    try { setLocal(JSON.parse(localStorage.getItem('eet_results') || '[]')) } catch {}
    return () => clearInterval(t)
  }, [router])
  useEffect(() => {
    if (!user) return
    supabase.from('exam_results').select('mode, score, total, jamb_score, per_subject, duration_s, created_at').eq('user_id', user.id).order('created_at', { ascending: true }).limit(5000)
      .then(({ data, error }: any) => setOnline(error ? [] : data || []), () => setOnline([]))
    supabase.from('community_answers').select('id', { count: 'exact', head: true }).eq('user_id', user.id)
      .then(({ count }: any) => setCommunity(count || 0), () => {})
  }, [user])

  const staffPreview = ['teacher', 'admin', 'super_admin'].includes(prof.role)
  const open = now ? (month ? now >= month.end : wrappedOpen(now)) : false
  const opensAt = month ? month.end : WRAPPED_OPENS
  const w = useMemo(() => {
    if (!now) return null
    const a = normaliseLocal(local), b = normaliseOnline(online || [])
    let rows = b.length >= a.length ? b : a
    if (month) rows = rows.filter((r: any) => r.at >= month.start && r.at < month.end)
    const bd = computeBadges({ results: local, streak, profile: prof.profile })
    return buildWrapped({ rows, streak: month ? monthStreak(rows) : streak, xp: bd.xp, level: bd.level, badges: bd.earned, communityAnswers: month ? 0 : community })
  }, [now > 0, local, online, streak, prof.profile, community, month]) // eslint-disable-line react-hooks/exhaustive-deps
  const name = (prof.profile?.nickname || prof.profile?.full_name || user?.user_metadata?.full_name || 'Scholar').split(' ')[0]

  // ---------- slides ----------
  const slides = useMemo(() => {
    if (!w) return [] as { key: string; body: (run: boolean) => any }[]
    const S: { key: string; body: (run: boolean) => any }[] = []
    S.push({ key: 'hello', body: () => <>
      <p className="text-6xl">👋</p>
      <p className="text-3xl font-black mt-4 leading-tight" style={DISPLAY}>{name}, {month ? `what a ${month.short}!` : 'what a year.'}</p>
      <p className="text-lg text-white/85 mt-3">{month ? `Let’s look back at how hard you worked in ${month.label}.` : `Before you face your results, let’s look back at how hard you worked for ${WRAPPED_YEAR}.`}</p>
    </> })
    S.push({ key: 'questions', body: run => <>
      <p className="text-lg text-white/85">You answered</p>
      <p className="text-7xl font-black mt-2 tabular-nums"><CountUp to={w.questions} run={run} /></p>
      <p className="text-2xl font-black mt-1">questions</p>
      <p className="text-base text-white/85 mt-4">across {w.papers.toLocaleString()} practice sessions. You got <b>{w.accuracy}%</b> of them right.</p>
    </> })
    S.push({ key: 'hours', body: run => <>
      <p className="text-6xl">⏳</p>
      <p className="text-lg text-white/85 mt-3">You spent about</p>
      <p className="text-7xl font-black mt-1 tabular-nums"><CountUp to={Math.round(w.hours)} run={run} /></p>
      <p className="text-2xl font-black">hours practising</p>
      {w.longestMin > 0 && <p className="text-base text-white/85 mt-4">Your longest single session: <b>{w.longestMin} minutes</b>.</p>}
    </> })
    S.push({ key: 'days', body: run => <>
      <p className="text-6xl">🔥</p>
      <p className="text-lg text-white/85 mt-3">You showed up on</p>
      <p className="text-7xl font-black mt-1 tabular-nums"><CountUp to={w.studyDays} run={run} /></p>
      <p className="text-2xl font-black">different days</p>
      <p className="text-base text-white/85 mt-4">Your longest streak was <b>{w.bestStreak} day{w.bestStreak === 1 ? '' : 's'}</b> in a row. Your favourite day to study: <b>{w.topDay}</b>.</p>
    </> })
    if (w.mostPractised) S.push({ key: 'subjects', body: () => <>
      <p className="text-lg text-white/85">Your most practised subject</p>
      <p className="text-5xl font-black mt-2 leading-tight" style={DISPLAY}>{w.mostPractised.s}</p>
      <p className="text-base text-white/85 mt-1">{w.mostPractised.total.toLocaleString()} questions</p>
      <div className="mt-6 space-y-2 text-left">
        {w.subjects.slice(0, 5).map((x: any, k: number) => (
          <div key={x.s} className="flex items-center gap-3"><span className="w-6 font-black text-white/70">{k + 1}</span><span className="flex-1 font-bold truncate">{x.s}</span><span className="text-sm font-black">{x.pct}%</span></div>
        ))}
      </div>
      {w.best && w.best.s !== w.mostPractised.s && <p className="text-sm text-white/85 mt-4">Your strongest: <b>{w.best.s}</b> at {w.best.pct}% correct.</p>}
    </> })
    if (w.cbtCount) S.push({ key: 'jamb', body: run => <>
      <p className="text-lg text-white/85">Your score journey (out of 400)</p>
      <div className="flex items-end justify-center gap-4 mt-6">
        <div><p className="text-sm text-white/70">First CBT</p><p className="text-4xl font-black">{w.firstJamb}</p></div>
        <p className="text-3xl pb-1">➜</p>
        <div><p className="text-sm text-[#F5D76E] font-bold">Best ever</p><p className="text-6xl font-black text-[#F5D76E] tabular-nums"><CountUp to={w.bestJamb || 0} run={run} /></p></div>
      </div>
      {w.bestJamb != null && w.firstJamb != null && w.bestJamb > w.firstJamb && <p className="text-xl font-black mt-5">That’s +{w.bestJamb - w.firstJamb} marks of growth 📈</p>}
      <p className="text-base text-white/85 mt-3">{w.cbtCount} full CBT paper{w.cbtCount === 1 ? '' : 's'}{w.mocks ? `, including ${w.mocks} full mock${w.mocks === 1 ? '' : 's'}` : ''}.</p>
    </> })
    S.push({ key: 'time', body: () => <>
      <p className="text-6xl">{w.topHour >= 21 || w.topHour < 4 ? '🌙' : w.topHour < 9 ? '🌅' : w.topHour < 17 ? '☀️' : '🌆'}</p>
      <p className="text-lg text-white/85 mt-3">Your golden hour was</p>
      <p className="text-6xl font-black mt-1">{hourLabel(w.topHour)}</p>
      <p className="text-base text-white/85 mt-4">That’s when you answered the most questions.</p>
    </> })
    if (!month) S.push({ key: 'extras', body: () => <>
      <p className="text-2xl font-black" style={DISPLAY}>Beyond the syllabus</p>
      <div className="grid grid-cols-2 gap-3 mt-6 text-left">
        {[['📘', w.words, 'new words learnt'], ['❓', w.qotd, 'Questions of the Day'], ['🌍', w.trivia, 'trivia questions'], ['💬', w.communityAnswers, 'answers to other students']].map(([ic, n, l]) => (
          <div key={String(l)} className="bg-white/15 rounded-2xl p-3"><p className="text-2xl">{ic}</p><p className="text-3xl font-black">{Number(n).toLocaleString()}</p><p className="text-xs text-white/80">{l}</p></div>
        ))}
      </div>
    </> })
    S.push({ key: 'persona', body: () => <>
      <p className="text-lg text-white/85">Your study personality</p>
      <p className="text-8xl mt-4">{w.persona.icon}</p>
      <p className="text-4xl font-black mt-3 leading-tight" style={DISPLAY}>{w.persona.name}</p>
      <p className="text-base text-white/85 mt-3">{w.persona.line}</p>
      <p className="text-sm text-[#F5D76E] font-black mt-5">Level {w.level.n}: {w.level.name} • {w.xp.toLocaleString()} XP • {w.badges} badges</p>
    </> })
    S.push({ key: 'summary', body: () => <SummaryCard w={w} name={name} title={title} /> })
    if (month && !w.papers) return [S[0], { key: 'empty', body: () => <><p className="text-6xl">🌱</p><p className="text-2xl font-black mt-3" style={DISPLAY}>No practice saved in {month.label}</p><p className="text-white/85 mt-2">Start today and your next Monthly Wrapped will be full of numbers!</p></> }]
    return S
  }, [w, name, month, title])

  // auto-advance
  useEffect(() => {
    clearTimeout(timer.current)
    if (i < 0 || paused || i >= slides.length - 1) return
    timer.current = setTimeout(() => setI(x => x + 1), SLIDE_MS)
    return () => clearTimeout(timer.current)
  }, [i, paused, slides.length])

  const share = async () => {
    if (!w) return
    setMsg('')
    try {
      const blob = await drawCard(w, name, month ? month.label : String(WRAPPED_YEAR))
      const file = new File([blob], `my-jamb-wrapped-${month ? month.key : WRAPPED_YEAR}.png`, { type: 'image/png' })
      const nav: any = navigator
      if (nav.canShare?.({ files: [file] })) { await nav.share({ files: [file], title: `My ${title}`, text: `My ${title} on the Erudite TestHub app 🎁` }); return }
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000)
      setMsg('Saved to your downloads.')
    } catch (e: any) { if (e?.name !== 'AbortError') setMsg('Could not make the picture on this phone.') }
  }

  // ---------- locked (before the date) ----------
  if (now && !open && !staffPreview) {
    const c = countdownParts(opensAt - now)
    return (
      <div className={`${FONT_CLASSES} min-h-[100dvh] text-white flex flex-col items-center justify-center p-6 text-center`} style={{ background: BG[0] }}>
        <p className="text-7xl animate-bounce">🎁</p>
        <p className="text-[11px] font-black tracking-widest text-[#F5D76E] mt-4">{title.toUpperCase()}</p>
        <p className="text-3xl font-black mt-2 leading-tight max-w-md" style={DISPLAY}>{month ? `Your ${month.short} is being wrapped…` : 'Your year of practice is being wrapped…'}</p>
        <p className="text-white/80 mt-2 max-w-sm">{month ? `It unlocks when ${month.short} ends, on 1 ${month.next}.` : `It unlocks after the ${WRAPPED_YEAR} UTME, on ${new Date(WRAPPED_OPENS).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}.`}</p>
        <div className="flex gap-2 mt-6">
          {([['d', 'days'], ['h', 'hours'], ['m', 'min'], ['s', 'sec']] as const).map(([k, l]) => (
            <div key={k} className="bg-black/25 rounded-2xl px-3 py-2 min-w-[64px]"><p className="text-3xl font-black tabular-nums">{String((c as any)[k]).padStart(2, '0')}</p><p className="text-[10px] text-white/70">{l}</p></div>
          ))}
        </div>
        {w && <p className="mt-6 text-sm text-white/85 max-w-sm">So far: <b>{w.questions.toLocaleString()}</b> questions and <b>{w.studyDays}</b> study days. Keep going; every question makes your Wrapped bigger! 💪</p>}
        {month && <button onClick={() => { window.location.href = `/wrapped?month=${prevMonthKey(month.start + 864e5)}` }} className="mt-4 text-sm font-black underline">Open last month’s Wrapped instead</button>}
        <button onClick={() => router.push('/dashboard')} className="mt-8 bg-white text-[#0A2463] font-black rounded-xl px-6 py-3">← Back to studying</button>
      </div>
    )
  }

  return (
    <div className={`${FONT_CLASSES} fixed inset-0 text-white select-none overflow-hidden`} style={{ background: i < 0 ? BG[0] : BG[(i + 1) % BG.length], transition: 'background 600ms' }}>
      {i >= 0 && <div className="absolute top-0 inset-x-0 p-3 flex gap-1 z-20">
        {slides.map((s, k) => <div key={s.key} className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden"><div className="h-full bg-white" style={{ width: k < i ? '100%' : k === i ? '100%' : '0%', transition: k === i && !paused ? `width ${SLIDE_MS}ms linear` : 'none', ...(k === i ? { animation: paused ? 'none' : undefined } : {}) }} key={k === i ? `${i}-${paused}` : undefined} /></div>)}
      </div>}
      <button onClick={() => router.push('/dashboard')} className="absolute top-5 right-3 z-30 bg-black/20 rounded-full w-9 h-9 font-black" aria-label="Close">×</button>
      {staffPreview && !open && <p className="absolute top-6 left-3 z-30 text-[10px] font-black bg-black/30 rounded px-2 py-1">TUTOR PREVIEW • opens {new Date(opensAt).toLocaleDateString()}</p>}

      {i < 0 ? (
        <div className="h-full flex flex-col items-center justify-center text-center p-6">
          <p className="text-[11px] font-black tracking-widest text-[#F5D76E]">ERUDITE TESTHUB</p>
          <p className="text-6xl font-black mt-3 leading-none" style={DISPLAY}>{month ? <>{month.short}<br />Wrapped</> : <>JAMB<br />Wrapped</>}</p>
          <p className="text-2xl font-black text-[#F5D76E] mt-2">{month ? month.y : WRAPPED_YEAR}</p>
          <p className="text-white/85 mt-4 max-w-xs">Your {month ? 'month' : 'year'} of practice, told in {slides.length} slides.</p>
          <button disabled={!w} onClick={() => setI(0)} className="mt-8 bg-white text-[#0A2463] font-black text-lg rounded-full px-8 py-4 shadow-2xl disabled:opacity-50">{w ? 'Let’s go ▶' : 'Loading…'}</button>
        </div>
      ) : (
        <div className="h-full flex flex-col items-center justify-center text-center px-6 pt-10 pb-24 max-w-md mx-auto"
          onPointerDown={() => setPaused(true)} onPointerUp={() => setPaused(false)} onPointerLeave={() => setPaused(false)}>
          <div key={slides[i]?.key} className="w-full" style={{ animation: 'wrapIn 500ms ease-out' }}>{slides[i]?.body(true)}</div>
        </div>
      )}

      {i >= 0 && i < slides.length - 1 && <>
        <button className="absolute inset-y-0 left-0 w-1/3 z-10" aria-label="Back" onClick={() => setI(x => Math.max(0, x - 1))} />
        <button className="absolute inset-y-0 right-0 w-2/3 z-10" aria-label="Next" onClick={() => setI(x => Math.min(slides.length - 1, x + 1))} />
        <p className="absolute bottom-6 inset-x-0 text-center text-xs text-white/60 z-0">Tap to continue • hold to pause</p>
      </>}
      {i === slides.length - 1 && <div className="absolute bottom-5 inset-x-0 px-6 z-20 flex flex-col items-center gap-2">
        <div className="flex gap-2 w-full max-w-md">
          <button onClick={share} className="flex-1 bg-white text-[#0A2463] font-black rounded-xl py-3">📤 Share my Wrapped</button>
          <button onClick={() => setI(0)} className="bg-white/20 font-black rounded-xl px-4 py-3">↺</button>
        </div>
        {msg && <p className="text-xs font-bold">{msg}</p>}
      </div>}
      <style>{`@keyframes wrapIn{from{opacity:0;transform:translateY(24px) scale(.97)}to{opacity:1;transform:none}}`}</style>
    </div>
  )
}

function SummaryCard({ w, name, title }: { w: any; name: string; title: string }) {
  return (
    <div className="bg-black/25 rounded-3xl p-5 text-left border border-white/20">
      <p className="text-[10px] font-black tracking-widest text-[#F5D76E]">MY {title.toUpperCase()}</p>
      <p className="text-2xl font-black" style={DISPLAY}>{name} • {w.persona.icon} {w.persona.name}</p>
      <div className="grid grid-cols-2 gap-3 mt-4">
        {[[w.questions.toLocaleString(), 'questions'], [`${Math.round(w.hours)} h`, 'of practice'], [w.studyDays, 'study days'], [`${w.bestStreak} days`, 'best streak'], [w.bestJamb != null ? `${w.bestJamb}/400` : '–', 'best CBT score'], [w.mostPractised?.s || '–', 'top subject']].map(([v, l]) => (
          <div key={String(l)}><p className="text-xl font-black leading-tight truncate">{v}</p><p className="text-[11px] text-white/75">{l}</p></div>
        ))}
      </div>
      <p className="text-[11px] text-white/70 mt-4">Erudite TestHub • Knowledge Today, Excellence Forever</p>
    </div>
  )
}

// a 1080 x 1920 story picture, drawn on the phone (no upload)
async function drawCard(w: any, name: string, period: string): Promise<Blob> {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1920
  const x = c.getContext('2d'); if (!x) throw new Error('no canvas')
  const g = x.createLinearGradient(0, 0, 1080, 1920); g.addColorStop(0, '#1DB954'); g.addColorStop(0.45, '#0A2463'); g.addColorStop(1, '#7C3AED')
  x.fillStyle = g; x.fillRect(0, 0, 1080, 1920)
  x.fillStyle = 'rgba(255,255,255,0.08)'; x.beginPath(); x.arc(960, 180, 260, 0, Math.PI * 2); x.fill(); x.beginPath(); x.arc(120, 1700, 220, 0, Math.PI * 2); x.fill()
  x.textAlign = 'center'; x.fillStyle = '#F5D76E'; x.font = '800 40px Poppins, Arial, sans-serif'; x.fillText('ERUDITE TESTHUB', 540, 190)
  x.fillStyle = '#fff'; x.font = '900 130px Georgia, serif'; x.fillText('JAMB Wrapped', 540, 350)
  x.fillStyle = '#F5D76E'; x.font = `900 ${period.length > 6 ? 76 : 90}px Poppins, Arial, sans-serif`; x.fillText(period, 540, 460)
  x.fillStyle = '#fff'; x.font = '800 64px Poppins, Arial, sans-serif'; x.fillText(`${name} • ${w.persona.name}`.slice(0, 32), 540, 600)
  x.font = '160px serif'; x.fillText(w.persona.icon, 540, 790)
  const cells: [string, string][] = [[w.questions.toLocaleString(), 'questions answered'], [`${Math.round(w.hours)} h`, 'of practice'], [String(w.studyDays), 'study days'], [`${w.bestStreak}`, 'day best streak'], [w.bestJamb != null ? `${w.bestJamb}` : '–', 'best CBT /400'], [w.mostPractised?.s || '–', 'top subject']]
  cells.forEach(([v, l], k) => {
    const cx = k % 2 ? 790 : 290, cy = 960 + Math.floor(k / 2) * 250
    x.fillStyle = 'rgba(0,0,0,0.22)'; roundRect(x, cx - 230, cy - 100, 460, 210, 40); x.fill()
    x.fillStyle = '#fff'; x.font = `900 ${v.length > 9 ? 60 : 88}px Poppins, Arial, sans-serif`; x.fillText(v, cx, cy + 10)
    x.fillStyle = 'rgba(255,255,255,0.8)'; x.font = '600 38px Poppins, Arial, sans-serif'; x.fillText(l, cx, cy + 75)
  })
  x.fillStyle = '#F5D76E'; x.font = '800 44px Poppins, Arial, sans-serif'; x.fillText(`Level ${w.level.n}: ${w.level.name} • ${w.xp.toLocaleString()} XP`, 540, 1760)
  x.fillStyle = 'rgba(255,255,255,0.75)'; x.font = '600 34px Poppins, Arial, sans-serif'; x.fillText('Knowledge Today, Excellence Forever', 540, 1840)
  return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('no picture')), 'image/png'))
}
function roundRect(x: CanvasRenderingContext2D, X: number, Y: number, W: number, H: number, r: number) {
  x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + H, r); x.arcTo(X + W, Y + H, X, Y + H, r); x.arcTo(X, Y + H, X, Y, r); x.arcTo(X, Y, X + W, Y, r); x.closePath()
}
