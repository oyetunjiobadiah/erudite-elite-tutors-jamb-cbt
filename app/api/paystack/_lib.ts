// Phase H: shared server-only helpers for the Paystack routes (never imported by browser code).
// Needs these environment variables on the server (Netlify -> Site configuration -> Environment variables, and .env.local):
//   PAYSTACK_SECRET_KEY        sk_live_... (or sk_test_... while testing)
//   SUPABASE_SERVICE_ROLE_KEY  Supabase -> Project Settings -> API -> service_role (SECRET: never NEXT_PUBLIC_)
//   NEXT_PUBLIC_SUPABASE_URL   (already used by lib/supabase) or SUPABASE_URL
//   PREMIUM_PRICE_NAIRA        optional, default 5000 (yearly student Premium)
import { createClient } from '@supabase/supabase-js'
import { sendOne, receiptMail, siteUrl } from '../notify/_email'

export const PREMIUM_PRICE_NAIRA = Math.round(Number(process.env.PREMIUM_PRICE_NAIRA)) || 5000

export function serverDb() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('Payments are not set up yet (SUPABASE_SERVICE_ROLE_KEY missing on the server).')
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

export function paystackSecret() {
  const k = process.env.PAYSTACK_SECRET_KEY
  if (!k) throw new Error('Payments are not set up yet (PAYSTACK_SECRET_KEY missing on the server).')
  return k
}

export async function paystack(path: string, init?: { method?: string; body?: any }) {
  const r = await fetch('https://api.paystack.co' + path, {
    method: init?.method || 'GET',
    headers: { Authorization: `Bearer ${paystackSecret()}`, 'Content-Type': 'application/json' },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  })
  const j: any = await r.json().catch(() => ({}))
  return { ok: r.ok && j?.status === true, data: j?.data, message: j?.message as string | undefined }
}

// the signed-in user, from the Supabase access token the browser sends as "Authorization: Bearer <token>"
export async function userFromRequest(req: Request) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return null
  const { data, error } = await serverDb().auth.getUser(token)
  if (error) return null
  return data?.user || null
}

// What the browser may see about a payment (no ids of other people).
export const publicPayment = (p: any) => p && ({
  reference: p.reference, purpose: p.purpose, plan: p.plan, amount_naira: Math.round(Number(p.amount_kobo || 0) / 100),
  status: p.status, channel: p.channel, paid_at: p.paid_at, valid_until: p.valid_until, email: p.email, provider: p.provider,
})

// Ask Paystack whether the payment really succeeded, check the amount, then apply it once (apply_payment is idempotent).
export async function verifyAndApply(reference: string) {
  const db = serverDb()
  const { data: pay } = await db.from('payments').select('*').eq('reference', reference).maybeSingle()
  if (!pay) return { ok: false, message: 'Payment not found.' }
  if (pay.status === 'success') return { ok: true, payment: pay }
  const v = await paystack('/transaction/verify/' + encodeURIComponent(reference))
  if (!v.ok || !v.data) return { ok: false, message: v.message || 'Could not confirm the payment with Paystack. Try again in a minute.' }
  const d = v.data
  if (d.status !== 'success') {
    if (d.status === 'failed' || d.status === 'abandoned' || d.status === 'reversed')
      await db.from('payments').update({ status: 'failed' }).eq('id', pay.id).eq('status', 'pending')
    return { ok: false, message: d.status === 'abandoned' ? 'The payment was not completed.' : `Payment status: ${d.status}.` }
  }
  if (String(d.currency || 'NGN') !== pay.currency || Number(d.amount) < Number(pay.amount_kobo))
    return { ok: false, message: 'The amount paid does not match. Please contact the admin with your reference.' }
  await db.from('payments').update({ channel: d.channel || null, paid_at: d.paid_at || new Date().toISOString() }).eq('id', pay.id)
  const { data: applied, error } = await db.rpc('apply_payment', { p_reference: reference })
  if (error) return { ok: false, message: 'Paid, but activation failed: ' + error.message + ' (contact the admin with your reference).' }
  const { data: done } = await db.from('payments').select('*').eq('id', pay.id).single()
  // emailed receipt: only by the call that really applied it (verify page and webhook can both arrive), never blocks the payment
  if (applied !== 'already applied' && done?.email) {
    try {
      const { data: prof } = await db.from('profiles').select('full_name').eq('id', done.user_id).maybeSingle()
      await sendOne(receiptMail(done, prof?.full_name, siteUrl()))
    } catch { /* the receipt is also on the Premium page */ }
  }
  return { ok: true, payment: done }
}
