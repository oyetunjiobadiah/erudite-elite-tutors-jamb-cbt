'use client'
// RECORDED CLASSES (user, Dec 17): Learning Portal > "🎬 Class Videos" (per subject, and "All class recordings" on the
// subject list). Table class_videos + bucket 'class-videos' (supabase-setup.sql section 31).
// A recording is a link (YouTube, Google Drive, Vimeo, any https video) or an uploaded video file.
// Tutors / staff (and active centre directors/tutors for their own centre) add, edit and delete recordings here.
// Free plan: the newest recording of each subject; Premium: every recording.
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../../lib/supabase'
import { SUBJECTS, TOPICS } from '../data/topics'

const ytId = (u) => { const m = String(u).match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/); return m ? m[1] : '' }
const driveId = (u) => { const m = String(u).match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([A-Za-z0-9_-]{10,})/); return m ? m[1] : '' }
const vimeoId = (u) => { const m = String(u).match(/vimeo\.com\/(?:video\/)?(\d{6,})/); return m ? m[1] : '' }
const isFile = (u) => /\.(mp4|webm|ogg|mov|m4v)(\?|$)/i.test(u) || /\/storage\/v1\/object\/public\/class-videos\//.test(u)
export const videoKind = (u) => ytId(u) ? 'YouTube' : driveId(u) ? 'Google Drive' : vimeoId(u) ? 'Vimeo' : isFile(u) ? 'Video file' : 'Link'
const fmtDate = (d) => { try { return new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) } catch { return d } }
const readWatched = () => { try { return JSON.parse(localStorage.getItem('eet_watched') || '[]') } catch { return [] } }

function Player({ v, onClose }) {
  const y = ytId(v.url), d = driveId(v.url), vm = vimeoId(v.url)
  const src = y ? `https://www.youtube-nocookie.com/embed/${y}?rel=0&autoplay=1` : d ? `https://drive.google.com/file/d/${d}/preview` : vm ? `https://player.vimeo.com/video/${vm}?autoplay=1` : ''
  return createPortal(
    <div className="fixed inset-0 z-[100] bg-black/90 flex flex-col" onClick={onClose}>
      <div className="flex items-center gap-3 p-3 text-white" onClick={e => e.stopPropagation()}>
        <button onClick={onClose} className="font-bold text-sm bg-white/15 rounded-lg px-3 py-1.5">✕ Close</button>
        <p className="font-bold text-sm truncate flex-1">{v.title}</p>
        <a href={v.url} target="_blank" rel="noreferrer" className="text-xs underline shrink-0">Open in new tab</a>
      </div>
      <div className="flex-1 flex items-center justify-center px-2 pb-4" onClick={e => e.stopPropagation()}>
        {src ? <iframe src={src} title={v.title} className="w-full max-w-5xl aspect-video rounded-xl bg-black" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
          : isFile(v.url) ? <video src={v.url} controls autoPlay playsInline className="w-full max-w-5xl max-h-full rounded-xl bg-black" />
          : <div className="bg-white rounded-2xl p-6 text-center max-w-sm"><p className="font-black text-[#0A2463]">This recording opens on another site</p><a href={v.url} target="_blank" rel="noreferrer" className="inline-block mt-3 bg-[#0A2463] text-white font-bold rounded-xl px-4 py-2">▶ Watch it</a></div>}
      </div>
      {v.description && <p className="text-white/80 text-sm px-4 pb-4 max-w-5xl mx-auto w-full whitespace-pre-line" onClick={e => e.stopPropagation()}>{v.description}</p>}
    </div>, document.body)
}

function Editor({ v, subject, centres, canAll, onClose, onSaved }) {
  const [f, setF] = useState(() => ({ title: v?.title || '', subject: v?.subject ?? subject ?? '', topic: v?.topic || '', url: v?.url || '', description: v?.description || '',
    class_date: v?.class_date || new Date(Date.now() + 3600e3).toISOString().slice(0, 10), duration_min: v?.duration_min || '', centre_id: v?.centre_id || (canAll ? '' : centres[0]?.centre_id || '') }))
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(''), [err, setErr] = useState('')
  const set = (k, val) => setF(o => ({ ...o, [k]: val }))
  const save = async () => {
    setErr('')
    if (f.title.trim().length < 3) return setErr('Give the recording a title.')
    let url = f.url.trim()
    try {
      if (file) {
        setBusy('Uploading the video… keep this page open.')
        const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '')
        const path = `${f.centre_id || 'all'}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
        const { error } = await supabase.storage.from('class-videos').upload(path, file, { contentType: file.type || 'video/mp4', upsert: false })
        if (error) throw new Error(/size|large|exceed/i.test(error.message) ? 'That file is too big for your Supabase plan. Upload it to YouTube (Unlisted) or Google Drive and paste the link instead.' : error.message)
        url = supabase.storage.from('class-videos').getPublicUrl(path).data.publicUrl
      }
      if (!/^https:\/\/\S+$/i.test(url)) throw new Error('Paste the video link (it must start with https://) or choose a video file.')
      setBusy('Saving…')
      const row = { title: f.title.trim(), subject: f.subject || null, topic: f.topic || null, url, description: f.description.trim() || null, class_date: f.class_date, duration_min: f.duration_min ? Number(f.duration_min) : null, centre_id: f.centre_id || null }
      const { error } = v?.id ? await supabase.from('class_videos').update(row).eq('id', v.id) : await supabase.from('class_videos').insert(row)
      if (error) throw error
      onSaved()
    } catch (e) { setErr(e.message || 'Could not save.'); setBusy('') }
  }
  const topics = f.subject ? TOPICS[f.subject] || [] : []
  const inp = 'w-full border rounded-lg px-3 py-2 text-sm mt-1'
  return createPortal(
    <div className="fixed inset-0 z-[100] bg-black/60 flex items-end sm:items-center justify-center p-2 sm:p-4" onClick={busy ? undefined : onClose}>
      <div className="w-full max-w-lg bg-white rounded-2xl p-5 max-h-[92dvh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <p className="font-black text-[#0A2463] text-lg">{v?.id ? 'Edit recording' : '🎬 Add a class recording'}</p>
        <label className="block text-xs font-bold mt-3">Title<input value={f.title} onChange={e => set('title', e.target.value)} maxLength={140} placeholder="e.g. Motion: equations of motion (Class 3)" className={inp} /></label>
        <div className="grid grid-cols-2 gap-2 mt-2">
          <label className="block text-xs font-bold">Subject<select value={f.subject} onChange={e => { set('subject', e.target.value); set('topic', '') }} className={inp}><option value="">General / several</option>{SUBJECTS.map(s => <option key={s.name} value={s.name}>{s.name}</option>)}</select></label>
          <label className="block text-xs font-bold">Topic<select value={f.topic} onChange={e => set('topic', e.target.value)} disabled={!topics.length} className={inp}><option value="">(any)</option>{topics.map(t => <option key={t} value={t}>{t}</option>)}</select></label>
          <label className="block text-xs font-bold">Class date<input type="date" value={f.class_date} onChange={e => set('class_date', e.target.value)} className={inp} /></label>
          <label className="block text-xs font-bold">Length (minutes)<input type="number" min={1} max={600} value={f.duration_min} onChange={e => set('duration_min', e.target.value)} placeholder="optional" className={inp} /></label>
        </div>
        {(centres.length > 0 || !canAll) && (
          <label className="block text-xs font-bold mt-2">Who can watch it<select value={f.centre_id} onChange={e => set('centre_id', e.target.value)} className={inp}>
            {canAll && <option value="">Everyone (Erudite Elite)</option>}
            {centres.map(c => <option key={c.centre_id} value={c.centre_id}>{c.name}: its students only</option>)}
          </select></label>)}
        <label className="block text-xs font-bold mt-2">Video link<input value={f.url} onChange={e => set('url', e.target.value)} disabled={!!file} placeholder="https://youtu.be/…  or a Google Drive / Vimeo link" className={inp} /></label>
        <p className="text-[11px] text-gray-500 mt-1">Best: upload the Zoom recording to YouTube as <b>Unlisted</b> and paste the link (plays smoothly on every phone and saves data). Google Drive: set sharing to “Anyone with the link”.</p>
        {!v?.id && <label className="block text-xs font-bold mt-2">…or upload a video file<input type="file" accept="video/*" onChange={e => setFile(e.target.files?.[0] || null)} className="block w-full text-xs mt-1" /></label>}
        {file && <p className="text-[11px] text-gray-500 mt-1">{file.name} · {(file.size / 1048576).toFixed(1)} MB. Big files need a paid Supabase plan (free plan: 50 MB per file).</p>}
        <label className="block text-xs font-bold mt-2">What was taught (optional)<textarea value={f.description} onChange={e => set('description', e.target.value)} maxLength={1500} rows={3} className={inp} /></label>
        {err && <p className="text-sm font-bold text-red-600 mt-2">{err}</p>}
        {busy && <p className="text-sm font-bold text-[#1E4DB5] mt-2 animate-pulse">{busy}</p>}
        <div className="flex gap-2 mt-4">
          <button onClick={save} disabled={!!busy} className="flex-1 bg-[#0A2463] text-white font-black rounded-xl py-3 disabled:opacity-50">{v?.id ? 'Save changes' : 'Add recording'}</button>
          <button onClick={onClose} disabled={!!busy} className="px-4 bg-[#F5F7FF] text-[#0A2463] font-bold rounded-xl">Cancel</button>
        </div>
      </div>
    </div>, document.body)
}

/** @param {{ subject?: string, premium?: boolean, canAll?: boolean, centres?: any[], centreNames?: Record<string, string>, onPremium?: () => void, centreOnly?: string }} props */
// centreOnly: a tutorial's own space shows only that tutorial's recordings (and new ones go to it)
export default function ClassVideos({ subject = '', premium = false, canAll = false, centres = [], centreNames = {}, onPremium, centreOnly = '' }) {
  const [list, setList] = useState(null)
  const [err, setErr] = useState('')
  const [tick, setTick] = useState(0)
  const [q, setQ] = useState('')
  const [subj, setSubj] = useState(subject)
  const [play, setPlay] = useState(null)
  const [edit, setEdit] = useState(null)     // null | {} (new) | row
  const [watched, setWatched] = useState([])
  const canPost = canAll || centres.length > 0
  useEffect(() => setSubj(subject), [subject])
  useEffect(() => setWatched(readWatched()), [])
  useEffect(() => {
    let live = true
    setErr('')
    let qy = supabase.from('class_videos').select('*').order('class_date', { ascending: false }).order('created_at', { ascending: false }).limit(500)
    if (subject) qy = qy.eq('subject', subject)
    if (centreOnly) qy = qy.eq('centre_id', centreOnly)
    qy.then(({ data, error }) => { if (!live) return; if (error) { setErr('Class recordings are not set up yet (run the class-videos SQL in Supabase).'); setList([]) } else setList(data || []) }, () => live && setList([]))
    return () => { live = false }
  }, [subject, tick, centreOnly])

  // free plan: the newest recording of each subject
  const freeIds = useMemo(() => { const seen = new Set(), ids = new Set(); for (const v of list || []) { const k = v.subject || '-'; if (!seen.has(k)) { seen.add(k); ids.add(v.id) } } return ids }, [list])
  const needle = q.trim().toLowerCase()
  const shown = (list || []).filter(v => (!subj || v.subject === subj) && (!needle || `${v.title} ${v.topic || ''} ${v.subject || ''} ${v.description || ''}`.toLowerCase().includes(needle)))
  const subjectsWith = [...new Set((list || []).map(v => v.subject).filter(Boolean))]
  const open = (v) => {
    if (!premium && !freeIds.has(v.id)) { onPremium && onPremium(); return }
    setPlay(v)
    const w = [...new Set([v.id, ...readWatched()])].slice(0, 500); setWatched(w)
    try { localStorage.setItem('eet_watched', JSON.stringify(w)) } catch {}
  }
  const del = async (v) => {
    if (!confirm(`Delete “${v.title}”? Students will no longer see it.`)) return
    const { error } = await supabase.from('class_videos').delete().eq('id', v.id)
    if (error) alert(error.message); else setTick(t => t + 1)
  }
  const mineCentre = (v) => !v.centre_id ? canAll : centres.some(c => c.centre_id === v.centre_id)

  return (
    <div className="mt-3">
      <div className="bg-gradient-to-r from-[#7F1D1D] to-[#0A2463] text-white rounded-2xl p-5 border-b-4 border-[#D4AF37]">
        <p className="text-[10px] font-black tracking-widest text-[#F5D76E]">RECORDED CLASSES</p>
        <h2 className="font-black text-xl">🎬 {subject ? `${subject} class videos` : 'All class recordings'}</h2>
        <p className="text-xs text-white/75 mt-1">Missed a class or want to go over it again? Every recorded lesson is here. {premium ? '' : 'Free plan: the newest video of each subject. Premium: every video.'}</p>
        <div className="flex gap-2 mt-3">
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search recordings…" className="flex-1 min-w-0 rounded-lg px-3 py-2 text-sm text-[#0A2463]" />
          {canPost && <button onClick={() => setEdit({})} className="bg-[#D4AF37] text-[#0A2463] font-black text-xs px-3 rounded-lg shrink-0">＋ Add recording</button>}
        </div>
      </div>
      {!subject && subjectsWith.length > 1 && <div className="flex gap-1.5 overflow-x-auto py-3">
        <button onClick={() => setSubj('')} className={`shrink-0 text-[11px] font-bold px-3 py-1.5 rounded-full border ${!subj ? 'bg-[#0A2463] text-white' : 'bg-white'}`}>All</button>
        {subjectsWith.map(s => <button key={s} onClick={() => setSubj(s)} className={`shrink-0 text-[11px] font-bold px-3 py-1.5 rounded-full border ${subj === s ? 'bg-[#0A2463] text-white' : 'bg-white'}`}>{SUBJECTS.find(x => x.name === s)?.icon} {s}</button>)}
      </div>}
      {err && <p className="text-xs text-gray-500 bg-white rounded-xl p-3 mt-3">{err}</p>}
      {list === null ? <p className="text-center text-sm text-gray-500 py-10">Loading recordings…</p>
        : !shown.length ? <div className="bg-white rounded-2xl p-8 text-center mt-3"><p className="text-4xl">🎥</p><p className="font-black text-[#0A2463] mt-2">No recordings yet</p><p className="text-xs text-gray-500 mt-1">{canPost ? 'Add the recording of your last class with “＋ Add recording”.' : 'Recordings of your classes will appear here after each class.'}</p></div>
        : <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-3">
            {shown.map(v => {
              const locked = !premium && !freeIds.has(v.id), y = ytId(v.url), seen = watched.includes(v.id)
              return (
                <div key={v.id} className="bg-white rounded-2xl overflow-hidden shadow-sm border">
                  <button onClick={() => open(v)} className="block w-full relative aspect-video bg-gradient-to-br from-[#0A2463] to-[#6D28D9]">
                    {y && <img src={`https://i.ytimg.com/vi/${y}/hqdefault.jpg`} alt="" loading="lazy" onError={e => { e.currentTarget.style.display = "none" }} className="absolute inset-0 w-full h-full object-cover" />}
                    <span className="absolute inset-0 flex items-center justify-center"><span className={`w-14 h-14 rounded-full flex items-center justify-center text-2xl shadow-xl ${locked ? 'bg-white/90' : 'bg-[#D4AF37]'}`}>{locked ? '🔒' : '▶'}</span></span>
                    {v.duration_min && <span className="absolute bottom-2 right-2 bg-black/75 text-white text-[10px] font-bold px-1.5 py-0.5 rounded">{v.duration_min} min</span>}
                    {seen && <span className="absolute top-2 left-2 bg-green-600 text-white text-[10px] font-bold px-1.5 py-0.5 rounded">✓ Watched</span>}
                  </button>
                  <div className="p-3">
                    <p className="font-black text-sm text-[#0A2463] leading-snug">{v.title}</p>
                    <p className="text-[11px] text-gray-500 mt-0.5">{[v.subject, v.topic].filter(Boolean).join(' · ') || 'General'} · {fmtDate(v.class_date)}</p>
                    <div className="flex gap-1 flex-wrap mt-1.5">
                      <span className="text-[10px] font-bold bg-[#F5F7FF] text-[#0A2463] px-1.5 py-0.5 rounded">{videoKind(v.url)}</span>
                      {v.centre_id && <span className="text-[10px] font-bold bg-[#FFF8DC] text-[#7A5B00] px-1.5 py-0.5 rounded">🏫 {centreNames[v.centre_id] || 'My tutorial'}</span>}
                      {locked && <span className="text-[10px] font-bold bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded">Premium</span>}
                    </div>
                    {canPost && mineCentre(v) && <div className="flex gap-3 mt-2 text-[11px] font-bold"><button onClick={() => setEdit(v)} className="text-[#1E4DB5]">✏️ Edit</button><button onClick={() => del(v)} className="text-red-600">🗑 Delete</button></div>}
                  </div>
                </div>
              )
            })}
          </div>}
      {play && <Player v={play} onClose={() => setPlay(null)} />}
      {edit && <Editor v={edit.id ? edit : null} subject={subject} centres={centres} canAll={canAll} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); setTick(t => t + 1) }} />}
    </div>
  )
}
