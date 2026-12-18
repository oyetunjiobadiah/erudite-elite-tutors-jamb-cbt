'use client'
// OFFLINE LOGIN (Dec 18). A login token lasts 1 hour. When it has expired and the phone has no internet, Supabase cannot renew it,
// so getSession() returns no session and the app sent students back to the login page. Now, ONLY when the renewal fails because of
// the network, getSession() returns the login saved on this phone, so the student keeps using the offline parts of the app.
// Supabase renews the token by itself as soon as the internet is back. Nothing changes while online.
import { supabase } from '../../lib/supabase'

function savedSession() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || ''
      if (!/^sb-.+-auth-token$/.test(k)) continue
      const v = JSON.parse(localStorage.getItem(k) || 'null')
      const s = v && (v.currentSession || v)
      if (s && s.user && s.refresh_token) return s
    }
  } catch {}
  return null
}
const networkProblem = (err) => {
  try { if (typeof navigator !== 'undefined' && navigator.onLine === false) return true } catch {}
  const n = (err && (err.name || '')) + ' ' + (err && (err.message || ''))
  return /RetryableFetch|Failed to fetch|NetworkError|Load failed|fetch failed|timed? ?out/i.test(n)
}

const auth = supabase && supabase.auth
if (auth && !auth.__eetOffline) {
  const original = auth.getSession.bind(auth)
  auth.getSession = async (...args) => {
    let res
    try { res = await original(...args) } catch (e) { res = { data: { session: null }, error: e } }
    if (res && res.data && res.data.session) return res
    if (typeof window !== 'undefined' && networkProblem(res && res.error)) {
      const s = savedSession()
      if (s) return { data: { session: s }, error: null }
    }
    return res
  }
  auth.__eetOffline = true
}
export const offlineAuthReady = true
