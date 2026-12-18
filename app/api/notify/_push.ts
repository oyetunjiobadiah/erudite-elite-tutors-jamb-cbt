// PHONE PUSH NOTIFICATIONS (Web Push), sent by the server only. No extra npm package is needed:
// the message is encrypted (RFC 8291, aes128gcm) and signed (VAPID, RFC 8292) with Node's own crypto.
// Needs on Netlify (Site configuration > Environment variables):
//   NEXT_PUBLIC_VAPID_PUBLIC_KEY  the PUBLIC key (safe to show; the app uses it to switch notifications on)
//   VAPID_PRIVATE_KEY             the PRIVATE key (secret; never in chat, never NEXT_PUBLIC_)
//   VAPID_SUBJECT                 optional, e.g. mailto:you@yourdomain.com (default: the site address)
// Make the two keys once in the Admin dashboard > Announcements > "Phone notifications setup".
// Phones that switched notifications on are kept in the table push_subscriptions (supabase-setup.sql section 22).
import crypto from 'crypto'

export type PushSub = { endpoint: string; p256dh: string; auth: string; user_id?: string }
export type PushMsg = { title: string; body: string; url?: string; tag?: string }

const b64u = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64u = (s: string) => Buffer.from(String(s || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64')

const publicKey = () => (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '').trim()
const privateKey = () => (process.env.VAPID_PRIVATE_KEY || '').trim()
export const pushReady = () => unb64u(publicKey()).length === 65 && unb64u(privateKey()).length === 32

// --- VAPID: a short signed note that says "this message comes from Erudite Elite's server" ---
let keyObj: crypto.KeyObject | null = null
function signingKey() {
  if (keyObj) return keyObj
  const pub = unb64u(publicKey())
  keyObj = crypto.createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: privateKey(), x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) } as any })
  return keyObj
}
function subject(site = '') {
  const s = (process.env.VAPID_SUBJECT || '').trim()
  if (/^(mailto:|https:\/\/)/.test(s)) return s
  const u = (process.env.NEXT_PUBLIC_SITE_URL || process.env.URL || site || '').replace(/\/+$/, '')
  return /^https:\/\//.test(u) ? u : 'mailto:notifications@example.com'
}
const jwtCache = new Map<string, { jwt: string; until: number }>()
export function vapidHeader(endpoint: string, site = '') {
  const aud = new URL(endpoint).origin
  const now = Math.floor(Date.now() / 1000)
  let c = jwtCache.get(aud)
  if (!c || c.until < now + 600) {
    const head = b64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
    const body = b64u(Buffer.from(JSON.stringify({ aud, exp: now + 12 * 3600, sub: subject(site) })))
    const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key: signingKey(), dsaEncoding: 'ieee-p1363' })
    c = { jwt: `${head}.${body}.${b64u(sig)}`, until: now + 12 * 3600 }
    jwtCache.set(aud, c)
  }
  return `vapid t=${c.jwt}, k=${publicKey()}`
}

// --- encrypt the message for one phone (only that phone can read it) ---
const hmac = (key: Buffer, data: Buffer) => crypto.createHmac('sha256', key).update(data).digest()
export function encrypt(payload: string, p256dh: string, authSecret: string) {
  const uaPublic = unb64u(p256dh), auth = unb64u(authSecret)
  if (uaPublic.length !== 65 || auth.length < 16) throw new Error('bad subscription keys')
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys()
  const asPublic = ecdh.getPublicKey()
  const shared = ecdh.computeSecret(uaPublic)
  const prkKey = hmac(auth, shared)
  const ikm = hmac(prkKey, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])])).subarray(0, 32)
  const salt = crypto.randomBytes(16)
  const prk = hmac(salt, ikm)
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16)
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12)
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce)
  const enc = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload, 'utf8'), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()])
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096)
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, enc])
}

// keep the text short (phones cut long notifications) and the link inside the app
export function pushBody(m: PushMsg) {
  const cut = (s: string, n: number) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s }
  const url = typeof m.url === 'string' && (m.url.startsWith('/') && !m.url.startsWith('//') || /^https:\/\//.test(m.url)) ? m.url : '/dashboard'
  return JSON.stringify({ title: cut(m.title, 80), body: cut(m.body, 220), url, tag: m.tag ? cut(m.tag, 60) : undefined })
}

// Send one message to many phones. Phones that were switched off / uninstalled answer 404 or 410:
// their endpoints come back in `gone` so the caller can delete them.
export async function sendPush(subs: PushSub[], msg: PushMsg, site = '') {
  const out = { sent: 0, failed: 0, gone: [] as string[], error: '' }
  if (!pushReady() || !subs.length) return out
  const body = pushBody(msg)
  let i = 0
  const worker = async () => {
    while (i < subs.length) {
      const s = subs[i++]
      try {
        if (!/^https:\/\//.test(s.endpoint)) { out.gone.push(s.endpoint); continue }
        const r = await fetch(s.endpoint, {
          method: 'POST',
          headers: { Authorization: vapidHeader(s.endpoint, site), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal' },
          body: new Uint8Array(encrypt(body, s.p256dh, s.auth)),
        })
        if (r.status === 404 || r.status === 410) { out.gone.push(s.endpoint); continue }
        if (r.ok) out.sent++
        else { out.failed++; out.error = `push service answered ${r.status}` }
      } catch (e: any) {
        if (/bad subscription keys/.test(e?.message || '')) out.gone.push(s.endpoint)
        else { out.failed++; out.error = e?.message || 'push failed' }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(20, subs.length) }, worker))
  return out
}

// delete phones that no longer accept notifications (db = a Supabase client with the service_role key)
export async function dropGone(db: any, gone: string[]) {
  for (let k = 0; k < gone.length; k += 200) {
    try { await db.from('push_subscriptions').delete().in('endpoint', gone.slice(k, k + 200)) } catch {}
  }
}

// every phone of these users (service_role key)
export async function subsOfUsers(db: any, ids: string[]): Promise<PushSub[]> {
  const out: PushSub[] = []
  for (let k = 0; k < ids.length; k += 300) {
    const { data } = await db.from('push_subscriptions').select('endpoint, p256dh, auth, user_id').in('user_id', ids.slice(k, k + 300))
    out.push(...(data || []))
  }
  return out
}
