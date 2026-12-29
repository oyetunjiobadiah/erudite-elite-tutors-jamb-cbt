'use client'
// RESET PASSWORD (Dec 30): the page the "Forgot password?" email link opens. Supabase signs the person in from the
// link (a recovery session); they type a new password twice and it is saved with supabase.auth.updateUser.
// Supabase setting needed: Authentication > URL Configuration > Redirect URLs must include <site>/reset-password.
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import PasswordInput from '../components/PasswordInput'
import { FONT_CLASSES, DISPLAY } from '../components/fonts'

export default function ResetPassword() {
  const router = useRouter()
  const [ready, setReady] = useState<boolean | null>(null)
  const [p1, setP1] = useState('')
  const [p2, setP2] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    // the link brings a recovery session; it can arrive a moment after the page opens
    const { data: sub } = supabase.auth.onAuthStateChange((event: string, session: any) => {
      if (event === 'PASSWORD_RECOVERY' || session) setReady(true)
    })
    supabase.auth.getSession().then(({ data }: any) => { if (data.session) setReady(true) })
    const t = setTimeout(() => setReady(r => r === null ? false : r), 6000)
    return () => { sub?.subscription?.unsubscribe(); clearTimeout(t) }
  }, [])

  const save = async () => {
    setMsg('')
    if (p1.length < 6) return setMsg('The password must have at least 6 characters.')
    if (p1 !== p2) return setMsg('The two passwords are not the same.')
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: p1 })
    setBusy(false)
    if (error) return setMsg('Error: ' + error.message)
    setDone(true)
    setTimeout(() => router.replace('/dashboard'), 1800)
  }

  const field = 'w-full border-2 border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:border-[#0A2463]'
  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#0A2463] flex items-center justify-center p-4`}>
      <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 border-t-4 border-[#D4AF37]">
        <p className="text-4xl text-center">🔑</p>
        <h1 className="font-black text-xl text-[#0A2463] text-center mt-2" style={DISPLAY}>Set a new password</h1>
        {ready === null && <p className="text-sm text-gray-500 text-center mt-4">Checking your reset link…</p>}
        {ready === false && <div className="text-sm text-gray-700 text-center mt-4">
          This reset link has expired or was already used. Go back to the login page, type your email and tap <b>Forgot password?</b> again.
          <button onClick={() => router.replace('/')} className="w-full mt-4 bg-[#0A2463] text-white font-black rounded-xl py-3">Back to login</button>
        </div>}
        {ready && !done && <div className="mt-4 space-y-3">
          <PasswordInput value={p1} onChange={(e: any) => setP1(e.target.value)} autoComplete="new-password" placeholder="New password (min 6 characters)" className={field} />
          <PasswordInput value={p2} onChange={(e: any) => setP2(e.target.value)} onKeyDown={(e: any) => { if (e.key === 'Enter') save() }} autoComplete="new-password" placeholder="Type it again" className={field} />
          {msg && <p className="text-xs font-bold text-red-700">{msg}</p>}
          <button disabled={busy} onClick={save} className="w-full bg-[#D4AF37] text-[#0A2463] font-black rounded-xl py-3 disabled:opacity-50">{busy ? 'Saving…' : 'Save new password'}</button>
        </div>}
        {done && <p className="text-sm font-bold text-green-700 text-center mt-4">✅ Password changed. Opening your dashboard…</p>}
      </div>
    </div>
  )
}
