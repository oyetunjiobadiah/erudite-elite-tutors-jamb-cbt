// GOOGLE PLAY BILLING: the Play Store app sends { purchaseToken, sku } after a purchase (and again for any purchase
// that was paid but not finished, e.g. the app was closed). We ask Google if it is really paid, record it in payments
// (provider 'play'), add 1 year of Premium once (apply_payment is idempotent), then consume it so it can be bought next year.
import { NextResponse } from 'next/server'
import { serverDb, userFromRequest, publicPayment } from '../../paystack/_lib'
import { tooMany, SLOW_DOWN } from '../../_rate'
import { getProductPurchase, consumePurchase, PLAY_SKU, PLAY_PRICE_NAIRA } from '../_google'
import crypto from 'crypto'

const fail = (message: string, status = 400) => NextResponse.json({ ok: false, message }, { status })

export async function POST(req: Request) {
  try {
    const user = await userFromRequest(req)
    if (!user) return fail('Please log in again.', 401)
    const db = serverDb()
    if (await tooMany(db, 'play-verify:' + user.id, 30, 600)) return fail(SLOW_DOWN, 429)
    const b: any = await req.json().catch(() => ({}))
    const token = String(b.purchaseToken || '')
    const sku = String(b.sku || PLAY_SKU)
    if (token.length < 20 || token.length > 4000) return fail('Missing purchase token.')
    if (sku !== PLAY_SKU) return fail('Unknown product.')

    const g = await getProductPurchase(db, sku, token)
    if (!g.ok) return fail(g.message, g.status === 404 || g.status === 410 ? 400 : 502)
    const p = g.purchase
    if (p.purchaseState === 2) return NextResponse.json({ ok: false, pending: true, message: 'Google Play says this payment is still pending. Premium starts as soon as it is completed.' })
    if (p.purchaseState !== 0) return fail('This Google Play purchase was cancelled or refunded.')

    // one payment row per Google order (the same token can never give Premium twice, or to two accounts)
    const reference = 'PLAY-' + (p.orderId || crypto.createHash('sha256').update(token).digest('hex').slice(0, 32))
    const { data: existing } = await db.from('payments').select('*').eq('reference', reference).maybeSingle()
    if (existing && existing.user_id && existing.user_id !== user.id) return fail('This purchase belongs to another account.', 403)
    if (!existing) {
      if (p.consumptionState === 1) return fail('This purchase has already been used.')
      const { error } = await db.from('payments').insert({
        reference, user_id: user.id, email: user.email || null, purpose: 'premium',
        amount_kobo: PLAY_PRICE_NAIRA * 100, currency: 'NGN', status: 'pending', provider: 'play', channel: 'google_play',
        note: 'Google Play order ' + (p.orderId || '') + (p.regionCode ? ' (' + p.regionCode + ')' : ''),
      })
      if (error && !/duplicate|unique/i.test(error.message)) return fail('Could not record the payment. Please try again.', 500)
    }
    const { error: aerr } = await db.rpc('apply_payment', { p_reference: reference })
    if (aerr) return fail('Payment confirmed, but Premium could not be switched on yet. Please try again in a minute.', 500)
    // consume = acknowledge + allow buying again next year; if it fails now, the app retries on its next visit
    const consumed = p.consumptionState === 1 ? true : await consumePurchase(db, sku, token)
    const { data: pay } = await db.from('payments').select('*').eq('reference', reference).maybeSingle()
    return NextResponse.json({ ok: true, consumed, payment: publicPayment(pay) })
  } catch (e: any) {
    return fail(e?.message || 'Something went wrong.', 500)
  }
}
