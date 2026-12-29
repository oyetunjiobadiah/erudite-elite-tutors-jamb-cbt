'use client'
// Phase H: Paystack sends the payer back here (/payment/verify?reference=...). We ask our server to confirm it with
// Paystack and switch Premium (or the tutorial plan) on. Safe to refresh: a payment is only applied once.
import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { FONT_CLASSES, DISPLAY } from '../../components/fonts'
import { naira, fmtDate } from '../../components/payments'

function Verify() {
  const router = useRouter()
  const sp = useSearchParams()
  const qs = sp?.toString() || ''
  const [state, setState] = useState<{ loading: boolean; ok?: boolean; message?: string; payment?: any }>({ loading: true })
  const [tries, setTries] = useState(0)

  useEffect(() => {
    const params = new URLSearchParams(qs)
    let ref = params.get('reference') || params.get('trxref') || ''
    if (!ref) { try { ref = localStorage.getItem('eet_pay_ref') || '' } catch {} }
    if (!ref) { setState({ loading: false, ok: false, message: 'No payment reference found.' }); return }
    setState({ loading: true })
    fetch('/api/paystack/verify?reference=' + encodeURIComponent(ref), { cache: 'no-store' })
      .then(r => r.json())
      .then(j => { setState({ loading: false, ok: !!j.ok, message: j.message, payment: j.payment }); if (j.ok) { try { localStorage.removeItem('eet_pay_ref') } catch {} } })
      .catch(() => setState({ loading: false, ok: false, message: 'Could not reach the server. Check your internet and tap Try again.' }))
  }, [qs, tries])

  const p = state.payment
  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF] flex items-center justify-center p-4`}>
      <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 text-center border-t-4 border-[#D4AF37]">
        {state.loading ? (
          <><p className="text-4xl animate-pulse">⏳</p><p className="font-black text-[#0A2463] mt-3" style={DISPLAY}>Confirming your payment…</p><p className="text-xs text-gray-500 mt-1">Please don't close this page.</p></>
        ) : state.ok ? (
          <>
            <p className="text-5xl">🎉</p>
            <h1 className="font-black text-2xl text-[#0A2463] mt-2" style={DISPLAY}>Payment successful!</h1>
            <p className="text-sm text-gray-700 mt-2">{p?.purpose === 'enrol' ? <>You are now enrolled in your tutorial. Its live classes, recordings and tests are in <b>My Tutorial</b>.</> : <>{p?.purpose === 'upgrade' ? 'Your tutorial is now on the bigger plan' : p?.purpose === 'centre' ? 'Your tutorial plan is active' : 'Your Premium is active'} until <b>{fmtDate(p?.valid_until)}</b>.</>}</p>
            <p className="text-xs text-gray-500 mt-1">{naira(p?.amount_naira)} • Ref {p?.reference}</p>
            <div className="flex flex-col gap-2 mt-5">
              <button onClick={() => router.replace(p?.purpose === 'centre' || p?.purpose === 'upgrade' || p?.purpose === 'enrol' ? '/tutorial' : '/learn')} className="bg-[#0A2463] text-white font-black py-3 rounded-xl">{p?.purpose === 'centre' || p?.purpose === 'upgrade' || p?.purpose === 'enrol' ? '🏫 Go to My Tutorial' : '🎓 Open the Learning Portal'}</button>
              <button onClick={() => router.replace('/payment')} className="border font-bold py-2.5 rounded-xl text-sm">🧾 See my receipt</button>
            </div>
          </>
        ) : (
          <>
            <p className="text-5xl">⚠️</p>
            <h1 className="font-black text-xl text-[#0A2463] mt-2" style={DISPLAY}>Payment not confirmed</h1>
            <p className="text-sm text-gray-700 mt-2">{state.message}</p>
            <p className="text-xs text-gray-500 mt-2">If money left your account, don't pay again: tap Try again in a minute, or send the admin your reference.</p>
            <div className="flex flex-col gap-2 mt-5">
              <button onClick={() => setTries(t => t + 1)} className="bg-[#0A2463] text-white font-black py-3 rounded-xl">🔄 Try again</button>
              <button onClick={() => router.replace('/payment')} className="border font-bold py-2.5 rounded-xl text-sm">Back to Premium</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export default function VerifyPage() {
  return <Suspense fallback={null}><Verify /></Suspense>
}
