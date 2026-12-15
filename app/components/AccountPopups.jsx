'use client'
// ACCOUNT POP-UPS (Phase E3), shown on the dashboard:
//  1. Notices: "You have been given Premium", "Your role has changed", "You have been added to <tutorial>",
//     "<tutorial> is now active"... (table notices, filled by database triggers: supabase-setup.sql section 9).
//     Shown once; "OK" marks them seen.
//  2. Complete your profile: asks older accounts (no phone number or state yet) for their details once.
//     "Later" hides it until the next visit. Saved with update_my_details() (section 10).
// If the SQL has not been run yet, nothing is shown.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../../lib/supabase'

export const NIGERIAN_STATES = ['Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi',
  'Edo', 'Ekiti', 'Enugu', 'FCT - Abuja', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos', 'Nasarawa',
  'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara', 'Outside Nigeria']

const Box = ({ children }) => (
  <div className="fixed inset-0 bg-black/60 z-[90] flex items-center justify-center p-4">
    <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl max-h-[90vh] overflow-y-auto">{children}</div>
  </div>
)

export default function AccountPopups({ user, prof, hold = false }) {   // hold: wait while another dashboard pop-up is open
  const [notices, setNotices] = useState(null)
  const [hideDetails, setHideDetails] = useState(false)
  const [d, setD] = useState({ name: '', phone: '', state: '' })
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!user?.id) return
    let alive = true
    supabase.from('notices').select('*').eq('user_id', user.id).is('seen_at', null).order('created_at', { ascending: true }).limit(20)
      .then(r => { if (alive) setNotices(!r.error && Array.isArray(r.data) ? r.data : []) }, () => alive && setNotices([]))
    try { if (sessionStorage.getItem('eet_details_later') === user.id) setHideDetails(true) } catch {}
    return () => { alive = false }
  }, [user?.id])
  useEffect(() => { const p = prof?.profile; if (p) setD({ name: p.full_name || '', phone: p.phone || '', state: p.state || '' }) }, [prof?.profile])

  if (typeof document === 'undefined' || !user?.id || notices === null || hold) return null

  const seen = async () => {
    const ids = notices.map(n => n.id)
    setNotices([])
    try { await supabase.from('notices').update({ seen_at: new Date().toISOString() }).in('id', ids) } catch {}
    if (prof?.reload) prof.reload()   // Premium / role may have changed
  }

  if (notices.length) return createPortal(
    <Box>
      <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">ACCOUNT UPDATE{notices.length > 1 ? `S (${notices.length})` : ''}</p>
      <div className="space-y-3 mt-2">
        {notices.map(n => (
          <div key={n.id} className="border-l-4 border-[#D4AF37] bg-[#FFF8DC] rounded-r-xl p-3">
            <p className="font-black text-[#0A2463]">{n.title}</p>
            {n.body && <p className="text-sm text-gray-700 mt-1">{n.body}</p>}
            <p className="text-[10px] text-gray-400 mt-1">{new Date(n.created_at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
          </div>
        ))}
      </div>
      <button onClick={seen} className="w-full mt-5 bg-[#0A2463] text-white font-bold py-3 rounded-xl">OK, got it</button>
    </Box>, document.body)

  // ask for phone + state once (only when the profiles table has those columns, i.e. the SQL was run)
  const p = prof?.profile
  const needDetails = prof?.loaded && p && ('phone' in p) && (!p.phone || !p.state) && !hideDetails
  if (!needDetails) return null
  const save = async () => {
    setMsg(''); setBusy(true)
    const { error } = await supabase.rpc('update_my_details', { p_name: d.name, p_phone: d.phone, p_state: d.state })
    setBusy(false)
    if (error) { setMsg('❌ ' + String(error.message || error).replace(/^.*?ERROR:\s*/, '')); return }
    setHideDetails(true); if (prof?.reload) prof.reload()
  }
  const later = () => { try { sessionStorage.setItem('eet_details_later', user.id) } catch {}; setHideDetails(true) }
  return createPortal(
    <Box>
      <p className="font-black text-[#0A2463] text-lg">Complete your profile</p>
      <p className="text-sm text-gray-600 mt-1">Help your tutors reach you: add your phone number and the state you are in.</p>
      <label className="block text-xs font-bold text-gray-600 mt-4">Full name
        <input value={d.name} onChange={e => setD({ ...d, name: e.target.value })} className="w-full border rounded-lg px-3 py-2 mt-1 text-sm font-normal" /></label>
      <label className="block text-xs font-bold text-gray-600 mt-3">Phone number (WhatsApp)
        <input value={d.phone} onChange={e => setD({ ...d, phone: e.target.value })} inputMode="tel" placeholder="e.g. 0803 123 4567" className="w-full border rounded-lg px-3 py-2 mt-1 text-sm font-normal" /></label>
      <label className="block text-xs font-bold text-gray-600 mt-3">State
        <select value={d.state} onChange={e => setD({ ...d, state: e.target.value })} className="w-full border rounded-lg px-3 py-2 mt-1 text-sm font-normal">
          <option value="">Choose your state…</option>
          {NIGERIAN_STATES.map(s => <option key={s} value={s}>{s}</option>)}
        </select></label>
      {msg && <p className="text-xs font-bold text-red-600 mt-2">{msg}</p>}
      <button disabled={busy} onClick={save} className="w-full mt-5 bg-[#0A2463] text-white font-bold py-3 rounded-xl disabled:opacity-50">Save</button>
      <button onClick={later} className="w-full mt-2 text-xs text-gray-500 py-2">Later</button>
    </Box>, document.body)
}
