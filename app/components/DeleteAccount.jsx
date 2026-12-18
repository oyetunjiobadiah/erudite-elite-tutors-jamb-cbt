'use client'
// DELETE MY ACCOUNT (Google Play rule, Dec 18). Used on /profile and on the public page /delete-account.
// Needs supabase-setup.sql section 32 (delete_my_account RPC). Payment records are kept (law), without the account link.
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import './offlineAuth'   // keeps students logged in when offline
import { PER_USER_KEYS } from './deviceOwner'

function clearThisDevice(userId) {
  try {
    if (localStorage.getItem('eet_owner') === userId) { PER_USER_KEYS.forEach(k => localStorage.removeItem(k)); localStorage.removeItem('eet_owner') }
    localStorage.removeItem('eet_u_' + userId)
  } catch {}
}

/** @param {{ user?: any, compact?: boolean }} props */
export default function DeleteAccount({ user: given = null, compact = false }) {
  const [user, setUser] = useState(given || null)
  const [checked, setChecked] = useState(!!given)
  const [open, setOpen] = useState(!compact)
  const [word, setWord] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (given) { setUser(given); setChecked(true); return }
    supabase.auth.getSession().then(({ data }) => { setUser(data.session?.user || null); setChecked(true) })
  }, [given])

  const del = async () => {
    if (word.trim().toUpperCase() !== 'DELETE' || !user) return
    setBusy(true); setMsg('')
    try {
      // best effort: remove profile photos first (the account row cannot be reached after deletion)
      try {
        const ls = await supabase.storage.from('avatars').list(user.id, { limit: 100 })
        const files = (ls.data || []).map(f => `${user.id}/${f.name}`)
        if (files.length) await supabase.storage.from('avatars').remove(files)
      } catch {}
      const { error } = await supabase.rpc('delete_my_account', { p_confirm: 'DELETE' })
      if (error) throw error
      clearThisDevice(user.id)
      try { await supabase.auth.signOut() } catch {}
      setDone(true)
    } catch (e) {
      setMsg('❌ ' + (e?.message || 'Could not delete the account. Please try again.'))
    }
    setBusy(false)
  }

  if (done) return (
    <div className="bg-white rounded-2xl border-2 border-green-200 p-5 text-center">
      <p className="text-3xl">✅</p>
      <p className="font-black text-[#0A2463] mt-1">Your account has been deleted.</p>
      <p className="text-xs text-gray-500 mt-1">Thank you for learning with Erudite Elite Tutors. You can create a new account at any time.</p>
      <a href="/" className="inline-block mt-3 text-xs font-bold text-[#0A2463] underline">Go to the login page</a>
    </div>
  )
  if (!checked) return null
  if (!user) return (
    <div className="bg-white rounded-2xl border p-5">
      <p className="font-black text-[#0A2463]">Delete your account</p>
      <p className="text-xs text-gray-600 mt-1">Log in first, then come back to this page (or open My Profile in the app) to delete your account yourself.</p>
      <a href="/" className="inline-block mt-3 bg-[#0A2463] text-white text-xs font-black px-4 py-2.5 rounded-xl">Log in</a>
    </div>
  )
  return (
    <div className="bg-white rounded-2xl border-2 border-red-200 p-5">
      <p className="font-black text-red-700 text-lg">🗑️ Delete my account</p>
      {!open ? (
        <button onClick={() => setOpen(true)} className="mt-2 text-xs font-bold text-red-700 underline">I want to delete my account</button>
      ) : (<>
        <p className="text-xs text-gray-600 mt-1">Signed in as <b>{user.email}</b>. This removes your account, profile, photo, exam results, progress, streaks, community posts, study plan and notifications. <b>It cannot be undone.</b> Any Premium time left is lost. Payment records are kept for the law, without your name attached.</p>
        <label className="block text-xs font-bold text-gray-700 mt-3">Type DELETE to confirm
          <input value={word} onChange={e => setWord(e.target.value)} placeholder="DELETE" autoCapitalize="characters" className="w-full border rounded-lg px-3 py-2.5 mt-1 text-sm font-normal" /></label>
        {msg && <p className="text-xs font-bold text-red-700 mt-2">{msg}</p>}
        <button disabled={busy || word.trim().toUpperCase() !== 'DELETE'} onClick={del} className="mt-3 w-full bg-red-600 text-white font-black py-3 rounded-xl disabled:opacity-40">{busy ? 'Deleting…' : 'Delete my account for ever'}</button>
      </>)}
    </div>
  )
}
