'use client'
// ADMIN > 🏆 PRIZES (SQL section 35): Monthly Assessment cash prizes for Premium members.
// - Default amounts, on/off, whether free-trial students count, start month (app_meta prize_rules).
// - Change one month's prizes before it is settled (admin_set_month_prizes).
// - Confirm a finished month's winners (settle_month_prizes; the hourly server function also does it).
// - Winners with bank details: mark paid with a reference, or forfeit. CSV export.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

const naira = n => '₦' + Number(n || 0).toLocaleString()
const lagosMonth = (back = 0) => {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit' }).format(new Date()).split('-').map(Number)
  const d = new Date(Date.UTC(p[0], p[1] - 1 - back, 1)); return d.toISOString().slice(0, 7)
}
const parseAmts = s => String(s || '').split(/[,\s]+/).map(x => Math.round(Number(x.replace(/[^\d.]/g, '')))).filter(x => x > 0).slice(0, 10)
const errText = e => String(e?.message || e || 'Something went wrong').replace(/^.*?ERROR:\s*/, '')

export default function PrizesAdmin() {
  const [data, setData] = useState(null)
  const [msg, setMsg] = useState('')
  const [rules, setRules] = useState({ amounts: '50000, 30000, 20000', active: true, allow_trial: false, from: '2027-01' })
  const [mon, setMon] = useState({ month: lagosMonth(), amounts: '', active: true, note: '' })
  const [settleM, setSettleM] = useState(lagosMonth(1))
  const [refs, setRefs] = useState({})

  const load = useCallback(async () => {
    const { data: d, error } = await supabase.rpc('admin_prizes')
    if (error) { setMsg(errText(error)); return }
    setData(d)
    const r = d?.rules || {}
    setRules({ amounts: (r.amounts || [50000, 30000, 20000]).join(', '), active: r.active !== false, allow_trial: !!r.allow_trial, from: r.from || '2027-01' })
  }, [])
  useEffect(() => { load() }, [load])

  const run = async (fn, ok) => { setMsg(''); try { const { data: d, error } = await fn(); if (error) throw error; setMsg(ok(d)); load() } catch (e) { setMsg(errText(e)) } }
  const saveRules = () => run(() => supabase.rpc('admin_set_prize_rules', { p_amounts: parseAmts(rules.amounts), p_active: rules.active, p_allow_trial: rules.allow_trial, p_from: rules.from }), () => 'Default prize rules saved.')
  const saveMonth = () => run(() => supabase.rpc('admin_set_month_prizes', { p_month: mon.month, p_amounts: parseAmts(mon.amounts || rules.amounts), p_active: mon.active, p_note: mon.note }), () => `Prizes for ${mon.month} saved.`)
  const settle = () => { if (confirm(`Confirm the prize winners for ${settleM}? Winners are told straight away.`)) run(() => supabase.rpc('settle_month_prizes', { p_month: settleM }), n => n ? `${n} winner(s) confirmed for ${settleM}.` : `Nothing to confirm for ${settleM} (already done, prizes off, or no Premium member finished).`) }
  const mark = (p, status) => run(() => supabase.rpc('mark_prize_paid', { p_id: p.id, p_ref: refs[p.id] || '', p_status: status }), () => status === 'paid' ? `Marked ${p.username} as paid.` : `Updated ${p.username}.`)

  const csv = () => {
    const rows = [['Month', 'Place', 'Name', 'JAMB score', 'Amount', 'Status', 'Bank', 'Account number', 'Account name', 'Phone', 'Paid ref']]
      .concat((data?.payouts || []).map(p => [p.month, p.rank, p.username, p.jamb_score, p.amount, p.status, p.bank_name || '', p.account_number || '', p.account_name || '', p.phone || '', p.paid_ref || '']))
    const blob = new Blob([rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'prize-winners.csv'; a.click()
  }

  const inp = 'w-full border rounded-lg px-3 py-2 text-sm mt-1'
  const months = {}
  for (const p of data?.payouts || []) (months[p.month] = months[p.month] || []).push(p)
  return (
    <div className="mt-4 space-y-4">
      <div className="bg-white rounded-2xl p-5 shadow-sm border">
        <p className="font-black text-[#0A2463]">🏆 Monthly Assessment cash prizes</p>
        <p className="text-xs text-gray-500 mt-1">Only Premium members (paid, or students of an active tutorial) can win. The free trial counts only if you tick it below. Prizes are hidden inside the Google Play app (Play rules on cash contests), so students there only see the normal leaderboard.</p>
        {msg && <p className="text-xs font-bold text-[#0A2463] bg-[#FFF8DC] border border-[#D4AF37] rounded-lg p-2 mt-3">{msg}</p>}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mt-3 [&>*]:min-w-0">
          <label className="text-xs font-bold text-gray-600 md:col-span-2">Default prizes (1st, 2nd, 3rd …, naira)<input value={rules.amounts} onChange={e => setRules({ ...rules, amounts: e.target.value })} className={inp} /></label>
          <label className="text-xs font-bold text-gray-600">Prizes start from month<input value={rules.from} onChange={e => setRules({ ...rules, from: e.target.value })} placeholder="2027-01" className={inp} /></label>
          <div className="flex flex-col justify-end gap-1 text-xs font-bold text-gray-700">
            <label className="flex items-center gap-2"><input type="checkbox" checked={rules.active} onChange={e => setRules({ ...rules, active: e.target.checked })} /> Prizes on</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={rules.allow_trial} onChange={e => setRules({ ...rules, allow_trial: e.target.checked })} /> Free-trial students can win</label>
          </div>
        </div>
        <button onClick={saveRules} className="mt-3 bg-[#0A2463] text-white font-bold text-sm px-4 py-2 rounded-xl">Save default rules</button>
      </div>

      <div className="bg-white rounded-2xl p-5 shadow-sm border">
        <p className="font-black text-[#0A2463] text-sm">Different prizes for one month</p>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mt-2 [&>*]:min-w-0">
          <label className="text-xs font-bold text-gray-600">Month<input value={mon.month} onChange={e => setMon({ ...mon, month: e.target.value })} placeholder="2027-01" className={inp} /></label>
          <label className="text-xs font-bold text-gray-600">Prizes<input value={mon.amounts} onChange={e => setMon({ ...mon, amounts: e.target.value })} placeholder={rules.amounts} className={inp} /></label>
          <label className="text-xs font-bold text-gray-600">Note (optional)<input value={mon.note} onChange={e => setMon({ ...mon, note: e.target.value })} placeholder="e.g. Sponsored by …" className={inp} /></label>
          <label className="flex items-end gap-2 text-xs font-bold text-gray-700 pb-2"><input type="checkbox" checked={mon.active} onChange={e => setMon({ ...mon, active: e.target.checked })} /> Prizes on this month</label>
        </div>
        <button onClick={saveMonth} className="mt-3 bg-white border font-bold text-sm px-4 py-2 rounded-xl">Save this month</button>
        {(data?.months || []).length > 0 && (
          <div className="mt-3 text-xs text-gray-600 space-y-1">{data.months.map(m => <p key={m.month} className="break-words"><b>{m.month}</b>: {(m.amounts || []).map(naira).join(', ')} {m.active ? '' : '(off)'} {m.settled_at ? '• winners confirmed' : ''}</p>)}</div>
        )}
      </div>

      <div className="bg-white rounded-2xl p-5 shadow-sm border">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="font-black text-[#0A2463] text-sm">Winners</p>
          <div className="flex items-center gap-2 flex-wrap">
            <input value={settleM} onChange={e => setSettleM(e.target.value)} className="border rounded-lg px-2 py-1.5 text-sm w-28" />
            <button onClick={settle} className="bg-[#D4AF37] text-[#0A2463] font-bold text-xs px-3 py-2 rounded-lg">Confirm winners</button>
            <button onClick={csv} className="bg-white border font-bold text-xs px-3 py-2 rounded-lg">⬇ CSV</button>
          </div>
        </div>
        <p className="text-[11px] text-gray-500 mt-1">Winners of a finished month are confirmed automatically within an hour after it ends (Netlify function finalize-monthly). Use the button if you need it sooner.</p>
        {data === null ? <p className="text-xs text-gray-500 mt-3">Loading…</p> : Object.keys(months).length === 0 ? <p className="text-xs text-gray-500 mt-3">No winners yet.</p> :
          Object.entries(months).map(([m, list]) => (
            <div key={m} className="mt-4">
              <p className="font-black text-xs text-gray-700">{m}</p>
              {list.map(p => (
                <div key={p.id} className="border rounded-xl p-3 mt-2 text-sm">
                  <div className="flex items-start justify-between gap-2 flex-wrap">
                    <p className="font-bold min-w-0 break-words">{['🥇', '🥈', '🥉'][p.rank - 1] || p.rank} {p.username} <span className="text-gray-500 font-normal">• {p.jamb_score}/400</span></p>
                    <p className="font-black text-green-700 whitespace-nowrap">{naira(p.amount)} <span className={`ml-1 text-[10px] px-2 py-0.5 rounded-full ${p.status === 'paid' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>{p.status}</span></p>
                  </div>
                  <p className="text-xs text-gray-600 mt-1 [overflow-wrap:anywhere]">{p.account_number ? `${p.bank_name} • ${p.account_number} • ${p.account_name} • ${p.phone || 'no phone'}` : 'No bank details yet'}</p>
                  {p.status !== 'paid' && (
                    <div className="flex gap-2 mt-2 flex-wrap">
                      <input value={refs[p.id] || ''} onChange={e => setRefs({ ...refs, [p.id]: e.target.value })} placeholder="Transfer reference" className="border rounded-lg px-2 py-1.5 text-xs flex-1 min-w-[140px]" />
                      <button onClick={() => mark(p, 'paid')} disabled={!p.account_number} className="bg-green-600 text-white font-bold text-xs px-3 py-1.5 rounded-lg disabled:opacity-40">Mark paid</button>
                      <button onClick={() => confirm('Cancel this prize?') && mark(p, 'forfeited')} className="bg-white border font-bold text-xs px-3 py-1.5 rounded-lg">Forfeit</button>
                    </div>
                  )}
                  {p.status === 'paid' && <p className="text-[11px] text-gray-500 mt-1">Paid {p.paid_at ? new Date(p.paid_at).toLocaleDateString() : ''} {p.paid_ref ? '• ref ' + p.paid_ref : ''}</p>}
                </div>
              ))}
            </div>
          ))}
      </div>
    </div>
  )
}
