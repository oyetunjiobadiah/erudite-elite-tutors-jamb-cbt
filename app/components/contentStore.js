// Phase G: content added or changed by staff inside the app (supabase-setup.sql section 13).
// The built-in question files in /public/questions stay as they are; at load time we:
//   - drop built-in questions that staff HID, and swap in staff REPLACEMENTS,
//   - add the extra questions staff created (table question_bank_extra).
// If the internet / Supabase is slow or down, nothing changes: the built-in questions are used as before.
import { supabase } from '../../lib/supabase'

// How a built-in question is recognised (its first 160 characters, lower case, single spaces)
export const qKey = (q) => String(q?.question || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 160)

const cache = {}
const TIMEOUT = 3500
const withTimeout = (p) => Promise.race([p, new Promise(res => setTimeout(() => res(null), TIMEOUT))])

// Extra questions + edits for one subject (display name, e.g. "Mathematics"). Never throws.
export async function loadContent(subject, { fresh = false } = {}) {
  if (!fresh && cache[subject]) return cache[subject]
  const empty = { extras: [], edits: {} }
  try {
    const r = await withTimeout(Promise.all([
      supabase.from('question_bank_extra').select('id, subject, topic, question, options, correct, explanation, diagram, image_url, active').eq('subject', subject).eq('active', true).limit(5000),
      supabase.from('question_edits').select('qkey, action, data').eq('subject', subject).limit(5000),
    ]))
    if (!r) return empty
    const [a, b] = r
    const edits = {}
    ;(b?.data || []).forEach(e => { edits[e.qkey] = e })
    const out = { extras: a?.error ? [] : (a?.data || []), edits: b?.error ? {} : edits }
    cache[subject] = out
    return out
  } catch { return empty }
}

// A database row -> the question format used everywhere ({topic, question, options, correct, explanation, diagram})
export const rowToQuestion = (r) => ({
  topic: r.topic, question: r.question, options: r.options, correct: r.correct, explanation: r.explanation || '',
  ...(r.diagram ? { diagram: r.diagram } : r.image_url ? { diagram: { type: 'image', src: r.image_url, alt: 'Question figure' } } : {}),
  extraId: r.id,
})

// Apply hides / replacements to a built-in list and add the extra questions
export function applyContent(pool, content) {
  const { extras = [], edits = {} } = content || {}
  const out = []
  for (const q of pool || []) {
    const e = edits[qKey(q)]
    if (e?.action === 'hide') continue
    if (e?.action === 'replace' && e.data) out.push({ ...q, ...e.data, edited: true })
    else out.push(q)
  }
  return out.concat(extras.map(rowToQuestion))
}

export async function withContent(pool, subject) {
  return applyContent(pool, await loadContent(subject))
}

// Learning Portal: tutor notes, PDF / image handouts and links for one topic. Never throws.
export async function loadResources(subject, topic) {
  try {
    const r = await withTimeout(supabase.from('topic_resources').select('*').eq('subject', subject).eq('topic', topic).order('sort').order('created_at'))
    return r && !r.error ? (r.data || []) : []
  } catch { return [] }
}
