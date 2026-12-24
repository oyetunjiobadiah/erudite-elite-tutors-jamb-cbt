'use client'
// MY PRIZES + PRIZE RULES: /prize
// - Rules of the Monthly Assessment cash prizes (Premium members only; SQL section 35).
// - Prizes this student has won (monthly or from a tutorial test, section 36) and the bank-details form
//   (claim_prize). The admin / tutorial staff then pay and mark the prize as paid.
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'
import { FONT_CLASSES } from '../components/fonts'
import { usePlayApp } from '../components/playApp'

const naira = (n: number) => '₦' + Number(n || 0).toLocaleString()
const PLACE = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th']
const lagosMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7)
const STATUS: Record<string, string> = { pending: 'Waiting for your bank details', claimed: 'Bank details received — payment on the way', paid: 'Paid ✓', forfeited: 'Not paid (rules not met)' }

function ClaimForm({ p, onDone }: { p: any; onDone: () => void }) {
  const [bank, setBank] = useState(p.bank_name || '')
  const [acct, setAcct] = useState(p.account_number || '')
  const [name, setName] = useState(p.account_name || '')
  const [phone, setPhone] = useState(p.phone || '')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const save = async () => {
    setBusy(true); setMsg('')
    const { error } = await supabase.rpc('claim_prize', { p_id: p.id, p_bank: bank, p_account: acct.replace(/\D/g, ''), p_name: name, p_phone: phone })
    setBusy(false)
    if (error) setMsg(String(error.message || 'Could not save.').replace(/^.*?ERROR:\s*/, ''))
    else { setMsg('Saved. We will pay into this account.'); onDone() }
  }
  const inp = 'w-full border rounded-lg px-3 py-2.5 text-sm mt-1'
  return (
    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 [&>*]:min-w-0">
      <label className="text-xs font-bold text-gray-600">Bank name<input value={bank} onChange={e => setBank(e.target.value)} placeholder="e.g. GTBank, Opay, Access" className={inp} /></label>
      <label className="text-xs font-bold text-gray-600">Account number (10 digits)<input value={acct} onChange={e => setAcct(e.target.value.replace(/\D/g, '').slice(0, 10))} inputMode="numeric" placeholder="0123456789" className={inp} /></label>
      <label className="text-xs font-bold text-gray-600">Account name<input value={name} onChange={e => setName(e.target.value)} placeholder="As it appears in the bank" className={inp} /></label>
      <label className="text-xs font-bold text-gray-600">Phone number<input value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" placeholder="080..." className={inp} /></label>
      <div className="sm:col-span-2">
        <p className="text-[11px] text-gray-500">The account should be in your own name or your parent's / guardian's name. We may call to confirm before paying.</p>
        <button onClick={save} disabled={busy} className="mt-2 w-full sm:w-auto bg-[#0A2463] text-white font-bold text-sm px-5 py-2.5 rounded-xl disabled:opacity-50">{busy ? 'Saving…' : p.status === 'claimed' ? 'Update bank details' : 'Send my bank details'}</button>
        {msg && <p className="text-xs font-bold text-[#0A2463] mt-2">{msg}</p>}
      </div>
    </div>
  )
}

export default function Prize() {
  const router = useRouter()
  const play = usePlayApp()
  const [mine, setMine] = useState<any[] | null>(null)
  const [info, setInfo] = useState<any>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.rpc('my_prizes')
    setMine(Array.isArray(data) ? data : [])
  }, [])
  useEffect(() => {
    supabase.auth.getSession().then(({ data }: any) => { if (!data.session?.user) router.push('/'); else load() })
    supabase.rpc('monthly_prize_info', { p_month: lagosMonth() }).then(({ data }: any) => setInfo(data || null), () => {})
  }, [router, load])

  const amts = (info?.amounts || []).filter((x: number) => x > 0)
  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF] pb-12`}>
      <div className="bg-[#0A2463] text-white px-4 py-3 sticky top-0 z-20 shadow-lg">
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <button onClick={() => router.back()} className="font-bold text-sm">← Back</button>
          <p className="font-black tracking-wide flex-1 text-center pr-10">🏆 Prizes</p>
        </div>
      </div>
      <div className="max-w-3xl mx-auto px-4 mt-4">
        <div className="bg-white rounded-2xl p-5 shadow-sm border">
          <p className="font-black text-[#0A2463]">My prizes</p>
          {mine === null ? <p className="text-xs text-gray-500 mt-2">Loading…</p> : mine.length === 0 ? <p className="text-xs text-gray-500 mt-2">You have not won a prize yet. Keep practising!</p> :
            mine.map(p => (
              <div key={p.id} className="border rounded-xl p-4 mt-3">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="min-w-0">
                    <p className="font-black text-lg text-green-700">{naira(p.amount)}</p>
                    <p className="text-xs text-gray-600 break-words">{PLACE[p.rank - 1] || p.rank + 'th'} place • {p.kind === 'monthly' ? `Monthly Assessment ${p.month}` : 'Tutorial test'}</p>
                  </div>
                  <span className={`text-[11px] font-black px-2 py-1 rounded-full ${p.status === 'paid' ? 'bg-green-100 text-green-800' : p.status === 'forfeited' ? 'bg-gray-100 text-gray-600' : 'bg-amber-100 text-amber-800'}`}>{STATUS[p.status] || p.status}</span>
                </div>
                {p.status === 'paid' && p.paid_ref && <p className="text-[11px] text-gray-500 mt-1">Payment reference: {p.paid_ref}</p>}
                {(p.status === 'pending' || p.status === 'claimed') && <ClaimForm p={p} onDone={load} />}
              </div>
            ))}
        </div>

        {!play && (
          <div className="bg-white rounded-2xl p-5 shadow-sm border mt-4 text-sm text-gray-700">
            <p className="font-black text-[#0A2463]">💰 Monthly Assessment cash prizes</p>
            {info && info.active && amts.length > 0
              ? <p className="mt-1">This month: {amts.map((a: number, i: number) => `${PLACE[i]} ${naira(a)}`).join(' • ')}</p>
              : <p className="mt-1 text-gray-500">No cash prizes are running this month.</p>}
            <ul className="list-disc pl-5 mt-3 space-y-1.5 text-[13px]">
              <li>The Monthly Assessment (last day of every month) is open to <b>every</b> student and everyone appears on the leaderboard.</li>
              <li>Only <b>Premium members</b> compete for the cash prizes: paid Premium, or a student of an active tutorial on the app. You must be Premium when you <b>start</b> the paper. The free trial does not count.</li>
              <li>Winners are the highest JAMB scores (out of 400) among Premium members. If scores are equal, the student who used less time wins, then whoever submitted first.</li>
              <li>Winners are confirmed after the month ends and told in the app. Enter your bank details on this page within 30 days.</li>
              <li>Staff and tutors cannot win. One account per person: cheating, sharing answers or using several accounts cancels the prize.</li>
              <li>The full rules are in the <a href="/terms" className="font-bold text-[#1E4DB5]">Terms of Use</a>.</li>
            </ul>
          </div>
        )}
      </div>
    </div>
  )
}
