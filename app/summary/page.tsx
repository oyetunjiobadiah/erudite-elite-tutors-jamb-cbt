'use client'
// STUDY GUIDE ("Summary"): /summary?text=<title>   (and &part=<n> for one part)   (user, Dec 29)
// Our own study guides for every JAMB literature text: about the text, the story part by part, characters, themes,
// style, key quotations and exam tips. Files: public/guides/<slug>.json { title, author, parts: [{ title, paras, words }] }.
// They are our own writing (free to publish), cached on the phone by the service worker, so they also work offline.
// Paragraph styles: '## Heading', '• bullet', '[italic note]', plain paragraph.
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'
import { LIT_TEXTS, litSlug, canRead } from '../components/LiteratureLibrary'
import { FONT_CLASSES } from '../components/fonts'
import { usePresence } from '../components/presence'

const SIZES = [15, 17, 19, 21, 24]
const THEMES: Record<string, { bg: string; card: string; ink: string; sub: string }> = {
  light: { bg: '#F3F0FF', card: '#FFFFFF', ink: '#1F2937', sub: '#6B7280' },
  sepia: { bg: '#EFE6D2', card: '#FBF4E4', ink: '#3B2F20', sub: '#7A6A52' },
  dark: { bg: '#0B1220', card: '#111A2E', ink: '#E5E7EB', sub: '#9CA3AF' },
}
type Part = { title: string; paras: string[]; words: number }

export default function SummaryPage() {
  const router = useRouter()
  const [title, setTitle] = useState('')
  const [guide, setGuide] = useState<{ title: string; author: string; parts: Part[] } | null>(null)
  const [err, setErr] = useState('')
  const [part, setPart] = useState<number | null>(null)
  const [size, setSize] = useState(1)
  const [theme, setTheme] = useState('light')
  usePresence(title ? `Reading the ${title} summary 📝`.slice(0, 60) : '')
  const T = THEMES[theme] || THEMES.light
  const book: any = LIT_TEXTS.find((x: any) => x.title === title) || {}

  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const t = q.get('text') || ''
    if (!LIT_TEXTS.find((x: any) => x.title === t)) { router.replace('/literature'); return }
    setTitle(t)
    const p = q.get('part'); if (p !== null && p !== '') setPart(Number(p))
    try { const s = JSON.parse(localStorage.getItem('eet_read_style') || '{}'); if (typeof s.size === 'number') setSize(Math.min(s.size, SIZES.length - 1)); if (s.theme) setTheme(s.theme) } catch {}
    supabase.auth.getSession().then(({ data }: any) => { if (!data.session?.user) router.push('/') })
    fetch(`/guides/${litSlug(t)}.json`).then(r => r.ok ? r.json() : null).then(g => { if (g?.parts?.length) setGuide(g); else setErr('soon') }, () => setErr('offline'))
    // the phone's Back button moves between the contents and the parts
    const pop = () => { const x = new URLSearchParams(window.location.search).get('part'); setPart(x === null || x === '' ? null : Number(x)); window.scrollTo(0, 0) }
    window.addEventListener('popstate', pop); return () => window.removeEventListener('popstate', pop)
  }, [router])
  useEffect(() => { try { const s = JSON.parse(localStorage.getItem('eet_read_style') || '{}'); localStorage.setItem('eet_read_style', JSON.stringify({ ...s, size, theme })) } catch {} }, [size, theme])

  const base = `/summary?text=${encodeURIComponent(title)}`
  const open = (n: number) => { window.history.pushState({ ...(window.history.state || {}), part: n }, '', `${base}&part=${n}`); setPart(n); window.scrollTo(0, 0) }
  const go = (n: number) => { window.history.replaceState(window.history.state, '', `${base}&part=${n}`); setPart(n); window.scrollTo(0, 0) }
  const toContents = () => { if (window.history.state?.part !== undefined) window.history.back(); else { window.history.replaceState(window.history.state, '', base); setPart(null) } }
  const cur = guide && part !== null ? guide.parts[part] : null
  const block = (e: any) => e.preventDefault()

  return (
    <div className={`${FONT_CLASSES} min-h-screen pb-16`} style={{ background: T.bg }}>
      <div className="bg-[#4C1D95] text-white sticky top-0 z-20 shadow-lg">
        <div className="max-w-3xl mx-auto px-3 py-2.5 flex items-center gap-2">
          <button onClick={() => cur ? toContents() : router.push('/literature')} className="font-bold text-sm shrink-0">← {cur ? 'Contents' : 'Literature'}</button>
          <p className="font-black text-xs sm:text-sm flex-1 text-center truncate min-w-0">📝 {title}</p>
          {cur && <>
            <button aria-label="Smaller text" disabled={size === 0} onClick={() => setSize(s => Math.max(0, s - 1))} className="w-9 h-9 rounded-lg bg-white/15 font-black text-xs disabled:opacity-40">A−</button>
            <button aria-label="Bigger text" disabled={size === SIZES.length - 1} onClick={() => setSize(s => Math.min(SIZES.length - 1, s + 1))} className="w-9 h-9 rounded-lg bg-white/15 font-black disabled:opacity-40">A+</button>
            <button aria-label="Page colour" onClick={() => setTheme(t => t === 'light' ? 'sepia' : t === 'sepia' ? 'dark' : 'light')} className="h-9 px-2 rounded-lg bg-white/15 text-[11px]">{theme === 'dark' ? '🌙' : theme === 'sepia' ? '📜' : '☀️'}</button>
          </>}
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-3 mt-4">
        {err && <div className="bg-white rounded-2xl p-5 border text-sm text-gray-700">
          {err === 'soon' ? <>The study guide for <b>{title}</b> is being written and will be here soon. Meanwhile, practise questions on it.</> : 'Could not open the study guide. Check your internet connection and try again.'}
          <div className="mt-3"><button onClick={() => router.push(`/text-practice?text=${encodeURIComponent(title)}`)} className="text-xs font-bold bg-[#D4AF37] text-[#0A2463] px-3 py-2 rounded-lg">🎯 Practice questions</button></div>
        </div>}
        {!err && !guide && <p className="text-center text-sm text-gray-500 py-10">Opening the study guide…</p>}

        {guide && !cur && <>
          <div className="rounded-2xl p-5 text-white border-b-4 border-[#D4AF37]" style={{ background: 'linear-gradient(135deg,#4C1D95,#7C3AED)' }}>
            <p className="text-[#F5D76E] text-xs font-black tracking-widest">STUDY GUIDE • {(book.group || 'LITERATURE').toUpperCase()}</p>
            <h1 className="text-xl font-black mt-1 break-words">{guide.title}</h1>
            <p className="text-white/80 text-xs mt-0.5">by {guide.author}</p>
            <p className="text-white/70 text-xs mt-2">{guide.parts.length} parts · about {Math.max(1, Math.round(guide.parts.reduce((a, p) => a + p.words, 0) / 200))} minutes · written by Erudite Elite Tutors</p>
            <div className="flex flex-wrap gap-2 mt-3">
              <button onClick={() => open(0)} className="text-xs font-bold bg-white text-[#4C1D95] px-3 py-2 rounded-lg">▶ Start reading</button>
              <button onClick={() => router.push(`/text-practice?text=${encodeURIComponent(title)}`)} className="text-xs font-bold bg-white/15 px-3 py-2 rounded-lg">🎯 Practice questions</button>
              {canRead(title) && <button onClick={() => router.push(`/read?text=${encodeURIComponent(title)}`)} className="text-xs font-bold bg-white/15 px-3 py-2 rounded-lg">📖 Read the full text</button>}
            </div>
          </div>
          <div className="bg-white rounded-2xl p-4 mt-4 shadow-sm border">
            <p className="font-black text-[#4C1D95] text-sm">Contents</p>
            <div className="mt-2 divide-y">
              {guide.parts.map((p, i) => (
                <button key={i} onClick={() => open(i)} className="w-full text-left py-3 flex items-center gap-3 hover:bg-[#F5F3FF] rounded-lg px-2">
                  <span className="w-8 h-8 shrink-0 rounded-full bg-[#EDE9FE] text-[#4C1D95] text-xs font-black flex items-center justify-center">{i + 1}</span>
                  <span className="flex-1 min-w-0"><span className="block font-bold text-sm break-words">{p.title.replace(/^study guide:\s*/i, '')}</span><span className="block text-[11px] text-gray-500">{Math.max(1, Math.round(p.words / 200))} min read</span></span>
                  <span className="text-[#4C1D95] font-black">›</span>
                </button>
              ))}
            </div>
          </div>
        </>}

        {guide && cur && <>
          <article onCopy={block} onCut={block} onContextMenu={block} className="rounded-2xl px-5 sm:px-10 py-7 shadow-sm border select-none" style={{ background: T.card, color: T.ink, borderColor: theme === 'dark' ? '#1F2A44' : '#E5E7EB', WebkitTouchCallout: 'none' } as any}>
            <p className="text-[11px] font-bold tracking-widest uppercase" style={{ color: '#7C3AED' }}>Study guide · {guide.title}</p>
            <h1 className="font-black mt-2 mb-5 leading-tight break-words" style={{ fontSize: SIZES[size] + 8 }}>{cur.title.replace(/^study guide:\s*/i, '')}</h1>
            <div style={{ fontSize: SIZES[size], lineHeight: 1.7 }}>
              {cur.paras.map((p, i) => p.startsWith('## ')
                ? <h2 key={i} className="font-black mt-6 mb-2 leading-snug" style={{ fontSize: '1.08em', color: theme === 'dark' ? '#C4B5FD' : '#4C1D95' }}>{p.slice(3)}</h2>
                : p.startsWith('• ') ? <p key={i} className="mb-2 break-words pl-5 -indent-4">{p}</p>
                : /^\[[\s\S]*\]$/.test(p) ? <p key={i} className="my-3 italic break-words" style={{ color: T.sub }}>{p.slice(1, -1)}</p>
                : <p key={i} className="mb-3 break-words" style={{ whiteSpace: 'pre-line' }}>{p}</p>)}
            </div>
          </article>
          <div className="flex gap-2 mt-4">
            <button disabled={part! <= 0} onClick={() => go(part! - 1)} className="flex-1 min-w-0 rounded-xl border py-3 px-3 text-left disabled:opacity-40" style={{ background: T.card, color: T.ink }}>
              <span className="block text-[10px] font-bold uppercase tracking-wider" style={{ color: T.sub }}>← Previous</span>
              <span className="block text-xs font-bold truncate">{part! > 0 ? guide.parts[part! - 1].title.replace(/^study guide:\s*/i, '') : '—'}</span>
            </button>
            {part! < guide.parts.length - 1
              ? <button onClick={() => go(part! + 1)} className="flex-1 min-w-0 rounded-xl bg-[#4C1D95] text-white py-3 px-3 text-right">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-white/70">Next →</span>
                  <span className="block text-xs font-bold truncate">{guide.parts[part! + 1].title}</span>
                </button>
              : <button onClick={() => router.push(`/text-practice?text=${encodeURIComponent(title)}`)} className="flex-1 min-w-0 rounded-xl bg-[#D4AF37] text-[#0A2463] py-3 px-3 font-black text-sm">🎯 Done! Practise questions</button>}
          </div>
          <p className="text-center text-[11px] mt-2" style={{ color: T.sub }}>Part {part! + 1} of {guide.parts.length}</p>
        </>}
      </div>
    </div>
  )
}
