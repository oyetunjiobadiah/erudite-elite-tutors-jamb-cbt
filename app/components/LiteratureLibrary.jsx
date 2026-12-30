'use client'
// LITERATURE LIBRARY: the JAMB UTME recommended Literature-in-English texts for 2026-2030.
// Read Now: opens the in-app reader on its own page, /read?text=<title> (chapter list, page-by-page reading, Download PDF).
//       The PDFs live in a Supabase Storage bucket (NEXT_PUBLIC_LITERATURE_BUCKET, default "literature"); files are matched
//       to titles by keywords, so names like "to-kill-a-mockingbird.pdf" or "Antony and Cleopatra.pdf" both work.
//       A book uploaded in parts (e.g. "Wounds to Wings 1-33.pdf" + "Wounds to Wings 34-66.pdf") is read as one book.
// Practice Questions: opens /text-practice?text=<title> (choose part of the book, number of questions, time).
//       Each text has its own bank, /public/questions/<title without "The", lowercase-hyphens>.json, exam mode "novel".
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'

export const LIT_BUCKET = process.env.NEXT_PUBLIC_LITERATURE_BUCKET || 'literature'

export const LIT_TEXTS = [
  { group: 'Use of English', title: 'Wounds to Wings', author: 'Samuel Adekoya', keys: ['wounds'] },
  { group: 'Drama - African', title: 'The Marriage of Anansewa', author: 'Efua Sutherland', keys: ['anansewa'] },
  { group: 'Drama - African', title: 'Once Upon an Elephant', author: 'Bosede Ademilua-Afolayan', keys: ['elephant'] },
  { group: 'Drama - Non-African', title: 'A Man for All Seasons', author: 'Robert Bolt', keys: ['all seasons', 'all-seasons', 'man for all'] },
  { group: 'Drama - Non-African', title: 'An Inspector Calls', author: 'J.B. Priestley', keys: ['inspector'] },
  { group: 'Drama - Non-African', title: 'Antony and Cleopatra', author: 'William Shakespeare', keys: ['antony', 'cleopatra'] },
  { group: 'Prose - African', title: 'So the Path Does Not Die', author: 'Pede Hollist', keys: ['path does not die', 'path-does-not-die', 'so the path'] },
  { group: 'Prose - African', title: 'Redemption Road', author: 'Elma Shaw', keys: ['redemption'] },
  { group: 'Prose - Non-African', title: 'Path of Lucas: The Journey He Endured', author: 'Susanne Bellefeuille', keys: ['lucas'] },
  { group: 'Prose - Non-African', title: 'To Kill a Mockingbird', author: 'Harper Lee', keys: ['mockingbird'] },
  { group: 'Poetry - African', title: 'Once Upon a Time', author: 'Gabriel Okara', keys: ['once upon a time', 'once-upon-a-time', 'okara'] },
  { group: 'Poetry - African', title: 'New Tongue', author: 'Elizabeth L.A. Kamara', keys: ['new tongue', 'new-tongue'] },
  { group: 'Poetry - African', title: 'Night', author: 'Wole Soyinka', keys: ['soyinka', 'night'] },
  { group: 'Poetry - African', title: 'Not My Business', author: 'Niyi Osundare', keys: ['not my business', 'not-my-business'] },
  { group: 'Poetry - African', title: 'Hearty Garlands', author: 'S.O.H. Afriyie-Vidza', keys: ['garland'] },
  { group: 'Poetry - African', title: 'The Breast of the Sea', author: 'Syl Cheney-Coker', keys: ['breast of the sea', 'breast-of-the-sea'] },
  { group: 'Poetry - Non-African', title: 'She Walks in Beauty', author: 'Lord Byron', keys: ['walks in beauty', 'walks-in-beauty'] },
  { group: "Poetry - Non-African", title: "The Nun's Priest's Tale (shortened)", author: 'Geoffrey Chaucer', keys: ['nun', 'priest'] },
  { group: 'Poetry - Non-African', title: 'The Telephone Call', author: 'Fleur Adcock', keys: ['telephone'] },
  { group: 'Poetry - Non-African', title: 'The Stone', author: 'Wilfred Wilson Gibson', keys: ['the stone', 'the-stone', 'gibson'] },
  { group: 'Poetry - Non-African', title: 'Digging', author: 'Seamus Heaney', keys: ['digging'] },
  { group: 'Poetry - Non-African', title: 'Still I Rise', author: 'Maya Angelou', keys: ['still i rise', 'still-i-rise'] },
]
// READ NOW (user, Dec 29): only these texts can be read in full by students for now. Every other text shows
// "Coming soon" until Erudite Elite Tutors has the publisher's licence. Wounds to Wings is the official JAMB text;
// Antony and Cleopatra is Shakespeare (public domain). Add a title here once its licence is in place.
export const READABLE = ['Wounds to Wings', 'Antony and Cleopatra']
export const canRead = (title) => READABLE.includes(title)
// study guides (our own writing, free to publish): public/guides/<slug>.json, opened on /summary?text=<title>
export const litSlug = (t) => t.replace(/^\s*the\s+/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
const GROUPS = ['Use of English', 'Drama - African', 'Drama - Non-African', 'Prose - African', 'Prose - Non-African', 'Poetry - African', 'Poetry - Non-African']

const norm = s => s.toLowerCase().replace(/[_]+/g, ' ')
// longer / more specific keys first, so "night" never grabs another file before Soyinka's poem is checked
export const findFile = (t, names) => {
  for (const k of t.keys) { const f = names.find(n => norm(n).includes(k)); if (f) return f }
  return null
}
// every file of a text (a book may be uploaded in parts), in natural order: "1-33" before "34-66"
export const findFiles = (t, names) => {
  for (const k of t.keys) {
    const fs = names.filter(n => norm(n).includes(k))
    if (fs.length) return fs.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  }
  return []
}
// all PDF names in the literature bucket (root + one level of folders)
// SPEED (Dec 29): the list is kept for 30 minutes (memory + phone storage), so opening a book does not wait for it
let litMem = null
export async function listLitFiles() {
  if (litMem && Date.now() - litMem.at < 30 * 60e3) return litMem.names
  try { const c = JSON.parse(localStorage.getItem('eet_lit_files') || 'null'); if (c && Date.now() - c.at < 30 * 60e3 && Array.isArray(c.names)) { litMem = c; return c.names } } catch {}
  const names = await listLitFilesFresh()
  litMem = { at: Date.now(), names }
  try { localStorage.setItem('eet_lit_files', JSON.stringify(litMem)) } catch {}
  return names
}
async function listLitFilesFresh() {
  const store = supabase.storage.from(LIT_BUCKET)
  const { data: root, error } = await store.list('', { limit: 500 })
  if (error) throw error
  let names = (root || []).filter(f => f.name.toLowerCase().endsWith('.pdf')).map(f => f.name)
  for (const folder of (root || []).filter(f => !f.id && !f.name.includes('.'))) {
    const { data: sub } = await store.list(folder.name, { limit: 500 })
    names = names.concat((sub || []).filter(f => f.name.toLowerCase().endsWith('.pdf')).map(f => `${folder.name}/${f.name}`))
  }
  return names
}

export default function LiteratureLibrary({ onPractice, onBack }) {
  const router = useRouter()

  const read = t => router.push(`/read?text=${encodeURIComponent(t.title)}`)
  const summary = t => router.push(`/summary?text=${encodeURIComponent(t.title)}`)
  const [soon, setSoon] = useState('')
  const practise = t => router.push(`/text-practice?text=${encodeURIComponent(t.title)}`)

  return (
    <div className="mt-4">
      <div className="bg-[#0A2463] text-white rounded-2xl p-5">
        <button onClick={() => (onBack ? onBack() : router.push('/dashboard'))} className="mb-3 bg-white/10 border border-white/30 px-3 py-1.5 rounded-lg text-xs font-bold">← Dashboard</button>
        <h2 className="font-black text-lg">Literature Library</h2>
        <p className="text-xs text-white/70">JAMB UTME recommended texts, 2026–2030. Read the study guide (Summary) for every text, then practise questions on it. Full texts are being added.</p>
      </div>
      {GROUPS.map(g => (
        <div key={g} className="mt-4">
          <h3 className="font-black text-[#0A2463] text-sm">{g === 'Use of English' ? '✍️ Use of English text (compulsory for all candidates)' : <>{g.startsWith('Poetry') ? '🖋️' : g.startsWith('Drama') ? '🎭' : '📘'} {g}</>}</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-2">
            {LIT_TEXTS.filter(t => t.group === g).map(t => {
              return (
                <div key={t.title} className="bg-white rounded-xl p-4 shadow-sm border">
                  <p className="font-bold text-sm">{t.title}</p>
                  <p className="text-xs text-gray-500">{t.author}</p>
                  <span className="inline-block mt-2 text-[10px] bg-[#FFF8DC] text-[#0A2463] font-bold px-2 py-0.5 rounded-full border border-[#D4AF37]">{t.group === 'Use of English' ? 'OFFICIAL JAMB TEXT' : 'JAMB 2026–2030'}</span>
                  <div className="grid grid-cols-3 gap-2 mt-3">
                    {canRead(t.title)
                      ? <button onClick={() => read(t)} className="py-2 rounded-lg text-xs font-bold bg-[#0A2463] text-white">📖 Read</button>
                      : <button onClick={() => setSoon(soon === t.title ? '' : t.title)} className="py-2 rounded-lg text-xs font-bold bg-gray-100 text-gray-500 border border-dashed border-gray-300">📖 Coming soon</button>}
                    <button onClick={() => summary(t)} className="py-2 rounded-lg text-xs font-bold bg-[#7C3AED] text-white">📝 Summary</button>
                    <button onClick={() => practise(t)} className="bg-[#D4AF37] text-[#0A2463] py-2 rounded-lg text-xs font-bold">🎯 Practice</button>
                  </div>
                  {soon === t.title && <p className="text-[11px] text-gray-600 mt-2 bg-[#F5F7FF] rounded-lg p-2">The full text of {t.title} is coming soon to the app. Meanwhile, read the 📝 Summary: a full study guide with the plot, characters, themes and key quotations.</p>}
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}
