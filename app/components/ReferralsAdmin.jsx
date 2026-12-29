'use client'
// ADMIN > REFERRALS (user, Dec 29; supabase-setup.sql section 41): the 20% commissions earned when invited friends buy
// Premium, with each referrer's bank details. Pay them by bank transfer, then press "Mark paid" (they get a notice).
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

const naira = n => '₦' + Number(n || 0).toLocaleString()
const day = d => d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''

export default function ReferralsAdmin() {
  const [f, setF] = useState('pending')
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const load = () => supabase.rpc('admin_referral_commissions', { p_status: f || null }).then(({ data, error }) => {
    if (error) setErr(/admin_referral_commissions|function/i.test(error.message || '') ? 'Run section 41 of supabase-setup.sql to switch on referral commissions.' : error.message)
    else { setErr(''); setD(data) }
  }, e => setErr(String(e?.message || e)))
  useEffect(() => { setD(null); load() }, [f]) // eslint-disable-line react-hooks/exhaustive-deps
  const mark = async (c, status) => {
    let ref = ''
    if (status === 'paid') { ref = prompt(`Mark ${naira(c.amount_naira)} to ${c.referrer || c.referrer_email} as PAID.\nTransfer reference (optional):`, '') ?? null; if (ref === null) return }
    else if (!confirm(status === 'cancelled' ? 'Cancel this commission (e.g. the payment was refunded)?' : 'Move this back to waiting?')) return
    setBusy(c.id)
    const { error } = await supabase.rpc('admin_mark_commission', { p_id: c.id, p_status: status, p_ref: ref || null })
    setBusy('')
    if (error) alert(error.message); else load()
  }
  const copy = t => { try { navigator.clipboard.writeText(t) } catch {} }
  return (
    <div className="mt-4 space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div className="bg-white rounded-xl border p-3"><p className="text-xl font-black text-[#B45309]">{d ? naira(d.pending) : '…'}</p><p className="text-[11px] font-bold text-gray-500">Owed (waiting to be paid)</p></div>
        <div className="bg-white rounded-xl border p-3"><p className="text-xl font-black text-green-700">{d ? naira(d.paid) : '…'}</p><p className="text-[11px] font-bold text-gray-500">Paid out so far</p></div>
      </div>
      <div className="flex gap-1.5 flex-wrap">
        {[['pending', '⏳ Waiting'], ['paid', '✅ Paid'], ['cancelled', '✕ Cancelled'], ['', 'All']].map(([k, l]) => (
          <button key={k} onClick={() => setF(k)} className={`text-xs font-black rounded-full px-3 py-1.5 border ${f === k ? 'bg-[#0A2463] text-white' : 'bg-white'}`}>{l}</button>
        ))}
      </div>
      {err && <p className="bg-white rounded-xl border p-3 text-sm text-gray-600">{err}</p>}
      {!d && !err && <p className="text-sm text-gray-500 text-center py-6">Loading…</p>}
      {d && !d.rows.length && <p className="bg-white rounded-xl border p-6 text-sm text-gray-500 text-center">Nothing here yet.</p>}
      {d && d.rows.map(c => (
        <div key={c.id} className="bg-white rounded-xl border p-3">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-black text-[#0A2463] flex-1 min-w-[160px]">{naira(c.amount_naira)} → {c.referrer || c.referrer_email || 'Deleted account'}</p>
            <span className={`text-[10px] font-black rounded-full px-2 py-0.5 ${c.status === 'paid' ? 'bg-green-100 text-green-800' : c.status === 'cancelled' ? 'bg-gray-100 text-gray-500' : 'bg-yellow-100 text-yellow-800'}`}>{c.status}</span>
          </div>
          <p className="text-xs text-gray-600 mt-0.5">{c.invitee || 'A student'} paid {naira(c.paid_naira)} for Premium on {day(c.created_at)}{c.paid_at ? ` · paid ${day(c.paid_at)}${c.paid_ref ? ` (ref ${c.paid_ref})` : ''}` : ''}</p>
          {c.account_number
            ? <p className="text-xs mt-1.5 bg-[#F5F7FF] rounded-lg px-2 py-1.5">🏦 <b>{c.account_name}</b> · {c.bank_name} · <button onClick={() => copy(c.account_number)} className="font-mono font-black underline" title="Copy">{c.account_number}</button></p>
            : <p className="text-xs mt-1.5 text-red-700 font-bold">No bank account saved yet (they were told to add one on Refer & Earn).</p>}
          <div className="flex gap-2 mt-2">
            {c.status !== 'paid' && <button disabled={busy === c.id || !c.account_number} onClick={() => mark(c, 'paid')} className="text-xs font-black bg-green-700 text-white rounded-lg px-3 py-1.5 disabled:opacity-40">✓ Mark paid</button>}
            {c.status === 'pending' && <button disabled={busy === c.id} onClick={() => mark(c, 'cancelled')} className="text-xs font-bold bg-white border rounded-lg px-3 py-1.5">Cancel</button>}
            {c.status !== 'pending' && <button disabled={busy === c.id} onClick={() => mark(c, 'pending')} className="text-xs font-bold bg-white border rounded-lg px-3 py-1.5">↺ Back to waiting</button>}
          </div>
        </div>
      ))}
    </div>
  )
}
