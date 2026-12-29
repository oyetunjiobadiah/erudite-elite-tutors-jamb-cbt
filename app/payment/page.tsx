'use client'
// GET PREMIUM / PAYMENTS (Phase H) at /payment (menu: "⭐ Get Premium").
// Yearly student Premium via Paystack (N5,000 a year by default), status + days left, renew early (the year is added on),
// payment history with printable receipts. Needs supabase-setup.sql section 14 and the server keys (see app/api/paystack/_lib.ts).
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'   // keeps students logged in when offline
import { useProfile, premiumActive } from '../components/useProfile'
import { FONT_CLASSES, DISPLAY } from '../components/fonts'
import { PREMIUM_PRICE, naira, fmtDate, daysLeft, startPayment } from '../components/payments'
import { usePlayApp, canPlayBill } from '../components/playApp'
import { playPrice, buyWithPlay, restorePlayPurchases } from '../components/playBilling'

const PERKS = [
  'Full lesson notes for every topic in all 13 subjects (not just the first 20%)',
  'All flashcards in every topic',
  'Worked examples, key terms, exam tips and class activities',
  'Teach Mode with the full notes',
  'Valid for 1 year from the day you pay; renew early and the new year is added on',
]

function Receipt({ p, name, onClose }: { p: any; name: string; onClose: () => void }) {
  return createPortal(
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <style>{`@media print { body * { visibility: hidden !important } .ee-receipt, .ee-receipt * { visibility: visible !important } .ee-receipt { position: absolute; left: 0; top: 0; width: 100%; box-shadow: none !important } .no-print { display: none !important } }`}</style>
      <div className="ee-receipt bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="text-center border-b pb-4">
          <img src="/logo.png" alt="" className="w-14 h-14 mx-auto object-contain" />
          <h2 className="font-black text-xl text-[#0A2463] mt-2" style={DISPLAY}>Erudite Elite Tutors</h2>
          <p className="text-xs text-gray-500">Payment receipt</p>
        </div>
        <dl className="text-sm mt-4 space-y-2">
          {[
            ['Receipt no.', p.reference],
            ['Name', name],
            ['Email', p.email || ''],
            ['For', p.purpose === 'enrol' ? 'Tutorial enrolment fee' : p.purpose === 'upgrade' ? `Tutorial plan upgrade${p.plan ? ' to ' + p.plan : ''} (rest of the current year)` : p.purpose === 'centre' ? `Tutorial plan${p.plan ? ' (' + p.plan + ')' : ''} - 1 year` : 'Premium - 1 year'],
            ['Amount', naira(Math.round(Number(p.amount_kobo ?? (p.amount_naira || 0) * 100) / 100))],
            ['Paid on', fmtDate(p.paid_at || p.created_at)],
            ['Paid by', p.provider === 'manual' ? 'Cash / transfer (recorded by admin)' : 'Paystack' + (p.channel ? ` (${p.channel})` : '')],
            ['Valid until', fmtDate(p.valid_until)],
          ].map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-gray-500">{k}</dt><dd className="font-bold text-right break-all">{v}</dd></div>)}
        </dl>
        <p className="text-center text-green-700 font-black mt-4">✅ PAID</p>
        <div className="no-print flex gap-2 mt-5">
          <button onClick={() => window.print()} className="flex-1 bg-[#0A2463] text-white font-bold py-2.5 rounded-xl text-sm">🖨️ Print / Save PDF</button>
          <button onClick={onClose} className="flex-1 border font-bold py-2.5 rounded-xl text-sm">Close</button>
        </div>
      </div>
    </div>, document.body)
}

export default function PaymentPage() {
  const router = useRouter()
  const play = usePlayApp()   // Play Store app: Premium is not sold here (Google Play rule); status and receipts still show
  const [user, setUser] = useState<any>(null)
  const prof = useProfile(user)
  const [history, setHistory] = useState<any[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [receipt, setReceipt] = useState<any>(null)
  // Google Play Billing (Play Store app built with Play Billing on): Premium is bought through Google Play
  const [playBill, setPlayBill] = useState(false)
  const [gPrice, setGPrice] = useState<string | null>(null)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      const u = data.session?.user
      if (!u) { router.push('/'); return }
      setUser(u)
    })
  }, [router])

  useEffect(() => {
    if (!user?.id) return
    supabase.from('payments').select('*').eq('user_id', user.id).order('created_at', { ascending: false })
      .then(({ data, error }: any) => setHistory(error ? [] : (data || [])), () => setHistory([]))
  }, [user?.id, refresh])

  // Play app: show Google's price and finish any purchase that was paid but not confirmed
  useEffect(() => {
    if (!user?.id || !canPlayBill()) return
    setPlayBill(true)
    playPrice().then(setGPrice)
    restorePlayPurchases().then(n => { if (n) { prof.reload?.(); setRefresh(x => x + 1); setMsg('✅ Your Google Play payment has been confirmed. Premium is on.') } })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  const payPlay = async () => {
    setBusy(true); setMsg('')
    const r: any = await buyWithPlay()
    setBusy(false)
    if (r.ok) { prof.reload?.(); setRefresh(x => x + 1); setMsg('✅ Payment confirmed. Premium is on for another year. Thank you!') }
    else if (r.message) setMsg(r.message)
  }

  const pay = async () => {
    setBusy(true); setMsg('')
    const err = await startPayment('premium')
    if (err) { setMsg(err); setBusy(false) }
  }

  const until = prof.profile?.premium_until
  const own = premiumActive(prof.profile)
  const left = daysLeft(until)
  const tu = prof.profile?.trial_until
  const trial = !!tu && !!until && new Date(tu).getTime() === new Date(until).getTime()
  const viaCentre = prof.centres?.filter((c: any) => c.active && c.role === 'student') || []
  const name = prof.profile?.full_name || user?.user_metadata?.full_name || ''
  const paid = (history || []).filter(p => p.status === 'success')

  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF]`}>
      <div className="bg-[#0A2463] text-white px-4 py-4 sticky top-0 z-20 shadow-lg">
        <div className="max-w-3xl mx-auto flex items-center justify-between">
          <button onClick={() => router.push('/dashboard')} className="text-sm font-bold">← Dashboard</button>
          <p className="font-black" style={DISPLAY}>⭐ Premium</p>
          <span className="w-20" />
        </div>
      </div>

      <div className="max-w-3xl mx-auto p-4 space-y-4">
        {/* status */}
        {prof.loaded && (
          <div className={`rounded-2xl p-5 shadow border ${own ? 'bg-green-50 border-green-300' : 'bg-white'}`}>
            {own ? (
              <>
                <p className="font-black text-green-800 text-lg">{trial ? '🎁 Your 1-month free Premium trial is on' : '✅ Your Premium is active'}</p>
                <p className="text-sm text-gray-700 mt-1">{trial ? 'Free until' : 'Valid until'} <b>{fmtDate(until)}</b> ({left} day{left === 1 ? '' : 's'} left).</p>
                {trial ? <p className="text-sm font-bold text-amber-700 mt-2">Pay now to keep Premium after the trial: the full year is added after {fmtDate(until)}, so you lose none of your free days.</p>
                  : left !== null && left <= 30 && <p className="text-sm font-bold text-amber-700 mt-2">⏰ It ends soon. Renew now and the new year is added after {fmtDate(until)}.</p>}
              </>
            ) : prof.staff ? (
              <p className="font-bold text-[#0A2463]">🎓 As a tutor / admin you already have full Premium access.</p>
            ) : viaCentre.length ? (
              <p className="font-bold text-[#0A2463]">🏫 You have Premium through your tutorial: {viaCentre.map((c: any) => c.name).join(', ')}. You do not need to pay.</p>
            ) : (
              <>
                <p className="font-black text-[#0A2463] text-lg">You are on the Free plan</p>
                <p className="text-sm text-gray-600 mt-1">{until ? (tu && new Date(tu).getTime() === new Date(until).getTime() ? `Your 1-month free trial ended on ${fmtDate(until)}. ` : `Your Premium ended on ${fmtDate(until)}. `) : ''}Free accounts get the first 20% of every topic's notes and flashcards.</p>
              </>
            )}
          </div>
        )}

        {/* plan card (not in the Play Store app) */}
        {playBill ? (
          <div className="rounded-2xl overflow-hidden shadow-lg bg-white border-4 border-[#D4AF37]">
            <div className="p-5 text-white text-center" style={{ background: 'linear-gradient(135deg,#0A2463,#6D28D9)' }}>
              <p className="text-xs font-bold text-[#D4AF37] tracking-widest">STUDENT PREMIUM</p>
              <p className="text-4xl font-black mt-1" style={DISPLAY}>{gPrice || '…'}</p>
              <p className="text-sm text-white/80">for 1 year</p>
            </div>
            <div className="p-5">
              <ul className="space-y-2 text-sm">{PERKS.map(t => <li key={t} className="flex gap-2"><span className="text-green-600 font-black">✓</span><span>{t}</span></li>)}</ul>
              {msg && <p className={`mt-4 text-sm font-bold rounded-lg p-3 border ${msg.startsWith('✅') ? 'text-green-800 bg-green-50 border-green-200' : 'text-red-700 bg-red-50 border-red-200'}`}>{msg}</p>}
              <button onClick={payPlay} disabled={busy || !user} className="mt-5 w-full bg-[#D4AF37] text-[#0A2463] font-black py-3.5 rounded-xl shadow disabled:opacity-50">
                {busy ? 'Opening Google Play…' : own && !trial ? '🔁 Renew for 1 more year with Google Play' : '⭐ Get Premium with Google Play'}
              </button>
              <p className="text-[11px] text-gray-500 text-center mt-2">🔒 Paid securely through Google Play. Premium starts as soon as Google confirms the payment, and works wherever you log in.</p>
            </div>
          </div>
        ) : play ? (
          <div className="rounded-2xl shadow bg-white border-2 border-[#E5E9F5] p-5 text-center">
            <p className="text-3xl">⭐</p>
            <p className="font-black text-[#0A2463] mt-1">Premium cannot be bought in this app.</p>
            <p className="text-xs text-gray-500 mt-1">If your account already has Premium, everything is unlocked here automatically.</p>
          </div>
        ) : <div className="rounded-2xl overflow-hidden shadow-lg bg-white border-4 border-[#D4AF37]">
          <div className="p-5 text-white text-center" style={{ background: 'linear-gradient(135deg,#0A2463,#6D28D9)' }}>
            <p className="text-xs font-bold text-[#D4AF37] tracking-widest">STUDENT PREMIUM</p>
            <p className="text-4xl font-black mt-1" style={DISPLAY}>{naira(PREMIUM_PRICE)}</p>
            <p className="text-sm text-white/80">per year</p>
          </div>
          <div className="p-5">
            <ul className="space-y-2 text-sm">{PERKS.map(t => <li key={t} className="flex gap-2"><span className="text-green-600 font-black">✓</span><span>{t}</span></li>)}</ul>
            {msg && <p className="mt-4 text-sm font-bold text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">{msg}</p>}
            <button onClick={pay} disabled={busy || !user} className="mt-5 w-full bg-[#D4AF37] text-[#0A2463] font-black py-3.5 rounded-xl shadow disabled:opacity-50">
              {busy ? 'Opening Paystack…' : own && !trial ? `🔁 Renew for 1 more year (${naira(PREMIUM_PRICE)})` : `⭐ Pay ${naira(PREMIUM_PRICE)} with Paystack`}
            </button>
            <p className="text-[11px] text-gray-500 text-center mt-2">🔒 Secure payment by Paystack: card, bank transfer, USSD or bank app. Premium starts as soon as the payment is confirmed.</p>
            <p className="text-[11px] text-gray-500 text-center mt-1">Paid by cash or transfer at the office? Ask the admin to record it for you.</p>
          </div>
        </div>}

        {/* history */}
        <div className="bg-white rounded-2xl shadow p-5">
          <h2 className="font-black text-[#0A2463]" style={DISPLAY}>🧾 My payments</h2>
          {history === null ? <p className="text-sm text-gray-500 mt-2">Loading…</p>
            : !paid.length ? <p className="text-sm text-gray-500 mt-2">No payments yet.</p>
            : <ul className="mt-3 divide-y">{paid.map(p => (
              <li key={p.reference} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-sm">{p.purpose === 'enrol' ? 'Tutorial enrolment' : p.purpose === 'upgrade' ? 'Plan upgrade' : p.purpose === 'centre' ? 'Tutorial plan' : 'Premium'} • {naira(p.amount_kobo / 100)}</p>
                  <p className="text-[11px] text-gray-500 break-all">{fmtDate(p.paid_at)} • {p.reference}</p>
                </div>
                <button onClick={() => setReceipt(p)} className="shrink-0 text-xs font-bold border rounded-lg px-3 py-1.5">Receipt</button>
              </li>))}</ul>}
        </div>
      </div>
      {receipt && <Receipt p={receipt} name={name} onClose={() => setReceipt(null)} />}
    </div>
  )
}
