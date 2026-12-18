/* Erudite Elite Tutors - SERVICE WORKER (Phase K)
   1. Makes the app open fast and work offline on cheap phones:
      - app code (/_next/static, never changes once built) and pictures/fonts: kept on the phone (cache first)
      - question banks /questions, lesson notes /notes, /words.json: shown from the phone at once, refreshed in the background
      - pages: always fresh from the internet; the saved copy is only used when there is no connection
      - /api/* (payments, Monthly Assessment, emails...) and Supabase are NEVER cached
   2. Shows PHONE PUSH NOTIFICATIONS sent by the server (app/api/notify/_push.ts) and opens the app when tapped.
   On localhost (npm run dev) nothing is cached, so code you are editing is never stale. */
const VERSION = 'eet-v4'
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
async function networkFirstPage(req) {
  try {
    return put(PAGES, req, await fetch(req))
  } catch {
    const url = new URL(req.url)
    return (await caches.match(req, { ignoreSearch: true })) || (await caches.match(url.pathname)) || (await caches.match('/offline.html')) || Response.error()
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET' || LOCAL) return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  const p = url.pathname
  if (p.startsWith('/api/') || req.headers.has('range')) return
  if (req.headers.get('RSC') || url.searchParams.has('_rsc')) return
  if (p.startsWith('/_next/static/')) return e.respondWith(cacheFirst(STATIC, req))
  if (p.startsWith('/questions/') || p.startsWith('/notes/') || p.startsWith('/formulas/') || p === '/words.json') return e.respondWith(staleWhileRevalidate(DATA, req, e))
  if (/\.(png|jpe?g|webp|gif|svg|ico|woff2?|ttf)$/i.test(p)) return e.respondWith(cacheFirst(STATIC, req))
  if (req.mode === 'navigate') return e.respondWith(networkFirstPage(req))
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
