'use client'
// TUTORIAL SPACE - staff panels used inside /tutorial/class (SQL sections 8-18, 33, 37):
//  StudentsPanel: waiting students (manual approval: approve / reject / approve all), members (search, make student,
//                 remove, remove + block for a leaked key), blocked list (director unblocks).
//  SettingsPanel: student key + tutor key, how students join (automatic / director approves), brand colour + logo,
//                 plan: activate / renew / upgrade mid-year (pay the difference for the time left), announcements.
//  brandOf(c) / textOn(hex) / pickLogoColour(url): the tutorial's own colours for its space.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { startPayment } from './payments'
import { usePlayApp } from './playApp'
import AnnouncementsAdmin from './AnnouncementsAdmin'
import { CentreLogo, uploadCentreLogo } from './CentrePicker'

const naira = n => n == null ? '' : '₦' + Number(n).toLocaleString()
const fmtDate = d => d ? new Date(d).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : ''
const errText = e => String(e?.message || e || 'Something went wrong').replace(/^.*?ERROR:\s*/, '')
const ROLE = { director: 'Director', teacher: 'Tutor', student: 'Student' }

// ---------- brand colours ----------
export const DEFAULT_BRAND = '#0A2463'
export const brandOf = c => (c?.brand_color && /^#[0-9a-f]{6}$/i.test(c.brand_color)) ? c.brand_color : DEFAULT_BRAND
const lum = hex => { const v = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(x => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] }
export const textOn = hex => lum(hex) > 0.4 ? '#14213D' : '#FFFFFF'
// a darker shade for gradients and pressed states
export const shade = (hex, f = 0.72) => '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * f).toString(16).padStart(2, '0')).join('')
// the logo's strongest colour (ignores white, black and grey backgrounds)
export async function pickLogoColour(url) {
  if (!url) return null
  return new Promise(resolve => {
    const img = new Image(); img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const n = 64, cv = document.createElement('canvas'); cv.width = n; cv.height = n
        const x = cv.getContext('2d'); x.drawImage(img, 0, 0, n, n)
        const d = x.getImageData(0, 0, n, n).data, bins = {}
        for (let i = 0; i < d.length; i += 4) {
          const [r, g, b, a] = [d[i], d[i + 1], d[i + 2], d[i + 3]]
          if (a < 200) continue
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0
          if (sat < 0.25 || mx < 40 || mx > 250 && sat < 0.35) continue
          const k = [r >> 4, g >> 4, b >> 4].join(',')
          const w = 1 + sat * 2
          bins[k] = bins[k] || { n: 0, r: 0, g: 0, b: 0 }; bins[k].n += w; bins[k].r += r * w; bins[k].g += g * w; bins[k].b += b * w
        }
        const top = Object.values(bins).sort((a, b) => b.n - a.n)[0]
        if (!top) return resolve(null)
        resolve('#' + [top.r, top.g, top.b].map(v => Math.round(v / top.n).toString(16).padStart(2, '0')).join('').toUpperCase())
      } catch { resolve(null) }
    }
    img.onerror = () => resolve(null)
    img.src = url
  })
}

const Card = ({ children, className = '' }) => <div className={`bg-white rounded-2xl border p-4 ${className}`}>{children}</div>
const Btn = ({ children, onClick, disabled, kind = 'navy', className = '', style }) => (
  <button onClick={onClick} disabled={disabled} style={style} className={`px-3 py-2 rounded-lg text-xs font-black disabled:opacity-40 ${kind === 'gold' ? 'bg-[#D4AF37] text-[#0A2463]' : kind === 'line' ? 'bg-white border text-[#0A2463]' : kind === 'red' ? 'bg-white border border-red-200 text-red-600' : 'bg-[#0A2463] text-white'} ${className}`}>{children}</button>
)
function useRun(after) {
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState('')
  const run = async (fn, ok) => {
    setBusy(true); setMsg('')
    try { const r = await fn(); if (r?.error) throw r.error; if (ok) setMsg(typeof ok === 'function' ? ok(r?.data) : ok); await after?.() } catch (e) { setMsg('❌ ' + errText(e)) }
    setBusy(false)
  }
  return { busy, msg, setMsg, run }
}

// ================= STUDENTS =================
export function StudentsPanel({ c, me, onChanged }) {
  const director = c.role === 'director'
  const [members, setMembers] = useState(null)
  const [waiting, setWaiting] = useState([])
  const [blocked, setBlocked] = useState([])
  const [q, setQ] = useState('')
  const load = useCallback(async () => {
    const m = await supabase.from('centre_members').select('*').eq('centre_id', c.centre_id).limit(5000)
    const rows = m.data || [], ids = rows.map(r => r.user_id), byId = {}
    for (let i = 0; i < ids.length; i += 300) {
      const p = await supabase.from('profiles').select('id, full_name, email, phone, state').in('id', ids.slice(i, i + 300))
      ;(p.data || []).forEach(x => { byId[x.id] = x })
    }
    const order = { director: 0, teacher: 1, student: 2 }
    setMembers(rows.map(r => ({ ...byId[r.user_id], ...r })).sort((a, b) => (order[a.role] - order[b.role]) || String(a.full_name || a.email).localeCompare(String(b.full_name || b.email))))
    const w = await supabase.rpc('centre_join_list', { p_centre: c.centre_id }); setWaiting(w.error ? [] : (w.data || []))
    const b = await supabase.rpc('centre_blocked_list', { p_centre: c.centre_id }); setBlocked(b.error ? [] : (b.data || []))
  }, [c.centre_id])
  useEffect(() => { load() }, [load])
  const { busy, msg, run } = useRun(async () => { await load(); onChanged?.() })
  const decide = (u, ok) => run(() => supabase.rpc('decide_join_request', { p_centre: c.centre_id, p_user: u.user_id, p_approve: ok }), ok ? `✅ ${u.name || 'Student'} approved.` : 'Request turned down.')
  const approveAll = () => confirm(`Approve all ${waiting.length} waiting students?`) && run(() => supabase.rpc('approve_all_requests', { p_centre: c.centre_id }), n => `✅ ${n} student${n === 1 ? '' : 's'} approved.${n < waiting.length ? ' The plan is full: upgrade it to approve the rest.' : ''}`)
  const remove = (m, block) => confirm(block ? `Remove ${m.full_name || m.email} and BLOCK them from joining again with the key?` : `Remove ${m.full_name || m.email} from ${c.name}?`) &&
    run(() => supabase.rpc('remove_centre_member', { p_centre: c.centre_id, p_user: m.user_id, p_block: block }), block ? '✅ Removed and blocked.' : '✅ Removed.')
  const demote = m => confirm(`Make ${m.full_name || m.email} a student again?`) && run(() => supabase.rpc('demote_centre_teacher', { p_centre: c.centre_id, p_user: m.user_id }), '✅ Changed to student.')
  const unblock = b => run(() => supabase.rpc('unblock_centre_member', { p_centre: c.centre_id, p_user: b.user_id }), '✅ Unblocked. They can join again with the key.')
  const needle = q.trim().toLowerCase()
  const shown = useMemo(() => (members || []).filter(m => !needle || `${m.full_name || ''} ${m.email || ''} ${m.phone || ''}`.toLowerCase().includes(needle)), [members, needle])
  const counts = { staff: (members || []).filter(m => m.role !== 'student').length, students: (members || []).filter(m => m.role === 'student').length }
  const csv = () => {
    const rows = [['Name', 'Email', 'Phone', 'State', 'Role', 'Joined']].concat((members || []).map(m => [m.full_name || '', m.email || '', m.phone || '', m.state || '', ROLE[m.role], m.joined_at ? fmtDate(m.joined_at) : '']))
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' })); a.download = `${c.name.replace(/[^\w]+/g, '-')}-members.csv`; a.click()
  }
  return (
    <>
      {waiting.length > 0 && (
        <Card className="border-2 border-[#D4AF37]">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-black text-[#0A2463] flex-1">🙋 Waiting for approval · {waiting.length}</p>
            <Btn kind="gold" disabled={busy} onClick={approveAll}>Approve all</Btn>
          </div>
          <p className="text-[11px] text-gray-500">These students used your access key. Approve the ones who really attend your tutorial.</p>
          <div className="mt-2 divide-y border rounded-lg max-h-96 overflow-y-auto">{waiting.map(u => (
            <div key={u.user_id} className="p-2 flex items-center gap-2 flex-wrap">
              <div className="flex-1 min-w-[160px]"><p className="text-sm font-bold break-words">{u.name || '(no name)'}</p><p className="text-[11px] text-gray-500 [overflow-wrap:anywhere]">{[u.email, u.phone, u.state, u.school].filter(Boolean).join(' · ')}</p></div>
              <Btn disabled={busy} onClick={() => decide(u, true)}>Approve</Btn>
              <Btn kind="red" disabled={busy} onClick={() => decide(u, false)}>Turn down</Btn>
            </div>))}</div>
        </Card>
      )}
      <Card>
        <div className="flex items-center gap-2 flex-wrap">
          <p className="font-black text-[#0A2463] flex-1">👥 Members · {counts.staff} staff · {counts.students} students{c.max_students ? ` (plan: ${c.max_students})` : ''}</p>
          <Btn kind="line" onClick={csv} disabled={!members?.length}>⬇ CSV</Btn>
        </div>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search by name, email or phone" className="w-full border rounded-lg px-3 py-2 text-sm mt-2" />
        {msg && <p className="text-xs font-bold mt-2 text-[#0A2463]">{msg}</p>}
        {members === null ? <p className="text-xs text-gray-500 mt-3">Loading…</p> : (
          <div className="mt-2 divide-y border rounded-lg max-h-[32rem] overflow-y-auto">
            {shown.map(m => (
              <div key={m.user_id} className="p-2 flex items-center gap-2 flex-wrap">
                <div className="flex-1 min-w-[160px]"><p className="text-sm font-bold break-words">{m.full_name || '(no name)'} <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-100 whitespace-nowrap">{ROLE[m.role]}</span></p>
                  <p className="text-[11px] text-gray-500 [overflow-wrap:anywhere]">{[m.email, m.phone].filter(Boolean).join(' · ')}</p></div>
                {director && m.role === 'teacher' && <button disabled={busy} onClick={() => demote(m)} className="text-[11px] font-bold px-2 py-1 border rounded">Make student</button>}
                {m.user_id !== me && m.role !== 'director' && (director || m.role === 'student') && <>
                  <button disabled={busy} onClick={() => remove(m, false)} className="text-[11px] font-bold px-2 py-1 text-red-600 border border-red-200 rounded">Remove</button>
                  <button disabled={busy} onClick={() => remove(m, true)} className="text-[11px] font-bold px-2 py-1 text-white bg-red-600 rounded">Remove &amp; block</button>
                </>}
              </div>))}
            {!shown.length && <p className="p-3 text-xs text-gray-500">{needle ? 'No one matches that search.' : 'No members yet. Share the student access key (Settings) with your students.'}</p>}
          </div>)}
        <p className="text-[11px] text-gray-500 mt-2">“Remove &amp; block” is for someone who is not your student but got the key: they cannot join again with any key of this tutorial. Making a new student key (Settings) also stops the old one.</p>
      </Card>
      {blocked.length > 0 && (
        <Card>
          <p className="font-black text-[#0A2463]">⛔ Blocked · {blocked.length}</p>
          <div className="mt-2 divide-y border rounded-lg">{blocked.map(b => (
            <div key={b.user_id} className="p-2 flex items-center gap-2 flex-wrap">
              <div className="flex-1 min-w-[160px]"><p className="text-sm font-bold break-words">{b.name || '(no name)'}</p><p className="text-[11px] text-gray-500">Blocked {fmtDate(b.banned_at)}</p></div>
              {director && <Btn kind="line" disabled={busy} onClick={() => unblock(b)}>Unblock</Btn>}
            </div>))}</div>
        </Card>
      )}
    </>
  )
}

// ================= SETTINGS =================
// ================= SELF-ENROLMENT (Dec 29, SQL section 42) =================
// Director: let new students find the tutorial in the list and enrol themselves by paying the fee set here.
// Erudite Elite Tutors receives the payment (Paystack) and sends it to the tutorial; the list shows who enrolled.
export function EnrolmentCard({ c }) {
  const director = c.role === 'director'
  const [info, setInfo] = useState(null)
  const [open, setOpen] = useState(false)
  const [fee, setFee] = useState('')
  const [note, setNote] = useState('')
  const [list, setList] = useState([])
  const load = useCallback(async () => {
    const r = await supabase.rpc('centre_enrol_info', { p_centre: c.centre_id })
    if (r.error) { setInfo({ missing: true }); return }
    setInfo(r.data || {}); setOpen(!!r.data?.enabled); setFee(r.data?.fee ? String(r.data.fee) : ''); setNote(r.data?.note || '')
    const l = await supabase.rpc('centre_enrolment_list', { p_centre: c.centre_id }); setList(l.error ? [] : l.data || [])
  }, [c.centre_id])
  useEffect(() => { load() }, [load])
  const { busy, msg, run } = useRun(load)
  if (!info) return null
  if (info.missing) return <Card><p className="text-xs text-gray-500">Self-enrolment needs section 42 of supabase-setup.sql.</p></Card>
  const owed = list.filter(x => x.payout === 'owed').reduce((a, x) => a + x.fee, 0)
  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="font-black text-[#0A2463]">📝 Self-enrolment (new students pay online)</p>
        <span className={`text-[10px] font-black rounded-full px-2 py-0.5 ${info.open ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-500'}`}>{info.open ? 'OPEN' : 'CLOSED'}</span>
      </div>
      <p className="text-xs text-gray-600">Students who do not have your access key can pick {c.name} in the list, see your fee and pay with Paystack. They join at once (your plan's student limit still applies). Erudite Elite Tutors receives the money and sends it to you.</p>
      {director ? <>
        <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={open} onChange={e => setOpen(e.target.checked)} className="w-4 h-4" /> Let students enrol themselves</label>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input value={fee} onChange={e => setFee(e.target.value.replace(/\D/g, '').slice(0, 7))} inputMode="numeric" placeholder="Fee in naira, e.g. 20000" className="border rounded-lg px-3 py-2 text-sm" />
          <input value={note} onChange={e => setNote(e.target.value.slice(0, 300))} placeholder="What the fee covers, e.g. Full JAMB class, Jan to May, Saturdays" className="sm:col-span-2 border rounded-lg px-3 py-2 text-sm" />
        </div>
        <Btn disabled={busy} onClick={() => run(() => supabase.rpc('set_centre_enrolment', { p_centre: c.centre_id, p_open: open, p_fee: Number(fee) || 0, p_note: note }), open ? '✅ Self-enrolment is open.' : '✅ Saved. Self-enrolment is closed.')}>Save</Btn>
      </> : <p className="text-xs text-gray-500">{info.open ? `Fee: N${Number(info.fee).toLocaleString()}.` : 'Closed.'} Only the director can change this.</p>}
      {msg && <p className="text-xs font-bold text-[#0A2463]">{msg}</p>}
      <div>
        <p className="text-xs font-black text-gray-500">STUDENTS WHO ENROLLED THEMSELVES ({list.length}){owed ? ` · N${owed.toLocaleString()} on its way to you` : ''}</p>
        {!list.length ? <p className="text-xs text-gray-500 mt-1">Nobody yet.</p> : <div className="divide-y mt-1">{list.map((x, i) => (
          <div key={i} className="py-1.5 flex items-center gap-2 text-xs"><span className="flex-1 min-w-0 truncate font-bold">{x.name}</span><span>N{Number(x.fee).toLocaleString()}</span><span className="text-gray-400">{new Date(x.at).toLocaleDateString()}</span>
            <span className={`text-[10px] font-black rounded-full px-2 py-0.5 ${x.payout === 'paid' ? 'bg-green-100 text-green-800' : x.payout === 'refunded' ? 'bg-gray-100 text-gray-500' : 'bg-yellow-100 text-yellow-800'}`}>{x.payout === 'paid' ? 'sent to you' : x.payout === 'refunded' ? 'refunded' : 'to be sent'}</span></div>))}</div>}
      </div>
    </Card>
  )
}

export function SettingsPanel({ c, me, plans, onChanged }) {
  const play = usePlayApp()
  const director = c.role === 'director'
  const plan = plans.find(p => p.code === c.plan)
  const free = plan && Number(plan.price_naira) === 0
  const [key, setKey] = useState('')
  const [tkey, setTkey] = useState('')
  const [color, setColor] = useState(brandOf(c))
  const [suggest, setSuggest] = useState(null)
  const [email, setEmail] = useState('')
  const [up, setUp] = useState('')
  const [quote, setQuote] = useState(null)
  const loadKeys = useCallback(async () => {
    const k = await supabase.from('centre_keys').select('access_key').eq('centre_id', c.centre_id).maybeSingle(); setKey(k.data?.access_key || '')
    if (director && c.status === 'active') { const t = await supabase.rpc('centre_tutor_key', { p_centre: c.centre_id }); setTkey(t.error ? '' : t.data || '') }
  }, [c.centre_id, c.status, director])
  useEffect(() => { loadKeys() }, [loadKeys])
  useEffect(() => { setColor(brandOf(c)) }, [c.brand_color])
  useEffect(() => { let a = true; pickLogoColour(c.logo_url).then(x => { if (a) setSuggest(x) }); return () => { a = false } }, [c.logo_url])
  const { busy, msg, setMsg, run } = useRun(async () => { await loadKeys(); onChanged?.() })
  const bigger = plans.filter(p => p.active && Number(p.price_naira || 0) > Number(plan?.price_naira || 0))
  useEffect(() => {
    setQuote(null); if (!up) return
    supabase.rpc('centre_upgrade_quote', { p_centre: c.centre_id, p_plan: up }).then(({ data, error }) => setQuote(error ? { error: errText(error) } : data), () => {})
  }, [up, c.centre_id])
  const copy = (t, what) => { try { navigator.clipboard.writeText(t); setMsg(`✅ ${what} copied.`) } catch {} }
  const share = (t, what) => window.open(`https://wa.me/?text=${encodeURIComponent(`${what} for ${c.name} on Erudite TestHub: ${t}\nOpen the app > My Tutorial > Join, pick ${c.name} and type this key.`)}`, '_blank')
  const changeLogo = async e => {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    await run(async () => {
      const url = await uploadCentreLogo(file, me)
      const r = await supabase.rpc('set_centre_logo', { p_centre: c.centre_id, p_logo: url }); if (r.error) return r
      const col = await pickLogoColour(url)
      if (col && !c.brand_color) await supabase.rpc('set_centre_brand', { p_centre: c.centre_id, p_color: col })
      return r
    }, '✅ Logo changed. Your space now uses colours from it.')
  }
  const Key = ({ label, value, note, onNew, what }) => (
    <div className="rounded-xl p-3 flex items-center gap-3 flex-wrap text-white" style={{ background: '#0A2463' }}>
      <div className="flex-1 min-w-[160px]"><p className="text-[10px] font-black tracking-widest text-[#D4AF37]">{label}</p>
        <p className="font-mono font-black text-xl tracking-wider break-all">{value || '—'}</p>
        <p className="text-[10px] text-white/70">{note}</p></div>
      <div className="flex gap-2 flex-wrap">
        <button onClick={() => copy(value, what)} disabled={!value} className="bg-white/15 border border-white/30 px-3 py-1.5 rounded-lg text-xs font-bold">Copy</button>
        <button onClick={() => share(value, what)} disabled={!value} className="bg-[#25D366] px-3 py-1.5 rounded-lg text-xs font-bold">WhatsApp</button>
        {onNew && <button disabled={busy} onClick={onNew} className="bg-[#D4AF37] text-[#0A2463] px-3 py-1.5 rounded-lg text-xs font-black disabled:opacity-50">New key</button>}
      </div>
    </div>
  )
  return (
    <>
      {msg && <p className="text-xs font-bold text-[#0A2463] bg-[#FFF8DC] border border-[#D4AF37] rounded-lg p-2">{msg}</p>}
      {c.status === 'active' ? (
        <Card className="space-y-3">
          <p className="font-black text-[#0A2463]">🔑 Access keys</p>
          <Key label="STUDENT ACCESS KEY" value={key} what="Student access key" note="Share it ONLY with your own students." onNew={director ? () => confirm('Make a new student key? The old key stops working for new students (students who joined stay).') && run(() => supabase.rpc('reset_centre_key', { p_centre: c.centre_id }), '✅ New student key made.') : null} />
          {director && <Key label="TUTOR ACCESS KEY" value={tkey} what="Tutor access key" note="Give it only to your tutors. Whoever uses it joins as a tutor." onNew={() => confirm('Make a new tutor key? The old one stops working.') && run(async () => { const r = await supabase.rpc('centre_tutor_key', { p_centre: c.centre_id, p_new: true }); if (!r.error) setTkey(r.data); return r }, '✅ New tutor key made.')} />}
          {director && <p className="text-[11px] text-gray-500 -mt-1">{`Your plan allows ${c.max_staff ?? 'unlimited'} tutors besides you.`}</p>}
          {!c.active && <p className="text-xs font-bold text-red-600">The plan has expired: students lose Premium and you cannot start live classes until it is renewed.</p>}
        </Card>
      ) : null}
      {c.status === 'active' && <EnrolmentCard c={c} />}
      {c.status === 'active' ? null : (
        <Card><p className="text-sm text-gray-700">{c.status === 'pending' && free ? 'Your tutorial is registered on the free Basic plan. Erudite Elite Tutors will check and activate it; its keys then appear here.'
          : c.status === 'pending' ? 'Your tutorial is registered. Pay the yearly fee below and it is activated at once, with its access keys shown here. (Paying by transfer? Erudite Elite Tutors activates it once the payment is confirmed.)'
          : 'This tutorial is suspended. Please contact Erudite Elite Tutors.'}</p></Card>
      )}

      {director && c.status === 'active' && (
        <Card>
          <p className="font-black text-[#0A2463]">🚪 How students join</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
            {[['auto', 'Automatic', 'Anyone with the student key joins at once.'], ['manual', 'I approve each student', 'The key sends a request; students wait until you or a tutor approve them (Students tab).']].map(([k, t, d]) => (
              <button key={k} disabled={busy} onClick={() => k !== c.join_mode && run(() => supabase.rpc('set_centre_join_mode', { p_centre: c.centre_id, p_mode: k }), k === 'auto' ? '✅ Students now join automatically.' : '✅ New students now wait for your approval.')}
                className={`text-left rounded-xl p-3 border-2 ${c.join_mode === k || (!c.join_mode && k === 'auto') ? 'border-[#D4AF37] bg-[#FFF8DC]' : 'border-gray-200 bg-white'}`}>
                <p className="font-black text-sm text-[#0A2463]">{c.join_mode === k || (!c.join_mode && k === 'auto') ? '● ' : '○ '}{t}</p><p className="text-[11px] text-gray-600 mt-0.5">{d}</p></button>))}
          </div>
        </Card>
      )}

      {director && (
        <Card>
          <p className="font-black text-[#0A2463]">🎨 Logo and brand colour</p>
          <p className="text-[11px] text-gray-500">Your space in the app uses your colour: the header, tabs and buttons your students see.</p>
          <div className="flex items-center gap-3 flex-wrap mt-3">
            <label className="flex items-center gap-2 cursor-pointer">
              <CentreLogo url={c.logo_url} name={c.name} size={56} />
              <span className="text-xs font-bold border rounded-lg px-3 py-1.5 bg-white">{busy ? '…' : c.logo_url ? 'Change logo' : 'Upload logo'}</span>
              <input type="file" accept="image/*" className="hidden" disabled={busy} onChange={changeLogo} />
            </label>
            <label className="flex items-center gap-2 text-xs font-bold">Colour <input type="color" value={color} onChange={e => setColor(e.target.value.toUpperCase())} className="w-12 h-10 rounded border" /></label>
            {suggest && suggest !== color && <button onClick={() => setColor(suggest)} className="flex items-center gap-1.5 text-xs font-bold border rounded-lg px-2 py-1.5"><span className="w-5 h-5 rounded" style={{ background: suggest }} /> From your logo</button>}
            <Btn disabled={busy || color === brandOf(c)} onClick={() => run(() => supabase.rpc('set_centre_brand', { p_centre: c.centre_id, p_color: color }), '✅ Brand colour saved.')}>Save colour</Btn>
          </div>
          <div className="mt-3 rounded-xl p-3 text-sm font-black" style={{ background: `linear-gradient(120deg, ${color}, ${shade(color)})`, color: textOn(color) }}>Preview: {c.name}</div>
        </Card>
      )}

      {director && plan && c.status !== 'suspended' && !play && (
        <Card>
          <p className="font-black text-[#0A2463]">💳 Plan: {plan.name}{c.paid_until ? ` · until ${fmtDate(c.paid_until)}` : ''}</p>
          <p className="text-[11px] text-gray-500">{`${c.staff_count ?? 0}/${c.max_staff ?? '∞'} tutors · ${c.student_count ?? 0}/${c.max_students ?? '∞'} students`}</p>
          {!free && (
            <div className="mt-2 bg-[#F5F7FF] rounded-xl p-3 flex items-center gap-3 flex-wrap">
              <p className="flex-1 min-w-[180px] text-xs text-[#0A2463]"><b>{c.status === 'pending' ? 'Activate your tutorial' : 'Renew for another year'}</b> · {naira(plan.price_naira)}{c.status === 'active' && c.paid_until ? ` · added after ${fmtDate(c.paid_until)}` : ''}</p>
              <Btn disabled={busy} onClick={async () => { setMsg(''); const err = await startPayment('centre', { centre_id: c.centre_id, plan: c.plan }); if (err) setMsg('❌ ' + err) }}>Pay {naira(plan.price_naira)}</Btn>
            </div>)}
          {c.status === 'active' && bigger.length > 0 && (
            <div className="mt-3">
              <p className="text-sm font-black text-[#0A2463]">⬆️ Upgrade to a bigger plan</p>
              <p className="text-[11px] text-gray-500">The bigger plan starts at once and ends on the same date. You pay only the difference for the time left.</p>
              <div className="flex gap-2 flex-wrap mt-2">{bigger.map(p => (
                <button key={p.code} onClick={() => setUp(p.code)} className={`text-xs font-bold px-3 py-2 rounded-lg border ${up === p.code ? 'bg-[#0A2463] text-white border-[#0A2463]' : 'bg-white'}`}>{p.name} · {naira(p.price_naira)}/yr · {p.max_students ?? '∞'} students</button>))}</div>
              {quote?.error && <p className="text-xs font-bold text-red-600 mt-2">{quote.error}</p>}
              {quote && !quote.error && (
                <div className="mt-2 border-2 border-[#D4AF37] rounded-xl p-3 text-sm">
                  {quote.mode === 'upgrade'
                    ? <p className="text-[#0A2463]">({naira(quote.to_price)} − {naira(quote.from_price)}) × {quote.days_left} days left of 365 = <b className="text-lg">{naira(quote.amount_naira)}</b></p>
                    : <p className="text-[#0A2463]">{quote.note} <b>{naira(quote.amount_naira)}</b></p>}
                  <Btn className="mt-2" disabled={busy} onClick={async () => { setMsg(''); const err = await startPayment('upgrade', { centre_id: c.centre_id, plan: up }); if (err) setMsg('❌ ' + err) }}>Pay {naira(quote.amount_naira)} and upgrade to {quote.to_name}</Btn>
                </div>)}
            </div>)}
        </Card>
      )}

      {director && c.status === 'active' && (
        <Card>
          <p className="font-black text-[#0A2463]">👩‍🏫 Add a tutor by email</p>
          <p className="text-[11px] text-gray-500">Easier: send them the tutor key above. Or type the email they signed up with.</p>
          <div className="flex gap-2 mt-2">
            <input value={email} onChange={e => setEmail(e.target.value)} placeholder="tutor's email" className="flex-1 min-w-0 border rounded-lg px-3 py-2 text-sm" />
            <Btn disabled={busy || !email.trim()} onClick={() => run(async () => { const r = await supabase.rpc('add_centre_teacher', { p_centre: c.centre_id, p_email: email.trim() }); if (!r.error) setEmail(''); return r }, '✅ Tutor added.')}>Add</Btn>
          </div>
        </Card>
      )}

      {c.active && (c.role === 'director' || c.role === 'teacher') && (
        <Card>
          <p className="font-black text-[#0A2463]">📢 Announcements to your students</p>
          <div className="mt-2"><AnnouncementsAdmin centreId={c.centre_id} centreName={c.name} /></div>
        </Card>
      )}
    </>
  )
}
