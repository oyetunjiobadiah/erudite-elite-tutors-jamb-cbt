// Phase H: Paystack webhook (Paystack Dashboard -> Settings -> API Keys & Webhooks -> Webhook URL:
//   https://<your-site>/api/paystack/webhook ).
// Activates Premium even if the student closes the page before returning to the app.
// Every call is checked with the x-paystack-signature header (HMAC SHA-512 of the body with your secret key).
import { NextResponse } from 'next/server'
import crypto from 'crypto'
import { verifyAndApply, paystackSecret } from '../_lib'


export async function POST(req: Request) {
  const raw = await req.text()
  let ok = false
  try {
    const sig = req.headers.get('x-paystack-signature') || ''
    const mine = crypto.createHmac('sha512', paystackSecret()).update(raw).digest('hex')
    ok = sig.length === mine.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(mine))
  } catch { ok = false }
  if (!ok) return NextResponse.json({ error: 'bad signature' }, { status: 401 })
  try {
    const event = JSON.parse(raw)
    if (event?.event === 'charge.success' && event?.data?.reference) await verifyAndApply(String(event.data.reference))
  } catch { /* answer 200 anyway so Paystack does not retry forever; the student's return page also verifies */ }
  return NextResponse.json({ received: true })
}
