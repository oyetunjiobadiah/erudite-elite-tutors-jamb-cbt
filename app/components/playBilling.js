'use client'
// GOOGLE PLAY BILLING (Dec 23): Premium bought inside the Play Store app (TWA) with Google Play.
// Uses Chrome's Digital Goods API + Payment Request API, which the Play app gets when PWABuilder's
// "Enable Play Billing" option is on. Product: a ONE-TIME (in-app) product in Play Console with the id
// NEXT_PUBLIC_PLAY_PREMIUM_SKU (default "premium_1year"); the server consumes it after use, so it can be bought again next year.
// The server (/api/play/verify) checks every purchase with Google before switching Premium on.
import { supabase } from '../../lib/supabase'
import './offlineAuth'

export const PLAY_SKU = process.env.NEXT_PUBLIC_PLAY_PREMIUM_SKU || 'premium_1year'
const BILLING = 'https://play.google.com/billing'

async function service() {
  if (typeof window === 'undefined' || typeof window.getDigitalGoodsService !== 'function') return null
  try { return await window.getDigitalGoodsService(BILLING) } catch { return null }
}

// Price as Google shows it to this student, e.g. "₦5,000.00" (null if not available)
export async function playPrice() {
  const s = await service(); if (!s) return null
  try {
    const [d] = await s.getDetails([PLAY_SKU])
    if (!d?.price) return null
    return new Intl.NumberFormat('en-NG', { style: 'currency', currency: d.price.currency }).format(Number(d.price.value))
  } catch { return null }
}

async function verify(purchaseToken) {
  const { data } = await supabase.auth.getSession()
  const t = data.session?.access_token
  if (!t) return { ok: false, message: 'Please log in again.' }
  try {
    const r = await fetch('/api/play/verify', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` },
      body: JSON.stringify({ purchaseToken, sku: PLAY_SKU }),
    })
    return await r.json()
  } catch { return { ok: false, message: 'No internet connection. Your payment is safe: open this page again when you are online.' } }
}

// Opens Google Play's payment sheet. Returns { ok, message, pending }.
export async function buyWithPlay() {
  if (!(await service())) return { ok: false, message: 'Google Play payments are not available on this device.' }
  let resp
  try {
    const req = new PaymentRequest([{ supportedMethods: BILLING, data: { sku: PLAY_SKU } }],
      { total: { label: 'Total', amount: { currency: 'NGN', value: '0' } } })
    resp = await req.show()
  } catch (e) {
    const m = String(e?.name || e?.message || '')
    if (/Abort/i.test(m)) return { ok: false, message: '' }   // student closed the sheet
    return { ok: false, message: 'Google Play could not open the payment. Please try again.' }
  }
  const token = resp?.details?.purchaseToken || resp?.details?.token
  if (!token) { try { await resp.complete('fail') } catch {}; return { ok: false, message: 'Google Play did not return a purchase. If you were charged, open this page again.' } }
  const v = await verify(token)
  try { await resp.complete(v.ok ? 'success' : 'fail') } catch {}
  return v
}

// Finishes purchases that were paid but not confirmed (app closed, no network). Call when the payment page opens.
export async function restorePlayPurchases() {
  const s = await service(); if (!s) return 0
  let done = 0
  try {
    const list = await s.listPurchases()
    for (const p of list || []) {
      if (p.itemId !== PLAY_SKU || !p.purchaseToken) continue
      const v = await verify(p.purchaseToken)
      if (v.ok) done++
    }
  } catch {}
  return done
}
