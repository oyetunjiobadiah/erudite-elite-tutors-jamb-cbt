'use client'
// MY PROFILE (Phase E4) at /profile (menu: tap your name at the top, or "My Profile").
// Profile picture (Supabase Storage bucket "avatars", resized to 320px on the phone before upload), full name,
// nickname (shown on the dashboard instead of the full name), phone number and state; plus plan / role / tutorials.
// Needs supabase-setup.sql section 11 (update_my_profile + avatars bucket).
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'   // keeps students logged in when offline
import { useProfile, premiumActive } from '../components/useProfile'
import { NIGERIAN_STATES } from '../components/AccountPopups'
import { FONT_CLASSES, DISPLAY } from '../components/fonts'
import { PushToggle, PwaSetup } from '../components/pwa'
import { SchoolParentCard, InviteCard, StreakAlertsToggle } from '../components/Engage'
import DeleteAccount from '../components/DeleteAccount'

const ROLE_LABEL: Record<string, string> = { student: 'Student', teacher: 'Teacher', admin: 'Admin', super_admin: 'Super Admin' }
const fmtDate = (d: any) => d ? new Date(d).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : ''
const errText = (e: any) => String(e?.message || e || 'Something went wrong').replace(/^.*?ERROR:\s*/, '')
const initialsOf = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || 'ST'

// shrink + crop the chosen photo to a 320 x 320 JPEG (small upload, fast on cheap phones)
function squareJpeg(file: File): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      const size = 320, s = Math.min(img.width, img.height)
      const c = document.createElement('canvas'); c.width = size; c.height = size
      const ctx = c.getContext('2d'); if (!ctx) { reject(new Error('Your browser cannot resize pictures')); return }
      ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size)
      URL.revokeObjectURL(url)
      c.toBlob(b => b ? resolve(b) : reject(new Error('Could not read the picture')), 'image/jpeg', 0.85)
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not a picture')) }
    img.src = url
  })
}

export default function ProfilePage() {
  const router = useRouter()
  const [user, setUser] = useState<any>(null)
  const prof = useProfile(user)
  const [f, setF] = useState({ name: '', nickname: '', phone: '', state: '', avatar: '' })
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const [myResults, setMyResults] = useState<any[]>([])
  useEffect(() => { try { setMyResults(JSON.parse(localStorage.getItem('eet_results') || '[]')) } catch {} }, [user])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      const u = data.session?.user
      if (!u) { router.push('/'); return }
      setUser(u)
    })
  }, [router])
  useEffect(() => {
    const p: any = prof.profile
    if (p) setF({ name: p.full_name || '', nickname: p.nickname || '', phone: p.phone || '', state: p.state || '', avatar: p.avatar_url || '' })
    else if (user) setF(x => ({ ...x, name: user.user_metadata?.full_name || '' }))
  }, [prof.profile, user])

  const pick = async (e: any) => {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file || !user) return
    if (file.size > 15 * 1024 * 1024) { setMsg('❌ That picture is too large (max 15 MB).'); return }
    setBusy('photo'); setMsg('')
    try {
      const blob = await squareJpeg(file)
      const path = `${user.id}/avatar-${Date.now()}.jpg`
      const up = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: true })
      if (up.error) throw up.error
      const url = supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl
      setF(x => ({ ...x, avatar: url }))
      setMsg('Photo ready. Tap "Save profile" to keep it.')
    } catch (err) { setMsg('❌ Could not upload the photo: ' + errText(err)) }
    setBusy('')
  }
  const emailOk = (prof.profile as any)?.email_ok !== false
  const setEmails = async (on: boolean) => {
    setBusy('email'); setMsg('')
    const { error } = await supabase.rpc('set_my_email_ok', { p_ok: on })
    if (error) setMsg('❌ ' + errText(error))
    else { setMsg(on ? '✅ Emails switched on.' : '✅ Emails switched off. You will still see everything in the 🔔 bell.'); prof.reload() }
    setBusy('')
  }
  const save = async () => {
    setBusy('save'); setMsg('')
    try {
      const { error } = await supabase.rpc('update_my_profile', { p_name: f.name, p_nickname: f.nickname, p_phone: f.phone, p_state: f.state, p_avatar_url: f.avatar })
      if (error) throw error
      setMsg('✅ Profile saved.'); prof.reload()
    } catch (err) { setMsg('❌ ' + errText(err)) }
    setBusy('')
  }

  if (!user || !prof.loaded) return <div className="min-h-screen flex items-center justify-center text-[#0A2463] font-bold">Loading…</div>
  const p: any = prof.profile || {}
  const prem = premiumActive(p)
  const shown = f.nickname || f.name || user.email

  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF] pb-16`}>
      <div className="bg-[#0A2463] text-white px-4 py-4 sticky top-0 z-20 shadow-lg">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-2">
          <p className="font-black text-lg" style={DISPLAY}>👤 My Profile</p>
          <button onClick={() => router.push('/dashboard')} className="bg-white/10 border border-white/30 px-3 py-1.5 rounded-lg text-xs font-bold">← Dashboard</button>
        </div>
      </div>
      <div className="max-w-2xl mx-auto px-4 mt-4 space-y-4">
        <div className="rounded-2xl p-5 text-white shadow-xl border-b-4 border-[#D4AF37] bg-gradient-to-r from-[#0A2463] to-[#1E4DB5] flex items-center gap-4 flex-wrap">
          <button onClick={() => fileRef.current?.click()} className="relative shrink-0" aria-label="Change profile picture">
            {f.avatar ? <img src={f.avatar} alt="" className="w-24 h-24 rounded-full object-cover border-4 border-[#D4AF37]" />
              : <div className="w-24 h-24 rounded-full bg-[#D4AF37] text-[#0A2463] font-black text-3xl flex items-center justify-center border-4 border-white/30">{initialsOf(f.name)}</div>}
            <span className="absolute bottom-0 right-0 bg-white text-[#0A2463] rounded-full w-8 h-8 flex items-center justify-center shadow text-sm">{busy === 'photo' ? '…' : '📷'}</span>
          </button>
          <input ref={fileRef} type="file" accept="image/*" onChange={pick} className="hidden" />
          <div className="min-w-0 flex-1">
            <p className="text-2xl font-black truncate" style={DISPLAY}>{shown}</p>
            <p className="text-xs text-white/70 truncate">{user.email}</p>
            <div className="flex gap-1.5 mt-2 flex-wrap text-[10px] font-black">
              <span className="bg-white/15 px-2 py-1 rounded-full">{ROLE_LABEL[prof.role] || 'Student'}</span>
              <span className={`px-2 py-1 rounded-full ${prof.premium ? 'bg-[#D4AF37] text-[#0A2463]' : 'bg-white/15'}`}>{prof.premium ? `⭐ Premium${prem ? ` until ${fmtDate(p.premium_until)}` : ''}` : 'Free plan'}</span>
            </div>
          </div>
          {f.avatar && <button onClick={() => setF({ ...f, avatar: '' })} className="text-[11px] underline text-white/80">Remove photo</button>}
        </div>

        <div className="bg-white rounded-2xl border p-5 space-y-3">
          <p className="font-black text-[#0A2463] text-lg" style={DISPLAY}>Personal details</p>
          <label className="block text-xs font-bold text-gray-600">Full name
            <input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} className="w-full border rounded-lg px-3 py-2.5 mt-1 text-sm font-normal" /></label>
          <label className="block text-xs font-bold text-gray-600">Nickname <span className="font-normal text-gray-400">(shown on your dashboard, optional)</span>
            <input value={f.nickname} maxLength={30} onChange={e => setF({ ...f, nickname: e.target.value })} placeholder="e.g. Tunji" className="w-full border rounded-lg px-3 py-2.5 mt-1 text-sm font-normal" /></label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs font-bold text-gray-600">Phone number (WhatsApp)
              <input value={f.phone} inputMode="tel" onChange={e => setF({ ...f, phone: e.target.value })} placeholder="0803 123 4567" className="w-full border rounded-lg px-3 py-2.5 mt-1 text-sm font-normal" /></label>
            <label className="block text-xs font-bold text-gray-600">State
              <select value={f.state} onChange={e => setF({ ...f, state: e.target.value })} className="w-full border rounded-lg px-3 py-2.5 mt-1 text-sm font-normal bg-white">
                <option value="">Choose your state…</option>
                {NIGERIAN_STATES.map(s => <option key={s} value={s}>{s}</option>)}
              </select></label>
          </div>
          <label className="block text-xs font-bold text-gray-600">Email <span className="font-normal text-gray-400">(used to sign in; cannot be changed here)</span>
            <input value={user.email || ''} disabled className="w-full border rounded-lg px-3 py-2.5 mt-1 text-sm font-normal bg-gray-50 text-gray-500" /></label>
          <label className="flex items-start gap-2 text-sm font-bold text-[#0A2463]">
            <input type="checkbox" checked={emailOk} disabled={busy === 'email'} onChange={e => setEmails(e.target.checked)} className="w-4 h-4 mt-0.5" />
            <span>📧 Email me announcements and reminders <span className="block text-[11px] font-normal text-gray-500">Class news, Monthly Assessment and Premium renewal reminders. Payment receipts are always emailed.</span></span></label>
          <PushToggle />
          <StreakAlertsToggle profile={prof.profile} />
          <PwaSetup />
          {msg && <p className="text-xs font-bold text-[#0A2463]">{msg}</p>}
          <button disabled={!!busy} onClick={save} className="w-full bg-[#0A2463] text-white font-black py-3 rounded-xl disabled:opacity-50">{busy === 'save' ? 'Saving…' : 'Save profile'}</button>
        </div>

        <SchoolParentCard profile={prof.profile} results={myResults} onSaved={() => prof.reload()} />
        <InviteCard />
        <a href="/prize" className="mt-4 flex items-center gap-3 bg-white rounded-2xl p-4 shadow-sm border hover:border-[#D4AF37]">
          <span className="text-2xl">🏆</span>
          <span className="flex-1 min-w-0"><span className="block font-black text-[#0A2463] text-sm">My prizes</span><span className="block text-[11px] text-gray-500">Prizes you have won and your bank details for payment</span></span>
          <span className="text-[#0A2463] font-black">›</span>
        </a>

        <div className="bg-white rounded-2xl border p-5">
          <p className="font-black text-[#0A2463] text-lg" style={DISPLAY}>My tutorials</p>
          {(prof.centres || []).length ? (prof.centres as any[]).map(c => (
            <p key={c.centre_id} className="text-sm mt-2"><b>{c.name}</b> <span className="text-gray-500">· {c.role === 'director' ? 'Director' : c.role === 'teacher' ? 'Tutor' : 'Student'} · {c.active ? 'active' : c.status}</span></p>
          )) : <p className="text-xs text-gray-500 mt-1">You have not joined a tutorial yet.</p>}
          <button onClick={() => router.push('/tutorial')} className="mt-3 text-xs font-bold text-[#0A2463] underline">Open My Tutorial ›</button>
        </div>
        <p className="text-center text-[11px] text-gray-500"><a href="/privacy" className="underline">Privacy Policy</a> <span className="text-gray-300">•</span> <a href="/terms" className="underline">Terms of Use</a> <span className="text-gray-300">•</span> <a href="/delete-account" className="underline">Delete account</a> <span className="text-gray-300">•</span> To get a copy of your data, contact Erudite Elite Tutors.</p>
        <DeleteAccount user={user} compact />
      </div>
    </div>
  )
}
