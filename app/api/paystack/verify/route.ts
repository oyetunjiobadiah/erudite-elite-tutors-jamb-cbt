// Phase H: confirm a payment after Paystack sends the student back (GET ?reference=...).
// Safe to call many times: a payment is applied only once.
import { NextResponse } from 'next/server'
import { verifyAndApply, publicPayment, serverDb } from '../_lib'
import { tooMany, clientIp, SLOW_DOWN } from '../../_rate'


export async function GET(req: Request) {
  try {
    const reference = new URL(req.url).searchParams.get('reference') || ''
    if (!/^[A-Za-z0-9._-]{6,80}$/.test(reference)) return NextResponse.json({ ok: false, message: 'Missing payment reference.' }, { status: 400 })
    if (await tooMany(serverDb(), 'pay-verify:' + clientIp(req), 40, 600)) return NextResponse.json({ ok: false, message: SLOW_DOWN }, { status: 429 })
    const r: any = await verifyAndApply(reference)
    return NextResponse.json({ ok: r.ok, message: r.message, payment: publicPayment(r.payment) })
  } catch (e: any) {
    return NextResponse.json({ ok: false, message: e?.message || 'Something went wrong.' }, { status: 500 })
  }
}
