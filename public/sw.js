/* Erudite Elite Tutors - SERVICE WORKER (Phase K)
   1. Makes the app open fast and work offline on cheap phones:
      - app code (/_next/static, never changes once built) and pictures/fonts: kept on the phone (cache first)
      - question banks /questions, lesson notes /notes, /words.json: shown from the phone at once, refreshed in the background
      - pages: always fresh from the internet; the saved copy is only used when there is no connection
      - /api/* (payments, Monthly Assessment, emails...) and Supabase are NEVER cached
   2. Shows PHONE PUSH NOTIFICATIONS sent by the server (app/api/notify/_push.ts) and opens the app when tapped.
   On localhost (npm run dev) nothing is cached, so code you are editing is never stale. */
const VERSION = 'eet-v6'
const STATIC = VERSION + '-static', DATA = VERSION + '-data', PAGES = VERSION + '-pages'
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(self.location.hostname)

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(PAGES).then((c) => c.addAll(['/offline.html', '/icons/icon-192.png'])).catch(() => {}))
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter((k) => k.startsWith('eet-') && !k.startsWith(VERSION)).map((k) => caches.delete(k)))
    if (LOCAL) await Promise.all(keys.filter((k) => k.startsWith('eet-')).map((k) => caches.delete(k)))
    await self.clients.claim()
  })())
})

const put = (name, req, res) => { if (res && res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(name).then((c) => c.put(req, copy)).catch(() => {}) } return res }

async function cacheFirst(name, req) {
  const hit = await caches.match(req)
  if (hit) return hit
  return put(name, req, await fetch(req))
}
async function staleWhileRevalidate(name, req, e) {
  const hit = await caches.match(req)
  const fresh = fetch(req).then((res) => put(name, req, res)).catch(() => null)
  if (hit) { e.waitUntil(fresh); return hit }
  const res = await fresh
  return res || new Response('[]', { status: 503, headers: { 'Content-Type': 'application/json' } })
}
// Pages: fresh from the internet; but on a VERY slow network (no answer in 5 s) the saved copy is shown and the
// fresh copy still lands in the cache for next time (Dec 18). No saved copy -> keep waiting for the network.
async function savedPage(req) {
  const url = new URL(req.url)
  return (await caches.match(req, { ignoreSearch: true })) || (await caches.match(url.pathname))
}
async function networkFirstPage(req, e) {
  const net = fetch(req).then((res) => put(PAGES, req, res))
  const saved = await savedPage(req)
  try {
    if (!saved) return await net
    const slow = new Promise((r) => setTimeout(() => r(null), 5000))
    const res = await Promise.race([net.catch(() => null), slow])
    if (res) return res
    e.waitUntil(net.catch(() => {}))
    return saved
  } catch {
    return saved || (await caches.match('/offline.html')) || Response.error()
  }
}

// ---------- "Download for offline" (Dec 18; app/components/OfflinePack.jsx sends the list) ----------
// pages: app pages to save, plus every /_next/static file their HTML uses; data: question banks, notes, formulas...
async function saveForOffline(msg, reply) {
  const pages = (msg.pages || []).filter((u) => typeof u === 'string' && u.startsWith('/'))
  const data = (msg.data || []).filter((u) => typeof u === 'string' && u.startsWith('/'))
  const total = pages.length + data.length
  let done = 0, failed = 0
  const tick = () => reply({ type: 'eet-offline-progress', done, total, failed })
  const statics = new Set()
  const pc = await caches.open(PAGES), dc = await caches.open(DATA), sc = await caches.open(STATIC)
  for (const u of pages) {
    try {
      const res = await fetch(u, { cache: 'reload', credentials: 'same-origin' })
      if (!res.ok) throw new Error(String(res.status))
      const html = await res.clone().text()
      await pc.put(u, res)
      for (const m of html.matchAll(/\/_next\/static\/[^"'\s)\\<>]+/g)) statics.add(m[0])
    } catch { failed++ }
    done++; tick()
  }
  for (const u of data) {
    try { const res = await fetch(u, { cache: 'reload' }); if (!res.ok) throw new Error(String(res.status)); await dc.put(u, res) } catch { failed++ }
    done++; tick()
  }
  const list = [...statics]
  for (let i = 0; i < list.length; i += 6) {
    await Promise.all(list.slice(i, i + 6).map(async (u) => { try { if (!(await sc.match(u))) { const r = await fetch(u); if (r.ok) await sc.put(u, r) } } catch {} }))
  }
  reply({ type: 'eet-offline-done', total, failed, files: list.length })
}
self.addEventListener('message', (e) => {
  const d = e.data || {}
  if (d.type !== 'eet-offline') return
  const port = e.ports && e.ports[0]
  const reply = (m) => { try { port ? port.postMessage(m) : e.source && e.source.postMessage(m) } catch {} }
  if (LOCAL) { reply({ type: 'eet-offline-done', total: 0, failed: 0, files: 0, local: true }); return }
  e.waitUntil(saveForOffline(d, reply))
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET' || LOCAL) return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  const p = url.pathname
  if (p.startsWith('/api/') || req.headers.has('range')) return
  if (req.headers.get('RSC') || url.searchParams.has('_rsc')) return
  if (p.startsWith('/_next/static/')) return e.respondWith(cacheFirst(STATIC, req))
  if (p.startsWith('/questions/') || p.startsWith('/notes/') || p.startsWith('/formulas/') || p.startsWith('/dict/') || p.startsWith('/guides/') || p === '/words.json') return e.respondWith(staleWhileRevalidate(DATA, req, e))
  if (/\.(png|jpe?g|webp|gif|svg|ico|woff2?|ttf)$/i.test(p)) return e.respondWith(cacheFirst(STATIC, req))
  if (req.mode === 'navigate') return e.respondWith(networkFirstPage(req, e))
})

// ---------- phone push notifications ----------
self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data ? e.data.json() : {} } catch { d = { body: e.data ? e.data.text() : '' } }
  const title = d.title || 'Erudite Elite Tutors'
  e.waitUntil(self.registration.showNotification(title, {
    body: d.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-72.png',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    data: { url: typeof d.url === 'string' ? d.url : '/dashboard' },
  }))
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  let target = '/dashboard'
  try { const u = new URL(e.notification.data && e.notification.data.url || '/dashboard', self.location.origin); target = u.origin === self.location.origin ? u.href : (u.protocol === 'https:' ? u.href : target) } catch {}
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin && 'focus' in w) {
        try { if (target.startsWith(self.location.origin)) await w.navigate(target) } catch {}
        return w.focus()
      }
    }
    return self.clients.openWindow(target)
  })())
})
