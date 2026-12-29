'use client'
// COMMUNITY (Phase O) at /community (menu: "💬 Community").
// Students from every state ask questions they don't understand and answer each other. Public threads only:
// NO private messages (most students are under 18). Links, emails and phone numbers are refused by the database.
// Safety: ⚑ Report on every post and answer (3 reports hide it until a moderator looks); moderators
// (teacher / admin / super_admin) can hide or restore posts, pin, and ban students for 1, 7, 30 days or for good.
// Needs supabase-setup.sql section 26.
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'   // keeps students logged in when offline
import { FONT_CLASSES, DISPLAY } from '../components/fonts'
import { useProfile } from '../components/useProfile'
import { SUBJECTS } from '../data/topics'
import { usePresence } from '../components/presence'
import OnlineNow from '../components/OnlineNow'

type Post = { id: string; user_id: string; subject: string; title: string; body: string; author_name: string; author_state: string | null; author_avatar: string | null; author_role: string; answer_count: number; report_count: number; solved: boolean; pinned: boolean; hidden: boolean; hidden_reason: string | null; last_activity: string; created_at: string }
type Ans = { id: string; post_id: string; user_id: string; body: string; author_name: string; author_state: string | null; author_avatar: string | null; author_role: string; helpful: number; report_count: number; best: boolean; hidden: boolean; hidden_reason: string | null; created_at: string }

const SUBJ = ['General', ...SUBJECTS.map((s: any) => s.name), 'Admission & Universities']
const ICON: Record<string, string> = { General: '💬', 'Admission & Universities': '🎓', ...Object.fromEntries(SUBJECTS.map((s: any) => [s.name, s.icon])) }
const errText = (e: any) => String(e?.message || e || 'Something went wrong').replace(/^.*?ERROR:\s*/, '')
const ago = (iso: string, now: number) => {
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return Math.floor(s / 60) + ' min ago'
  if (s < 86400) return Math.floor(s / 3600) + ' h ago'
  if (s < 7 * 86400) return Math.floor(s / 86400) + ' d ago'
  return new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' })
}
const initials = (n: string) => (n || 'S').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('')
const REASONS = ['Rude or bullying', 'Spam or advert', 'Wrong or misleading answer', 'Exam malpractice / leaked paper', 'Asking for contact details', 'Something else']
const BAN_DAYS: [number, string][] = [[1, '1 day'], [7, '7 days'], [30, '30 days'], [3650, 'For good']]

function Avatar({ name, url, tutor }: { name: string; url: string | null; tutor: boolean }) {
  return url ? <img src={url} alt="" className={`w-9 h-9 rounded-full object-cover shrink-0 ${tutor ? 'ring-2 ring-[#D4AF37]' : ''}`} />
    : <span className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-xs font-black ${tutor ? 'bg-[#D4AF37] text-[#0A2463]' : 'bg-[#E0E7FF] text-[#0A2463]'}`}>{initials(name)}</span>
}
function Who({ name, state, role, when }: { name: string; state: string | null; role: string; when: string }) {
  return <p className="text-xs text-gray-500 leading-tight"><b className="text-[#0A2463]">{name || 'Student'}</b>{role === 'tutor' && <span className="ml-1 text-[9px] font-black bg-[#D4AF37] text-[#0A2463] rounded px-1.5 py-0.5 align-middle">TUTOR</span>}{state ? ` • ${state}` : ''} • {when}</p>
}

export default function CommunityPage() {
  const router = useRouter()
  usePresence('In the Community')
  const [user, setUser] = useState<any>(null)
  const prof = useProfile(user)
  const mod = ['teacher', 'admin', 'super_admin'].includes(prof.role)
  const [tab, setTab] = useState<'latest' | 'open' | 'mine' | 'mod' | 'online'>('latest')
  const [subject, setSubject] = useState('')
  const [search, setSearch] = useState('')
  const [posts, setPosts] = useState<Post[] | null>(null)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState<Post | null>(null)
  const [answers, setAnswers] = useState<Ans[]>([])
  const [myHelpful, setMyHelpful] = useState<Record<string, boolean>>({})
  const [reply, setReply] = useState('')
  const [ask, setAsk] = useState<any>(null)
  const [report, setReport] = useState<{ kind: 'post' | 'answer'; id: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [ban, setBan] = useState<any>(null)
  const [queue, setQueue] = useState<any[] | null>(null)
  const [bans, setBans] = useState<any[]>([])
  const [myBan, setMyBan] = useState<any>(null)
  const [now, setNow] = useState(0)
  const [mounted, setMounted] = useState(false)
  const [toast, setToast] = useState('')

  useEffect(() => {
    setMounted(true); setNow(Date.now())
    supabase.auth.getSession().then(({ data }: any) => { const u = data.session?.user; if (!u) router.push('/'); else setUser(u) })
    const t = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(t)
  }, [router])
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2600) }

  const loadPosts = async () => {
    if (!user) return
    let q: any = supabase.from('community_posts').select('*')
    if (tab === 'mine') q = q.eq('user_id', user.id)
    if (tab === 'open') q = q.eq('answer_count', 0)
    if (subject) q = q.eq('subject', subject)
    const term = search.trim().replace(/[%_,()]/g, ' ')
    if (term) q = q.ilike('title', `%${term}%`)
    q = q.order('pinned', { ascending: false }).order('last_activity', { ascending: false }).limit(60)
    const { data, error } = await q
    if (error) { setErr(/community_posts/.test(error.message) ? 'The Community is not switched on yet: the admin needs to run the latest supabase-setup.sql (section 26).' : errText(error)); setPosts([]); return }
    setErr(''); setPosts(data || [])
  }
  useEffect(() => { if (tab !== 'mod' && tab !== 'online') loadPosts() }, [user, tab, subject]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setTimeout(() => { if (tab !== 'mod') loadPosts() }, 400); return () => clearTimeout(t) }, [search]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!user) return
    supabase.from('community_bans').select('until, reason').eq('user_id', user.id).maybeSingle().then(({ data }: any) => {
      if (data && (!data.until || new Date(data.until).getTime() > Date.now())) setMyBan(data); else setMyBan(null)
    }, () => {})
  }, [user])

  const loadThread = async (p: Post) => {
    const { data, error } = await supabase.from('community_answers').select('*').eq('post_id', p.id).order('created_at', { ascending: true })
    if (error) { setErr(errText(error)); return }
    setAnswers(data || [])
    const ids = (data || []).map((a: Ans) => a.id)
    if (ids.length) {
      const { data: h } = await supabase.from('community_helpful').select('answer_id').in('answer_id', ids)
      setMyHelpful(Object.fromEntries((h || []).map((x: any) => [x.answer_id, true])))
    } else setMyHelpful({})
  }
  const openPost = (p: Post) => { setOpen(p); setReply(''); setAnswers([]); loadThread(p); window.scrollTo({ top: 0 }) }
  useEffect(() => {
    if (!open) return
    const t = setInterval(() => loadThread(open), 30000)
    return () => clearInterval(t)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const refreshOpen = async () => {
    if (!open) return
    const { data } = await supabase.from('community_posts').select('*').eq('id', open.id).maybeSingle()
    if (data) setOpen(data); loadThread(open)
  }

  const loadMod = async () => {
    const [q, b] = await Promise.all([supabase.rpc('community_report_queue'), supabase.rpc('community_ban_list')])
    if (q.error) { setErr(errText(q.error)); setQueue([]); return }
    setQueue(q.data || []); setBans(b.data || [])
  }
  useEffect(() => { if (tab === 'mod' && mod) loadMod() }, [tab, mod]) // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- actions ----------
  const submitAsk = async () => {
    if (!ask) return
    const title = String(ask.title || '').trim(), body = String(ask.body || '').trim()
    if (title.length < 5) { setErr('Write your question in at least 5 letters.'); return }
    setBusy(true); setErr('')
    const { data, error } = await supabase.from('community_posts').insert({ subject: ask.subject || 'General', title: title.slice(0, 150), body: body.slice(0, 3000) }).select('*').single()
    setBusy(false)
    if (error) { setErr(errText(error)); return }
    setAsk(null); flash('✅ Your question is live. Students and tutors will answer soon.'); loadPosts()
    if (data) openPost(data)
  }
  const submitReply = async () => {
    if (!open) return
    const body = reply.trim()
    if (body.length < 2) return
    setBusy(true); setErr('')
    const { error } = await supabase.from('community_answers').insert({ post_id: open.id, body: body.slice(0, 3000) })
    setBusy(false)
    if (error) { setErr(errText(error)); return }
    setReply(''); flash('✅ Answer posted. Thank you for helping!'); refreshOpen()
  }
  const toggleHelpful = async (a: Ans) => {
    if (a.user_id === user?.id) { flash('You cannot mark your own answer as helpful.'); return }
    const on = !myHelpful[a.id]
    setMyHelpful(h => ({ ...h, [a.id]: on }))
    const { error } = on ? await supabase.from('community_helpful').insert({ answer_id: a.id }) : await supabase.from('community_helpful').delete().eq('answer_id', a.id).eq('user_id', user.id)
    if (error) { setErr(errText(error)); setMyHelpful(h => ({ ...h, [a.id]: !on })); return }
    if (open) loadThread(open)
  }
  const markBest = async (a: Ans) => {
    const { error } = await supabase.rpc('community_mark_best', { p_answer: a.id })
    if (error) setErr(errText(error)); else { flash('⭐ Marked as the best answer.'); refreshOpen() }
  }
  const removeMine = async (kind: 'post' | 'answer', id: string) => {
    if (!confirm(kind === 'post' ? 'Delete your question and all its answers?' : 'Delete your answer?')) return
    const { error } = await supabase.from(kind === 'post' ? 'community_posts' : 'community_answers').delete().eq('id', id)
    if (error) { setErr(errText(error)); return }
    if (kind === 'post') { setOpen(null); loadPosts() } else refreshOpen()
  }
  const sendReport = async (reason: string) => {
    if (!report) return
    const { error } = await supabase.from('community_reports').insert({ kind: report.kind, target_id: report.id, reason })
    setReport(null)
    if (error) flash(/duplicate|unique/i.test(error.message) ? 'You already reported this. A moderator will check it.' : errText(error))
    else flash('⚑ Thanks. A moderator will look at it.')
  }
  const moderate = async (kind: 'post' | 'answer', id: string, action: 'hide' | 'show' | 'pin' | 'clear', reason = '') => {
    const { error } = await supabase.rpc('community_moderate', { p_kind: kind, p_id: id, p_action: action, p_reason: reason || null })
    if (error) { setErr(errText(error)); return }
    flash(action === 'hide' ? 'Hidden from students.' : action === 'show' ? 'Restored.' : action === 'pin' ? 'Pin changed.' : 'Reports cleared.')
    if (tab === 'mod') loadMod()
    if (open) refreshOpen(); else loadPosts()
  }
  const doBan = async (days: number) => {
    if (!ban) return
    const { error } = await supabase.rpc('community_ban', { p_user: ban.user_id, p_days: days, p_reason: ban.reason || null })
    if (error) { setErr(errText(error)); return }
    flash(days > 0 ? `${ban.name || 'Student'} cannot post for ${days >= 3650 ? 'good' : days + ' day(s)'}.` : 'Ban lifted.')
    setBan(null); if (tab === 'mod') loadMod()
  }

  const sortedAnswers = useMemo(() => [...answers].sort((a, b) => (Number(b.best) - Number(a.best)) || (b.helpful - a.helpful) || (new Date(a.created_at).getTime() - new Date(b.created_at).getTime())), [answers])
  const when = (iso: string) => mounted && now ? ago(iso, now) : ''

  // ---------- UI pieces ----------
  const ModBar = ({ kind, id, hidden, authorId, authorName, pinned }: { kind: 'post' | 'answer'; id: string; hidden: boolean; authorId: string; authorName: string; pinned?: boolean }) => !mod ? null : (
    <div className="flex gap-1.5 flex-wrap mt-2 pt-2 border-t border-dashed">
      <span className="text-[10px] font-black text-purple-700 self-center">🛡️ MOD</span>
      {hidden ? <button onClick={() => moderate(kind, id, 'show')} className="text-[11px] font-bold rounded-lg px-2 py-1 bg-green-600 text-white">Restore</button>
        : <button onClick={() => { const r = prompt('Reason for hiding (shown to the author):', 'Breaks the Community rules'); if (r !== null) moderate(kind, id, 'hide', r) }} className="text-[11px] font-bold rounded-lg px-2 py-1 bg-red-600 text-white">Hide</button>}
      {kind === 'post' && <button onClick={() => moderate(kind, id, 'pin')} className="text-[11px] font-bold rounded-lg px-2 py-1 border border-purple-300 text-purple-700">{pinned ? 'Unpin' : '📌 Pin'}</button>}
      {authorId !== user?.id && <button onClick={() => setBan({ user_id: authorId, name: authorName, reason: '' })} className="text-[11px] font-bold rounded-lg px-2 py-1 border border-red-300 text-red-700">🚫 Ban author</button>}
    </div>
  )

  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF] pb-24`}>
      <div className="bg-[#0A2463] text-white px-4 py-4 sticky top-0 z-20 shadow-lg">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-2">
          <p className="font-black text-lg" style={DISPLAY}>{open ? '💬 Question' : '💬 Community'}</p>
          <button onClick={() => open ? (setOpen(null), loadPosts()) : router.push('/dashboard')} className="bg-white/10 border border-white/30 px-3 py-1.5 rounded-lg text-xs font-bold">{open ? '← All questions' : '← Dashboard'}</button>
        </div>
      </div>
      <div className="max-w-2xl mx-auto px-4 mt-4 space-y-3">
        {err && <p className="text-sm font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{err}</p>}
        {myBan && <p className="text-sm font-bold text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2">🚫 A moderator has paused your posting{myBan.until ? ` until ${new Date(myBan.until).toLocaleDateString()}` : ''}. You can still read.{myBan.reason ? ` Reason: ${myBan.reason}` : ''}</p>}

        {/* ======== THREAD ======== */}
        {open ? <>
          <div className={`bg-white rounded-2xl shadow p-4 ${open.hidden ? 'border-2 border-red-300' : ''}`}>
            {open.hidden && <p className="text-xs font-black text-red-700 mb-2">Hidden from students: {open.hidden_reason || 'reported'}</p>}
            <div className="flex items-center gap-2"><Avatar name={open.author_name} url={open.author_avatar} tutor={open.author_role === 'tutor'} /><Who name={open.author_name} state={open.author_state} role={open.author_role} when={when(open.created_at)} /></div>
            <p className="text-[11px] font-black text-[#B8860B] mt-3">{ICON[open.subject] || '💬'} {open.subject}{open.solved ? ' • ✅ SOLVED' : ''}</p>
            <p className="font-black text-[#0A2463] text-lg leading-snug" style={DISPLAY}>{open.title}</p>
            {open.body && <p className="text-sm text-gray-700 whitespace-pre-wrap mt-2">{open.body}</p>}
            <div className="flex gap-2 mt-3 flex-wrap">
              {open.user_id === user?.id ? <button onClick={() => removeMine('post', open.id)} className="text-xs font-bold text-red-700 border border-red-200 rounded-lg px-2.5 py-1">Delete my question</button>
                : <button onClick={() => setReport({ kind: 'post', id: open.id })} className="text-xs font-bold text-gray-500 border rounded-lg px-2.5 py-1">⚑ Report</button>}
            </div>
            <ModBar kind="post" id={open.id} hidden={open.hidden} authorId={open.user_id} authorName={open.author_name} pinned={open.pinned} />
          </div>
          <p className="font-black text-[#0A2463] text-sm mt-1">{answers.length} answer{answers.length === 1 ? '' : 's'}</p>
          {sortedAnswers.map(a => (
            <div key={a.id} className={`bg-white rounded-2xl shadow-sm p-4 border ${a.best ? 'border-green-400 ring-2 ring-green-100' : a.hidden ? 'border-red-300' : 'border-transparent'}`}>
              {a.best && <p className="text-[11px] font-black text-green-700 mb-1">⭐ BEST ANSWER</p>}
              {a.hidden && <p className="text-xs font-black text-red-700 mb-1">Hidden: {a.hidden_reason || 'reported'}</p>}
              <div className="flex items-center gap-2"><Avatar name={a.author_name} url={a.author_avatar} tutor={a.author_role === 'tutor'} /><Who name={a.author_name} state={a.author_state} role={a.author_role} when={when(a.created_at)} /></div>
              <p className="text-sm text-gray-800 whitespace-pre-wrap mt-2">{a.body}</p>
              <div className="flex gap-1.5 mt-3 flex-wrap items-center">
                <button onClick={() => toggleHelpful(a)} className={`text-xs font-bold rounded-lg px-2.5 py-1 border ${myHelpful[a.id] ? 'bg-[#0A2463] text-white border-[#0A2463]' : 'bg-white'}`}>👍 Helpful {a.helpful ? `• ${a.helpful}` : ''}</button>
                {(open.user_id === user?.id || mod) && !a.best && <button onClick={() => markBest(a)} className="text-xs font-bold rounded-lg px-2.5 py-1 border border-green-300 text-green-700">✓ Best answer</button>}
                {a.user_id === user?.id ? <button onClick={() => removeMine('answer', a.id)} className="text-xs font-bold text-red-700 rounded-lg px-2.5 py-1 border border-red-200">Delete</button>
                  : <button onClick={() => setReport({ kind: 'answer', id: a.id })} className="text-xs font-bold text-gray-500 rounded-lg px-2.5 py-1 border">⚑ Report</button>}
              </div>
              <ModBar kind="answer" id={a.id} hidden={a.hidden} authorId={a.user_id} authorName={a.author_name} />
            </div>
          ))}
          {!myBan && !open.hidden && <div className="bg-white rounded-2xl shadow p-3 sticky bottom-3">
            <textarea value={reply} onChange={e => setReply(e.target.value)} rows={3} maxLength={3000} placeholder="Write a helpful answer. Explain the working, not just the option letter." className="w-full border rounded-xl px-3 py-2 text-sm outline-none focus:border-[#0A2463]" />
            <div className="flex items-center justify-between gap-2 mt-2">
              <p className="text-[10px] text-gray-400">Be kind. No links or phone numbers.</p>
              <button disabled={busy || reply.trim().length < 2} onClick={submitReply} className="bg-[#0A2463] text-white font-black text-sm rounded-xl px-4 py-2 disabled:opacity-40">{busy ? 'Posting…' : 'Post answer'}</button>
            </div>
          </div>}
        </> : <>
          {/* ======== LIST ======== */}
          <div className="rounded-2xl p-5 text-white shadow-xl border-b-4 border-[#D4AF37] bg-gradient-to-br from-[#0A2463] via-[#1E40AF] to-[#0E7490]">
            <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">STUDENTS HELPING STUDENTS • ALL 36 STATES</p>
            <p className="font-black text-2xl mt-1 leading-tight" style={DISPLAY}>Stuck on a question? Ask the Community.</p>
            <p className="text-sm text-white/80 mt-1">Post the question you don’t understand. Students from across Nigeria and our tutors will explain it.</p>
            {!myBan && <button onClick={() => { setErr(''); setAsk({ subject: subject || 'General', title: '', body: '' }) }} className="mt-4 w-full bg-white text-[#0A2463] font-black rounded-xl py-3 shadow">✍️ Ask a question</button>}
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {([['latest', '🕒 Latest'], ['online', '🟢 Online'], ['open', '🙋 Unanswered'], ['mine', '👤 My questions'], ...(mod ? [['mod', '🛡️ Moderation']] : [])] as [string, string][]).map(([k, v]) => (
              <button key={k} onClick={() => { setTab(k as any); setErr('') }} className={`text-xs font-black rounded-full px-3 py-2 whitespace-nowrap border ${tab === k ? 'bg-[#0A2463] text-white border-[#0A2463]' : 'bg-white text-[#0A2463]'}`}>{v}</button>
            ))}
          </div>

          {tab === 'online' && <OnlineNow />}
          {tab !== 'mod' && tab !== 'online' && <>
            <div className="flex gap-2">
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="🔍 Search questions" className="flex-1 min-w-0 border rounded-xl px-3 py-2.5 text-sm bg-white outline-none focus:border-[#0A2463]" />
              <select value={subject} onChange={e => setSubject(e.target.value)} className="border rounded-xl px-2 py-2.5 text-sm bg-white max-w-[45%]">
                <option value="">All subjects</option>{SUBJ.map(s => <option key={s} value={s}>{ICON[s]} {s}</option>)}
              </select>
            </div>
            {posts === null ? <p className="text-center text-sm text-gray-500 py-8">Loading…</p>
              : !posts.length && !err ? <div className="bg-white rounded-2xl shadow p-6 text-center"><p className="text-4xl">🌱</p><p className="font-black text-[#0A2463] mt-2">{tab === 'mine' ? 'You have not asked anything yet' : 'No questions here yet'}</p><p className="text-sm text-gray-600 mt-1">Be the first to ask!</p></div>
              : posts.map(p => (
                <button key={p.id} onClick={() => openPost(p)} className={`w-full text-left bg-white rounded-2xl shadow-sm p-4 border hover:border-[#0A2463] ${p.pinned ? 'border-[#D4AF37]' : p.hidden ? 'border-red-300' : 'border-transparent'}`}>
                  <div className="flex items-center gap-2"><Avatar name={p.author_name} url={p.author_avatar} tutor={p.author_role === 'tutor'} /><Who name={p.author_name} state={p.author_state} role={p.author_role} when={when(p.last_activity)} /></div>
                  <p className="text-[11px] font-black text-[#B8860B] mt-2">{p.pinned ? '📌 PINNED • ' : ''}{ICON[p.subject] || '💬'} {p.subject}{p.hidden ? ' • 🚫 HIDDEN' : ''}</p>
                  <p className="font-black text-[#0A2463] leading-snug">{p.title}</p>
                  {p.body && <p className="text-xs text-gray-600 mt-1 line-clamp-2">{p.body}</p>}
                  <div className="flex gap-2 mt-2 text-[11px] font-bold">
                    <span className={`rounded-full px-2 py-0.5 ${p.answer_count ? 'bg-blue-50 text-blue-800' : 'bg-orange-50 text-orange-700'}`}>💬 {p.answer_count ? `${p.answer_count} answer${p.answer_count === 1 ? '' : 's'}` : 'Needs an answer'}</span>
                    {p.solved && <span className="rounded-full px-2 py-0.5 bg-green-50 text-green-700">✅ Solved</span>}
                  </div>
                </button>
              ))}
          </>}

          {tab === 'mod' && mod && <div className="space-y-3">
            <div className="bg-white rounded-2xl shadow p-4">
              <p className="font-black text-[#0A2463]" style={DISPLAY}>Reported ({queue?.length ?? '…'})</p>
              <p className="text-[11px] text-gray-500">3 reports hide an item automatically until you decide. Hide it, or Keep it to clear the reports.</p>
              <div className="mt-3 space-y-2">
                {queue === null ? <p className="text-sm text-gray-500">Loading…</p> : !queue.length ? <p className="text-sm text-gray-500">🎉 Nothing to review.</p> : queue.map((r: any) => (
                  <div key={r.kind + r.target_id} className={`rounded-xl border p-3 ${r.hidden ? 'border-red-300 bg-red-50' : 'bg-gray-50'}`}>
                    <p className="text-[11px] font-black text-gray-500">{r.kind === 'post' ? 'QUESTION' : 'ANSWER'} by {r.author_name} • {r.reports} report{r.reports === 1 ? '' : 's'}{r.hidden ? ' • hidden' : ''}</p>
                    <p className="text-sm text-gray-800 mt-1 whitespace-pre-wrap line-clamp-4">{r.body}</p>
                    <p className="text-[11px] text-red-700 mt-1">Reasons: {r.reasons}</p>
                    <div className="flex gap-1.5 flex-wrap mt-2">
                      <button onClick={() => moderate(r.kind, r.target_id, 'hide', 'Removed after reports')} className="text-[11px] font-bold rounded-lg px-2 py-1 bg-red-600 text-white">Hide</button>
                      <button onClick={() => moderate(r.kind, r.target_id, 'show')} className="text-[11px] font-bold rounded-lg px-2 py-1 bg-green-600 text-white">Keep (clear reports)</button>
                      <button onClick={() => setBan({ user_id: r.author_id, name: r.author_name, reason: r.reasons })} className="text-[11px] font-bold rounded-lg px-2 py-1 border border-red-300 text-red-700">🚫 Ban author</button>
                      <button onClick={async () => { const { data } = await supabase.from('community_posts').select('*').eq('id', r.post_id).maybeSingle(); if (data) openPost(data) }} className="text-[11px] font-bold rounded-lg px-2 py-1 border">Open thread</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="bg-white rounded-2xl shadow p-4">
              <p className="font-black text-[#0A2463]" style={DISPLAY}>Banned students ({bans.length})</p>
              {!bans.length ? <p className="text-sm text-gray-500 mt-1">Nobody is banned.</p> : <div className="divide-y mt-2">{bans.map((b: any) => (
                <div key={b.user_id} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0"><p className="text-sm font-bold text-[#0A2463] truncate">{b.name || b.email || 'Student'}</p><p className="text-[11px] text-gray-500 truncate">{b.until ? `until ${new Date(b.until).toLocaleDateString()}` : 'for good'}{b.reason ? ` • ${b.reason}` : ''}</p></div>
                  <button onClick={() => { setBan({ user_id: b.user_id, name: b.name }); setTimeout(() => {}, 0) }} className="text-[11px] font-bold rounded-lg px-2 py-1 border border-green-300 text-green-700 shrink-0">Change / lift</button>
                </div>
              ))}</div>}
            </div>
          </div>}
        </>}
      </div>

      {toast && <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[70] bg-[#0A2463] text-white text-sm font-bold rounded-xl px-4 py-2.5 shadow-xl max-w-[90vw]">{toast}</div>}

      {/* ask sheet */}
      {ask && mounted && createPortal(
        <div className={`${FONT_CLASSES} fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center`} onClick={() => setAsk(null)}>
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl max-h-[92dvh] overflow-y-auto p-5" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between"><p className="font-black text-[#0A2463] text-lg" style={DISPLAY}>Ask the Community</p><button onClick={() => setAsk(null)} className="text-2xl text-gray-400" aria-label="Close">×</button></div>
            <label className="block text-xs font-bold text-gray-600 mt-3">Subject</label>
            <select value={ask.subject} onChange={e => setAsk({ ...ask, subject: e.target.value })} className="w-full border rounded-xl px-2 py-2.5 text-sm mt-1 bg-white">{SUBJ.map(s => <option key={s} value={s}>{ICON[s]} {s}</option>)}</select>
            <label className="block text-xs font-bold text-gray-600 mt-3">Your question (short)</label>
            <input value={ask.title} onChange={e => setAsk({ ...ask, title: e.target.value })} maxLength={150} placeholder="e.g. How do I find the median of grouped data?" className="w-full border rounded-xl px-3 py-2.5 text-sm mt-1 outline-none focus:border-[#0A2463]" />
            <label className="block text-xs font-bold text-gray-600 mt-3">Details (type the full question and options, and what confuses you)</label>
            <textarea value={ask.body} onChange={e => setAsk({ ...ask, body: e.target.value })} rows={6} maxLength={3000} className="w-full border rounded-xl px-3 py-2 text-sm mt-1 outline-none focus:border-[#0A2463]" />
            <div className="mt-3 text-[11px] text-gray-600 bg-[#FFF8DC] border border-[#F3E7B5] rounded-xl p-3">
              <p className="font-black text-[#0A2463]">Community rules</p>
              <p>✔ Be kind and helpful. ✔ Explain answers. ✘ No links, emails or phone numbers. ✘ No insults, adverts or leaked exam papers. Breaking the rules can get you banned.</p>
            </div>
            {err && <p className="text-xs font-bold text-red-700 mt-2">{err}</p>}
            <button disabled={busy} onClick={submitAsk} className="w-full mt-4 bg-gradient-to-r from-[#0A2463] to-[#1E4DB5] text-white font-black rounded-xl py-3 disabled:opacity-50">{busy ? 'Posting…' : 'Post my question'}</button>
          </div>
        </div>, document.body)}

      {/* report sheet */}
      {report && mounted && createPortal(
        <div className={`${FONT_CLASSES} fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center`} onClick={() => setReport(null)}>
          <div className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-5" onClick={e => e.stopPropagation()}>
            <p className="font-black text-[#0A2463] text-lg" style={DISPLAY}>⚑ Report this {report.kind === 'post' ? 'question' : 'answer'}</p>
            <p className="text-xs text-gray-500">Why? A moderator will check it. Reports are private.</p>
            <div className="mt-3 space-y-1.5">{REASONS.map(r => <button key={r} onClick={() => sendReport(r)} className="w-full text-left text-sm font-bold border rounded-xl px-3 py-2.5 hover:border-[#0A2463]">{r}</button>)}</div>
            <button onClick={() => setReport(null)} className="w-full mt-3 text-sm font-bold text-gray-500 py-2">Cancel</button>
          </div>
        </div>, document.body)}

      {/* ban sheet (moderators) */}
      {ban && mounted && createPortal(
        <div className={`${FONT_CLASSES} fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center`} onClick={() => setBan(null)}>
          <div className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-5" onClick={e => e.stopPropagation()}>
            <p className="font-black text-[#0A2463] text-lg" style={DISPLAY}>🚫 Stop {ban.name || 'this student'} posting</p>
            <p className="text-xs text-gray-500">They can still read and use the rest of the app. They get a notice with your reason.</p>
            <input value={ban.reason || ''} onChange={e => setBan({ ...ban, reason: e.target.value })} maxLength={200} placeholder="Reason (e.g. insulting other students)" className="w-full border rounded-xl px-3 py-2.5 text-sm mt-3" />
            <div className="grid grid-cols-2 gap-2 mt-3">{BAN_DAYS.map(([d, l]) => <button key={d} onClick={() => doBan(d)} className="text-sm font-black rounded-xl py-2.5 bg-red-600 text-white">{l}</button>)}</div>
            <button onClick={() => doBan(0)} className="w-full mt-2 text-sm font-black rounded-xl py-2.5 border border-green-300 text-green-700">Lift ban</button>
            <button onClick={() => setBan(null)} className="w-full mt-1 text-sm font-bold text-gray-500 py-2">Cancel</button>
          </div>
        </div>, document.body)}
    </div>
  )
}
