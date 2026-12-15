'use client'
// JAMB SYLLABUS: "View Syllabus" and "Download Syllabus" for every subject, like the official IBASS e-Syllabus page.
// The 13 official PDFs are in a Supabase Storage bucket. Set the bucket name in SYLLABUS_BUCKET
// (or NEXT_PUBLIC_SYLLABUS_BUCKET in .env.local). Files are matched to subjects by name, so any sensible
// file names work (e.g. "Mathematics.pdf", "jamb-syllabus-biology.pdf", "CRS.pdf").
// If the bucket cannot be reached, the buttons fall back to /public/syllabus/{file}.pdf and the IBASS portal.
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

export const SYLLABUS_BUCKET = process.env.NEXT_PUBLIC_SYLLABUS_BUCKET || 'syllabus'
const BUCKET_GUESSES = [SYLLABUS_BUCKET, 'syllabus', 'Syllabus', 'syllabi', 'jamb-syllabus', 'jamb_syllabus', 'JAMB Syllabus', 'pdfs']
const OFFICIAL = 'https://ibass.jamb.gov.ng/e-syllabus'
// keywords that identify each subject's PDF (checked in order; first match wins)
const MATCH = {
  English: ['use-of-english', 'use of english', 'english'], Mathematics: ['math'], Physics: ['physics'], Chemistry: ['chem'],
  Biology: ['bio'], Economics: ['econ'], Government: ['govern'], Literature: ['literature', 'lit-in', 'lit '],
  CRS: ['christian', 'crs', 'c.r.s', 'c-r-s'], IRS: ['islam', 'irs', 'i.r.s', 'i-r-s'], Accounting: ['account', 'poa'],
  Commerce: ['commerce'], Geography: ['geog'],
}
const LOCAL = { English: 'use-of-english', Mathematics: 'mathematics', Physics: 'physics', Chemistry: 'chemistry', Biology: 'biology', Economics: 'economics', Government: 'government', Literature: 'literature-in-english', CRS: 'christian-religious-studies', IRS: 'islamic-studies', Accounting: 'principles-of-accounts', Commerce: 'commerce', Geography: 'geography' }

const pick = (subject, names) => {
  const pdfs = names.filter(n => n.toLowerCase().endsWith('.pdf'))
  for (const k of MATCH[subject] || []) { const f = pdfs.find(n => n.toLowerCase().replace(/_/g, '-').includes(k)); if (f) return f }
  return null
}

export default function SyllabusPanel({ subjects }) {
  const [links, setLinks] = useState({})     // subject -> { view, download }
  const [state, setState] = useState('loading')

  useEffect(() => {
    let alive = true
    ;(async () => {
      for (const bucket of Array.from(new Set(BUCKET_GUESSES))) {
        try {
          const store = supabase.storage.from(bucket)
          const { data: root, error } = await store.list('', { limit: 200 })
          if (error || !root?.length) continue
          // files may sit in the bucket root or one folder down
          let names = root.filter(f => f.id || f.name.toLowerCase().endsWith('.pdf')).map(f => f.name)
          for (const folder of root.filter(f => !f.id && !f.name.includes('.'))) {
            const { data: sub } = await store.list(folder.name, { limit: 200 })
            names = names.concat((sub || []).map(f => `${folder.name}/${f.name}`))
          }
          const found = {}
          subjects.forEach(s => { const f = pick(s.name, names); if (f) found[s.name] = f })
          const paths = Object.values(found); if (!paths.length) continue
          const view = {}, down = {}
          const { data: v } = await store.createSignedUrls(paths, 60 * 60 * 6)
          const { data: d } = await store.createSignedUrls(paths, 60 * 60 * 6, { download: true })
          ;(v || []).forEach(x => { if (x.signedUrl) view[x.path] = x.signedUrl })
          ;(d || []).forEach(x => { if (x.signedUrl) down[x.path] = x.signedUrl })
          const out = {}
          Object.entries(found).forEach(([s, p]) => {
            const pub = store.getPublicUrl(p).data.publicUrl
            out[s] = { view: view[p] || pub, download: down[p] || `${pub}?download=` }
          })
          if (alive) { setLinks(out); setState('ok') }
          return
        } catch {}
      }
      if (alive) setState('fallback')
    })()
    return () => { alive = false }
  }, [subjects])

  return (
    <div className="mt-4 bg-white rounded-2xl p-5 shadow-sm border">
      <h2 className="font-black text-[#0A2463] text-lg">Official JAMB Syllabus - All Subjects</h2>
      <p className="text-xs text-gray-500">View a syllabus in your browser or download the official PDF.</p>
      {state === 'loading' && <p className="text-[11px] text-gray-400 mt-2">Loading syllabus files...</p>}
      {state === 'fallback' && <p className="text-[11px] text-amber-700 font-bold mt-2">Could not reach the syllabus files (offline?). Showing the official IBASS portal instead.</p>}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4">
        {subjects.map(s => {
          const l = links[s.name]
          const view = l?.view || (state === 'fallback' ? `/syllabus/${LOCAL[s.name]}.pdf` : null)
          const download = l?.download || (state === 'fallback' ? `/syllabus/${LOCAL[s.name]}.pdf` : null)
          return (
            <div key={s.name} className="border rounded-xl p-4 flex items-center gap-3">
              <p className={`text-2xl w-11 h-11 rounded-xl flex items-center justify-center ${s.color}`}>{s.icon}</p>
              <div className="flex-1 min-w-0">
                <p className="font-bold text-sm">{s.name}</p>
                <p className="text-[11px] text-gray-500">JAMB UTME Syllabus (PDF)</p>
                <div className="flex gap-2 mt-2 flex-wrap">
                  {view ? <a href={view} target="_blank" rel="noreferrer" className="bg-[#0A2463] text-white text-xs font-bold px-3 py-1.5 rounded-lg">👁 View Syllabus</a>
                    : state === 'loading' ? <span className="bg-gray-100 text-gray-400 text-xs font-bold px-3 py-1.5 rounded-lg">👁 View Syllabus</span>
                      : <a href={OFFICIAL} target="_blank" rel="noreferrer" className="bg-[#0A2463] text-white text-xs font-bold px-3 py-1.5 rounded-lg">👁 View Syllabus</a>}
                  {download ? <a href={download} download className="bg-[#D4AF37] text-[#0A2463] text-xs font-bold px-3 py-1.5 rounded-lg">⬇ Download Syllabus</a>
                    : state === 'loading' ? <span className="bg-gray-100 text-gray-400 text-xs font-bold px-3 py-1.5 rounded-lg">⬇ Download Syllabus</span>
                      : <a href={OFFICIAL} target="_blank" rel="noreferrer" className="bg-[#D4AF37] text-[#0A2463] text-xs font-bold px-3 py-1.5 rounded-lg">⬇ Download Syllabus</a>}
                </div>
              </div>
            </div>
          )
        })}
      </div>
      <a href={OFFICIAL} target="_blank" rel="noreferrer" className="inline-block mt-4 text-xs font-bold text-[#0A2463] underline">Official JAMB e-Syllabus portal (IBASS) ↗</a>
    </div>
  )
}
