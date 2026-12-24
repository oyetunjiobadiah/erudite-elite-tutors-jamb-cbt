'use client'
// Phase H: "💳 Payments" tab of the Admin dashboard (admins + Super Admin only).
// Every payment (Paystack + manual), money received, CSV export, and "Record a payment" for cash / bank transfer
// (admin_record_payment in supabase-setup.sql section 14: it extends Premium or the tutorial plan by 1 year at once).
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { PREMIUM_PRICE, naira, fmtDate } from './payments'

const inputCls = 'w-full border rounded-lg px-3 py-2 text-sm outline-none focus:border-[#0A2463] bg-white'
const errText = (e) => String(e?.message || e || 'Something went wrong').replace(/^.*?ERROR:\s*/, '')
const STATUS = { success: 'bg-green-100 text-green-800', pending: 'bg-amber-100 text-amber-800', failed: 'bg-red-100 text-red-700' }

export default function PaymentsAdmin({ people = /** @type {any[]} */ ([]), centres = /** @type {any[]} */ ([]), plans = /** @type {any[]} */ ([]), onChanged }) {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [f, setF] = useState({ status: 'success', purpose: '', q: '' })
  const [rec, setRec] = useState({ purpose: 'premium', email: '', centre: '', amount: String(PREMIUM_PRICE), note: '' })
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const load = async () => {
    setErr('')
    const { data, error } = await supabase.from('payments').select('*').order('created_at', { ascending: false }).limit(5000)
    if (error) { setErr('Could not load payments. Has supabase-setup.sql section 14 been run? ' + error.message); setRows([]); return }
    setRows(data || [])
  }
  useEffect(() => { load() }, [])

  const byId = useMemo(() => Object.fromEntries(people.map(p => [p.id, p])), [people])
  const centreName = (id) => centres.find(c => c.id === id)?.name || ''
  const shown = (rows || []).filter(r =>
    (!f.status || r.status === f.status) && (!f.purpose || r.purpose === f.purpose) &&
    (!f.q || [r.reference, r.email, byId[r.user_id]?.full_name, centreName(r.centre_id)].join(' ').toLowerCase().includes(f.q.toLowerCase())))
  const paid = (rows || []).filter(r => r.status === 'success')
  const sum = (list) => list.reduce((a, r) => a + Number(r.amount_kobo || 0) / 100, 0)
  const yearStart = new Date(new Date().getFullYear(), 0, 1).getTime()
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime()
  const at = (r) => new Date(r.paid_at || r.created_at).getTime()

  const record = async () => {
    setMsg('')
    let p_user = null, p_centre = null
    if (rec.purpose === 'premium') {
      const u = people.find(p => (p.email || '').toLowerCase() === rec.email.trim().toLowerCase())
      if (!u) { setMsg('❌ No account with that email.'); return }
      p_user = u.id
    } else {
      if (!rec.centre) { setMsg('❌ Choose the tutorial.'); return }
      p_centre = rec.centre
    }
    const amt = Math.round(Number(rec.amount))
    if (!(amt >= 0)) { setMsg('❌ Enter the amount in naira.'); return }
    const who = rec.purpose === 'premium' ? rec.email.trim() : centreName(p_centre)
    if (!confirm(`Record ${naira(amt)} for ${who}? This adds 1 year straight away.`)) return
    setBusy(true)
    const { data, error } = await supabase.rpc('admin_record_payment', { p_purpose: rec.purpose, p_user, p_centre, p_amount_naira: amt, p_note: rec.note.trim() || null })
    setBusy(false)
    if (error) { setMsg('❌ ' + errText(error)); return }
    setMsg(`✅ Recorded (${data}). ${rec.purpose === 'premium' ? 'Premium' : 'The tutorial plan'} now runs 1 more year.`)
    setRec(r => ({ ...r, email: '', note: '' }))
    load(); onChanged && onChanged()
  }

  const csv = () => {
    const head = ['Date', 'Reference', 'Name', 'Email', 'For', 'Tutorial', 'Plan', 'Amount (N)', 'Status', 'Paid by', 'Channel', 'Valid until', 'Note']
    const lines = shown.map(r => [fmtDate(r.paid_at || r.created_at), r.reference, byId[r.user_id]?.full_name || '', r.email || '', r.purpose, centreName(r.centre_id), r.plan || '',
      Math.round(r.amount_kobo / 100), r.status, r.provider, r.channel || '', fmtDate(r.valid_until), r.note || ''])
    const text = [head, ...lines].map(a => a.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = `payments-${new Date().toISOString().slice(0, 10)}.csv`; a.click()
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[['This month', naira(sum(paid.filter(r => at(r) >= monthStart)))], ['This year', naira(sum(paid.filter(r => at(r) >= yearStart)))],
          ['All time', naira(sum(paid))], ['Payments', paid.length]].map(([k, v]) => (
          <div key={k} className="bg-white rounded-xl p-4 shadow"><p className="text-lg sm:text-xl font-black text-[#0A2463] [overflow-wrap:anywhere]">{v}</p><p className="text-[11px] text-gray-500">{k}</p></div>))}
      </div>

      <div className="bg-white rounded-2xl shadow p-4">
        <p className="font-black text-[#0A2463]">🧾 Record a cash / transfer payment</p>
        <p className="text-[11px] text-gray-500">For money paid at the office or into your bank account. It is saved with a MANUAL reference and adds 1 year at once.</p>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 mt-3">
          <select value={rec.purpose} onChange={e => { const v = e.target.value; setRec(r => ({ ...r, purpose: v, amount: v === 'premium' ? String(PREMIUM_PRICE) : r.amount })) }} className={inputCls}>
            <option value="premium">Student Premium</option><option value="centre">Tutorial plan</option>
          </select>
          {rec.purpose === 'premium'
            ? <input value={rec.email} onChange={e => setRec({ ...rec, email: e.target.value })} placeholder="student's email" list="pay-emails" className={inputCls + ' sm:col-span-2'} />
            : <select value={rec.centre} onChange={e => { const c = centres.find(x => x.id === e.target.value); const pl = plans.find(p => p.code === c?.plan); setRec({ ...rec, centre: e.target.value, amount: pl?.price_naira != null ? String(pl.price_naira) : rec.amount }) }} className={inputCls + ' sm:col-span-2'}>
                <option value="">Choose the tutorial</option>
                {centres.map(c => <option key={c.id} value={c.id}>{c.name}{c.plan ? ` (${c.plan})` : ''}</option>)}
              </select>}
          <input value={rec.amount} onChange={e => setRec({ ...rec, amount: e.target.value.replace(/[^\d]/g, '') })} inputMode="numeric" placeholder="amount (N)" className={inputCls} />
          <input value={rec.note} onChange={e => setRec({ ...rec, note: e.target.value })} placeholder="note, e.g. transfer from GTBank 12 Dec" className={inputCls + ' sm:col-span-3'} />
          <button disabled={busy} onClick={record} className="bg-green-600 text-white font-black rounded-lg py-2 text-sm disabled:opacity-50">{busy ? 'Saving…' : '✅ Record payment'}</button>
        </div>
        <datalist id="pay-emails">{people.slice(0, 3000).map(p => <option key={p.id} value={p.email}>{p.full_name}</option>)}</datalist>
        {msg && <p className="text-sm font-bold mt-2 text-[#0A2463]">{msg}</p>}
      </div>

      <div className="bg-white rounded-2xl shadow p-4">
        <div className="flex flex-wrap gap-2 items-center">
          <p className="font-black text-[#0A2463] flex-1">💳 All payments</p>
          <button onClick={csv} className="text-xs font-bold border rounded-lg px-3 py-1.5">⬇️ Export CSV</button>
          <button onClick={load} className="text-xs font-bold border rounded-lg px-3 py-1.5">🔄 Refresh</button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3">
          <input value={f.q} onChange={e => setF({ ...f, q: e.target.value })} placeholder="🔍 name, email, reference" className={inputCls} />
          <select value={f.status} onChange={e => setF({ ...f, status: e.target.value })} className={inputCls}><option value="">All statuses</option><option value="success">Paid</option><option value="pending">Started, not paid</option><option value="failed">Failed</option></select>
          <select value={f.purpose} onChange={e => setF({ ...f, purpose: e.target.value })} className={inputCls}><option value="">Premium + tutorials</option><option value="premium">Student Premium</option><option value="centre">Tutorial plans</option></select>
        </div>
        {err && <p className="text-sm text-red-700 mt-3">{err}</p>}
        {rows === null ? <p className="text-sm text-gray-500 mt-3">Loading…</p> : !shown.length ? <p className="text-sm text-gray-500 mt-3">No payments.</p> : (
          <ul className="mt-3 divide-y">{shown.slice(0, 300).map(r => (
            <li key={r.id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3 text-sm">
              <div className="flex-1 min-w-0">
                <p className="font-bold [overflow-wrap:anywhere]">{byId[r.user_id]?.full_name || r.email || '—'} <span className="font-normal text-gray-500">{r.email}</span></p>
                <p className="text-[11px] text-gray-500 break-all">{fmtDate(r.paid_at || r.created_at)} • {r.purpose === 'centre' ? `Tutorial: ${centreName(r.centre_id)} (${r.plan || ''})` : r.purpose === 'upgrade' ? `Upgrade: ${centreName(r.centre_id)} → ${r.plan || ''}` : 'Premium'} • {r.provider === 'manual' ? 'Manual' : r.provider === 'play' ? 'Google Play' : 'Paystack'}{r.channel ? ` (${r.channel})` : ''} • {r.reference}{r.note ? ` • ${r.note}` : ''}</p>
              </div>
              <p className="font-black text-[#0A2463]">{naira(r.amount_kobo / 100)}</p>
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full self-start sm:self-auto ${STATUS[r.status] || ''}`}>{r.status === 'success' ? `Paid${r.valid_until ? ' • to ' + fmtDate(r.valid_until) : ''}` : r.status}</span>
            </li>))}</ul>)}
        {shown.length > 300 && <p className="text-[11px] text-gray-500 mt-2">Showing 300 of {shown.length}. Use search or Export CSV for all.</p>}
      </div>
    </div>
  )
}
