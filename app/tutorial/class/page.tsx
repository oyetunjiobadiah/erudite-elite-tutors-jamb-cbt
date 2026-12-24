'use client'
// TUTORIAL CLASSROOM (user, Dec 22) at /tutorial/class?c=<centre id>&tab=overview|work|tests|board
// Opened from My Tutorial ("🏫 Open classroom"). Needs supabase-setup.sql section 33.
//  Director / tutors: Overview (numbers, work to mark, students who have gone quiet), Assignments (post, see who handed in,
//    open their files, mark with a score + feedback), Mock tests (shuffled from OUR question banks and/or their OWN questions;
//    35-minute Exam mode, 2-hour full CBT or a custom time; open / close times; results + CSV), Leaderboard.
//  Students: what is due, assignments (read, attach work, see the mark + feedback), mock tests (one attempt in the real
//    exam screen, mode "centre" in app/exam/page.tsx), corrections, and where they stand in their tutorial.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../../lib/supabase'
import '../../components/offlineAuth'   // keeps students logged in when offline
import { useProfile } from '../../components/useProfile'
import { FONT_CLASSES, DISPLAY } from '../../components/fonts'
import { CentreLogo } from '../../components/CentrePicker'
import { SUBJECTS, TOPICS } from '../../data/topics'
import { withContent } from '../../components/contentStore'
import MathText from '../../components/MathText'
import ClassVideos from '../../components/ClassVideos'
import { StudentsPanel, SettingsPanel, brandOf, textOn, shade } from '../../components/CentreManage'
import { pushItem } from '../../components/pwa'

const errText = (e: any) => String(e?.message || e || 'Something went wrong').replace(/^.*?ERROR:\s*/, '')
const when = (d: any) => d ? new Date(d).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''
const day = (d: any) => d ? new Date(d).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : ''
const toLocalInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
const fromLocalInput = (v: string) => v ? new Date(v).toISOString() : null
const num = (n: any) => Number(n || 0).toLocaleString()
const pct = (s: any, t: any) => t ? Math.round((Number(s) / Number(t)) * 100) : 0
const SUBJECT_NAMES = SUBJECTS.map(s => s.name)
const L = ['A', 'B', 'C', 'D', 'E']
const TABS: [string, string][] = [['overview', '🏠 Overview'], ['live', '🎥 Live classes'], ['videos', '📼 Recordings'], ['work', '📝 Assignments'], ['tests', '🧪 Mock tests'], ['board', '🏆 Leaderboard']]
const STAFF_TABS: [string, string][] = [['students', '👥 Students'], ['settings', '⚙️ Settings']]
const MODES: Record<string, { label: string, sub: string }> = {
  exam: { label: '⏱️ Exam mode', sub: '35 minutes' },
  cbt: { label: '🖥️ Full JAMB CBT', sub: '2 hours' },
  custom: { label: '⚙️ Custom', sub: 'your own time' },
}

// files live in the private bucket 'classroom'; they open with a short-lived link
async function uploadFile(file: File, folder: string) {
  if (file.size > 20 * 1024 * 1024) throw new Error('The file is too big (20 MB at most).')
  const safe = file.name.replace(/[^\w.\-]+/g, '_').slice(-80)
  const path = `${folder}/${Date.now()}-${safe}`
  const { error } = await supabase.storage.from('classroom').upload(path, file, { upsert: false, contentType: file.type || undefined })
  if (error) throw error
  return { path, name: file.name.slice(0, 150) }
}
async function openFile(path: string) {
  const w = window.open('', '_blank')
  const { data, error } = await supabase.storage.from('classroom').createSignedUrl(path, 600)
  if (error || !data?.signedUrl) { w?.close(); alert('Could not open the file: ' + errText(error)); return }
  if (w) w.location.href = data.signedUrl; else window.location.href = data.signedUrl
}
const Card = ({ children, className = '' }: any) => <div className={`bg-white rounded-2xl border p-4 ${className}`}>{children}</div>
const Btn = ({ children, onClick, disabled, kind = 'navy', className = '' }: any) => (
  <button onClick={onClick} disabled={disabled} className={`px-3 py-2 rounded-lg text-xs font-black disabled:opacity-40 ${kind === 'gold' ? 'bg-[#D4AF37] text-[#0A2463]' : kind === 'line' ? 'bg-white border text-[#0A2463]' : kind === 'red' ? 'bg-white border border-red-200 text-red-600' : 'bg-[#0A2463] text-white'} ${className}`}>{children}</button>
)
const Tile = ({ label, value, sub, onClick }: any) => (
  <button onClick={onClick} disabled={!onClick} className="bg-white rounded-2xl border p-3 text-left disabled:cursor-default">
    <p className="text-2xl font-black text-[#0A2463]">{value ?? '—'}</p>
    <p className="text-[11px] font-bold text-gray-500">{label}</p>
    {sub && <p className="text-[10px] text-gray-400">{sub}</p>}
  </button>
)

export default function ClassroomPage() {
  const router = useRouter()
  const [user, setUser] = useState<any>(null)
  const [cid, setCid] = useState('')
  const [tab, setTab] = useState('overview')
  const [plans, setPlans] = useState<any[]>([])
  const prof = useProfile(user)
  useEffect(() => {
    const p = new URLSearchParams(window.location.search)
    setCid(p.get('c') || '')
    const t = p.get('tab') || ''
    if ([...TABS, ...STAFF_TABS].some(([k]) => k === t)) setTab(t)
    supabase.auth.getSession().then(({ data }: any) => { if (!data.session?.user) router.push('/'); else setUser(data.session.user) })
    supabase.from('centre_plans').select('*').order('sort').then((r: any) => setPlans(!r.error && Array.isArray(r.data) ? r.data : []), () => {})
  }, [router])
  const centre: any = ((prof.centres || []) as any[]).find((c: any) => c.centre_id === cid)
  const staff = !!centre && (centre.role === 'director' || centre.role === 'teacher')
  const running = !!centre && centre.status === 'active'
  // a tutorial that is not active yet (pending / suspended): staff manage it from Settings only
  const tabs = !centre ? [] : running ? [...TABS, ...(staff ? STAFF_TABS : [])] : staff ? STAFF_TABS : []
  const cur = tabs.some(([k]) => k === tab) ? tab : (tabs[0]?.[0] || 'overview')
  const go = (t: string) => { setTab(t); try { window.history.replaceState(null, '', `/tutorial/class?c=${cid}&tab=${t}`); window.scrollTo(0, 0) } catch {} }
  const brand = brandOf(centre), ink = textOn(brand)

  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF] pb-16`}>
      <div className="px-4 pt-4 pb-2 sticky top-0 z-20 shadow-lg" style={{ background: `linear-gradient(120deg, ${brand}, ${shade(brand)})`, color: ink }}>
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          {centre && <CentreLogo url={centre.logo_url} name={centre.name} size={44} />}
          <div className="flex-1 min-w-0">
            <p className="font-black text-lg truncate" style={DISPLAY}>{centre ? centre.name : 'Tutorial'}</p>
            <p className="text-[11px] font-bold opacity-80">{centre ? (staff ? (centre.role === 'director' ? 'Director' : 'Tutor') : 'Student') + (centre.city ? ' · ' + centre.city : '') : ' '}</p>
          </div>
          <button onClick={() => router.push('/tutorial')} className="border px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap" style={{ borderColor: ink + '55', background: ink + '18' }}>← My tutorials</button>
        </div>
        {tabs.length > 0 && <div className="max-w-3xl mx-auto flex gap-1 mt-3 overflow-x-auto [scrollbar-width:none]">
          {tabs.map(([k, label]) => { const [icon, ...words] = label.split(' '); const on = cur === k; return (
            <button key={k} onClick={() => go(k)} className="relative shrink-0 min-w-[74px] px-2 py-1.5 rounded-t-lg font-black leading-tight" style={on ? { background: '#F5F7FF', color: brand } : { color: ink, opacity: 0.85 }}>
              <span className="block text-base">{icon}</span><span className="block text-[10px] sm:text-xs whitespace-nowrap">{words.join(' ')}</span>
              {k === 'students' && centre?.waiting > 0 && <span className="absolute top-0.5 right-1 bg-red-600 text-white text-[9px] font-black rounded-full px-1.5">{centre.waiting}</span>}
            </button>) })}
        </div>}
      </div>
      <div className="max-w-3xl mx-auto px-4 mt-4 space-y-4">
        {!prof.loaded || !user ? <p className="text-center text-sm text-gray-500 mt-10">Opening your tutorial…</p>
          : !centre ? <Card><p className="font-black text-[#0A2463]">This tutorial is not available</p><p className="text-xs text-gray-500 mt-1">You are not a member of this tutorial (or you are still waiting for approval). Join it with its access key under My Tutorial.</p><Btn className="mt-3" onClick={() => router.push('/tutorial')}>Go to My Tutorial</Btn></Card>
          : !running && !staff ? <Card><p className="font-black text-[#0A2463]">This tutorial is not open right now</p><p className="text-xs text-gray-500 mt-1">{centre.status === 'pending' ? 'It is waiting to be activated.' : 'It is suspended.'}</p></Card>
          : !centre.active && !staff ? <Card><p className="font-black text-[#0A2463]">Your tutorial's subscription has ended</p><p className="text-xs text-gray-500 mt-1">The space opens again when {centre.name} renews its plan.</p></Card>
          : cur === 'overview' ? <Overview cid={cid} staff={staff} go={go} centre={centre} />
          : cur === 'live' ? <CentreLive centre={centre} staff={staff} me={user.id} />
          : cur === 'videos' ? <ClassVideos premium canAll={false} centres={staff && centre.active ? [centre] : []} centreNames={{ [centre.centre_id]: centre.name }} centreOnly={centre.centre_id} />
          : cur === 'work' ? <Assignments cid={cid} staff={staff} me={user.id} canPost={staff && centre.active} />
          : cur === 'tests' ? <Tests cid={cid} staff={staff} canPost={staff && centre.active} />
          : cur === 'board' ? <Board cid={cid} />
          : cur === 'students' ? <StudentsPanel c={centre} me={user.id} onChanged={prof.reload} />
          : <SettingsPanel c={centre} me={user.id} plans={plans} onChanged={prof.reload} />}
      </div>
    </div>
  )
}

// ---------------- LIVE CLASSES (this tutorial only) ----------------
// Several classes can run at the same time (e.g. Biology and Literature at 6 pm): each has its own Join button.
const LIVE_HOURS = 6
const isLiveNow = (c: any) => !c.ends_at && new Date(c.starts_at).getTime() <= Date.now() && Date.now() - new Date(c.starts_at).getTime() < LIVE_HOURS * 3600e3
function CentreLive({ centre, staff, me }: any) {
  const [rows, setRows] = useState<any[] | null>(null)
  const [f, setF] = useState({ title: '', subject: '', topic: '', url: '', at: '' })
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const load = async () => {
    const since = new Date(Date.now() - LIVE_HOURS * 3600e3).toISOString()
    const { data } = await supabase.from('live_classes').select('*').eq('centre_id', centre.centre_id).is('ends_at', null).gte('starts_at', since).order('starts_at').limit(100)
    setRows(data || [])
  }
  useEffect(() => { load(); const t = setInterval(load, 30000); try { const u = localStorage.getItem('eet_last_meeting'); if (u) setF(x => ({ ...x, url: u })) } catch {}; return () => clearInterval(t) }, [centre.centre_id])
  const save = async (now: boolean) => {
    setMsg('')
    if (!/^https:\/\/\S+$/i.test(f.url.trim())) { setMsg('Paste the full meeting link (Zoom, Google Meet…), starting with https://'); return }
    if (!f.title.trim()) { setMsg('Give the class a title, e.g. Biology: Genetics'); return }
    const w = now ? window.open(f.url.trim(), '_blank', 'noopener') : null
    setBusy(true)
    try {
      const row: any = { title: f.title.trim(), subject: f.subject || null, topic: f.topic || null, meeting_url: f.url.trim(), starts_at: (now || !f.at ? new Date() : new Date(f.at)).toISOString(), created_by: me, centre_id: centre.centre_id }
      try { if (crypto?.randomUUID) row.id = crypto.randomUUID() } catch {}
      const { error } = await supabase.from('live_classes').insert(row)
      if (error) throw error
      if (row.id) pushItem('live', row.id)
      try { localStorage.setItem('eet_last_meeting', f.url.trim()) } catch {}
      setF(x => ({ ...x, title: '', topic: '', at: '' })); setMsg(now ? '✅ Class is LIVE. Your students see it now.' : '✅ Class scheduled. Students get a reminder before it starts.')
      await load()
    } catch (e) { setMsg('❌ ' + errText(e)); w?.close() }
    setBusy(false)
  }
  const end = async (c: any) => { if (!confirm(`End “${c.title}”?`)) return; await supabase.from('live_classes').update({ ends_at: new Date().toISOString() }).eq('id', c.id); load() }
  const live = (rows || []).filter(isLiveNow), soon = (rows || []).filter(c => !isLiveNow(c) && new Date(c.starts_at).getTime() > Date.now())
  return (
    <>
      <Card>
        <p className="font-black text-[#0A2463] text-lg" style={DISPLAY}>🎥 Live classes</p>
        <p className="text-[11px] text-gray-500">Only {centre.name}'s students see these classes. Several can run at the same time.</p>
        {rows === null ? <p className="text-xs text-gray-500 mt-3">Loading…</p> : !live.length && !soon.length ? <p className="text-sm text-gray-500 mt-3">No live or upcoming classes right now.</p> : null}
        <div className="space-y-2 mt-3">
          {live.map(c => (
            <div key={c.id} className="border-2 border-red-300 bg-red-50 rounded-xl p-3 flex items-center gap-3 flex-wrap">
              <div className="flex-1 min-w-[160px]"><p className="text-[10px] font-black text-red-600 tracking-widest">● LIVE NOW</p><p className="font-black text-[#0A2463] break-words">{c.title}</p><p className="text-[11px] text-gray-500">{[c.subject, c.topic].filter(Boolean).join(' • ')} • started {when(c.starts_at)}</p></div>
              <a href={c.meeting_url} target="_blank" rel="noreferrer" className="bg-red-600 text-white font-black px-4 py-2 rounded-lg text-sm">🎥 Join</a>
              {staff && <Btn kind="line" onClick={() => end(c)}>End</Btn>}
            </div>))}
          {soon.map(c => (
            <div key={c.id} className="border rounded-xl p-3 flex items-center gap-3 flex-wrap">
              <div className="flex-1 min-w-[160px]"><p className="text-[10px] font-black text-[#B8860B] tracking-widest">UPCOMING • {when(c.starts_at)}</p><p className="font-bold text-[#0A2463] break-words">{c.title}</p><p className="text-[11px] text-gray-500">{[c.subject, c.topic].filter(Boolean).join(' • ')}</p></div>
              {staff && <Btn kind="red" onClick={() => end(c)}>Cancel</Btn>}
            </div>))}
        </div>
      </Card>
      {staff && centre.active && (
        <Card className="space-y-2">
          <p className="font-black text-[#0A2463]">Start or schedule a class</p>
          <p className="text-[11px] text-gray-500">Create the meeting in Zoom or Google Meet first (screen sharing works there), then paste its link.</p>
          <input value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Class title, e.g. Biology: Genetics" className="w-full border rounded-lg px-3 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-2">
            <select value={f.subject} onChange={e => setF({ ...f, subject: e.target.value })} aria-label="Subject" className="border rounded-lg px-2 py-2 text-sm min-w-0"><option value="">Subject</option>{SUBJECT_NAMES.map(s => <option key={s}>{s}</option>)}</select>
            <input value={f.topic} onChange={e => setF({ ...f, topic: e.target.value })} placeholder="Topic" className="border rounded-lg px-3 py-2 text-sm min-w-0" />
          </div>
          <input value={f.url} onChange={e => setF({ ...f, url: e.target.value })} placeholder="https://zoom.us/j/… or https://meet.google.com/…" className="w-full border rounded-lg px-3 py-2 text-sm" />
          <label className="text-[11px] font-bold text-gray-500 block">Schedule for later (leave empty to start now)<input type="datetime-local" value={f.at} onChange={e => setF({ ...f, at: e.target.value })} className="w-full border rounded-lg px-2 py-2 text-sm font-normal text-black" /></label>
          {msg && <p className="text-xs font-bold text-[#0A2463]">{msg}</p>}
          <div className="flex gap-2 flex-wrap">
            <Btn kind="gold" className="py-3 px-5 text-sm" disabled={busy} onClick={() => save(true)}>🔴 Start now</Btn>
            <Btn kind="line" disabled={busy || !f.at} onClick={() => save(false)}>Schedule</Btn>
          </div>
        </Card>
      )}
    </>
  )
}

// ---------------- OVERVIEW ----------------
function Overview({ cid, staff, go, centre }: any) {
  const router = useRouter()
  const [o, setO] = useState<any>(null)
  const [err, setErr] = useState('')
  useEffect(() => { supabase.rpc('centre_overview', { p_centre: cid }).then(({ data, error }: any) => error ? setErr(errText(error)) : setO(data), (e: any) => setErr(errText(e))) }, [cid])
  if (err) return <Card><p className="text-sm text-red-600 font-bold">{err}</p>{/section 33|function|does not exist/i.test(err) && <p className="text-xs text-gray-500 mt-1">The app owner needs to run the latest supabase-setup.sql (section 33).</p>}</Card>
  if (!o) return <p className="text-center text-sm text-gray-500 mt-6">Loading…</p>
  if (o.staff) return (
    <>
      {!centre.active && <p className="bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-xl p-3">Your plan has expired: you can still see results and mark work, but cannot post new assignments or tests until it is renewed.</p>}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Tile label="Students" value={num(o.students)} sub={`${num(o.tutors)} staff`} />
        <Tile label="Studied this week" value={num(o.active_week)} sub={o.students ? `${pct(o.active_week, o.students)}% of students` : ''} />
        <Tile label="Work to mark" value={num(o.to_mark)} onClick={() => go('work')} />
        <Tile label="Tests open now" value={num(o.open_tests)} onClick={() => go('tests')} />
        <Tile label="Average in your tests" value={o.avg_mock != null ? `${o.avg_mock}%` : '—'} sub="last 30 days" />
        <Tile label="Average JAMB CBT score" value={o.avg_cbt != null ? `${o.avg_cbt}/400` : '—'} sub="students' own mocks, 30 days" />
      </div>
      <Card>
        <p className="font-black text-[#0A2463]" style={DISPLAY}>Quick actions</p>
        <div className="flex gap-2 flex-wrap mt-2">
          <Btn onClick={() => go('work')}>📝 Post an assignment</Btn>
          <Btn onClick={() => go('tests')}>🧪 Set a mock test</Btn>
          <Btn kind="line" onClick={() => go('board')}>🏆 Leaderboard</Btn>
          <Btn kind="line" onClick={() => go('live')}>🎥 Start a live class</Btn>
          <Btn kind="line" onClick={() => go('students')}>👥 Students{centre.waiting ? ` (${centre.waiting} waiting)` : ''}</Btn>
          <Btn kind="line" onClick={() => go('settings')}>📢 Announcements &amp; settings</Btn>
          <Btn kind="line" onClick={() => router.push(`/admin?centre=${cid}`)}>📊 Student reports</Btn>
          <Btn kind="line" onClick={() => go('videos')}>📼 Add class recordings</Btn>
        </div>
      </Card>
      <Card>
        <p className="font-black text-[#0A2463]" style={DISPLAY}>Students to check on</p>
        <p className="text-xs text-gray-500">Not studied in the app for 7 days or more. A quick message can bring them back.</p>
        {o.quiet?.length ? <div className="mt-2 divide-y border rounded-lg max-h-72 overflow-y-auto">{o.quiet.map((q: any, i: number) => (
          <div key={i} className="px-3 py-2 flex justify-between text-sm"><span className="font-bold truncate">{q.name}</span><span className="text-xs text-gray-500 whitespace-nowrap ml-2">{q.last_day ? 'last: ' + day(q.last_day) : 'never yet'}</span></div>))}</div>
          : <p className="text-sm font-bold text-green-700 mt-2">🎉 Every student studied this week.</p>}
      </Card>
    </>
  )
  return (
    <>
      <Card>
        <p className="font-black text-[#0A2463]" style={DISPLAY}>Due for you</p>
        {!o.due?.length && !o.tests?.length && <p className="text-sm font-bold text-green-700 mt-2">🎉 Nothing due. Well done!</p>}
        <div className="space-y-2 mt-2">
          {(o.tests || []).map((t: any) => <button key={t.id} onClick={() => go('tests')} className="w-full text-left bg-[#FFF8DC] border border-[#D4AF37] rounded-xl p-3"><p className="font-black text-sm text-[#0A2463]">🧪 {t.title}</p><p className="text-[11px] text-gray-600">{t.minutes} minutes · {t.closes_at ? 'closes ' + when(t.closes_at) : 'open now'}</p></button>)}
          {(o.due || []).map((a: any) => <button key={a.id} onClick={() => go('work')} className="w-full text-left bg-[#F5F7FF] border rounded-xl p-3"><p className="font-black text-sm text-[#0A2463]">📝 {a.title}</p><p className={`text-[11px] ${a.due_at && new Date(a.due_at) < new Date() ? 'text-red-600 font-bold' : 'text-gray-600'}`}>{a.due_at ? (new Date(a.due_at) < new Date() ? 'was due ' : 'due ') + when(a.due_at) : 'no due date'}</p></button>)}
        </div>
      </Card>
      {!!o.marked?.length && <Card>
        <p className="font-black text-[#0A2463]" style={DISPLAY}>Recently marked</p>
        <div className="space-y-2 mt-2">{o.marked.map((m: any, i: number) => (
          <div key={i} className="border rounded-xl p-3"><div className="flex justify-between gap-2"><p className="font-bold text-sm">{m.title}</p><p className="font-black text-[#0A2463] whitespace-nowrap">{Number(m.score)}/{m.max}</p></div>
            {m.feedback && <p className="text-xs text-gray-600 mt-1 whitespace-pre-wrap">💬 {m.feedback}</p>}</div>))}</div>
      </Card>}
      <div className="grid grid-cols-2 gap-2">
        <Btn kind="line" className="py-3" onClick={() => go('board')}>🏆 Where do I stand?</Btn>
        <Btn kind="line" className="py-3" onClick={() => go('live')}>🎥 Live classes</Btn>
        <Btn kind="line" className="py-3" onClick={() => go('videos')}>📼 Class recordings</Btn>
      </div>
    </>
  )
}

// ---------------- ASSIGNMENTS ----------------
function Assignments({ cid, staff, me, canPost }: any) {
  const [list, setList] = useState<any[] | null>(null)
  const [err, setErr] = useState('')
  const [editing, setEditing] = useState<any>(null)   // null | {} (new) | assignment
  const [openId, setOpenId] = useState('')
  const load = () => supabase.rpc('centre_assignment_list', { p_centre: cid }).then(({ data, error }: any) => { if (error) setErr(errText(error)); else { setErr(''); setList(data || []) } }, (e: any) => setErr(errText(e)))
  useEffect(() => { load() }, [cid]) // eslint-disable-line
  const del = async (a: any) => {
    if (!confirm(`Delete "${a.title}" and all the work handed in for it?`)) return
    const { error } = await supabase.rpc('delete_assignment', { p_id: a.id })
    if (error) alert(errText(error)); else load()
  }
  if (err) return <Card><p className="text-sm text-red-600 font-bold">{err}</p></Card>
  if (!list) return <p className="text-center text-sm text-gray-500 mt-6">Loading…</p>
  return (
    <>
      {staff && canPost && !editing && <Btn kind="gold" className="w-full py-3 text-sm" onClick={() => setEditing({})}>＋ New assignment</Btn>}
      {editing && <AssignmentForm cid={cid} a={editing} onDone={(saved: boolean) => { setEditing(null); if (saved) load() }} />}
      {!list.length && <Card><p className="text-sm text-gray-500">{staff ? 'No assignments yet. Post the first one for your students.' : 'No assignments yet. Your tutors will post them here.'}</p></Card>}
      {list.map(a => {
        const mine = a.mine
        const late = a.due_at && new Date(a.due_at) < new Date()
        const status = staff ? null : mine?.graded_at ? { t: `Marked: ${Number(mine.score)}/${a.max_score}`, c: 'bg-green-100 text-green-800' }
          : mine ? { t: 'Handed in', c: 'bg-blue-100 text-blue-800' } : late ? { t: 'Late: hand it in now', c: 'bg-red-100 text-red-700' } : { t: 'To do', c: 'bg-yellow-100 text-yellow-800' }
        return (
          <Card key={a.id}>
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0">
                <p className="font-black text-[#0A2463] break-words">{a.title}</p>
                <p className="text-[11px] text-gray-500">{[a.subject, a.due_at ? 'due ' + when(a.due_at) : 'no due date', `${a.max_score} marks`, 'by ' + a.by].filter(Boolean).join(' · ')}</p>
              </div>
              {status && <span className={`text-[10px] font-black px-2 py-1 rounded-full whitespace-nowrap ${status.c}`}>{status.t}</span>}
            </div>
            {staff && <p className="text-xs font-bold text-[#0A2463] mt-2">{num(a.submitted)}/{num(a.students)} handed in{a.to_mark ? <span className="text-red-600"> · {num(a.to_mark)} to mark</span> : ''}</p>}
            <div className="flex gap-2 flex-wrap mt-2">
              <Btn onClick={() => setOpenId(openId === a.id ? '' : a.id)}>{openId === a.id ? 'Close' : staff ? '📥 Open & mark' : mine ? 'Open' : '✍️ Open & hand in'}</Btn>
              {a.attachment_path && <Btn kind="line" onClick={() => openFile(a.attachment_path)}>📎 {a.attachment_name || 'Attachment'}</Btn>}
              {staff && <Btn kind="line" onClick={() => setEditing(a)}>Edit</Btn>}
              {staff && <Btn kind="red" onClick={() => del(a)}>Delete</Btn>}
            </div>
            {openId === a.id && (staff ? <Submissions a={a} onChanged={load} /> : <HandIn a={a} cid={cid} me={me} onChanged={load} />)}
          </Card>
        )
      })}
    </>
  )
}

function AssignmentForm({ cid, a, onDone }: any) {
  const [f, setF] = useState({ title: a.title || '', subject: a.subject || '', body: a.body || '', due: a.due_at ? toLocalInput(new Date(a.due_at)) : toLocalInput(new Date(Date.now() + 3 * 86400000)), max: a.max_score || 20 })
  const [file, setFile] = useState<File | null>(null)
  const [keep, setKeep] = useState(!!a.attachment_path)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const save = async () => {
    setBusy(true); setMsg('')
    try {
      let path = keep ? a.attachment_path || null : null, name = keep ? a.attachment_name || null : null
      if (file) { const up = await uploadFile(file, `${cid}/staff`); path = up.path; name = up.name }
      const { error } = await supabase.rpc('save_assignment', { p_id: a.id || null, p_centre: cid, p_title: f.title, p_subject: f.subject, p_body: f.body, p_path: path, p_file: name, p_due: fromLocalInput(f.due), p_max: Number(f.max) || 100 })
      if (error) throw error
      onDone(true)
    } catch (e) { setMsg('❌ ' + errText(e)) }
    setBusy(false)
  }
  return (
    <Card className="border-[#D4AF37] border-2">
      <p className="font-black text-[#0A2463]" style={DISPLAY}>{a.id ? 'Edit assignment' : 'New assignment'}</p>
      <div className="space-y-2 mt-2">
        <input value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Title, e.g. Quadratic equations worksheet" className="w-full border rounded-lg px-3 py-2 text-sm" />
        <select value={f.subject} onChange={e => setF({ ...f, subject: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm bg-white">
          <option value="">Subject (optional)</option>{SUBJECT_NAMES.map(s => <option key={s}>{s}</option>)}
        </select>
        <textarea value={f.body} onChange={e => setF({ ...f, body: e.target.value })} rows={5} placeholder="Instructions and questions for your students" className="w-full border rounded-lg px-3 py-2 text-sm" />
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[11px] font-bold text-gray-500">Due<input type="datetime-local" value={f.due} onChange={e => setF({ ...f, due: e.target.value })} className="w-full border rounded-lg px-2 py-2 text-sm font-normal text-black" /></label>
          <label className="text-[11px] font-bold text-gray-500">Total marks<input type="number" min={1} max={1000} value={f.max} onChange={e => setF({ ...f, max: Number(e.target.value) })} className="w-full border rounded-lg px-2 py-2 text-sm font-normal text-black" /></label>
        </div>
        {a.attachment_path && keep && !file && <p className="text-xs">📎 {a.attachment_name} <button onClick={() => setKeep(false)} className="text-red-600 font-bold ml-2">Remove</button></p>}
        <label className="block text-xs font-bold text-[#0A2463] border border-dashed rounded-lg p-3 cursor-pointer">📎 {file ? file.name : 'Attach a file (PDF, picture, Word…) — optional'}
          <input type="file" className="hidden" onChange={e => setFile(e.target.files?.[0] || null)} /></label>
      </div>
      {msg && <p className="text-xs font-bold text-red-600 mt-2">{msg}</p>}
      <div className="flex gap-2 mt-3">
        <Btn kind="gold" disabled={busy || f.title.trim().length < 3} onClick={save}>{busy ? 'Saving…' : a.id ? 'Save changes' : 'Post to students'}</Btn>
        <Btn kind="line" disabled={busy} onClick={() => onDone(false)}>Cancel</Btn>
      </div>
      {!a.id && <p className="text-[10px] text-gray-400 mt-2">Every student of your tutorial is told in the app straight away.</p>}
    </Card>
  )
}

function HandIn({ a, cid, me, onChanged }: any) {
  const mine = a.mine
  const [body, setBody] = useState(mine?.body || '')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const send = async () => {
    setBusy(true); setMsg('')
    try {
      let path = mine?.file_path || null, name = mine?.file_name || null
      if (file) { const up = await uploadFile(file, `${cid}/${me}`); path = up.path; name = up.name }
      const { error } = await supabase.rpc('submit_assignment', { p_id: a.id, p_body: body, p_path: path, p_file: name })
      if (error) throw error
      setMsg('✅ Handed in! Your tutor will mark it.'); setFile(null); onChanged()
    } catch (e) { setMsg('❌ ' + errText(e)) }
    setBusy(false)
  }
  return (
    <div className="mt-3 border-t pt-3 space-y-3">
      {a.body && <div className="bg-[#F5F7FF] rounded-xl p-3 text-sm whitespace-pre-wrap break-words">{a.body}</div>}
      {mine?.graded_at ? (
        <div className="bg-green-50 border border-green-200 rounded-xl p-3">
          <p className="font-black text-green-800">Your mark: {Number(mine.score)} / {a.max_score} ({pct(mine.score, a.max_score)}%)</p>
          {mine.feedback && <p className="text-sm text-green-900 mt-1 whitespace-pre-wrap">💬 {mine.feedback}</p>}
          <p className="text-[11px] text-gray-500 mt-1">Handed in {when(mine.submitted_at)}{mine.file_path ? ' · ' : ''}{mine.file_path && <button onClick={() => openFile(mine.file_path)} className="underline font-bold">your file</button>}</p>
        </div>
      ) : (
        <div>
          <p className="text-xs font-black text-[#0A2463]">{mine ? `Handed in ${when(mine.submitted_at)} — you can still change it until it is marked` : 'Your answer'}</p>
          <textarea value={body} onChange={e => setBody(e.target.value)} rows={5} placeholder="Type your answer here (or attach a photo / file of your work)" className="w-full border rounded-lg px-3 py-2 text-sm mt-1" />
          {mine?.file_path && !file && <p className="text-xs mt-1">📎 <button onClick={() => openFile(mine.file_path)} className="underline font-bold">{mine.file_name || 'your file'}</button></p>}
          <label className="block text-xs font-bold text-[#0A2463] border border-dashed rounded-lg p-3 cursor-pointer mt-2">📷 {file ? file.name : mine?.file_path ? 'Replace your file' : 'Attach a photo or file of your work'}
            <input type="file" accept="image/*,.pdf,.doc,.docx,.txt" className="hidden" onChange={e => setFile(e.target.files?.[0] || null)} /></label>
          <Btn kind="gold" className="mt-2 w-full py-3 text-sm" disabled={busy || (!body.trim() && !file && !mine?.file_path)} onClick={send}>{busy ? 'Sending…' : mine ? 'Hand in again' : 'Hand in my work'}</Btn>
        </div>
      )}
      {msg && <p className="text-xs font-bold text-[#0A2463]">{msg}</p>}
    </div>
  )
}

function Submissions({ a, onChanged }: any) {
  const [rows, setRows] = useState<any[] | null>(null)
  const [err, setErr] = useState('')
  const [show, setShow] = useState<'all' | 'mark' | 'none'>('all')
  const load = () => supabase.rpc('assignment_submissions', { p_id: a.id }).then(({ data, error }: any) => error ? setErr(errText(error)) : setRows(data || []), (e: any) => setErr(errText(e)))
  useEffect(() => { load() }, [a.id]) // eslint-disable-line
  if (err) return <p className="text-xs text-red-600 font-bold mt-2">{err}</p>
  if (!rows) return <p className="text-xs text-gray-500 mt-2">Loading…</p>
  const list = rows.filter(r => show === 'all' || (show === 'mark' ? r.submitted_at && !r.graded_at : !r.submitted_at))
  return (
    <div className="mt-3 border-t pt-3">
      {a.body && <details className="mb-2"><summary className="text-xs font-bold text-gray-500 cursor-pointer">Instructions</summary><p className="text-sm whitespace-pre-wrap mt-1">{a.body}</p></details>}
      <div className="flex gap-1 mb-2">{([['all', `All (${rows.length})`], ['mark', `To mark (${rows.filter(r => r.submitted_at && !r.graded_at).length})`], ['none', `Not handed in (${rows.filter(r => !r.submitted_at).length})`]] as [any, string][]).map(([k, t]) =>
        <button key={k} onClick={() => setShow(k)} className={`px-2 py-1 rounded-full text-[11px] font-bold border ${show === k ? 'bg-[#0A2463] text-white' : 'bg-white'}`}>{t}</button>)}</div>
      <div className="space-y-2">{list.map(r => <SubRow key={r.user_id} a={a} r={r} onSaved={() => { load(); onChanged() }} />)}</div>
      {!list.length && <p className="text-xs text-gray-500">Nobody here.</p>}
    </div>
  )
}
function SubRow({ a, r, onSaved }: any) {
  const [score, setScore] = useState(r.score != null ? String(Number(r.score)) : '')
  const [fb, setFb] = useState(r.feedback || '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const save = async () => {
    setBusy(true); setMsg('')
    const { error } = await supabase.rpc('grade_submission', { p_id: a.id, p_user: r.user_id, p_score: Number(score), p_feedback: fb })
    setBusy(false)
    if (error) setMsg('❌ ' + errText(error)); else { setMsg('✅ Saved. The student has been told.'); onSaved() }
  }
  return (
    <div className="border rounded-xl p-3">
      <div className="flex justify-between gap-2"><p className="font-bold text-sm truncate">{r.name}</p>
        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full whitespace-nowrap ${r.graded_at ? 'bg-green-100 text-green-800' : r.submitted_at ? (r.late ? 'bg-orange-100 text-orange-800' : 'bg-blue-100 text-blue-800') : 'bg-gray-100 text-gray-500'}`}>
          {r.graded_at ? `Marked ${Number(r.score)}/${a.max_score}` : r.submitted_at ? (r.late ? 'Handed in late' : 'Handed in') : 'Not handed in'}</span></div>
      {r.submitted_at && <>
        <p className="text-[10px] text-gray-400">{when(r.submitted_at)}</p>
        {r.body && <p className="text-sm whitespace-pre-wrap break-words mt-1 bg-[#F5F7FF] rounded-lg p-2 max-h-60 overflow-y-auto">{r.body}</p>}
        {r.file_path && <button onClick={() => openFile(r.file_path)} className="text-xs font-bold underline text-[#0A2463] mt-1">📎 {r.file_name || 'Open file'}</button>}
        <div className="flex gap-2 mt-2 items-start">
          <input type="number" step="0.5" min={0} max={a.max_score} value={score} onChange={e => setScore(e.target.value)} placeholder={`/${a.max_score}`} aria-label="Score" className="w-20 border rounded-lg px-2 py-2 text-sm" />
          <textarea value={fb} onChange={e => setFb(e.target.value)} rows={1} placeholder="Feedback (optional)" aria-label="Feedback" className="flex-1 min-w-0 border rounded-lg px-2 py-2 text-sm" />
          <Btn disabled={busy || score === ''} onClick={save}>{r.graded_at ? 'Update' : 'Save mark'}</Btn>
        </div>
        {msg && <p className="text-[11px] font-bold mt-1 text-[#0A2463]">{msg}</p>}
      </>}
    </div>
  )
}

// ---------------- MOCK TESTS ----------------
function Tests({ cid, staff, canPost }: any) {
  const router = useRouter()
  const [list, setList] = useState<any[] | null>(null)
  const [err, setErr] = useState('')
  const [building, setBuilding] = useState(false)
  const [resultsId, setResultsId] = useState('')
  const load = () => supabase.rpc('centre_mock_list', { p_centre: cid }).then(({ data, error }: any) => { if (error) setErr(errText(error)); else { setErr(''); setList(data || []) } }, (e: any) => setErr(errText(e)))
  useEffect(() => { load() }, [cid]) // eslint-disable-line
  const launch = (t: any, again = false) => {
    if (!again && !confirm(`Start "${t.title}" now?\n\n${t.n} questions · ${t.minutes} minutes\nONE attempt only: leaving the exam screen submits it.`)) return
    localStorage.setItem('eet_subjects', JSON.stringify(t.subjects || []))
    localStorage.setItem('eet_mode', 'centre')
    localStorage.setItem('eet_custom', JSON.stringify({ centreMock: t.id, title: t.title, centre: cid }))
    const id = String(Date.now())
    localStorage.setItem('eet_pending', id)
    router.push(`/exam?start=${id}`)
  }
  const review = async (t: any) => {
    const { data: r, error } = await supabase.rpc('centre_mock_review', { p_mock: t.id })
    if (error) { alert(errText(error)); return }
    const qs = (r.questions || []).map((q: any, i: number) => ({ ...q, correct: r.key?.[i]?.correct ?? -1, explanation: r.key?.[i]?.explanation || '' }))
    const ans = Object.fromEntries(Object.entries(r.answers || {}).map(([k, v]) => [Number(k), Number(v)]))
    const id = 'centre-' + t.id
    try {
      const prev = JSON.parse(localStorage.getItem('eet_results') || '[]').filter((x: any) => String(x.id) !== id)
      const d = new Date(r.submitted_at || Date.now())
      prev.unshift({ id, subject: (t.subjects || []).join(' + '), mode: 'centre', topic: t.title, score: r.score, total: r.total, date: d.toLocaleDateString(), time: d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), per: r.per_subject || {}, qs, ans, at: d.getTime() })
      let keep = 25
      while (true) {
        const out = prev.map((x: any, i: number) => i < keep ? x : (({ qs, ans, ...rest }: any) => rest)(x))
        try { localStorage.setItem('eet_results', JSON.stringify(out)); break } catch { if (keep <= 1) break; keep = Math.floor(keep / 2) }
      }
    } catch {}
    router.push('/corrections?id=' + encodeURIComponent(id))
  }
  const del = async (t: any) => {
    if (!confirm(`Delete "${t.title}" and every student's result for it?`)) return
    const { error } = await supabase.rpc('delete_centre_mock', { p_id: t.id }); if (error) alert(errText(error)); else load()
  }
  const setClose = async (t: any, closeNow: boolean) => {
    if (closeNow && !confirm(`Close "${t.title}" now? Students still writing are marked with what they have saved.`)) return
    const { error } = await supabase.rpc('set_centre_mock_close', { p_id: t.id, p_closes: closeNow ? new Date().toISOString() : null })
    if (error) alert(errText(error)); else load()
  }
  if (err) return <Card><p className="text-sm text-red-600 font-bold">{err}</p></Card>
  if (!list) return <p className="text-center text-sm text-gray-500 mt-6">Loading…</p>
  if (resultsId) return <Results id={resultsId} onBack={() => setResultsId('')} />
  return (
    <>
      {staff && canPost && !building && <Btn kind="gold" className="w-full py-3 text-sm" onClick={() => setBuilding(true)}>＋ Set a mock test</Btn>}
      {building && <TestBuilder cid={cid} onDone={(saved: boolean) => { setBuilding(false); if (saved) load() }} />}
      {!list.length && <Card><p className="text-sm text-gray-500">{staff ? 'No mock tests yet. Set one from our question banks or with your own questions.' : 'No mock tests yet. Your tutors will set them here.'}</p></Card>}
      {list.map(t => {
        const mine = t.mine
        const writing = mine && !mine.submitted_at && new Date(mine.deadline).getTime() > Date.now()
        const canSee = t.reveal === 'submit' || t.state === 'closed'
        return (
          <Card key={t.id}>
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0">
                <p className="font-black text-[#0A2463] break-words">{t.title}</p>
                <p className="text-[11px] text-gray-500">{MODES[t.mode]?.label.replace(/^\S+\s/, '')} · {t.n} questions · {t.minutes} min · {(t.subjects || []).join(', ')}</p>
                <p className="text-[11px] text-gray-500">{t.state === 'soon' ? 'Opens ' + when(t.opens_at) : t.state === 'closed' ? 'Closed ' + (t.closes_at ? when(t.closes_at) : '') : t.closes_at ? 'Open until ' + when(t.closes_at) : 'Open now'}{t.reveal === 'close' ? ' · corrections after it closes' : ''}</p>
              </div>
              <span className={`text-[10px] font-black px-2 py-1 rounded-full whitespace-nowrap ${t.state === 'open' ? 'bg-green-100 text-green-800' : t.state === 'soon' ? 'bg-yellow-100 text-yellow-800' : 'bg-gray-100 text-gray-500'}`}>{t.state === 'open' ? 'OPEN' : t.state === 'soon' ? 'SOON' : 'CLOSED'}</span>
            </div>
            {(t.prizes || []).length > 0 && (
              <div className="mt-2 bg-[#FFF8DC] border border-[#D4AF37] rounded-lg px-3 py-2 text-[11px] text-[#0A2463]">
                <p className="font-black">💰 Prizes: {(t.prizes || []).map((a: number, i: number) => `${['1st', '2nd', '3rd'][i] || i + 1 + 'th'} ₦${Number(a).toLocaleString()}`).join(' · ')}</p>
                {t.prize_note && <p className="mt-0.5 break-words">{t.prize_note}</p>}
                {(t.winners || []).length > 0 && <p className="mt-1 font-bold break-words">Winners: {t.winners.map((w: any) => `${['🥇', '🥈', '🥉'][w.rank - 1] || w.rank} ${w.name}${w.me ? ' (you)' : ''}`).join('  ')}</p>}
                {(t.winners || []).some((w: any) => w.me && w.status !== 'paid') && <a href="/prize" className="inline-block mt-1 font-black underline">You won! Send your bank details ›</a>}
              </div>
            )}
            {staff ? <>
              <p className="text-xs font-bold text-[#0A2463] mt-2">{num(t.sat)}/{num(t.students)} students sat it{t.avg != null ? ` · average ${t.avg}%` : ''}</p>
              <div className="flex gap-2 flex-wrap mt-2">
                <Btn onClick={() => setResultsId(t.id)}>📊 Results</Btn>
                {t.state !== 'closed' ? <Btn kind="line" onClick={() => setClose(t, true)}>Close now</Btn> : <Btn kind="line" onClick={() => setClose(t, false)}>Reopen</Btn>}
                {!mine && t.state === 'open' && <Btn kind="line" onClick={() => launch(t)}>Try it yourself</Btn>}
                <Btn kind="red" onClick={() => del(t)}>Delete</Btn>
              </div>
            </> : (
              <div className="mt-2">
                {mine?.submitted_at ? (
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-black text-[#0A2463]">Your score: {mine.score}/{mine.total} ({pct(mine.score, mine.total)}%)</p>
                    {canSee ? <Btn kind="line" onClick={() => review(t)}>🔍 Review corrections</Btn> : <span className="text-[11px] text-gray-500">Corrections open when it closes</span>}
                  </div>
                ) : writing ? <Btn kind="gold" onClick={() => launch(t, true)}>▶ Continue (time is running)</Btn>
                  : t.state === 'open' && !mine ? <Btn kind="gold" className="py-3 px-5 text-sm" onClick={() => launch(t)}>▶ Start test</Btn>
                  : t.state === 'soon' ? <p className="text-xs text-gray-500">Not open yet.</p>
                  : <p className="text-xs text-red-600 font-bold">You missed this test.</p>}
              </div>
            )}
          </Card>
        )
      })}
    </>
  )
}

type BankRow = { subject: string, topic: string, count: number }
type OwnQ = { subject: string, question: string, options: string[], correct: number, explanation: string }
const blankQ = (subject = 'General'): OwnQ => ({ subject, question: '', options: ['', '', '', ''], correct: -1, explanation: '' })
const shuffle = <T,>(a: T[]) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]] }; return b }

function TestBuilder({ cid, onDone }: any) {
  const [title, setTitle] = useState('')
  const [mode, setMode] = useState<'exam' | 'cbt' | 'custom'>('exam')
  const [minutes, setMinutes] = useState(45)
  const [useBank, setUseBank] = useState(true)
  const [useOwn, setUseOwn] = useState(false)
  const [rows, setRows] = useState<BankRow[]>([{ subject: 'Mathematics', topic: '', count: 15 }])
  const [own, setOwn] = useState<OwnQ[]>([blankQ()])
  const [opens, setOpens] = useState(toLocalInput(new Date()))
  const [closes, setCloses] = useState('')
  const [reveal, setReveal] = useState<'submit' | 'close'>('submit')
  const [usePrize, setUsePrize] = useState(false)
  const [prizes, setPrizes] = useState<string[]>(['20000', '10000', '5000'])
  const [prizeNote, setPrizeNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const jambLayout = () => {
    const others = rows.map(r => r.subject).filter(s => s !== 'English')
    const pick = Array.from(new Set(others)).slice(0, 3)
    while (pick.length < 3) { const s = SUBJECT_NAMES.find(n => n !== 'English' && !pick.includes(n)); if (!s) break; pick.push(s) }
    setRows([{ subject: 'English', topic: '', count: 60 }, ...pick.map(s => ({ subject: s, topic: '', count: 40 }))])
  }
  const pickMode = (m: 'exam' | 'cbt' | 'custom') => { setMode(m); if (m === 'cbt' && useBank) jambLayout() }
  const bankCount = useBank ? rows.reduce((n, r) => n + (Number(r.count) || 0), 0) : 0
  const ownReady = useOwn ? own.filter(q => q.question.trim() && q.options.filter(o => o.trim()).length >= 2 && q.correct >= 0 && q.options[q.correct]?.trim()) : []
  const total = bankCount + ownReady.length
  const setRow = (i: number, p: Partial<BankRow>) => setRows(rows.map((r, j) => j === i ? { ...r, ...p } : r))
  const setQ = (i: number, p: Partial<OwnQ>) => setOwn(own.map((q, j) => j === i ? { ...q, ...p } : q))
  const create = async () => {
    setBusy(true); setMsg('')
    try {
      if (title.trim().length < 3) throw new Error('Give the test a title.')
      if (!total) throw new Error('Add some questions: pick subjects from our banks and/or write your own.')
      if (total > 250) throw new Error(`A test can have at most 250 questions (you have ${total}).`)
      if (useOwn && own.some(q => q.question.trim() && !ownReady.includes(q))) throw new Error('Finish your own questions: each needs at least 2 options and a correct answer ticked.')
      const items: any[] = []
      const short: string[] = []
      if (useBank) {
        const cache: Record<string, any[]> = {}
        for (const r of rows) {
          if (!r.count) continue
          if (!cache[r.subject]) {
            let pool: any[] = []
            try { const res = await fetch(`/questions/${r.subject.toLowerCase()}.json`); if (res.ok) pool = await res.json() } catch {}
            cache[r.subject] = await withContent(Array.isArray(pool) ? pool : [], r.subject)
          }
          const used = new Set(items.map(q => q.question))
          let pool = cache[r.subject].filter((q: any) => !used.has(q.question) && Array.isArray(q.options) && Number.isInteger(q.correct))
          if (r.topic) pool = pool.filter((q: any) => String(q.topic || '').toLowerCase().includes(r.topic.toLowerCase()))
          const got = shuffle(pool).slice(0, r.count)
          if (got.length < r.count) short.push(`${r.subject}${r.topic ? ' – ' + r.topic : ''}: only ${got.length}`)
          items.push(...got.map((q: any) => ({ subject: r.subject, topic: q.topic || '', question: q.question, options: q.options, correct: q.correct, explanation: q.explanation || '', ...(q.diagram ? { diagram: q.diagram } : {}) })))
        }
        if (!items.length) throw new Error('Could not load questions from the question bank. Check your internet and try again.')
      }
      for (const q of ownReady) {
        const opts = q.options.map(o => o.trim())
        const kept = opts.map((o, i) => ({ o, i })).filter(x => x.o)
        items.push({ subject: q.subject || 'General', topic: 'Set by your tutor', question: q.question.trim(), options: kept.map(x => x.o), correct: kept.findIndex(x => x.i === q.correct), explanation: q.explanation.trim() })
      }
      if (short.length && !confirm(`Some topics have fewer questions than you asked for:\n${short.join('\n')}\n\nCreate the test with ${items.length} questions?`)) { setBusy(false); return }
      const { data: newId, error } = await supabase.rpc('save_centre_mock', {
        p_centre: cid, p_title: title.trim(), p_mode: mode, p_minutes: Number(minutes) || 30, p_items: items,
        p_source: useBank && ownReady.length ? 'mixed' : useBank ? 'bank' : 'manual',
        p_opens: fromLocalInput(opens), p_closes: fromLocalInput(closes), p_reveal: closes ? reveal : 'submit',
      })
      if (error) throw error
      const amts = usePrize ? prizes.map(x => Math.round(Number(String(x).replace(/[^\d.]/g, '')))).filter(x => x > 0) : []
      if (newId && amts.length) {
        const { error: pe } = await supabase.rpc('set_centre_mock_prizes', { p_mock: newId, p_amounts: amts, p_note: prizeNote })
        if (pe) alert('The test was created, but the prizes were not saved: ' + errText(pe) + '\nOpen the test results to add them again.')
      }
      onDone(true)
    } catch (e) { setMsg('❌ ' + errText(e)) }
    setBusy(false)
  }
  return (
    <Card className="border-[#D4AF37] border-2 space-y-4">
      <p className="font-black text-[#0A2463] text-lg" style={DISPLAY}>Set a mock test</p>
      <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Title, e.g. Week 3 Mock — Science class" className="w-full border rounded-lg px-3 py-2 text-sm" />

      <div>
        <p className="text-xs font-black text-gray-500">1. TYPE OF TEST</p>
        <div className="grid grid-cols-3 gap-2 mt-1">{(Object.keys(MODES) as ('exam' | 'cbt' | 'custom')[]).map(k => (
          <button key={k} onClick={() => pickMode(k)} className={`rounded-xl border-2 p-2 text-left ${mode === k ? 'border-[#0A2463] bg-[#F5F7FF]' : 'border-gray-200'}`}>
            <p className="text-xs font-black text-[#0A2463]">{MODES[k].label}</p><p className="text-[10px] text-gray-500">{MODES[k].sub}</p></button>))}</div>
        {mode === 'custom' && <label className="text-xs font-bold text-gray-600 flex items-center gap-2 mt-2">Time allowed <input type="number" min={1} max={300} value={minutes} onChange={e => setMinutes(Number(e.target.value))} className="w-20 border rounded-lg px-2 py-1.5 text-sm" /> minutes</label>}
        {mode === 'cbt' && <p className="text-[11px] text-gray-500 mt-1">Like the real UTME: English 60 + three subjects of 40 each, 2 hours. Change the subjects below.</p>}
      </div>

      <div>
        <p className="text-xs font-black text-gray-500">2. QUESTIONS</p>
        <label className="flex items-center gap-2 mt-1 text-sm font-bold text-[#0A2463]"><input type="checkbox" checked={useBank} onChange={e => setUseBank(e.target.checked)} /> Shuffle from our question banks</label>
        {useBank && <div className="mt-2 space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="flex gap-2 items-center flex-wrap bg-[#F5F7FF] rounded-xl p-2">
              <select value={r.subject} onChange={e => setRow(i, { subject: e.target.value, topic: '' })} aria-label="Subject" className="border rounded-lg px-2 py-1.5 text-sm bg-white">{SUBJECT_NAMES.map(s => <option key={s}>{s}</option>)}</select>
              <select value={r.topic} onChange={e => setRow(i, { topic: e.target.value })} aria-label="Topic" className="flex-1 min-w-[120px] border rounded-lg px-2 py-1.5 text-sm bg-white"><option value="">All topics</option>{(TOPICS[r.subject] || []).map(t => <option key={t}>{t}</option>)}</select>
              <input type="number" min={1} max={250} value={r.count} onChange={e => setRow(i, { count: Math.max(0, Number(e.target.value)) })} aria-label="Number of questions" className="w-16 border rounded-lg px-2 py-1.5 text-sm" />
              <span className="text-[11px] text-gray-500">questions</span>
              {rows.length > 1 && <button onClick={() => setRows(rows.filter((_, j) => j !== i))} className="text-red-600 text-xs font-bold" aria-label="Remove subject">✕</button>}
            </div>))}
          <div className="flex gap-2 flex-wrap">
            <Btn kind="line" onClick={() => setRows([...rows, { subject: SUBJECT_NAMES.find(n => !rows.some(r => r.subject === n)) || 'English', topic: '', count: mode === 'cbt' ? 40 : 15 }])}>＋ Add a subject / topic</Btn>
            <Btn kind="line" onClick={jambLayout}>JAMB layout (60 + 40 + 40 + 40)</Btn>
          </div>
        </div>}
        <label className="flex items-center gap-2 mt-3 text-sm font-bold text-[#0A2463]"><input type="checkbox" checked={useOwn} onChange={e => setUseOwn(e.target.checked)} /> Write my own questions</label>
        {useOwn && <div className="mt-2 space-y-3">
          {own.map((q, i) => (
            <div key={i} className="border rounded-xl p-3 space-y-2">
              <div className="flex gap-2 items-center"><span className="text-xs font-black text-gray-500">Q{i + 1}</span>
                <select value={q.subject} onChange={e => setQ(i, { subject: e.target.value })} aria-label="Subject" className="border rounded-lg px-2 py-1 text-xs bg-white"><option>General</option>{SUBJECT_NAMES.map(s => <option key={s}>{s}</option>)}</select>
                <button onClick={() => setOwn(own.length > 1 ? own.filter((_, j) => j !== i) : [blankQ()])} className="ml-auto text-red-600 text-xs font-bold">Remove</button></div>
              <textarea value={q.question} onChange={e => setQ(i, { question: e.target.value })} rows={2} placeholder="Question (maths: write between $ signs, e.g. $x^2 + 3x = 0$)" className="w-full border rounded-lg px-2 py-1.5 text-sm" />
              {q.options.map((o, k) => (
                <label key={k} className={`flex items-center gap-2 rounded-lg px-2 py-1 ${q.correct === k ? 'bg-green-50 border border-green-300' : ''}`}>
                  <input type="radio" name={`q${i}`} checked={q.correct === k} onChange={() => setQ(i, { correct: k })} aria-label={`Option ${L[k]} is correct`} />
                  <span className="text-xs font-black w-4">{L[k]}</span>
                  <input value={o} onChange={e => setQ(i, { options: q.options.map((x, j) => j === k ? e.target.value : x) })} placeholder={`Option ${L[k]}`} className="flex-1 min-w-0 border rounded px-2 py-1 text-sm" />
                </label>))}
              <div className="flex gap-2">{q.options.length < 5 && <button onClick={() => setQ(i, { options: [...q.options, ''] })} className="text-[11px] font-bold text-[#0A2463]">＋ Option E</button>}</div>
              <input value={q.explanation} onChange={e => setQ(i, { explanation: e.target.value })} placeholder="Explanation / working (shown in corrections)" className="w-full border rounded-lg px-2 py-1.5 text-sm" />
              {q.question.includes('$') && <div className="text-xs bg-[#F5F7FF] rounded p-2"><MathText text={q.question} /></div>}
              <p className="text-[10px] text-gray-400">Tick the circle beside the correct answer.</p>
            </div>))}
          <Btn kind="line" onClick={() => setOwn([...own, blankQ(own[own.length - 1]?.subject || 'General')])}>＋ Add another question</Btn>
        </div>}
      </div>

      <div>
        <p className="text-xs font-black text-gray-500">3. WHEN</p>
        <div className="grid grid-cols-2 gap-2 mt-1">
          <label className="text-[11px] font-bold text-gray-500">Opens<input type="datetime-local" value={opens} onChange={e => setOpens(e.target.value)} className="w-full border rounded-lg px-2 py-2 text-sm font-normal text-black" /></label>
          <label className="text-[11px] font-bold text-gray-500">Closes (optional)<input type="datetime-local" value={closes} onChange={e => setCloses(e.target.value)} className="w-full border rounded-lg px-2 py-2 text-sm font-normal text-black" /></label>
        </div>
        {closes && <div className="mt-2 text-xs space-y-1">
          <label className="flex items-center gap-2"><input type="radio" checked={reveal === 'submit'} onChange={() => setReveal('submit')} /> Show corrections as soon as a student submits</label>
          <label className="flex items-center gap-2"><input type="radio" checked={reveal === 'close'} onChange={() => setReveal('close')} /> Show corrections only after the test closes (stops early finishers sharing answers)</label>
        </div>}
      </div>

      <div>
        <p className="text-xs font-black text-gray-500">4. PRIZES (OPTIONAL)</p>
        <label className="flex items-center gap-2 text-sm mt-1"><input type="checkbox" checked={usePrize} onChange={e => setUsePrize(e.target.checked)} /> Give cash prizes to the top students (e.g. weekly test)</label>
        {usePrize && <div className="mt-2 space-y-2">
          <div className="grid grid-cols-3 gap-2">{prizes.map((v, i) => (
            <label key={i} className="text-[11px] font-bold text-gray-500 min-w-0">{['1st', '2nd', '3rd'][i]} (₦)<input value={v} onChange={e => setPrizes(prizes.map((x, j) => j === i ? e.target.value.replace(/[^\d]/g, '') : x))} inputMode="numeric" className="w-full border rounded-lg px-2 py-2 text-sm font-normal text-black" /></label>))}</div>
          <input value={prizeNote} onChange={e => setPrizeNote(e.target.value)} placeholder="Note for students (optional), e.g. Paid every Friday after class" className="w-full border rounded-lg px-2 py-2 text-sm" />
          <p className="text-[10px] text-gray-500">Leave a box empty for no prize in that place. Your tutorial pays the winners. After the test closes, open Results and tap “Confirm winners”; winners then send their bank details in the app.</p>
        </div>}
      </div>

      <div className="bg-[#0A2463] text-white rounded-xl p-3 text-sm"><b>{total}</b> question{total === 1 ? '' : 's'} · <b>{mode === 'exam' ? 35 : mode === 'cbt' ? 120 : minutes}</b> minutes · one attempt per student · answers kept on the server until they submit</div>
      {msg && <p className="text-xs font-bold text-red-600">{msg}</p>}
      <div className="flex gap-2">
        <Btn kind="gold" className="py-3 px-5 text-sm" disabled={busy} onClick={create}>{busy ? 'Setting it up…' : 'Create test & tell students'}</Btn>
        <Btn kind="line" disabled={busy} onClick={() => onDone(false)}>Cancel</Btn>
      </div>
    </Card>
  )
}

// staff: prizes of one test (set / change before winners are confirmed, confirm winners, bank details, mark paid)
function PrizePanel({ id }: any) {
  const [p, setP] = useState<any>(null)
  const [edit, setEdit] = useState(false)
  const [amts, setAmts] = useState<string[]>(['', '', ''])
  const [note, setNote] = useState('')
  const [refs, setRefs] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState('')
  const load = useCallback(() => { supabase.rpc('centre_mock_prizes', { p_mock: id }).then(({ data, error }: any) => { if (error) setMsg(errText(error)); else { setP(data); const a = (data?.prizes || []).map(String); setAmts([a[0] || '', a[1] || '', a[2] || '']); setNote(data?.note || '') } }, () => {}) }, [id])
  useEffect(() => { load() }, [load])
  const run = async (fn: () => any, ok: string) => { setMsg(''); const { error } = await fn(); if (error) setMsg('❌ ' + errText(error)); else { setMsg(ok); setEdit(false); load() } }
  if (!p) return null
  const has = (p.prizes || []).length > 0
  const naira = (n: number) => '₦' + Number(n || 0).toLocaleString()
  return (
    <div className="mt-3 bg-[#FFF8DC] border border-[#D4AF37] rounded-xl p-3 text-sm">
      <div className="flex items-center gap-2 flex-wrap">
        <p className="font-black text-[#0A2463] flex-1 min-w-0">💰 {has ? 'Prizes: ' + p.prizes.map((a: number, i: number) => `${['1st', '2nd', '3rd'][i] || i + 1 + 'th'} ${naira(a)}`).join(' · ') : 'No prizes on this test'}</p>
        {!p.settled && <Btn kind="line" onClick={() => setEdit(!edit)}>{has ? 'Change' : 'Add prizes'}</Btn>}
        {!p.settled && has && <Btn kind="gold" onClick={() => confirm('Confirm the winners now? They are told straight away and the prizes can no longer be changed.') && run(() => supabase.rpc('settle_centre_mock_prizes', { p_mock: id }), 'Winners confirmed and told.')}>Confirm winners</Btn>}
      </div>
      {edit && <div className="mt-2 space-y-2">
        <div className="grid grid-cols-3 gap-2">{amts.map((v, i) => <label key={i} className="text-[11px] font-bold text-gray-500 min-w-0">{['1st', '2nd', '3rd'][i]} (₦)<input value={v} onChange={e => setAmts(amts.map((x, j) => j === i ? e.target.value.replace(/[^\d]/g, '') : x))} inputMode="numeric" className="w-full border rounded-lg px-2 py-1.5 text-sm bg-white" /></label>)}</div>
        <input value={note} onChange={e => setNote(e.target.value)} placeholder="Note for students (optional)" className="w-full border rounded-lg px-2 py-1.5 text-sm bg-white" />
        <Btn onClick={() => run(() => supabase.rpc('set_centre_mock_prizes', { p_mock: id, p_amounts: amts.map(Number).filter(x => x > 0), p_note: note }), 'Prizes saved and students told.')}>Save prizes</Btn>
      </div>}
      {msg && <p className="text-xs font-bold text-[#0A2463] mt-2">{msg}</p>}
      {(p.rows || []).map((w: any) => (
        <div key={w.id} className="bg-white rounded-lg p-2 mt-2">
          <div className="flex items-start justify-between gap-2 flex-wrap">
            <p className="font-bold min-w-0 break-words">{['🥇', '🥈', '🥉'][w.rank - 1] || w.rank} {w.username} <span className="text-gray-500 font-normal">· {w.jamb_score}%</span></p>
            <p className="font-black text-green-700 whitespace-nowrap">{naira(w.amount)} <span className="text-[10px] font-bold text-gray-500">{w.status}</span></p>
          </div>
          <p className="text-[11px] text-gray-600 [overflow-wrap:anywhere]">{w.account_number ? `${w.bank_name} · ${w.account_number} · ${w.account_name} · ${w.phone || ''}` : 'Waiting for bank details'}</p>
          {w.status !== 'paid' && w.account_number && <div className="flex gap-2 mt-1 flex-wrap">
            <input value={refs[w.id] || ''} onChange={e => setRefs({ ...refs, [w.id]: e.target.value })} placeholder="Reference / 'cash'" className="border rounded-lg px-2 py-1 text-xs flex-1 min-w-[120px]" />
            <Btn onClick={() => run(() => supabase.rpc('mark_prize_paid', { p_id: w.id, p_ref: refs[w.id] || '', p_status: 'paid' }), `Marked ${w.username} as paid.`)}>Mark paid</Btn>
          </div>}
        </div>))}
    </div>
  )
}

function Results({ id, onBack }: any) {
  const [r, setR] = useState<any>(null)
  const [err, setErr] = useState('')
  useEffect(() => { supabase.rpc('centre_mock_results', { p_mock: id }).then(({ data, error }: any) => error ? setErr(errText(error)) : setR(data), (e: any) => setErr(errText(e))) }, [id])
  const subjects = useMemo(() => Array.from(new Set((r?.rows || []).flatMap((x: any) => Object.keys(x.per_subject || {})))) as string[], [r])
  const csv = () => {
    const head = ['Rank', 'Name', 'Status', 'Score', 'Total', '%', ...subjects, 'Left exam screen', 'Started', 'Submitted']
    let rank = 0
    const lines = r.rows.map((x: any) => [x.status === 'done' ? ++rank : '', x.name, x.status, x.score ?? '', x.total ?? '', x.pct ?? '', ...subjects.map(s => x.per_subject?.[s] ? `${x.per_subject[s].score}/${x.per_subject[s].total}` : ''), x.leaves ?? '', x.started_at || '', x.submitted_at || ''])
    const text = [head, ...lines].map(l => l.map((v: any) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv' })); a.download = `${r.title.replace(/[^\w]+/g, '-')}-results.csv`; a.click()
  }
  if (err) return <Card><p className="text-sm text-red-600 font-bold">{err}</p><Btn kind="line" className="mt-2" onClick={onBack}>← Back</Btn></Card>
  if (!r) return <p className="text-center text-sm text-gray-500 mt-6">Loading…</p>
  const done = r.rows.filter((x: any) => x.status === 'done')
  const avg = done.length ? Math.round(done.reduce((n: number, x: any) => n + Number(x.pct || 0), 0) / done.length) : null
  let rank = 0
  return (
    <Card>
      <div className="flex items-center gap-2 flex-wrap"><Btn kind="line" onClick={onBack}>← Tests</Btn><p className="font-black text-[#0A2463] flex-1 min-w-0 truncate" style={DISPLAY}>{r.title}</p><Btn onClick={csv}>⬇ CSV</Btn></div>
      <PrizePanel id={id} />
      <div className="grid grid-cols-3 gap-2 mt-3 text-center">
        <div className="bg-[#F5F7FF] rounded-xl p-2"><p className="font-black text-xl text-[#0A2463]">{done.length}</p><p className="text-[10px] text-gray-500">submitted</p></div>
        <div className="bg-[#F5F7FF] rounded-xl p-2"><p className="font-black text-xl text-[#0A2463]">{avg != null ? avg + '%' : '—'}</p><p className="text-[10px] text-gray-500">average</p></div>
        <div className="bg-[#F5F7FF] rounded-xl p-2"><p className="font-black text-xl text-[#0A2463]">{done[0]?.pct != null ? done[0].pct + '%' : '—'}</p><p className="text-[10px] text-gray-500">top score</p></div>
      </div>
      <div className="mt-3 divide-y border rounded-lg">{r.rows.map((x: any) => (
        <div key={x.user_id} className="px-3 py-2 flex items-center gap-2">
          <span className="w-6 text-xs font-black text-gray-400">{x.status === 'done' ? ++rank : ''}</span>
          <div className="flex-1 min-w-0"><p className="text-sm font-bold truncate">{x.name}{x.role !== 'student' ? ' (staff)' : ''}</p>
            {x.status === 'done' && subjects.length > 1 && <p className="text-[10px] text-gray-500 truncate">{subjects.map(s => x.per_subject?.[s] ? `${s} ${x.per_subject[s].score}/${x.per_subject[s].total}` : '').filter(Boolean).join(' · ')}</p>}
            {!!x.leaves && <p className="text-[10px] text-red-600 font-bold">left the exam screen {x.leaves}×</p>}</div>
          <span className={`text-sm font-black whitespace-nowrap ${x.status === 'done' ? 'text-[#0A2463]' : 'text-gray-400 text-xs'}`}>{x.status === 'done' ? `${x.score}/${x.total} · ${x.pct}%` : x.status}</span>
        </div>))}</div>
    </Card>
  )
}

// ---------------- LEADERBOARD ----------------
function Board({ cid }: any) {
  const [rows, setRows] = useState<any[] | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => { supabase.rpc('centre_leaderboard', { p_centre: cid }).then(({ data, error }: any) => error ? setErr(errText(error)) : setRows(data || []), (e: any) => setErr(errText(e))) }, [cid])
  if (err) return <Card><p className="text-sm text-red-600 font-bold">{err}</p></Card>
  if (!rows) return <p className="text-center text-sm text-gray-500 mt-6">Loading…</p>
  return (
    <Card>
      <p className="font-black text-[#0A2463] text-lg" style={DISPLAY}>🏆 Tutorial leaderboard</p>
      <p className="text-[11px] text-gray-500">Points = your % in every tutorial mock test + your % in every marked assignment. Doing the work AND doing it well both count.</p>
      {!rows.length && <p className="text-sm text-gray-500 mt-3">No students yet.</p>}
      <div className="mt-3 divide-y border rounded-lg">{rows.map(r => (
        <div key={r.user_id} className={`px-3 py-2 flex items-center gap-3 ${r.me ? 'bg-[#FFF8DC]' : ''}`}>
          <span className="w-7 text-center font-black text-[#0A2463]">{Number(r.rank) <= 3 && Number(r.points) > 0 ? ['🥇', '🥈', '🥉'][Number(r.rank) - 1] : r.rank}</span>
          {r.avatar ? <img src={r.avatar} alt="" className="w-8 h-8 rounded-full object-cover" /> : <span className="w-8 h-8 rounded-full bg-[#D4AF37] text-[#0A2463] font-black flex items-center justify-center text-sm">{String(r.name || '?')[0]}</span>}
          <div className="flex-1 min-w-0"><p className="text-sm font-bold truncate">{r.name}{r.me ? ' (you)' : ''}</p>
            <p className="text-[10px] text-gray-500">{r.mocks} test{Number(r.mocks) === 1 ? '' : 's'}{r.mock_avg != null ? ` · avg ${r.mock_avg}%` : ''} · {r.handed_in} assignment{Number(r.handed_in) === 1 ? '' : 's'}{r.assign_avg != null ? ` · avg ${r.assign_avg}%` : ''}</p></div>
          <span className="text-sm font-black text-[#0A2463] whitespace-nowrap">{num(r.points)} pts</span>
        </div>))}</div>
    </Card>
  )
}
