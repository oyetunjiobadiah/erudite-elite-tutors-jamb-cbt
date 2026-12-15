// Phase J: SECURE MONTHLY ASSESSMENT (server only; never imported by browser code).
// The server sets each student's paper, keeps the answers in public.monthly_papers (students cannot read it),
// runs the clock (2 hours from the server's own start time) and marks the script. The browser only ever gets
// the questions WITHOUT answers, until the paper is submitted.
// Needs on the server: SUPABASE_SERVICE_ROLE_KEY + NEXT_PUBLIC_SUPABASE_URL (the same keys as payments).
// Optional: MONTHLY_ALWAYS_OPEN=on opens the paper on any day (ONLY for testing; remove it afterwards).
import { createClient } from '@supabase/supabase-js'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

export const DURATION_S = 7200          // 2 hours, like the real UTME
export const GRACE_S = 120              // slow networks: answers sent up to 2 minutes after time still count
export const USE_OF_ENGLISH_FILE = 'wounds-to-wings'
export const SUBJECT_NAMES = ['English', 'Mathematics', 'Physics', 'Chemistry', 'Biology', 'Economics', 'Government',
  'Literature', 'CRS', 'IRS', 'Accounting', 'Commerce', 'Geography']

export function adminDb() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('The Monthly Assessment is not set up on the server yet (SUPABASE_SERVICE_ROLE_KEY is missing on Netlify).')
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

export async function userFrom(req: Request, db = adminDb()) {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return null
  const { data, error } = await db.auth.getUser(token)
  return error ? null : data?.user || null
}

// Today in Lagos: month key, and whether today is the last day of the month (the only day the paper opens)
export function lagosMonth(now = Date.now()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now)).split('-').map(Number)
  const last = new Date(Date.UTC(p[0], p[1], 0)).getUTCDate()
  return { key: `${p[0]}-${String(p[1]).padStart(2, '0')}`, isLastDay: p[2] === last }
}
export const monthOpen = (now = Date.now()) => lagosMonth(now).isLastDay || process.env.MONTHLY_ALWAYS_OPEN === 'on'

// Fair, unpredictable shuffle (crypto random, Fisher-Yates)
function shuffle<T>(a: T[]): T[] {
  const out = [...a]
  const r = new Uint32Array(out.length)
  crypto.getRandomValues(r)
  for (let i = out.length - 1; i > 0; i--) { const j = r[i] % (i + 1); [out[i], out[j]] = [out[j], out[i]] }
  return out
}

// A question file: from the live site (Netlify serves /public from its CDN), or from the disk in local development
async function loadFile(origin: string, file: string): Promise<any[]> {
  try {
    const r = await fetch(`${origin}/questions/${file}.json`, { cache: 'no-store' })
    if (r.ok) { const j = await r.json(); if (Array.isArray(j)) return j }
  } catch {}
  try { const j = JSON.parse(await readFile(path.join(process.cwd(), 'public', 'questions', `${file}.json`), 'utf8')); if (Array.isArray(j)) return j } catch {}
  return []
}

// Staff changes made in the app (same rules as app/components/contentStore.js)
const qKey = (q: any) => String(q?.question || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 160)
async function withStaffContent(db: any, pool: any[], subject: string) {
  try {
    const [a, b] = await Promise.all([
      db.from('question_bank_extra').select('topic, question, options, correct, explanation, diagram, image_url').eq('subject', subject).eq('active', true).limit(5000),
      db.from('question_edits').select('qkey, action, data').eq('subject', subject).limit(5000),
    ])
    const edits: Record<string, any> = {}
    for (const e of b?.data || []) edits[e.qkey] = e
    const out: any[] = []
    for (const q of pool) {
      const e = edits[qKey(q)]
      if (e?.action === 'hide') continue
      out.push(e?.action === 'replace' && e.data ? { ...q, ...e.data } : q)
    }
    for (const r of a?.data || []) out.push({ topic: r.topic, question: r.question, options: r.options, correct: r.correct, explanation: r.explanation || '',
      ...(r.diagram ? { diagram: r.diagram } : r.image_url ? { diagram: { type: 'image', src: r.image_url, alt: 'Question figure' } } : {}) })
    return out
  } catch { return pool }
}

const valid = (q: any) => q && typeof q.question === 'string' && Array.isArray(q.options) && q.options.length >= 2
  && Number.isInteger(q.correct) && q.correct >= 0 && q.correct < q.options.length

// The paper: English 60 (10 of them from the Use of English text when its bank exists), every other subject 40
export async function buildPaper(db: any, origin: string, subjects: string[]) {
  const items: any[] = []
  for (const sub of subjects) {
    let pool = (await withStaffContent(db, await loadFile(origin, sub.toLowerCase()), sub)).filter(valid)
    let need = sub === 'English' ? 60 : 40
    let text: any[] = []
    if (sub === 'English') {
      const t = (await loadFile(origin, USE_OF_ENGLISH_FILE)).filter(valid)
      text = shuffle(t).slice(0, 10).map(q => ({ ...q, novel: 'Wounds to Wings', topic: q.topic ? `Wounds to Wings - ${q.topic}` : 'Wounds to Wings' }))
      need -= text.length
    }
    pool = shuffle(pool).slice(0, need)
    if (!pool.length) throw new Error(`Could not load the ${sub} questions. Try again in a minute.`)
    for (const q of [...pool, ...text]) items.push({
      subject: sub, topic: q.topic || '', novel: q.novel || '', question: q.question, options: q.options,
      correct: q.correct, explanation: q.explanation || '', diagram: q.diagram || null,
    })
  }
  return items
}

// What the browser may see before submitting: no answers, no explanations
export const publicItems = (items: any[]) => items.map(q => ({ subject: q.subject, topic: q.topic, novel: q.novel, question: q.question, options: q.options, diagram: q.diagram || null }))

// Keep only real answers: {index: option} with index inside the paper and option inside that question
export function cleanAnswers(items: any[], raw: any) {
  const out: Record<string, number> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [k, v] of Object.entries(raw)) {
    const i = Number(k), o = Number(v)
    if (Number.isInteger(i) && i >= 0 && i < items.length && Number.isInteger(o) && o >= 0 && o < (items[i].options?.length || 0)) out[String(i)] = o
  }
  return out
}

// Mark a script. JAMB score = each subject out of 100, added up (same as app/components/jambScore.js)
export function grade(items: any[], answers: Record<string, number>) {
  let score = 0
  const per: Record<string, { score: number; total: number }> = {}
  items.forEach((q, i) => {
    if (!per[q.subject]) per[q.subject] = { score: 0, total: 0 }
    per[q.subject].total++
    if (answers[String(i)] === q.correct) { score++; per[q.subject].score++ }
  })
  const subs = Object.values(per).filter(v => v.total > 0)
  const jamb = subs.length ? Math.round(subs.reduce((s, v) => s + v.score / v.total, 0) / subs.length * 400) : 0
  return { score, total: items.length, jamb_score: jamb, per }
}

// Mark and record a paper once. Returns the result; a paper already marked just returns its result again.
export async function finalize(db: any, paper: any, answers?: Record<string, number>) {
  const use = answers ?? cleanAnswers(paper.items, paper.answers)
  const r = grade(paper.items, use)
  const now = new Date().toISOString()
  // claim the paper first (only one request can move submitted_at from empty to a time)
  const { data: claimed } = await db.from('monthly_papers').update({ submitted_at: now, answers: use })
    .eq('user_id', paper.user_id).eq('month', paper.month).is('submitted_at', null).select('user_id')
  if (claimed?.length) {
    await db.from('monthly_mock_results').update({ score: r.score, total: r.total, jamb_score: r.jamb_score, per_subject: r.per, finished_at: now })
      .eq('user_id', paper.user_id).eq('month', paper.month)
    return { ...r, answers: use }
  }
  const { data: again } = await db.from('monthly_papers').select('*').eq('user_id', paper.user_id).eq('month', paper.month).maybeSingle()
  const a = cleanAnswers(paper.items, again?.answers)
  return { ...grade(paper.items, a), answers: a }
}

// Papers whose time (plus grace) ran out without a submit: mark them with their last saved answers
export async function finalizeExpired(db: any) {
  const cut = new Date(Date.now() - GRACE_S * 1000).toISOString()
  const { data } = await db.from('monthly_papers').select('*').is('submitted_at', null).lt('deadline', cut).limit(500)
  let n = 0
  for (const p of data || []) { await finalize(db, p); n++ }
  return n
}
