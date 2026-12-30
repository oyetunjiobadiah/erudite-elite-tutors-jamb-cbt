'use client'
// PHASE K: INSTALLABLE APP + PHONE PUSH NOTIFICATIONS (the phone side).
//   PwaSetup        - put once on a page (dashboard, login): starts the service worker (public/sw.js), remembers the
//                     browser's "Install app" offer, and keeps this phone's notifications linked to whoever is logged in.
//   useInstall()    - { canInstall, installed, ios, install() } for an "Install the app" button.
//   InstallHelp     - pop-up with the steps for iPhone / Android / PC when the browser cannot show its own offer.
//   PushToggle      - "🔔 Notifications" card (phone or computer): Turn on / Send me a test / Turn off.
//   PushKeyMaker    - Super Admin only: makes the two push keys in the browser, to paste into Netlify.
// Server side: app/api/notify/_push.ts, app/api/notify/push/route.ts, supabase-setup.sql section 22.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../../lib/supabase'
import './offlineAuth'   // keeps students logged in when offline
import { detectPlayApp } from './playApp'

export const VAPID_PUBLIC = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '').trim()
export const pushConfigured = () => !!VAPID_PUBLIC

const b64ToBytes = (s) => {
  const b = atob((s + '==='.slice((s.length + 3) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(b, (c) => c.charCodeAt(0))
}
const bytesToB64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const isIos = () => typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent || '') || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isStandalone = () => typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true)
export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

// ---------- service worker ----------
let regPromise = null
export function registerServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return Promise.resolve(null)
  if (!regPromise) regPromise = navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => null)
  return regPromise
}

// ---------- install offer ----------
let deferred = null
const listeners = new Set()
const tell = () => listeners.forEach((f) => { try { f() } catch {} })
function catchInstallOffer() {
  if (typeof window === 'undefined' || window.__eetInstall) return
  window.__eetInstall = true
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; tell() })
  window.addEventListener('appinstalled', () => { deferred = null; tell() })
}

export function useInstall() {
  const [, bump] = useState(0)
  useEffect(() => { catchInstallOffer(); const f = () => bump((n) => n + 1); listeners.add(f); return () => { listeners.delete(f) } }, [])
  return {
    canInstall: !!deferred,
    installed: isStandalone(),
    ios: isIos(),
    install: async () => {
      if (!deferred) return false
      const e = deferred; deferred = null; tell()
      try { await e.prompt(); const c = await e.userChoice; return c?.outcome === 'accepted' } catch { return false }
    },
  }
}

// ---------- push ----------
async function currentSub() {
  if (!pushSupported()) return null
  const reg = await registerServiceWorker()
  if (!reg) return null
  try { return await reg.pushManager.getSubscription() } catch { return null }
}
const sameKey = (sub) => {
  try { const k = sub?.options?.applicationServerKey; return !k || bytesToB64u(k) === VAPID_PUBLIC.replace(/=+$/, '') } catch { return true }
}
async function saveSub(sub) {
  const j = sub.toJSON()
  const { error } = await supabase.rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth, p_agent: (navigator.userAgent || '').slice(0, 200) })
  return error
}

export async function pushStatus() {
  if (!pushConfigured()) return 'not-setup'
  if (!pushSupported()) return isIos() && !isStandalone() ? 'ios-install' : 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  const sub = await currentSub()
  return sub && Notification.permission === 'granted' ? 'on' : 'off'
}

export async function enablePush() {
  if (!pushConfigured()) return { ok: false, error: 'Phone notifications are not set up yet. Please tell the admin.' }
  if (!pushSupported()) return { ok: false, error: isIos() && !isStandalone() ? 'On iPhone: tap Share ⬆️, then "Add to Home Screen". Open the app from your Home Screen and turn notifications on there.' : 'This browser cannot show notifications. Please use Chrome or Edge.' }
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') return { ok: false, error: perm === 'denied' ? 'Notifications are blocked for this site. Tap 🔒 next to the web address ▸ Notifications ▸ Allow, then try again.' : 'Notifications were not allowed.' }
  const reg = await registerServiceWorker()
  if (!reg) return { ok: false, error: 'Could not start notifications on this device. Refresh the page and try again.' }
  await navigator.serviceWorker.ready
  try {
    let sub = await reg.pushManager.getSubscription()
    if (sub && !sameKey(sub)) { try { await sub.unsubscribe() } catch {} sub = null }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC) })
    const error = await saveSub(sub)
    if (error) return { ok: false, error: /sign in/i.test(error.message) ? 'Please log in first.' : 'Could not save this device: ' + error.message }
    try { localStorage.setItem('eet_push_sync', new Date().toDateString()) } catch {}
    return { ok: true }
  } catch (e) {
    return { ok: false, error: 'Could not turn notifications on: ' + (e?.message || 'unknown error') }
  }
}

export async function disablePush() {
  const sub = await currentSub()
  if (sub) {
    try { await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint) } catch {}
    try { await sub.unsubscribe() } catch {}
  }
  return { ok: true }
}

export async function sendTestPush() {
  try {
    const { data: { session } } = await supabase.auth.getSession()
    const r = await fetch('/api/notify/push', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session?.access_token || '') }, body: JSON.stringify({ kind: 'test' }) })
    const j = await r.json().catch(() => ({}))
    return r.ok && j.ok ? { ok: true } : { ok: false, error: j.error || 'The test message could not be sent.' }
  } catch { return { ok: false, error: 'No internet connection.' } }
}

// tell the server about a new announcement / live class (fire and forget; quiet when push is not set up)
export async function pushItem(kind, id) {
  if (!pushConfigured() || !id) return null
  try {
    const { data: { session } } = await supabase.auth.getSession()
    const r = await fetch('/api/notify/push', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session?.access_token || '') }, body: JSON.stringify({ kind, id }) })
    return await r.json().catch(() => null)
  } catch { return null }
}

// keep this phone linked to whoever is logged in now (a shared phone follows the last person), once a day
async function resync() {
  try {
    if (!pushConfigured() || !pushSupported() || Notification.permission !== 'granted') return
    if (localStorage.getItem('eet_push_sync') === new Date().toDateString()) return
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) return
    let sub = await currentSub()
    if (!sub) return
    if (!sameKey(sub)) {   // the admin made new keys: subscribe again with the new one
      const reg = await registerServiceWorker()
      try { await sub.unsubscribe() } catch {}
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC) })
    }
    if (!(await saveSub(sub))) localStorage.setItem('eet_push_sync', new Date().toDateString())
  } catch {}
}

export function PwaSetup() {
  useEffect(() => {
    detectPlayApp()   // remembers (for this app session) that we run inside the Play Store app
    catchInstallOffer()
    registerServiceWorker().then(() => resync())
  }, [])
  return null
}

// ---------- UI ----------
const STATUS_TEXT = {
  'not-setup': 'Notifications are not switched on for this copy of the app yet (the notification key is missing). On the live site they work once the admin adds the push keys in Netlify; on your own computer (localhost) add NEXT_PUBLIC_VAPID_PUBLIC_KEY to .env.local.',
  unsupported: 'This browser cannot show notifications. Open the app in Chrome or Edge to get them.',
  'ios-install': 'On iPhone, first add the app to your Home Screen (Share ⬆️ ▸ Add to Home Screen), open it from there, then turn notifications on.',
  blocked: 'Notifications are blocked for this site. Tap 🔒 next to the web address ▸ Notifications ▸ Allow, then come back here.',
  off: 'Get a message on this device (phone or computer) when a live class starts, when your tutor posts an announcement, and before your Premium or the Monthly Assessment.',
  on: 'This device gets class, announcement, Premium and Monthly Assessment messages.',
}

export function PushToggle({ compact = false }) {
  const [st, setSt] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const refresh = () => pushStatus().then(setSt).catch(() => setSt('unsupported'))
  useEffect(() => { refresh() }, [])
  if (!st) return null
  if (st === 'not-setup' && compact) return null
  if (compact && st === 'on') return null
  const run = async (fn, okText) => {
    setBusy(true); setMsg('')
    const r = await fn()
    setMsg(r.ok ? okText : r.error)
    await refresh(); setBusy(false)
  }
  return (
    <div className={`rounded-xl border ${st === 'on' ? 'border-green-300 bg-green-50' : 'border-[#D4AF37] bg-[#FFF8DC]'} p-3`}>
      <p className="font-black text-sm text-[#0A2463]">🔔 Notifications {st === 'on' ? <span className="text-green-700">• ON</span> : st === 'off' ? <span className="text-gray-500">• OFF</span> : null}</p>
      <p className="text-xs text-gray-600 mt-1">{st === 'not-setup' && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? 'Notifications are not available yet. They will be switched on soon.' : STATUS_TEXT[st]}</p>
      <div className="flex gap-2 mt-2 flex-wrap">
        {st === 'off' && <button disabled={busy} onClick={() => run(enablePush, '✅ Done! Notifications are on for this device.')} className="bg-[#0A2463] text-white text-xs font-black rounded-lg px-3 py-2 disabled:opacity-50">{busy ? 'Please wait…' : '🔔 Turn on notifications'}</button>}
        {st === 'on' && <>
          <button disabled={busy} onClick={() => run(sendTestPush, 'Test sent. It should pop up on this device in a few seconds.')} className="bg-[#0A2463] text-white text-xs font-black rounded-lg px-3 py-2 disabled:opacity-50">Send me a test</button>
          <button disabled={busy} onClick={() => run(disablePush, 'Notifications are off for this device.')} className="bg-white border border-gray-300 text-xs font-bold rounded-lg px-3 py-2 disabled:opacity-50">Turn off</button>
        </>}
      </div>
      {msg && <p className="text-xs font-bold text-[#0A2463] mt-2">{msg}</p>}
    </div>
  )
}

export function InstallHelp({ open, onClose }) {
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!open || !mounted) return null
  const ios = isIos()
  return createPortal(
    <div className="fixed inset-0 bg-black/60 z-[95] flex items-end sm:items-center justify-center p-3" onClick={onClose}>
      <div className="bg-white rounded-2xl w-full max-w-sm p-5 shadow-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Install the app">
        <div className="flex items-center gap-3">
          <img src="/icons/icon-192.png" alt="" className="w-12 h-12 rounded-xl" />
          <div><p className="font-black text-[#0A2463]">Install Erudite TestHub</p><p className="text-xs text-gray-500">Opens like an app, faster, and works offline</p></div>
        </div>
        <ol className="mt-4 space-y-2 text-sm text-gray-700 list-decimal pl-5">
          {ios ? <>
            <li>Open this site in <b>Safari</b>.</li>
            <li>Tap the <b>Share</b> button ⬆️ at the bottom.</li>
            <li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
            <li>Open the app from your Home Screen. Turn on notifications from there.</li>
          </> : <>
            <li>Open this site in <b>Chrome</b>.</li>
            <li>Tap the menu <b>⋮</b> (top right).</li>
            <li>Tap <b>Install app</b> or <b>Add to Home screen</b>.</li>
            <li>On a computer: click the install icon ⊕ at the right end of the address bar.</li>
          </>}
        </ol>
        <button onClick={onClose} className="w-full mt-4 bg-[#0A2463] text-white font-black rounded-xl py-3 text-sm">OK</button>
      </div>
    </div>, document.body)
}

// Super Admin: make the two keys once (in this browser; nothing is sent anywhere) and paste them into Netlify
export function PushKeyMaker() {
  const [keys, setKeys] = useState(null)
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState('')
  const make = async () => {
    setErr('')
    try {
      const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
      const pub = bytesToB64u(await crypto.subtle.exportKey('raw', kp.publicKey))
      const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey)
      setKeys({ pub, priv: jwk.d })
    } catch { setErr('This browser cannot make the keys. Please use Chrome on a computer.') }
  }
  const copy = async (label, text) => { try { await navigator.clipboard.writeText(text); setCopied(label) } catch { setCopied('') } }
  const ready = pushConfigured()
  return (
    <div className={`rounded-xl border p-3 ${ready ? 'border-green-300 bg-green-50' : 'border-[#D4AF37] bg-[#FFF8DC]'}`}>
      <p className="font-black text-sm text-[#0A2463]">📲 Phone notifications setup {ready ? <span className="text-green-700">• READY</span> : <span className="text-red-700">• NOT SET UP</span>}</p>
      {ready
        ? <p className="text-xs text-gray-600 mt-1">Announcements and live classes are also sent to the phones of students who turned notifications on.</p>
        : <p className="text-xs text-gray-600 mt-1">Do this once: make the two keys below and add them on Netlify. Until then, announcements still show in the 🔔 bell and by email.</p>}
      {!ready && !keys && <button onClick={make} className="mt-2 bg-[#0A2463] text-white text-xs font-black rounded-lg px-3 py-2">Make my push keys</button>}
      {ready && !keys && <details className="mt-2"><summary className="text-[11px] text-gray-500 cursor-pointer">Make new keys (only if the private key leaked)</summary><button onClick={make} className="mt-2 bg-white border text-xs font-bold rounded-lg px-3 py-1.5">Make new keys</button></details>}
      {err && <p className="text-xs font-bold text-red-700 mt-2">{err}</p>}
      {keys && (
        <div className="mt-3 space-y-3 text-xs">
          <ol className="list-decimal pl-5 space-y-1 text-gray-700">
            <li>On Netlify open <b>Site configuration ▸ Environment variables ▸ Add a variable</b>.</li>
            <li>Key <b>NEXT_PUBLIC_VAPID_PUBLIC_KEY</b>, value = the PUBLIC key below.</li>
            <li>Key <b>VAPID_PRIVATE_KEY</b>, value = the PRIVATE key below. Never share it, never paste it in a chat.</li>
            <li><b>Deploys ▸ Trigger deploy ▸ Clear cache and deploy site</b>.</li>
          </ol>
          {[['PUBLIC key', keys.pub], ['PRIVATE key (secret)', keys.priv]].map(([label, v]) => (
            <div key={label}>
              <p className="font-bold text-[#0A2463]">{label}</p>
              <div className="flex gap-2 items-center"><input readOnly value={v} onFocus={(e) => e.target.select()} className="flex-1 min-w-0 border rounded-lg px-2 py-1.5 font-mono text-[11px] bg-white" /><button onClick={() => copy(label, v)} className="bg-[#D4AF37] text-[#0A2463] font-black rounded-lg px-2.5 py-1.5">{copied === label ? 'Copied ✓' : 'Copy'}</button></div>
            </div>
          ))}
          <p className="text-[11px] text-red-700 font-bold">These keys are shown only now. Copy both into Netlify before you leave this page.</p>
        </div>
      )}
    </div>
  )
}

// "📲 Install the app" row for a menu (hidden once the app is installed / opened from the Home Screen)
export function InstallMenuItem({ onDone, className = '' }) {
  const ins = useInstall()
  const [help, setHelp] = useState(false)
  const [ready, setReady] = useState(false)
  useEffect(() => setReady(true), [])
  if (!ready || ins.installed) return null
  return (<>
    <button onClick={async () => { if (ins.canInstall) { await ins.install(); onDone && onDone() } else setHelp(true) }} className={className}>📲 Install the app</button>
    <InstallHelp open={help} onClose={() => { setHelp(false); onDone && onDone() }} />
  </>)
}
