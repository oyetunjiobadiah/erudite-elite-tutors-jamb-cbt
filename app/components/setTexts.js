// Literature SET-TEXT topics ("Drama Texts - African", "Prose Texts - Non-African", ...) draw their questions from the
// question banks of the books in that group (Literature Library list LIT_TEXTS, files /questions/<book>.json).
// Used by Study Mode / Practice by Topic (app/exam/page.tsx) and the question count on app/practice/page.tsx.
// Books whose bank is not there yet are simply skipped.
import { LIT_TEXTS } from './LiteratureLibrary'

const RE = /^(Drama|Prose|Poetry) Texts - (African|Non-African)$/i

export function setTextGroup(subject, topic) {
  if (subject !== 'Literature') return ''
  const m = RE.exec(String(topic || '').trim())
  if (!m) return ''
  return m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() + ' - ' + (m[2].toLowerCase() === 'african' ? 'African' : 'Non-African')
}

// same file names as the novel banks: title without a leading "The", non-letters -> hyphens
export const bookFiles = (title) => {
  const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return Array.from(new Set([slug(title.replace(/^\s*the\s+/i, '')), slug(title)]))
}

const cache = {}
async function bank(file) {
  if (cache[file]) return cache[file]
  try {
    const r = await fetch(`/questions/${file}.json`)
    if (r.ok) { const j = await r.json(); if (Array.isArray(j)) return (cache[file] = j) }
  } catch {}
  return []
}

// every question of every book in the group, tagged with the book's title (shown on the exam screen and in history)
export async function setTextQuestions(group) {
  const out = []
  for (const t of LIT_TEXTS.filter((x) => x.group === group)) {
    for (const f of bookFiles(t.title)) {
      const qs = await bank(f)
      if (qs.length) { out.push(...qs.map((q) => ({ ...q, topic: `${t.title} - ${q.topic || 'General'}`, novel: t.title }))); break }
    }
  }
  return out
}
