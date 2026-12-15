// Phase J: SECURE MONTHLY ASSESSMENT. POST /api/monthly  (Authorization: Bearer <Supabase access token>)
//   { action: 'start', subjects: [4 subjects incl. English] } -> the student's paper WITHOUT answers + seconds left
//          (calling start again returns the SAME paper with the time left on the server clock: resume after refresh)
//   { action: 'save', answers: {index: option} }               -> keeps the answers on the server while writing
//   { action: 'submit', answers }                              -> marks the paper ONCE and returns the result + answers
// Answers arriving after the time (+2 minutes grace) are ignored: the last saved answers are marked instead.
import { NextResponse } from 'next/server'
import { adminDb, userFrom, lagosMonth, monthOpen, buildPaper, publicItems, cleanAnswers, finalize,
  DURATION_S, GRACE_S, SUBJECT_NAMES } from './_paper'
import { tooMany, SLOW_DOWN } from '../_rate'

const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status })

// what the student gets back after marking: the result + the answers and explanations for corrections
const resultBody = (paper: any, r: any) => ({
  ok: true, done: true, month: paper.month, result: { score: r.score, total: r.total, jamb_score: r.jamb_score, per: r.per },
  answers: r.answers, key: paper.items.map((q: any) => ({ correct: q.correct, explanation: q.explanation || '' })),
  questions: publicItems(paper.items),
})

export async function POST(req: Request) {
  let db: any
  try { db = adminDb() } catch (e: any) { return fail(e.message, 503) }
  const user = await userFrom(req, db)
  if (!user) return fail('Please log in again to take the Monthly Assessment.', 401)
  const body: any = await req.json().catch(() => ({}))
  const action = String(body?.action || '')
  // saves come every few seconds while writing; start/submit are rare
  if (action === 'save' ? await tooMany(db, 'mm-save:' + user.id, 1500, 3600) : await tooMany(db, 'mm:' + user.id, 30, 600)) return fail(SLOW_DOWN, 429)
  const now = Date.now()
  const { key: month } = lagosMonth(now)

  const late = (p: any) => now > Date.parse(p.deadline) + GRACE_S * 1000
  // The paper being written (it may have started at 11:30 pm on the last day, i.e. "last month"), else this month's paper
  const { data: openRows } = await db.from('monthly_papers').select('*').eq('user_id', user.id).is('submitted_at', null).order('started_at', { ascending: false }).limit(1)
  let paper: any = openRows?.[0] || null
  if (paper && paper.month !== month && late(paper)) { await finalize(db, paper); paper = null }   // last month's, time over: mark it
  if (!paper) { const { data } = await db.from('monthly_papers').select('*').eq('user_id', user.id).eq('month', month).maybeSingle(); paper = data || null }

  if (action === 'start') {
    if (paper) {
      if (paper.submitted_at || late(paper)) return NextResponse.json(resultBody(paper, await finalize(db, paper)))
      return NextResponse.json({ ok: true, month: paper.month, questions: publicItems(paper.items), answers: cleanAnswers(paper.items, paper.answers),
        remaining: Math.max(1, Math.floor((Date.parse(paper.deadline) - now) / 1000)), deadline: paper.deadline })
    }
    if (!monthOpen(now)) return fail('The Monthly Assessment opens only on the last day of the month (Lagos time).', 403)
    const subs = Array.isArray(body?.subjects) ? [...new Set(body.subjects.map(String))] as string[] : []
    if (subs.length !== 4 || !subs.includes('English') || subs.some(s => !SUBJECT_NAMES.includes(s)))
      return fail('Choose your 4 JAMB subjects (English + 3 others) first.')
    // an attempt from before this update (row without a paper) still counts as this month's attempt
    const { data: old } = await db.from('monthly_mock_results').select('id').eq('user_id', user.id).eq('month', month).limit(1)
    if (old?.length) return fail("You have already taken this month's Monthly Assessment.", 409)

    let items: any[]
    try { items = await buildPaper(db, new URL(req.url).origin, subs.sort((a, b) => (a === 'English' ? -1 : b === 'English' ? 1 : 0))) }
    catch (e: any) { return fail(e.message || 'Could not set the paper. Try again.', 502) }
    const deadline = new Date(now + DURATION_S * 1000).toISOString()
    const ins = await db.from('monthly_papers').insert({ user_id: user.id, month, subjects: subs, items, deadline })
    if (ins.error) {
      // two taps at once: the other request made the paper; give the student that one
      const { data: p2 } = await db.from('monthly_papers').select('*').eq('user_id', user.id).eq('month', month).maybeSingle()
      if (!p2) return fail('Could not start the paper. Try again.', 500)
      return NextResponse.json({ ok: true, month, questions: publicItems(p2.items), answers: cleanAnswers(p2.items, p2.answers),
        remaining: Math.max(1, Math.floor((Date.parse(p2.deadline) - now) / 1000)), deadline: p2.deadline })
    }
    const { data: prof } = await db.from('profiles').select('full_name, nickname').eq('id', user.id).maybeSingle()
    const username = String(prof?.nickname || prof?.full_name || user.user_metadata?.full_name || (user.email || 'Student').split('@')[0]).slice(0, 60)
    await db.from('monthly_mock_results').insert({ user_id: user.id, username, month, subjects: subs, started_at: new Date(now).toISOString() })
    return NextResponse.json({ ok: true, month, questions: publicItems(items), answers: {}, remaining: DURATION_S, deadline })
  }

  if (!paper) return fail('No Monthly Assessment paper was started this month.', 404)

  if (action === 'save') {
    if (paper.submitted_at) return NextResponse.json({ ok: true, done: true })
    if (late(paper)) return fail('Time is up.', 409)
    await db.from('monthly_papers').update({ answers: cleanAnswers(paper.items, body?.answers), saved_at: new Date(now).toISOString() })
      .eq('user_id', user.id).eq('month', month).is('submitted_at', null)
    return NextResponse.json({ ok: true })
  }

  if (action === 'submit') {
    if (paper.submitted_at) return NextResponse.json(resultBody(paper, await finalize(db, paper)))
    const answers = late(paper) ? undefined : cleanAnswers(paper.items, body?.answers)   // too late: last saved answers count
    return NextResponse.json(resultBody(paper, await finalize(db, paper, answers)))
  }

  return fail('Unknown action.')
}
