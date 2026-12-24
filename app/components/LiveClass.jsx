'use client'
// LIVE CLASSES (Supabase table "live_classes", see supabase-setup.sql).
// Tutor: posts the Zoom (or Google Meet / Teams) link for a class, "Start Live Class" opens it in a new tab
//        for screen sharing, and "End class" closes it.
// Student: sees a pulsing LIVE NOW banner (dashboard + Learning Portal) with a Join button, plus upcoming classes.
// Who is a tutor: app_metadata.role = "teacher" / "tutor" / "admin" / "owner" in Supabase Auth (see supabase-setup.sql),
// or an email listed in NEXT_PUBLIC_TEACHER_EMAILS (comma separated) in .env.local. (user_metadata is NOT trusted:
// students can edit it.) The database itself only lets app_metadata tutors create or end classes.
// TUTORIAL CENTRES (Phase E2, supabase-setup.sql section 8): a class can belong to one centre (live_classes.centre_id);
// only that centre's members see it. Classes with no centre are Erudite Elite's own classes and everyone sees them.
// Centre directors/teachers pick which centre a class is for; Erudite Elite tutors can also post to everyone.
import { useEffect, useState, useCallback } from 'react'
import { supabase } from '../../lib/supabase'
import { pushItem } from './pwa'

const LIVE_HOURS = 6   // a class counts as live for up to 6 hours after its start unless ended earlier

export const isTeacherUser = user => {
  if (!user) return false
  const role = String(user.app_metadata?.role || '').toLowerCase()
  if (['teacher', 'tutor', 'admin', 'owner'].includes(role)) return true
  const list = (process.env.NEXT_PUBLIC_TEACHER_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean)
  return !!user.email && list.includes(user.email.toLowerCase())
}

const isLive = c => !c.ends_at && new Date(c.starts_at).getTime() <= Date.now() && Date.now() - new Date(c.starts_at).getTime() < LIVE_HOURS * 3600e3
const when = d => new Date(d).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const safeUrl = u => /^https:\/\/[^\s]+$/i.test((u || '').trim())

export function useLiveClasses() {
  const [classes, setClasses] = useState([])
  const load = useCallback(async () => {
    try {
      const since = new Date(Date.now() - LIVE_HOURS * 3600e3).toISOString()
      const q = sel => supabase.from('live_classes').select(sel).is('ends_at', null).gte('starts_at', since).order('starts_at', { ascending: true }).limit(100)
      let { data, error } = await q('*, centres(name)')
      if (error) ({ data, error } = await q('*'))   // centres table not set up yet: old behaviour
      if (!error && Array.isArray(data)) setClasses(data)
    } catch {}
  }, [])
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t) }, [load])
  return { classes, live: classes.filter(isLive), upcoming: classes.filter(c => !isLive(c) && new Date(c.starts_at).getTime() > Date.now()), reload: load }
}

// Pulsing banner shown while classes are live. Several classes can run at the same time (e.g. Biology and
// Literature at 6 pm, in one tutorial or many): each live class the student may see gets its own Join button.
export function LiveBanner({ live = /** @type {any[]} */ ([]), onOpen = /** @type {any} */ (undefined) }) {
  if (!live.length) return null
  const shown = live.slice(0, 4)
  return (
    <div className="mt-4 rounded-2xl p-4 text-white shadow-xl border-2 border-white/30" style={{ background: 'linear-gradient(120deg,#DC2626,#9333EA 60%,#0A2463)' }}>
      <div className="flex items-center gap-2">
        <span className="relative flex h-3.5 w-3.5"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" /><span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-white" /></span>
        <p className="text-[11px] font-black tracking-widest flex-1">{live.length > 1 ? `${live.length} LIVE CLASSES NOW` : 'LIVE CLASS NOW'}</p>
        {onOpen && <button onClick={onOpen} className="text-[11px] font-bold underline">All classes</button>}
      </div>
      <div className="mt-2 space-y-2">
        {shown.map(c => (
          <div key={c.id || c.meeting_url} className="flex flex-wrap items-center gap-3 bg-white/10 rounded-xl p-2.5">
            <div className="flex-1 min-w-[160px]">
              <p className="font-black break-words">{c.title}</p>
              <p className="text-[11px] text-white/80 break-words">{[c.centres?.name, c.subject, c.topic].filter(Boolean).join(' • ')}</p>
            </div>
            <a href={c.meeting_url} target="_blank" rel="noreferrer" className="bg-white text-[#DC2626] font-black px-4 py-2 rounded-xl text-sm shadow-lg hover:scale-105 transition-transform">🎥 Join</a>
          </div>
        ))}
        {live.length > shown.length && onOpen && <button onClick={onOpen} className="text-xs font-bold underline">+{live.length - shown.length} more live classes</button>}
      </div>
    </div>
  )
}

// Panel: list of live / upcoming classes; tutors can also start, schedule and end classes
export default function LiveClassPanel({ open, onClose, user, classes, reload, defaultSubject = '', defaultTopic = '', onStarted, isTutor = false }) {
  // isTutor: passed by pages that also know the profiles role (teachers added at /admin)
  const teacher = isTutor || isTeacherUser(user)
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [subject, setSubject] = useState(defaultSubject)
  const [topic, setTopic] = useState(defaultTopic)
  const [at, setAt] = useState('')          // '' = start now
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [audiences, setAudiences] = useState(null)   // [{id: '' (everyone) | centre id, label}]
  const [audience, setAudience] = useState('')

  useEffect(() => { setSubject(defaultSubject); setTopic(defaultTopic); if (defaultTopic) setTitle(`${defaultSubject}: ${defaultTopic}`) }, [defaultSubject, defaultTopic, open])
  useEffect(() => { try { const u = localStorage.getItem('eet_last_meeting'); if (u) setUrl(u) } catch {} }, [])
  // who the tutor can post for: Erudite Elite (everyone) and/or the tutorial centres where they teach
  useEffect(() => {
    if (!open || !teacher) return
    let alive = true
    ;(async () => {
      let role = '', mine = []
      try { const r = await supabase.rpc('my_role'); if (!r.error) role = r.data || '' } catch {}
      try { const r = await supabase.rpc('my_centres'); if (!r.error && Array.isArray(r.data)) mine = r.data } catch {}
      const main = isTeacherUser(user) || ['teacher', 'admin', 'super_admin'].includes(role)
      const list = [
        ...(main || !mine.length ? [{ id: '', label: 'Erudite Elite – all students' }] : []),
        ...mine.filter(c => c.active && (c.role === 'director' || c.role === 'teacher')).map(c => ({ id: c.centre_id, label: `${c.name} – its students only` })),
      ]
      if (alive) { setAudiences(list); setAudience(a => list.some(x => x.id === a) ? a : (list[0]?.id || '')) }
    })()
    return () => { alive = false }
  }, [open, teacher, user])

  if (!open) return null
  const live = classes.filter(isLive), upcoming = classes.filter(c => !isLive(c) && new Date(c.starts_at).getTime() > Date.now())

  const save = async now => {
    setMsg('')
    if (!safeUrl(url)) { setMsg('Paste the full meeting link, starting with https://'); return }
    if (!title.trim()) { setMsg('Give the class a title'); return }
    const starts = now || !at ? new Date() : new Date(at)
    // open the meeting tab first (browsers block pop-ups that come after an await)
    const tab = now ? window.open(url.trim(), '_blank', 'noopener') : null
    setBusy(true)
    try {
      const row = { title: title.trim(), subject, topic, meeting_url: url.trim(), starts_at: starts.toISOString(), created_by: user?.id }
      if (audience) row.centre_id = audience   // a tutorial centre's class (only its students see it)
      // our own id, so the phones of its students can be told about this class straight after (Phase K push)
      try { if (typeof crypto !== 'undefined' && crypto.randomUUID) row.id = crypto.randomUUID() } catch {}
      const { error } = await supabase.from('live_classes').insert(row)
      if (error) throw error
      if (row.id) pushItem('live', row.id)   // fire and forget: quiet if phone notifications are not set up
      localStorage.setItem('eet_last_meeting', url.trim())
      await reload(); setMsg(now ? 'Class is LIVE. Students now see the Join button.' : 'Class scheduled.')
      if (now && onStarted) onStarted()
    } catch (e) { setMsg('Could not save the class (check your internet and the live_classes table).'); if (tab) tab.focus() }
    setBusy(false)
  }
  const end = async id => {
    try { await supabase.from('live_classes').update({ ends_at: new Date().toISOString() }).eq('id', id); await reload() } catch {}
  }

  return (
    <div className="fixed inset-0 bg-black/60 z-[80] flex items-center justify-center p-3" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="rounded-t-2xl p-4 text-white flex justify-between items-start" style={{ background: 'linear-gradient(120deg,#0A2463,#1E4DB5 55%,#DC2626)' }}>
          <div><p className="text-[11px] font-black tracking-widest text-[#D4AF37]">ERUDITE ELITE TUTORS</p><p className="font-black text-lg">🎥 Live Classes</p></div>
          <button onClick={onClose} className="text-white/80 font-black text-lg px-2">✕</button>
        </div>
        <div className="p-4 space-y-3">
          {live.length === 0 && upcoming.length === 0 && <p className="text-xs text-gray-500 text-center py-3">No live or upcoming classes right now.</p>}
          {live.map(c => (
            <div key={c.id} className="border-2 border-red-300 bg-red-50 rounded-xl p-3">
              <p className="text-[10px] font-black text-red-600 tracking-widest">● LIVE NOW</p>
              <p className="font-black text-[#0A2463]">{c.title}</p>
              <p className="text-[11px] text-gray-500">{[c.centres?.name, c.subject, c.topic].filter(Boolean).join(' • ')} • started {when(c.starts_at)}</p>
              <div className="flex gap-2 mt-2">
                <a href={c.meeting_url} target="_blank" rel="noreferrer" className="flex-1 text-center bg-red-600 text-white font-black py-2 rounded-lg text-sm">🎥 Join</a>
                {teacher && <button onClick={() => end(c.id)} className="px-3 bg-gray-100 font-bold rounded-lg text-xs">End class</button>}
              </div>
            </div>
          ))}
          {upcoming.map(c => (
            <div key={c.id} className="border rounded-xl p-3">
              <p className="text-[10px] font-black text-[#D4AF37] tracking-widest">UPCOMING • {when(c.starts_at)}</p>
              <p className="font-bold text-[#0A2463]">{c.title}</p>
              <p className="text-[11px] text-gray-500">{[c.centres?.name, c.subject, c.topic].filter(Boolean).join(' • ')}</p>
              {teacher && <button onClick={() => end(c.id)} className="mt-2 text-[11px] font-bold text-red-600 underline">Cancel</button>}
            </div>
          ))}

          {teacher && (
            <div className="border-t pt-3">
              <p className="font-black text-[#0A2463]">Tutor: start or schedule a class</p>
              <p className="text-[11px] text-gray-500">Create the meeting in Zoom first, then paste its link here.</p>
              {audiences && audiences.length > 1 && (
                <label className="text-[11px] text-gray-600 mt-2 block font-bold">Who is this class for?
                  <select value={audience} onChange={e => setAudience(e.target.value)} className="w-full border rounded-lg px-3 py-2 mt-1 text-sm font-bold">
                    {audiences.map(a => <option key={a.id || 'all'} value={a.id}>{a.label}</option>)}
                  </select>
                </label>
              )}
              {audiences && audiences.length === 1 && audiences[0].id && <p className="text-[11px] font-bold text-[#0A2463] mt-2">For: {audiences[0].label}</p>}
              <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Class title, e.g. Mathematics: Sets" className="w-full border rounded-lg px-3 py-2 mt-2 text-sm" />
              <div className="grid grid-cols-2 gap-2 mt-2">
                <input value={subject} onChange={e => setSubject(e.target.value)} placeholder="Subject" className="border rounded-lg px-3 py-2 text-sm" />
                <input value={topic} onChange={e => setTopic(e.target.value)} placeholder="Topic" className="border rounded-lg px-3 py-2 text-sm" />
              </div>
              <input value={url} onChange={e => setUrl(e.target.value)} placeholder="https://us05web.zoom.us/j/..." className="w-full border rounded-lg px-3 py-2 mt-2 text-sm" />
              <label className="text-[11px] text-gray-600 mt-2 block">Schedule for later (leave empty to start now):<input type="datetime-local" value={at} onChange={e => setAt(e.target.value)} className="w-full border rounded-lg px-3 py-2 mt-1 text-sm" /></label>
              {msg && <p className="text-[11px] font-bold mt-2 text-[#0A2463]">{msg}</p>}
              <div className="flex gap-2 mt-3">
                <button disabled={busy} onClick={() => save(true)} className="flex-1 text-white font-black py-3 rounded-xl text-sm shadow-lg disabled:opacity-50" style={{ background: 'linear-gradient(120deg,#DC2626,#9333EA)' }}>🔴 Start Live Class</button>
                <button disabled={busy || !at} onClick={() => save(false)} className="px-4 bg-[#0A2463] text-white font-bold rounded-xl text-xs disabled:opacity-40">Schedule</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
