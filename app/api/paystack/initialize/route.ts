// Phase H: start a Paystack payment. The PRICE IS DECIDED HERE ON THE SERVER, never by the browser.
// POST { purpose: 'premium' }  or  { purpose: 'centre', centre_id, plan? }  or  { purpose: 'upgrade', centre_id, plan }  or  { purpose: 'enrol', centre_id }   (header Authorization: Bearer <supabase access token>)
// -> { authorization_url, reference }   (the browser then goes to Paystack's payment page)
import { NextResponse } from 'next/server'
import { serverDb, paystack, userFromRequest, PREMIUM_PRICE_NAIRA } from '../_lib'
import { tooMany, SLOW_DOWN } from '../../_rate'


const fail = (message: string, status = 400) => NextResponse.json({ error: message }, { status })

export async function POST(req: Request) {
  try {
    const user = await userFromRequest(req)
    if (!user?.email) return fail('Please log in again.', 401)
    const body: any = await req.json().catch(() => ({}))
    const db = serverDb()
    if (await tooMany(db, 'pay-init:' + user.id, 10, 600)) return fail(SLOW_DOWN, 429)
    let amountNaira = 0, centreId: string | null = null, plan: string | null = null
    if (body.purpose === 'premium') {
      amountNaira = PREMIUM_PRICE_NAIRA
    } else if (body.purpose === 'centre') {
      const { data: c } = await db.from('centres').select('id, name, director_id, plan, status').eq('id', String(body.centre_id || '')).maybeSingle()
      if (!c) return fail('Tutorial not found.')
      const { data: m } = await db.from('centre_members').select('role').eq('centre_id', c.id).eq('user_id', user.id).maybeSingle()
      if (c.director_id !== user.id && m?.role !== 'director') return fail('Only the director of this tutorial can pay its fee.', 403)
      if (c.status === 'suspended') return fail('This tutorial is suspended. Please contact the admin.')
      plan = String(body.plan || c.plan || '')
      const { data: p } = await db.from('centre_plans').select('code, name, price_naira, active').eq('code', plan).maybeSingle()
      if (!p || !p.active) return fail('That plan is not available.')
      if (!p.price_naira || p.price_naira <= 0) return fail('The free plan is not paid for online; the admin approves it.')
      amountNaira = p.price_naira; centreId = c.id
    } else if (body.purpose === 'upgrade') {
      // Dec 24: move a running tutorial to a bigger plan, paying only the difference for the time left (SQL section 37)
      const { data: c } = await db.from('centres').select('id, director_id, status').eq('id', String(body.centre_id || '')).maybeSingle()
      if (!c) return fail('Tutorial not found.')
      const { data: m } = await db.from('centre_members').select('role').eq('centre_id', c.id).eq('user_id', user.id).maybeSingle()
      if (c.director_id !== user.id && m?.role !== 'director') return fail('Only the director of this tutorial can upgrade its plan.', 403)
      if (c.status === 'suspended') return fail('This tutorial is suspended. Please contact the admin.')
      const { data: q, error: qe } = await db.rpc('centre_upgrade_quote', { p_centre: c.id, p_plan: String(body.plan || '') })
      if (qe || !q) return fail(String(qe?.message || 'Could not work out the upgrade price.').replace(/^.*?ERROR:\s*/, ''))
      amountNaira = Math.round(Number(q.amount_naira) || 0); plan = String(q.to); centreId = c.id
      if (q.mode === 'renew') body.purpose = 'centre'   // plan not running: a full year of the new plan
      if (amountNaira <= 0) return fail('Nothing to pay for this change.')
    } else if (body.purpose === 'enrol') {
      // Dec 29: a student enrols themselves in a tutorial and pays the fee its director set (SQL section 42)
      const { data: c } = await db.from('centres').select('id, name, status, plan, enrol_open, enrol_fee_naira').eq('id', String(body.centre_id || '')).maybeSingle()
      if (!c) return fail('Tutorial not found.')
      if (!c.enrol_open || !(Number(c.enrol_fee_naira) > 0)) return fail(`${c.name} is not taking self-enrolments at the moment. Ask the tutorial for its access key instead.`)
      const { data: act } = await db.rpc('centre_active', { c: c.id })
      if (act === false || c.status !== 'active') return fail(`${c.name} is not active on the app at the moment.`)
      const { data: m } = await db.from('centre_members').select('role').eq('centre_id', c.id).eq('user_id', user.id).maybeSingle()
      if (m) return fail(`You are already in ${c.name}.`)
      const { data: ban } = await db.from('centre_bans').select('user_id').eq('centre_id', c.id).eq('user_id', user.id).maybeSingle()
      if (ban) return fail(`You were removed from ${c.name}. Please speak to the tutorial.`)
      const { data: pl } = await db.from('centre_plans').select('max_students').eq('code', c.plan).maybeSingle()
      if (pl?.max_students != null) {
        const { count } = await db.from('centre_members').select('user_id', { count: 'exact', head: true }).eq('centre_id', c.id).eq('role', 'student')
        if ((count || 0) >= pl.max_students) return fail(`${c.name} is full at the moment. Please contact the tutorial.`)
      }
      amountNaira = Math.round(Number(c.enrol_fee_naira)); centreId = c.id
    } else return fail('Unknown payment type.')

    const reference = 'EE-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 8).toUpperCase()
    const { error: insErr } = await db.from('payments').insert({
      reference, user_id: user.id, email: user.email, purpose: body.purpose, centre_id: centreId, plan,
      amount_kobo: amountNaira * 100, currency: 'NGN', status: 'pending', provider: 'paystack',
    })
    if (insErr) return fail('Could not start the payment: ' + insErr.message + ' (has supabase-setup.sql section 14 been run?)', 500)

    const origin = process.env.NEXT_PUBLIC_SITE_URL || req.headers.get('origin') || new URL(req.url).origin
    const init = await paystack('/transaction/initialize', {
      method: 'POST',
      body: {
        email: user.email, amount: amountNaira * 100, currency: 'NGN', reference,
        callback_url: `${origin.replace(/\/$/, '')}/payment/verify`,
        metadata: { purpose: body.purpose, user_id: user.id, centre_id: centreId, plan },
      },
    })
    if (!init.ok || !init.data?.authorization_url) {
      await db.from('payments').update({ status: 'failed' }).eq('reference', reference)
      return fail('Paystack could not start the payment: ' + (init.message || 'unknown error'), 502)
    }
    return NextResponse.json({ authorization_url: init.data.authorization_url, reference })
  } catch (e: any) {
    return fail(e?.message || 'Something went wrong.', 500)
  }
}
