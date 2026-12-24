// GOOGLE PLAY BILLING (Dec 23): server-only helpers to check a Play purchase with Google before Premium is switched on.
// The Play Store app (TWA) buys the one-time product NEXT_PUBLIC_PLAY_PREMIUM_SKU (default "premium_1year");
// the student buys it again each year, like the Paystack yearly plan. After we apply it we CONSUME it so it can be bought again.
//
// Server settings (Netlify -> Site configuration -> Environment variables):
//   GOOGLE_PLAY_PACKAGE            the Play app's package id, e.g. com.eruditetesthub.app (from PWABuilder / Play Console)
//   GOOGLE_PLAY_SERVICE_ACCOUNT    optional: the service-account JSON key (whole file, or base64 of it).
//     Netlify functions have a small limit for ALL environment variables together, so the key can instead be saved in
//     Supabase: Table Editor -> app_secrets -> insert row  key = google_play_service_account, value = <the whole JSON>.
//   PLAY_PRICE_NAIRA               optional: price shown in our payment records (default = PREMIUM_PRICE_NAIRA or 5000)
// No npm package: the Google sign-in token is made with node crypto (RS256 JWT).
import crypto from 'crypto'

let cached: { token: string; exp: number } | null = null

async function serviceAccount(db: any) {
  let raw = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT || ''
  if (!raw) {
    const { data } = await db.from('app_secrets').select('value').eq('key', 'google_play_service_account').maybeSingle()
    raw = data?.value || ''
  }
  if (!raw) throw new Error('Google Play payments are not set up yet (service account key missing).')
  if (!raw.trim().startsWith('{')) raw = Buffer.from(raw, 'base64').toString('utf8')
  const j = JSON.parse(raw)
  if (!j.client_email || !j.private_key) throw new Error('The Google Play service account key is not valid.')
  return j as { client_email: string; private_key: string }
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')

export async function googleToken(db: any) {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token
  const sa = await serviceAccount(db)
  const now = Math.floor(Date.now() / 1000)
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const body = b64url(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }))
  const sig = b64url(crypto.createSign('RSA-SHA256').update(`${head}.${body}`).sign(sa.private_key))
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${body}.${sig}` }).toString(),
    cache: 'no-store',
  })
  const j: any = await r.json().catch(() => ({}))
  if (!r.ok || !j.access_token) throw new Error('Could not sign in to Google Play (' + (j.error_description || j.error || r.status) + ').')
  cached = { token: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 }
  return cached.token
}

export function playPackage() {
  const p = process.env.GOOGLE_PLAY_PACKAGE || ''
  if (!p) throw new Error('Google Play payments are not set up yet (GOOGLE_PLAY_PACKAGE missing).')
  return p
}

const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/'

// ProductPurchase: { purchaseState 0=purchased 1=cancelled 2=pending, consumptionState 0/1, orderId, acknowledgementState, ... }
export async function getProductPurchase(db: any, sku: string, token: string) {
  const r = await fetch(`${API}${encodeURIComponent(playPackage())}/purchases/products/${encodeURIComponent(sku)}/tokens/${encodeURIComponent(token)}`,
    { headers: { Authorization: `Bearer ${await googleToken(db)}` }, cache: 'no-store' })
  const j: any = await r.json().catch(() => ({}))
  if (!r.ok) return { ok: false as const, status: r.status, message: j?.error?.message || 'Google Play could not find this purchase.' }
  return { ok: true as const, purchase: j }
}

// Consuming also acknowledges the purchase (Google refunds purchases that are not acknowledged within 3 days).
export async function consumePurchase(db: any, sku: string, token: string) {
  const r = await fetch(`${API}${encodeURIComponent(playPackage())}/purchases/products/${encodeURIComponent(sku)}/tokens/${encodeURIComponent(token)}:consume`,
    { method: 'POST', headers: { Authorization: `Bearer ${await googleToken(db)}` }, cache: 'no-store' })
  return r.ok
}

export const PLAY_SKU = process.env.NEXT_PUBLIC_PLAY_PREMIUM_SKU || 'premium_1year'
export const PLAY_PRICE_NAIRA = Math.round(Number(process.env.PLAY_PRICE_NAIRA)) || Math.round(Number(process.env.PREMIUM_PRICE_NAIRA)) || 5000
