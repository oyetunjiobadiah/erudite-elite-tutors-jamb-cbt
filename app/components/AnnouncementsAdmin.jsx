'use client'
// Phase I: post and manage announcements (supabase-setup.sql section 15).
//   Admin dashboard tab "📢 Announcements": Erudite Elite staff post to everyone / students / free / Premium / staff;
//     admins can also post to one tutorial's members.
//   My Tutorial (director / tutors of an ACTIVE tutorial): pass centreId -> posts go only to that tutorial's members.
// Each post can be shared to WhatsApp groups with one tap (no WhatsApp API needed), and emailed once through Resend
// (app/api/notify/announcement; supabase-setup.sql section 16), and sent to PHONES once (Phase K push notifications,
// app/api/notify/push; section 22) when the push keys are set on Netlify.
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import './offlineAuth'   // keeps students logged in when offline
import { pushConfigured, pushItem, PushKeyMaker } from './pwa'

const pushNote = (r) => !r ? ' 📲 Phones: not sent (check your internet, then use "📲 Send to phones").'
  : r.error ? ' 📲 Phones: ' + r.error
  : ` 📲 Sent to ${r.sent} phone${r.sent === 1 ? '' : 's'}.`

const inputCls = 'w-full border rounded-lg px-3 py-2 text-sm outline-none focus:border-[#0A2463] bg-white'
const errText = (e) => String(e?.message || e || 'Something went wrong').replace(/^.*?ERROR:\s*/, '')
const AUD = { all: 'Everyone', students: 'All students', free: 'Free students only', premium: 'Premium students only', staff: 'Tutors & admins only', centre: 'One tutorial' }
const EXPIRES = [['0', 'Never'], ['1', '1 day'], ['3', '3 days'], ['7', '1 week'], ['30', '1 month']]
const fmt = (d) => d ? new Date(d).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''

export const whatsappLink = (a, origin = '') => {
  const link = a.link ? (a.link.startsWith('/') ? origin + a.link : a.link) : ''
  return 'https://wa.me/?text=' + encodeURIComponent(`📢 *${a.title}*\n\n${a.body || ''}${link ? `\n\n${link}` : ''}\n\n— Erudite Elite Tutors`)
}

export default function AnnouncementsAdmin({ isAdmin = false, centres = /** @type {any[]} */ ([]), centreId = /** @type {any} */ (null), centreName = '', showKeys = false }) {
  const fixed = !!centreId
  const canPush = pushConfigured()
  const blank = { title: '', body: '', link: '', audience: fixed ? 'centre' : 'all', centre: centreId || '', pinned: false, expires: fixed ? '7' : '0', email: false, push: true }
  const [f, setF] = useState(blank)
  const [list, setList] = useState(null)
  const [counts, setCounts] = useState({})
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState('')

  const load = async () => {
    let q = supabase.from('announcements').select('*').order('created_at', { ascending: false }).limit(100)
    if (fixed) q = q.eq('centre_id', centreId)
    const { data, error } = await q
    if (error) { setList([]); setMsg('Could not load announcements. Has supabase-setup.sql section 15 been run? ' + error.message); return }
    setList(data || [])
    const ids = (data || []).map(a => a.id)
    if (ids.length) {
      const r = await supabase.rpc('announcement_read_counts', { p_ids: ids })
      if (!r.error && Array.isArray(r.data)) setCounts(Object.fromEntries(r.data.map(x => [x.announcement_id, Number(x.reads)])))
    }
  }
  useEffect(() => { load() }, [centreId]) // eslint-disable-line react-hooks/exhaustive-deps

  const post = async () => {
    setMsg('')
    const title = f.title.trim(), link = f.link.trim()
    if (!title) { setMsg('❌ Write a title.'); return }
    if (link && !/^https:\/\//i.test(link) && !/^\/[A-Za-z0-9/_?=&.%-]*$/.test(link)) { setMsg('❌ The link must start with https:// (or be an app page like /learn).'); return }
    if (f.audience === 'centre' && !f.centre) { setMsg('❌ Choose the tutorial.'); return }
    const days = Number(f.expires)
    const row = {
      title, body: f.body.trim(), link: link || null, audience: f.audience, pinned: f.pinned,
      centre_id: f.audience === 'centre' ? f.centre : null,
      expires_at: days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null,
    }
    setBusy(true)
    const { data: made, error } = await supabase.from('announcements').insert(row).select('*').single()
    setBusy(false)
    if (error) { setMsg('❌ ' + errText(error)); return }
    const posted = '✅ Posted. It appears in the 🔔 bell for ' + (f.audience === 'centre' ? (centreName || centres.find(c => c.id === f.centre)?.name || 'the tutorial') + "'s members." : AUD[f.audience].toLowerCase() + '.')
    setMsg(posted)
    const wantEmail = f.email, wantPush = canPush && f.push
    setF({ ...blank })
    let note = posted
    if (wantPush && made?.id) {
      setMsg(posted + ' 📲 Sending to phones…')
      note += pushNote(await pushItem('announcement', made.id))
      setMsg(note)
    }
    if (wantEmail && made?.id) await emailIt(made, note + ' ')
    else load()
  }
  // 📲 send to phones (push notifications) through the server; each announcement can be sent to phones once
  const pushIt = async (a) => {
    setSending(a.id); setMsg('📲 Sending to phones…')
    const r = await pushItem('announcement', a.id)
    setMsg(pushNote(r).trim())
    setSending('')
    load()
  }
  // 📧 send by email (Resend) through the server; each announcement can be emailed once
  const emailIt = async (a, before = '') => {
    setMsg(before + '📧 Sending emails… please wait, do not close this page.')
    setSending(a.id)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/notify/announcement', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session?.access_token || '') }, body: JSON.stringify({ id: a.id }) })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) setMsg(before + '❌ Email not sent: ' + (j.error || 'server error ' + r.status))
      else setMsg(before + `📧 Emailed to ${j.sent} ${j.sent === 1 ? 'person' : 'people'}.` + (j.failed ? ` ${j.failed} could not be sent (${j.error || 'email limit'}).` : '') + (j.total === 0 ? ' (Nobody in this group has emails switched on.)' : ''))
    } catch (e) { setMsg(before + '❌ Email not sent: ' + errText(e)) }
    setSending('')
    load()
  }
  const remove = async (a) => {
    if (!confirm(`Delete "${a.title}"? It disappears for everyone.`)) return
    const { error } = await supabase.from('announcements').delete().eq('id', a.id)
    if (error) { setMsg('❌ ' + errText(error)); return }
    load()
  }
  const endNow = async (a) => {
    const { error } = await supabase.from('announcements').update({ expires_at: new Date().toISOString() }).eq('id', a.id)
    if (error) { setMsg('❌ ' + errText(error)); return }
    load()
  }
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const live = (a) => !a.expires_at || new Date(a.expires_at) > new Date()

  return (
    <div className="space-y-4">
      {showKeys && <PushKeyMaker />}
      <div className="bg-white rounded-2xl shadow p-4">
        <p className="font-black text-[#0A2463]">📢 New announcement{fixed ? ` to ${centreName || 'your tutorial'}` : ''}</p>
        <p className="text-[11px] text-gray-500">Shows in the 🔔 bell and on Dashboard Home of everyone it is for.</p>
        <div className="space-y-2 mt-3">
          <input value={f.title} maxLength={140} onChange={e => setF({ ...f, title: e.target.value })} placeholder="Title, e.g. Physics live class moved to 6 pm" className={inputCls} />
          <textarea value={f.body} maxLength={4000} rows={4} onChange={e => setF({ ...f, body: e.target.value })} placeholder="Message" className={inputCls} />
          <input value={f.link} onChange={e => setF({ ...f, link: e.target.value })} placeholder="Link (optional): https://... or an app page like /learn" className={inputCls} />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {!fixed && (
              <select value={f.audience} onChange={e => setF({ ...f, audience: e.target.value })} className={inputCls} aria-label="Who is it for">
                {['all', 'students', 'free', 'premium', 'staff'].map(k => <option key={k} value={k}>{AUD[k]}</option>)}
                {isAdmin && centres.length > 0 && <option value="centre">{AUD.centre}</option>}
              </select>)}
            {!fixed && f.audience === 'centre' && (
              <select value={f.centre} onChange={e => setF({ ...f, centre: e.target.value })} className={inputCls} aria-label="Tutorial">
                <option value="">Choose the tutorial</option>
                {centres.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>)}
            <select value={f.expires} onChange={e => setF({ ...f, expires: e.target.value })} className={inputCls} aria-label="Remove after">
              {EXPIRES.map(([v, l]) => <option key={v} value={v}>Remove after: {l}</option>)}
            </select>
            <label className="flex items-center gap-2 text-sm font-bold text-[#0A2463] px-1"><input type="checkbox" checked={f.pinned} onChange={e => setF({ ...f, pinned: e.target.checked })} className="w-4 h-4" /> 📌 Pin to the top</label>
          </div>
          {canPush && <label className="flex items-start gap-2 text-sm font-bold text-[#0A2463] px-1"><input type="checkbox" checked={f.push} onChange={e => setF({ ...f, push: e.target.checked })} className="w-4 h-4 mt-0.5" /><span>📲 Also send it to phones <span className="block text-[11px] font-normal text-gray-500">A pop-up message on the phones of everyone it is for who turned notifications on.</span></span></label>}
          <label className="flex items-start gap-2 text-sm font-bold text-[#0A2463] px-1"><input type="checkbox" checked={f.email} onChange={e => setF({ ...f, email: e.target.checked })} className="w-4 h-4 mt-0.5" /><span>📧 Also send it by email <span className="block text-[11px] font-normal text-gray-500">To everyone it is for who has emails switched on. Each announcement can be emailed once.</span></span></label>
          <button disabled={busy} onClick={post} className="w-full sm:w-auto bg-[#0A2463] text-white font-black rounded-lg px-5 py-2.5 text-sm disabled:opacity-50">{busy ? 'Posting…' : '📢 Post announcement'}</button>
          {msg && <p className="text-sm font-bold text-[#0A2463]">{msg}</p>}
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow p-4">
        <div className="flex items-center gap-2"><p className="font-black text-[#0A2463] flex-1">Posted announcements</p><button onClick={load} className="text-xs font-bold border rounded-lg px-3 py-1.5">🔄 Refresh</button></div>
        {list === null ? <p className="text-sm text-gray-500 mt-3">Loading…</p> : !list.length ? <p className="text-sm text-gray-500 mt-3">Nothing posted yet.</p> : (
          <ul className="mt-3 divide-y">{list.map(a => (
            <li key={a.id} className="py-3">
              <div className="flex flex-wrap items-start gap-2">
                <p className="flex-1 min-w-[160px] font-bold text-sm">{a.pinned && '📌 '}{a.title}</p>
                <span className={`text-[10px] font-black rounded-full px-2 py-0.5 ${live(a) ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-500'}`}>{live(a) ? 'SHOWING' : 'ENDED'}</span>
              </div>
              {a.body && <p className="text-xs text-gray-600 mt-1 whitespace-pre-line break-words line-clamp-3">{a.body}</p>}
              <p className="text-[11px] text-gray-400 mt-1">{a.audience === 'centre' ? '🏫 ' + (centreName || centres.find(c => c.id === a.centre_id)?.name || 'Tutorial') : AUD[a.audience]} • {fmt(a.created_at)}{a.expires_at ? ` • until ${fmt(a.expires_at)}` : ''} • 👁 {counts[a.id] || 0} read{a.emailed_at ? ` • 📧 emailed to ${a.email_count ?? 0}` : ''}{a.pushed_at ? ` • 📲 ${a.push_count ?? 0} phone${a.push_count === 1 ? '' : 's'}` : ''}</p>
              <div className="flex flex-wrap gap-2 mt-2">
                <a href={whatsappLink(a, origin)} target="_blank" rel="noopener noreferrer" className="text-xs font-bold bg-[#25D366] text-white rounded-lg px-3 py-1.5">Share on WhatsApp</a>
                {live(a) && !a.emailed_at && <button disabled={!!sending} onClick={() => { if (confirm(`Email "${a.title}" to everyone it is for?`)) emailIt(a) }} className="text-xs font-bold bg-[#0A2463] text-white rounded-lg px-3 py-1.5 disabled:opacity-50">{sending === a.id ? 'Sending…' : '📧 Email it'}</button>}
                {canPush && live(a) && !a.pushed_at && <button disabled={!!sending} onClick={() => { if (confirm(`Send "${a.title}" to the phones of everyone it is for?`)) pushIt(a) }} className="text-xs font-bold bg-[#D4AF37] text-[#0A2463] rounded-lg px-3 py-1.5 disabled:opacity-50">{sending === a.id ? 'Sending…' : '📲 Send to phones'}</button>}
                {live(a) && <button onClick={() => endNow(a)} className="text-xs font-bold border rounded-lg px-3 py-1.5">Stop showing</button>}
                <button onClick={() => remove(a)} className="text-xs font-bold border border-red-200 text-red-600 rounded-lg px-3 py-1.5">Delete</button>
              </div>
            </li>))}</ul>)}
      </div>
    </div>
  )
}
