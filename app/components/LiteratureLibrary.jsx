'use client'
// LITERATURE LIBRARY: the JAMB UTME recommended Literature-in-English texts for 2026-2030.
// Read: opens the text's PDF inside the app. The PDFs live in a Supabase Storage bucket
//       (NEXT_PUBLIC_LITERATURE_BUCKET, default "literature"); files are matched to titles by keywords,
//       so names like "to-kill-a-mockingbird.pdf" or "Antony and Cleopatra.pdf" both work.
// Practice: each text has its own question bank, /public/questions/<title without "The", lowercase-hyphens>.json
//       (e.g. so-the-path-does-not-die.json), loaded by the exam page in mode "novel".
import { useEffect, useState } from 'react'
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
const GROUPS = ['Use of English', 'Drama - African', 'Drama - Non-African', 'Prose - African', 'Prose - Non-African', 'Poetry - African', 'Poetry - Non-African']

const norm = s => s.toLowerCase().replace(/[_]+/g, ' ')
// longer / more specific keys first, so "night" never grabs another file before Soyinka's poem is checked
const findFile = (t, names) => {
  for (const k of t.keys) { const f = names.find(n => norm(n).includes(k)); if (f) return f }
  return null
}

export default function LiteratureLibrary({ onPractice }) {
  const [files, setFiles] = useState(null)      // null = loading, [] = none found
  const [reading, setReading] = useState(null)  // { title, url }
  const [msg, setMsg] = useState('')

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const store = supabase.storage.from(LIT_BUCKET)
        const { data: root, error } = await store.list('', { limit: 500 })
        if (error) throw error
        let names = (root || []).filter(f => f.name.toLowerCase().endsWith('.pdf')).map(f => f.name)
        for (const folder of (root || []).filter(f => !f.id && !f.name.includes('.'))) {
          const { data: sub } = await store.list(folder.name, { limit: 500 })
          names = names.concat((sub || []).filter(f => f.name.toLowerCase().endsWith('.pdf')).map(f => `${folder.name}/${f.name}`))
        }
        if (alive) setFiles(names)
      } catch { if (alive) setFiles([]) }
    })()
    return () => { alive = false }
  }, [])

  const read = async t => {
    setMsg('')
    const f = files && findFile(t, files)
    if (!f) { setMsg(`"${t.title}" has not been uploaded to the library yet.`); return }
    try {
      const { data } = await supabase.storage.from(LIT_BUCKET).createSignedUrl(f, 60 * 60 * 6)
      const url = data?.signedUrl || supabase.storage.from(LIT_BUCKET).getPublicUrl(f).data.publicUrl
      setReading({ title: t.title, url })
    } catch { setMsg('Could not open the book. Check your internet connection.') }
  }

  return (
    <div className="mt-4">
      <div className="bg-[#0A2463] text-white rounded-2xl p-5">
        <h2 className="font-black text-lg">Literature Library</h2>
        <p className="text-xs text-white/70">JAMB UTME recommended texts, 2026–2030. Read each text inside the app, then practise questions on it.</p>
      </div>
      {msg && <p className="mt-3 text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-3">{msg}</p>}
      {GROUPS.map(g => (
        <div key={g} className="mt-4">
          <h3 className="font-black text-[#0A2463] text-sm">{g === 'Use of English' ? '✍️ Use of English text (compulsory for all candidates)' : <>{g.startsWith('Poetry') ? '🖋️' : g.startsWith('Drama') ? '🎭' : '📘'} {g}</>}</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-2">
            {LIT_TEXTS.filter(t => t.group === g).map(t => {
              const has = files && findFile(t, files)
              return (
                <div key={t.title} className="bg-white rounded-xl p-4 shadow-sm border">
                  <p className="font-bold text-sm">{t.title}</p>
                  <p className="text-xs text-gray-500">{t.author}</p>
                  <span className="inline-block mt-2 text-[10px] bg-[#FFF8DC] text-[#0A2463] font-bold px-2 py-0.5 rounded-full border border-[#D4AF37]">{t.group === 'Use of English' ? 'OFFICIAL JAMB TEXT' : 'JAMB 2026–2030'}</span>
                  <div className="flex gap-2 mt-3">
                    <button onClick={() => read(t)} disabled={files === null} className={`flex-1 py-2 rounded-lg text-xs font-bold ${has ? 'bg-[#0A2463] text-white' : 'bg-gray-100 text-gray-500'}`}>{files === null ? 'Loading…' : has ? '📖 Read Now' : 'Not uploaded yet'}</button>
                    <button onClick={() => onPractice(t.title)} className="flex-1 bg-[#D4AF37] text-[#0A2463] py-2 rounded-lg text-xs font-bold">Practice Questions</button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ))}
      {reading && (
        <div className="fixed inset-0 bg-black/70 z-[60] flex items-center justify-center p-2" onClick={() => setReading(null)}>
          <div className="bg-white rounded-2xl w-full max-w-4xl h-[94vh] flex flex-col overflow-hidden shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="bg-[#0A2463] text-white p-3 flex items-center gap-2">
              <p className="font-black text-sm flex-1 truncate">📖 {reading.title}</p>
              <a href={reading.url} target="_blank" rel="noreferrer" className="text-[11px] font-bold bg-white/15 px-3 py-1.5 rounded-lg">Open full screen</a>
              <button onClick={() => setReading(null)} className="text-[11px] font-bold bg-[#D4AF37] text-[#0A2463] px-3 py-1.5 rounded-lg">Close</button>
            </div>
            <iframe src={reading.url} title={reading.title} className="flex-1 w-full border-0" />
            <p className="text-[10px] text-gray-400 text-center p-1">If the book does not show on your phone, tap “Open full screen”.</p>
          </div>
        </div>
      )}
    </div>
  )
}
