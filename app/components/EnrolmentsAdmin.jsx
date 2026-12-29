'use client'
// ADMIN > PAYMENTS > TUTORIAL ENROLMENTS (user, Dec 29; supabase-setup.sql section 42): fees students paid to enrol
// themselves in a tutorial. Send each fee to the tutorial, then press "Mark sent" (the director sees it as sent).
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

const naira = n => '₦' + Number(n || 0).toLocaleString()
const day = d => d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''

export default function EnrolmentsAdmin() {
  const [f, setF] = useState('owed')
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  const load = () => supabase.rpc('admin_enrolments', { p_payout: f || null }).then(({ data, error }) => {
    if (error) setErr(/admin_enrolments|function/i.test(error.message || '') ? 'Run section 42 of supabase-setup.sql to switch on tutorial self-enrolment.' : error.message)
    else { setErr(''); setD(data) }
  }, e => setErr(String(e?.message || e)))
  useEffect(() => { setD(null); load() }, [f]) // eslint-disable-line react-hooks/exhaustive-deps
  const mark = async (e, payout) => {
    let ref = ''
    if (payout === 'paid') { ref = prompt(`Mark ${naira(e.fee_naira)} as SENT to ${e.centre}.\nTransfer reference (optional):`, ''); if (ref === null) return }
    else if (!confirm(payout === 'refunded' ? 'Mark as refunded to the student?' : 'Move back to "owed"?')) return
    const { error } = await supabase.rpc('admin_mark_enrolment', { p_id: e.id, p_payout: payout, p_ref: ref || null })
    if (error) alert(error.message); else load()
  }
  // owed per tutorial
  const byCentre = {}
  for (const r of (d?.rows || [])) if (r.payout === 'owed') byCentre[r.centre || '—'] = (byCentre[r.centre || '—'] || 0) + r.fee_naira
  return (
    <div className="bg-white rounded-xl border p-4 mt-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="font-black text-[#0A2463]">📝 Tutorial enrolments (students who paid a tutorial's fee)</p>
        <div className="flex gap-1">{[['owed', 'To send'], ['paid', 'Sent'], ['refunded', 'Refunded'], ['', 'All']].map(([k, l]) => (
          <button key={k} onClick={() => setF(k)} className={`text-xs font-black rounded-full px-3 py-1 border ${f === k ? 'bg-[#0A2463] text-white' : 'bg-white'}`}>{l}</button>))}</div>
      </div>
      {err ? <p className="text-xs text-gray-500 mt-2">{err}</p> : !d ? <p className="text-xs text-gray-500 mt-2">Loading…</p> : <>
        <p className="text-sm mt-2"><b className="text-[#B45309]">{naira(d.owed)}</b> to send to tutorials · <b className="text-green-700">{naira(d.paid)}</b> sent so far</p>
        {Object.keys(byCentre).length > 0 && <p className="text-xs text-gray-600 mt-1">{Object.entries(byCentre).map(([c, n]) => `${c}: ${naira(n)}`).join(' · ')}</p>}
        <div className="divide-y mt-2">
          {!d.rows.length && <p className="text-xs text-gray-500 py-2">Nothing here.</p>}
          {d.rows.map(e => (
            <div key={e.id} className="py-2 flex items-center gap-2 flex-wrap text-xs">
              <span className="flex-1 min-w-[180px]"><b>{e.student || 'Student'}</b> → {e.centre || 'deleted tutorial'} · {day(e.created_at)}<br /><span className="text-gray-500">Director: {e.director || '—'}{e.centre_phone ? ` · ${e.centre_phone}` : ''}{e.payout_ref ? ` · ref ${e.payout_ref}` : ''}</span></span>
              <span className="font-black text-[#0A2463]">{naira(e.fee_naira)}</span>
              {e.payout !== 'paid' && <button onClick={() => mark(e, 'paid')} className="font-black bg-green-700 text-white rounded-lg px-2.5 py-1">✓ Mark sent</button>}
              {e.payout === 'owed' && <button onClick={() => mark(e, 'refunded')} className="font-bold border rounded-lg px-2.5 py-1">Refunded</button>}
              {e.payout !== 'owed' && <button onClick={() => mark(e, 'owed')} className="font-bold border rounded-lg px-2.5 py-1">↺</button>}
            </div>
          ))}
        </div>
      </>}
    </div>
  )
}
