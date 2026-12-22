'use client'
// ROLES + PREMIUM (Phase E). Reads the signed-in user's row in Supabase table "profiles" (see supabase-setup.sql, section 5).
//   role: student | teacher | admin | super_admin
//   premium_until: Premium is active while this date is in the future (yearly plan).
// Older ways still work: app_metadata.role / app_metadata.premium and NEXT_PUBLIC_TEACHER_EMAILS (isTeacherUser).
// If the profiles table is missing (SQL not run yet) everything falls back to the old behaviour.
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import './offlineAuth'   // keeps students logged in when offline
import { isTeacherUser } from './LiveClass'
import { switchDeviceOwner } from './deviceOwner'

export const STAFF_ROLES = ['teacher', 'admin', 'super_admin']
export const ADMIN_ROLES = ['admin', 'super_admin']

export const premiumActive = p => !!p?.premium_until && new Date(p.premium_until).getTime() > Date.now()

// Tutorial centres (Phase E2): the centres I belong to, from the my_centres() function in supabase-setup.sql section 8.
// Returns [] when the SQL has not been run yet, so nothing else changes.
export async function loadMyCentres() {
  try {
    const { data, error } = await supabase.rpc('my_centres')
    return !error && Array.isArray(data) ? data : []
  } catch { return [] }
}

export function useProfile(user) {
  const [profile, setProfile] = useState(/** @type {any} */ (null))
  const [centres, setCentres] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [tick, setTick] = useState(0)
  const [profileError, setProfileError] = useState('')
  useEffect(() => {
    let alive = true
    if (!user?.id) { setProfile(null); setCentres([]); setLoaded(!user); return }
    switchDeviceOwner(user.id) // each account on a shared device keeps its own saved progress
    Promise.all([
      supabase.from('profiles').select('*').eq('id', user.id).maybeSingle().then(r => { if (alive) setProfileError(r.error ? (r.error.message || 'could not read profile') : (r.data ? '' : 'no profile row for this account')); return r.data || null }, e => { if (alive) setProfileError(String(e?.message || 'offline')); return null }),
      loadMyCentres(),
    ]).then(([p, c]) => { if (alive) { setProfile(p); setCentres(c); setLoaded(true) } }, () => { if (alive) setLoaded(true) })
    return () => { alive = false }
  }, [user?.id, tick])
  const role = profile?.role || 'student'
  const globalStaff = STAFF_ROLES.includes(role) || isTeacherUser(user)
  // centres where I am director/teacher and the centre is active (paid up)
  const centreStaff = centres.filter(c => c.active && (c.role === 'director' || c.role === 'teacher'))
  const staff = globalStaff || centreStaff.length > 0
  const admin = ADMIN_ROLES.includes(role) || String(user?.app_metadata?.role || '').toLowerCase() === 'owner'
  // Premium: staff, old app_metadata flag, own yearly Premium, or membership of an active (paid-up) tutorial centre
  const premium = staff || user?.app_metadata?.premium === true || premiumActive(profile) || centres.some(c => c.active)
  return { profile, role, staff, globalStaff, admin, superAdmin: role === 'super_admin', premium, loaded, centres, centreStaff, profileError, reload: () => setTick(t => t + 1) }
}

// Save a finished exam to Supabase (table exam_results) so tutors can see it. Never blocks or breaks the exam:
// any error (offline, not signed in, table missing) is ignored; the result is still in localStorage as before.
// OFFLINE QUEUE (Dec 18): a result that cannot reach the server (no internet) waits on the phone in 'eet_sync_queue'
// (each row keeps its user id) and is sent by flushResults() when the app opens online or the internet comes back.
const QUEUE = 'eet_sync_queue'
const readQ = () => { try { const q = JSON.parse(localStorage.getItem(QUEUE) || '[]'); return Array.isArray(q) ? q : [] } catch { return [] } }
const writeQ = (q) => { try { if (q.length) localStorage.setItem(QUEUE, JSON.stringify(q.slice(-100))); else localStorage.removeItem(QUEUE) } catch {} }
const isNetErr = (e) => { try { if (navigator.onLine === false) return true } catch {} return /fetch|network|load failed|timed? ?out/i.test(String((e && (e.message || e.details)) || e || '')) }
async function insertResult(row) {
  const { error } = await supabase.from('exam_results').insert(row)
  if (!error) return null
  // before supabase-setup.sql section 25 is run the table has no duration_s column: save without it
  if (row && 'duration_s' in row && !isNetErr(error)) { const { duration_s, ...rest } = row; const r2 = await supabase.from('exam_results').insert(rest); return r2.error || null }
  return error
}
export async function saveResultOnline(row) {
  try {
    const { data } = await supabase.auth.getSession()
    if (!data?.session?.user) return
    const full = { ...row, user_id: data.session.user.id }
    let err = null
    try { err = await insertResult(full) } catch (e) { err = e }
    if (err && isNetErr(err)) writeQ([...readQ(), { ...full, _queued: Date.now() }])
  } catch {}
  markActive()
}
let flushing = false
export async function flushResults() {
  if (flushing) return
  const q = readQ(); if (!q.length) return
  try { if (navigator.onLine === false) return } catch {}
  flushing = true
  try {
    const { data } = await supabase.auth.getSession()
    const me = data?.session?.user?.id; if (!me) return
    const keep = []
    for (const item of q) {
      if (item.user_id !== me) { keep.push(item); continue }          // another account on this phone: wait for them
      const { _queued, ...row } = item
      let err = null
      try { err = await insertResult(row) } catch (e) { err = e }
      if (err && isNetErr(err)) keep.push(item)                       // still offline: try again later; other errors are dropped
    }
    writeQ(keep)
    if (keep.length < q.length) markActive()
  } catch {} finally { flushing = false }
}
if (typeof window !== 'undefined' && !window.__eetFlush) {
  window.__eetFlush = true
  window.addEventListener('online', () => { flushResults() })
  setTimeout(() => { flushResults() }, 4000)
}

// STUDY STREAK (supabase-setup.sql section 24): records "studied today" once per day per account and returns the streak
// {current, best, total, today, week[7]}. Called after any exam/practice, the Question of the Day and the Word of the Day quiz.
// Never throws; silently does nothing offline or before the SQL is run. Other screens hear about it through the 'eet-streak' event.
// phone's own study-day record (Engage.jsx localStreak reads it); Lagos date, newest 400 days
function rememberDay() {
  try {
    const t = new Date(Date.now() + 3600e3).toISOString().slice(0, 10)
    const v = JSON.parse(localStorage.getItem('eet_days') || '[]'); const list = Array.isArray(v) ? v : []
    if (!list.includes(t)) { list.push(t); while (list.length > 400) list.shift(); localStorage.setItem('eet_days', JSON.stringify(list)) }
  } catch {}
}
export async function markActive() {
  // the phone's own record first (works offline and before the SQL is run), then the server
  try { rememberDay(); window.dispatchEvent(new CustomEvent('eet-streak', { detail: null })) } catch {}
  try {
    const { data } = await supabase.auth.getSession()
    const uid = data?.session?.user?.id
    if (!uid) return null
    const r = await supabase.rpc('mark_active')
    if (r.error || !r.data) return null
    try { window.dispatchEvent(new CustomEvent('eet-streak', { detail: r.data })) } catch {}
    return r.data
  } catch { return null }
}
