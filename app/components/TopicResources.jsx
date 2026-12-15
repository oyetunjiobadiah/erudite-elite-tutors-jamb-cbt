'use client'
// Learning Portal: extra notes, PDF / image handouts and links that tutors added for this topic
// (Admin Dashboard -> Content -> Notes & handouts; table topic_resources). Shows nothing when there are none.
import { useEffect, useState } from 'react'
import MathText from './MathText'
import { loadResources } from './contentStore'

const ICON = { note: '📝', pdf: '📄', image: '🖼️', link: '🔗' }

export default function TopicResources({ subject, topic }) {
  const [items, setItems] = useState([])
  const [open, setOpen] = useState(null)
  useEffect(() => {
    let off = false
    setItems([]); setOpen(null)
    if (subject && topic) loadResources(subject, topic).then(r => { if (!off) setItems(r) })
    return () => { off = true }
  }, [subject, topic])
  if (!items.length) return null
  return (
    <div className="bg-white rounded-2xl border-2 border-[#D4AF37] p-4 mt-4">
      <p className="text-[11px] font-black tracking-widest text-[#B8860B]">📎 FROM YOUR TUTORS</p>
      <p className="text-xs text-gray-500 mb-2">Extra notes and handouts for {topic}.</p>
      <div className="space-y-2">
        {items.map(r => (
          <div key={r.id} className="border rounded-xl p-3">
            <div className="flex items-start justify-between gap-2">
              <p className="font-bold text-sm text-[#0A2463]">{ICON[r.kind] || '📎'} {r.title}</p>
              {r.kind === 'note' && <button onClick={() => setOpen(open === r.id ? null : r.id)} className="text-xs font-bold text-[#0A2463] underline whitespace-nowrap">{open === r.id ? 'Hide' : 'Read'}</button>}
              {(r.kind === 'pdf' || r.kind === 'link') && r.url && (
                <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-xs font-bold bg-[#0A2463] text-white px-3 py-1.5 rounded-lg whitespace-nowrap">{r.kind === 'pdf' ? 'Open PDF' : 'Open link'}</a>
              )}
            </div>
            {r.kind === 'note' && open === r.id && <div className="text-sm text-gray-800 mt-2 whitespace-pre-line leading-relaxed"><MathText text={r.body || ''} /></div>}
            {r.kind !== 'note' && r.body && <p className="text-xs text-gray-600 mt-1">{r.body}</p>}
            {r.kind === 'image' && r.url && <img src={r.url} alt={r.title} className="mt-2 max-h-[420px] w-auto rounded-lg border mx-auto" loading="lazy" />}
          </div>
        ))}
      </div>
    </div>
  )
}
