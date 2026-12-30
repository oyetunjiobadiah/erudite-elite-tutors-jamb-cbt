'use client'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useRouter } from 'next/navigation'
import PasswordInput from './components/PasswordInput'
import { NIGERIAN_STATES } from './components/AccountPopups'
import { FONT_CLASSES, DISPLAY } from './components/fonts'
import CentrePicker from './components/CentrePicker'
import { PwaSetup } from './components/pwa'

export default function Home() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [region, setRegion] = useState('')
  const [centreKey, setCentreKey] = useState('')
  const [centre, setCentre] = useState<any>(null)
  const [wantCentre, setWantCentre] = useState(false)
  const [refCode, setRefCode] = useState('')
  // invite links look like https://<site>/?ref=CODE : open Sign Up with the friend's code filled in (kept for after sign-up too)
  useEffect(() => {
    try {
      const r = (new URLSearchParams(window.location.search).get('ref') || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
      if (r) { setRefCode(r); setIsLogin(false); localStorage.setItem('eet_ref', r) }
    } catch {}
  }, [])
  const [isLogin, setIsLogin] = useState(true)
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  // FORGOT PASSWORD (Dec 30): Supabase emails a 6-digit code (and a link, as a backup that opens /reset-password).
  // The student types the code and a new password here, inside the app: verifyOtp(type 'recovery') then updateUser.
  const [reset, setReset] = useState<{ sent: boolean, code: string, pw: string, useCode?: boolean } | null>(null)
  const forgot = async () => {
    const e = email.trim()
    if (!/^\S+@\S+\.\S+$/.test(e)) return setMessage('Type your email address above first, then tap "Forgot password?" again.')
    setLoading(true); setMessage('')
    const site = (process.env.NEXT_PUBLIC_SITE_URL || window.location.origin).replace(/\/+$/, '')
    const { error } = await supabase.auth.resetPasswordForEmail(e, { redirectTo: `${site}/reset-password` })
    setLoading(false)
    if (error) return setMessage('Error: ' + error.message)
    setReset({ sent: true, code: '', pw: '', useCode: false })
    setMessage(`📧 We sent a password reset email to ${e}. Open it (check spam too) and tap "Reset password" to choose a new password.`)
  }
  const confirmReset = async () => {
    if (!reset) return
    const token = reset.code.replace(/\D/g, '')
    if (token.length < 6) return setMessage('Type the 6-digit code from the email.')
    if (reset.pw.length < 6) return setMessage('The new password must have at least 6 characters.')
    setLoading(true); setMessage('')
    const v = await supabase.auth.verifyOtp({ email: email.trim(), token, type: 'recovery' })
    if (v.error) { setLoading(false); return setMessage('That code is wrong or has expired. Check the email again, or tap "Forgot password?" for a new code.') }
    const u = await supabase.auth.updateUser({ password: reset.pw })
    setLoading(false)
    if (u.error) return setMessage('Error: ' + u.error.message)
    setReset(null); setMessage('✅ Password changed. Opening your dashboard…')
    router.push('/dashboard')
  }


  const handleAuth = async () => {
    if (!email || !password) return setMessage('Please fill email and password')
    if (!isLogin) {
      if (!fullName.trim()) return setMessage('Please enter your full name')
      if (phone.replace(/\D/g, '').length < 10) return setMessage('Please enter a valid phone number (WhatsApp)')
      if (!region) return setMessage('Please choose your state')
      if (centre && !centreKey.trim()) return setMessage(`Type the access key of ${centre.name}, or remove the tutorial`)
    }
    setLoading(true)
    setMessage('')
    if (isLogin) {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setMessage('Error: ' + error.message)
      else router.push('/dashboard')
    } else {
      const data: Record<string, string> = { full_name: fullName.trim(), phone: phone.trim(), state: region }
      if (centre && centreKey.trim()) { data.centre_key = centreKey.trim(); data.centre_id = centre.id }
      if (refCode.trim()) data.ref = refCode.trim().toUpperCase()
      const { error } = await supabase.auth.signUp({ email, password, options: { data } })
      if (error) setMessage('Error: ' + error.message)
      else setMessage('Account created! 🎁 You get 1 month of FREE Premium. Now click Login to enter ✅')
    }
    setLoading(false)
  }

  const field = 'w-full border rounded-xl px-4 py-3 text-sm outline-none bg-white'

  return (
    <div className={`${FONT_CLASSES} min-h-screen relative overflow-hidden bg-[#0A2463] flex items-center justify-center px-4 py-10`}>
      <PwaSetup />
      {/* GRADIENTS + BUBBLES - PRO EFFECT */}
      <div className="absolute -top-20 -left-20 w-96 h-96 bg-[#D4AF37] opacity-20 rounded-full blur-3xl animate-pulse"></div>
      <div className="absolute top-1/3 -right-24 w-[28rem] h-[28rem] bg-blue-500 opacity-30 rounded-full blur-3xl"></div>
      <div className="absolute bottom-0 left-1/3 w-72 h-72 bg-purple-500 opacity-20 rounded-full blur-3xl"></div>
      {/* Floating Bubbles */}
      <div className="absolute top-[15%] left-[10%] w-4 h-4 bg-[#D4AF37] rounded-full opacity-60 animate-bounce"></div>
      <div className="absolute top-[70%] left-[85%] w-6 h-6 bg-white rounded-full opacity-20 animate-bounce delay-300"></div>
      <div className="absolute top-[25%] right-[15%] w-3 h-3 bg-white rounded-full opacity-40 animate-ping"></div>
      <div className="absolute bottom-[15%] left-[20%] text-4xl opacity-20 rotate-12">📖</div>
      <div className="absolute top-[10%] right-[25%] text-4xl opacity-20 -rotate-12">🧮</div>
      <div className="absolute bottom-[20%] right-[10%] text-4xl opacity-20 rotate-6">⚡</div>

      <div className="relative w-full max-w-md bg-white/95 backdrop-blur rounded-[28px] shadow-2xl overflow-hidden border-t-4 border-[#D4AF37]">
        <div className="bg-[#0A2463] pt-8 pb-6 px-6 text-center relative">
          <img src="/logo.png" className="w-20 h-20 mx-auto bg-white rounded-full p-2 object-contain shadow-lg" />
          <h1 style={DISPLAY} className="text-white font-black text-2xl mt-3 leading-tight">Erudite Elite Tutors</h1>
          <p className="text-[#D4AF37] italic text-xs mt-1">Knowledge Today, Excellence Forever</p>
          <span className="inline-block mt-3 bg-[#D4AF37] text-[#0A2463] text-[10px] font-black px-3 py-1 rounded-full">JAMB UTME • 2027</span>
        </div>

        <div className="p-6">
          <div className="flex bg-[#F5F7FF] rounded-full p-1 mb-5">
            <button onClick={() => { setIsLogin(true); setMessage('') }} className={`flex-1 py-2 rounded-full text-sm font-bold transition ${isLogin ? 'bg-[#0A2463] text-white shadow' : 'text-gray-500'}`}>Login</button>
            <button onClick={() => { setIsLogin(false); setMessage('') }} className={`flex-1 py-2 rounded-full text-sm font-bold transition ${!isLogin ? 'bg-[#D4AF37] text-[#0A2463] shadow' : 'text-gray-500'}`}>Sign Up</button>
          </div>

          {!isLogin && <input value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Full Name e.g. Adaeze Okafor" className={`${field} mb-3 focus:border-[#D4AF37] focus:ring-2 focus:ring-[#D4AF37]/30`} />}
          <input value={email} onChange={e => setEmail(e.target.value)} type="email" autoComplete="email" placeholder="Email address" className={`${field} mb-3 focus:border-[#0A2463]`} />
          <div className="mb-3">
            <PasswordInput value={password} onChange={(e: any) => setPassword(e.target.value)} onKeyDown={(e: any) => { if (e.key === 'Enter') handleAuth() }}
              autoComplete={isLogin ? 'current-password' : 'new-password'} placeholder="Password (min 6 characters)" className={`${field} focus:border-[#0A2463]`} />
          </div>
          {isLogin && <div className="text-right -mt-2 mb-3"><button type="button" onClick={forgot} className="text-xs font-bold text-[#0A2463] underline">Forgot password?</button></div>}
          {isLogin && reset?.sent && <div className="rounded-xl border-2 border-[#D4AF37] bg-[#FFF8DC] p-3 mb-3 space-y-2">
            <p className="text-xs font-black text-[#0A2463]">🔑 Reset your password</p>
            {!reset.useCode ? <>
              <p className="text-xs text-gray-700">Open the email we just sent and tap <b>Reset password</b>. It opens a page where you type your new password.</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setReset({ ...reset, useCode: true })} className="flex-1 border-2 border-[#0A2463] text-[#0A2463] font-bold rounded-xl py-2 text-xs">My email has a 6-digit code</button>
                <button type="button" onClick={() => { setReset(null); setMessage('') }} className="px-3 text-xs font-bold text-gray-600">Close</button>
              </div>
            </> : <>
            <input value={reset.code} onChange={e => setReset({ ...reset, code: e.target.value.replace(/\D/g, '').slice(0, 6) })} inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code from the email" className={`${field} tracking-[0.3em] font-mono focus:border-[#0A2463]`} />
            <PasswordInput value={reset.pw} onChange={(e: any) => setReset({ ...reset, pw: e.target.value })} onKeyDown={(e: any) => { if (e.key === 'Enter') confirmReset() }} autoComplete="new-password" placeholder="New password (min 6 characters)" className={`${field} focus:border-[#0A2463]`} />
            <div className="flex gap-2">
              <button type="button" disabled={loading} onClick={confirmReset} className="flex-1 bg-[#0A2463] text-white font-black rounded-xl py-2.5 text-sm disabled:opacity-50">Save new password</button>
              <button type="button" onClick={() => { setReset(null); setMessage('') }} className="px-3 text-xs font-bold text-gray-600">Cancel</button>
            </div>
            </>}
          </div>}

          {!isLogin && (
            <>
              <div className="grid grid-cols-2 gap-2 mb-3">
                <input value={phone} onChange={e => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" placeholder="Phone (WhatsApp)" className={`${field} focus:border-[#0A2463]`} />
                <select value={region} onChange={e => setRegion(e.target.value)} className={`${field} ${region ? 'text-gray-900' : 'text-gray-400'} focus:border-[#0A2463]`}>
                  <option value="">Your state</option>
                  {NIGERIAN_STATES.map((s: string) => <option key={s} value={s} className="text-gray-900">{s}</option>)}
                </select>
              </div>
              <input value={refCode} onChange={e => setRefCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12))} placeholder="Friend's invite code (optional)" aria-label="Friend's invite code (optional)" className={`${field} mb-3 tracking-widest`} />
              {!wantCentre ? (
                <button type="button" onClick={() => setWantCentre(true)} className="w-full text-left border border-dashed border-[#0A2463]/40 rounded-xl px-4 py-3 mb-3 text-sm font-bold text-[#0A2463]">
                  🏫 I attend a tutorial on this app <span className="font-normal text-gray-500">(optional)</span></button>
              ) : (
                <div className="mb-3 bg-[#F5F7FF] rounded-xl p-3">
                  <div className="flex items-center justify-between mb-2"><p className="text-xs font-black text-[#0A2463]">Choose your tutorial</p>
                    <button type="button" onClick={() => { setWantCentre(false); setCentre(null); setCentreKey('') }} className="text-[11px] font-bold text-gray-500 underline">No tutorial</button></div>
                  <CentrePicker value={centre} onChange={(c: any) => { setCentre(c); setCentreKey('') }} compact />
                  {centre && <>
                    <input value={centreKey} onChange={e => setCentreKey(e.target.value.toUpperCase())} placeholder={`Access key of ${centre.name}`} autoCapitalize="characters"
                      className={`${field} mt-2 font-mono tracking-wider focus:border-[#0A2463]`} />
                    <p className="text-[11px] text-gray-500 mt-1 px-1">Your tutorial gives you this key. You can also join later from the menu: My Tutorial.</p></>}
                </div>
              )}
              <p className="text-[11px] font-bold text-[#0A2463] bg-[#FFF8DC] border border-[#D4AF37]/60 rounded-lg px-3 py-2 mb-3">🎁 New accounts get <b>1 month of FREE Premium</b>: every lesson note, flashcard and Premium practice.</p>
            </>
          )}

          {message && <p className="text-center text-xs font-bold text-[#0A2463] bg-[#FFF8DC] border border-[#D4AF37] rounded-lg py-2 px-2 mb-3">{message}</p>}

          <button onClick={handleAuth} disabled={loading} className="w-full bg-gradient-to-r from-[#0A2463] to-[#1E4DB5] hover:from-[#1E4DB5] hover:to-[#0A2463] text-white font-black py-3.5 rounded-xl shadow-lg transition active:scale-[0.98]">
            {loading ? 'Please wait...' : isLogin ? 'Login to Dashboard →' : 'Create My Account ✨'}
          </button>
          {!isLogin && <p className="text-center text-[11px] text-gray-500 mt-2">By creating an account you agree to our <a href="/terms" className="font-bold text-[#0A2463] underline">Terms of Use</a> and <a href="/privacy" className="font-bold text-[#0A2463] underline">Privacy Policy</a>.</p>}

          <div className="grid grid-cols-3 gap-2 mt-5 text-center">
            <div className="bg-[#F5F7FF] rounded-lg py-2"><p className="font-black text-[#0A2463] text-sm">13</p><p className="text-[10px] text-gray-500">Subjects</p></div>
            <div className="bg-[#F5F7FF] rounded-lg py-2"><p className="font-black text-[#0A2463] text-sm">400</p><p className="text-[10px] text-gray-500">JAMB Score</p></div>
            <div className="bg-[#F5F7FF] rounded-lg py-2"><p className="font-black text-[#0A2463] text-sm">2 Hrs</p><p className="text-[10px] text-gray-500">Real Mock</p></div>
          </div>
          <p className="text-center text-[11px] text-gray-400 mt-4">Trusted by Erudite Elite Students • Lagos, Nigeria</p>
          <p className="text-center text-[11px] mt-1"><a href="/privacy" className="text-gray-500 underline">Privacy Policy</a> <span className="text-gray-300">•</span> <a href="/terms" className="text-gray-500 underline">Terms of Use</a></p>
        </div>
      </div>
    </div>
  )
}
