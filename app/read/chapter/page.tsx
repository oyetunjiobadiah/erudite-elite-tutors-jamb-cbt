'use client'
// ONE CHAPTER AS TEXT: /read/chapter?text=<title>&ch=<number>
// The set text typed out as clean text (SQL section 39, table book_chapters; only signed-in users can read it).
// - Big readable text, adjustable size (A− / A+), light / sepia / dark page, saved on the phone (eet_read_style).
// - Previous / next chapter, a progress bar, and the app remembers the chapter and how far down the student read
//   (localStorage eet_read_text) so "Continue reading" on the contents page goes straight back.
// - Copying and saving the text is blocked, as in the exam pages.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../../lib/supabase'
import '../../components/offlineAuth'
import { LIT_TEXTS } from '../../components/LiteratureLibrary'
import { FONT_CLASSES } from '../../components/fonts'
import { usePresence } from '../../components/presence'

const slug = (t: string) => t.replace(/^\s*the\s+/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
const SIZES = [15, 17, 19, 21, 24, 28]
const THEMES: Record<string, { bg: string; card: string; ink: string; sub: string; name: string }> = {
  light: { bg: '#EEF1F8', card: '#FFFFFF', ink: '#1F2937', sub: '#6B7280', name: 'Light' },
  sepia: { bg: '#EFE6D2', card: '#FBF4E4', ink: '#3B2F20', sub: '#7A6A52', name: 'Sepia' },
  dark: { bg: '#0B1220', card: '#111A2E', ink: '#E5E7EB', sub: '#9CA3AF', name: 'Night' },
}
type Toc = { no: number; title: string; words: number }
// the book's contents and the chapters already read, kept on the phone (localStorage eet_book_<slug>)
const readBook = (k: string): any => { try { return JSON.parse(localStorage.getItem('eet_book_' + k) || '{}') || {} } catch { return {} } }
const saveBook = (k: string, f: (b: any) => void) => { try { const b = readBook(k); f(b); localStorage.setItem('eet_book_' + k, JSON.stringify(b)) } catch {} }
async function fetchChapter(k: string, n: number): Promise<{ title: string; body: string } | null> {
  const { data, error } = await supabase.from('book_chapters').select('title, body').eq('slug', k).eq('no', n).maybeSingle()
  if (error) throw error
  if (data) saveBook(k, b => { b.ch = b.ch || {}; b.ch[n] = { title: data.title, body: data.body } })
  return data
}

export default function ChapterPage() {
  const router = useRouter()
  const [title, setTitle] = useState('')
  const [no, setNo] = useState<number | null>(null)
  const [toc, setToc] = useState<Toc[]>([])
  const [ch, setCh] = useState<{ title: string; body: string } | null>(null)
  const [err, setErr] = useState('')
  const [size, setSize] = useState(1)
  const [theme, setTheme] = useState('light')
  const [progress, setProgress] = useState(0)
  const restored = useRef(false)
  const key = slug(title)
  usePresence(title ? `Reading ${title} 📖`.slice(0, 60) : '')
  const T = THEMES[theme] || THEMES.light
  const book: any = LIT_TEXTS.find((x: any) => x.title === title) || {}

  // which book + chapter, saved reading style
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const t = q.get('text') || ''
    if (!LIT_TEXTS.find((x: any) => x.title === t)) { router.replace('/literature'); return }
    setTitle(t); setNo(Number(q.get('ch') || 0))
    try { const s = JSON.parse(localStorage.getItem('eet_read_style') || '{}'); if (typeof s.size === 'number') setSize(s.size); if (s.theme) setTheme(s.theme) } catch {}
    supabase.auth.getSession().then(({ data }: any) => { if (!data.session?.user) router.push('/') })
    const back = () => { const n = Number(new URLSearchParams(window.location.search).get('ch') || 0); restored.current = true; setNo(n) }
    window.addEventListener('popstate', back); return () => window.removeEventListener('popstate', back)
  }, [router])
  useEffect(() => { try { localStorage.setItem('eet_read_style', JSON.stringify({ size, theme })) } catch {} }, [size, theme])

  // contents (for titles + previous / next)
  useEffect(() => {
    if (!key) return
    try { const c = JSON.parse(localStorage.getItem('eet_book_' + key) || 'null'); if (Array.isArray(c?.toc)) setToc(c.toc) } catch {}
    supabase.rpc('book_toc', { p_slug: key }).then(({ data, error }: any) => { if (!error && Array.isArray(data)) { setToc(data); saveBook(key, b => { b.toc = data }) } }, () => {})
  }, [key])

  // the chapter text
  useEffect(() => {
    if (!key || no === null) return
    let alive = true
    setErr('')
    // SPEED (Dec 29): a chapter read before opens at once from the phone (also offline); the server copy refreshes it
    const saved = readBook(key).ch?.[no]
    setCh(saved || null)
    fetchChapter(key, no).then(data => {
      if (!alive) return
      if (data) setCh(c => (c && c.body === data.body && c.title === data.title) ? c : data)
      else if (!saved) setErr('This chapter is not available yet.')
    }, () => { if (alive && !saved) setErr('Could not open this chapter. Check your internet connection and try again.') })
    return () => { alive = false }
  }, [key, no])

  // go back to where the student stopped in this chapter (only when opened from "Continue reading")
  useEffect(() => {
    if (!ch || restored.current) return
    restored.current = true
    try {
      const m = JSON.parse(localStorage.getItem('eet_read_text') || '{}')[key]
      if (m && m.c === no && m.y > 0.02 && new URLSearchParams(window.location.search).get('resume') === '1') {
        requestAnimationFrame(() => window.scrollTo(0, m.y * (document.documentElement.scrollHeight - innerHeight)))
      } else window.scrollTo(0, 0)
    } catch {}
  }, [ch, key, no])

  // progress bar + remember the place
  useEffect(() => {
    if (!ch) return
    let t: any = null
    const on = () => {
      const h = document.documentElement.scrollHeight - innerHeight
      const y = h > 0 ? Math.min(1, Math.max(0, scrollY / h)) : 1
      setProgress(y)
      clearTimeout(t)
      t = setTimeout(() => { try { const all = JSON.parse(localStorage.getItem('eet_read_text') || '{}'); all[key] = { c: no, t: ch.title, y, at: Date.now() }; localStorage.setItem('eet_read_text', JSON.stringify(all)) } catch {} }, 400)
    }
    on(); addEventListener('scroll', on, { passive: true })
    return () => { removeEventListener('scroll', on); clearTimeout(t) }
  }, [ch, key, no])

  const idx = toc.findIndex(x => x.no === no)
  useEffect(() => {
    if (!ch || idx < 0 || !toc[idx + 1]) return
    const n = toc[idx + 1].no
    if (readBook(key).ch?.[n]) return
    const t = setTimeout(() => { fetchChapter(key, n).catch(() => {}) }, 1200)
    return () => clearTimeout(t)
  }, [ch, idx, toc, key])
  const prev = idx > 0 ? toc[idx - 1] : null
  const next = idx >= 0 && idx < toc.length - 1 ? toc[idx + 1] : null
  // back to the contents page WITHOUT adding a new page to the history (so Back there leaves the book, no loop)
  const toContents = () => {
    let fromToc = false
    try { fromToc = sessionStorage.getItem('eet_toc_open') === title } catch {}
    if (fromToc && window.history.length > 1) router.back()
    else router.replace(`/read?text=${encodeURIComponent(title)}`)
  }
  const go = useCallback((n: number) => {
    restored.current = true
    // previous / next replace this page in the history instead of stacking chapters
    window.history.replaceState(window.history.state, '', `/read/chapter?text=${encodeURIComponent(title)}&ch=${n}`)
    setNo(n); window.scrollTo(0, 0)
  }, [title])
  const paras = useMemo(() => (ch?.body || '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/).map(s => s.trim()).filter(Boolean), [ch])
  const block = (e: any) => e.preventDefault()

  return (
    <div className={`${FONT_CLASSES} min-h-screen pb-16`} style={{ background: T.bg }}>
      <div className="bg-[#0A2463] text-white sticky top-0 z-20 shadow-lg">
        <div className="max-w-3xl mx-auto px-3 py-2.5 flex items-center gap-2">
          <button onClick={toContents} className="font-bold text-sm shrink-0">← Contents</button>
          <p className="font-black text-xs sm:text-sm flex-1 text-center truncate min-w-0">{title}</p>
          <button aria-label="Smaller text" disabled={size === 0} onClick={() => setSize(s => Math.max(0, s - 1))} className="w-9 h-9 rounded-lg bg-white/15 font-black text-xs disabled:opacity-40">A−</button>
          <button aria-label="Bigger text" disabled={size === SIZES.length - 1} onClick={() => setSize(s => Math.min(SIZES.length - 1, s + 1))} className="w-9 h-9 rounded-lg bg-white/15 font-black disabled:opacity-40">A+</button>
          <button aria-label="Page colour" onClick={() => setTheme(t => t === 'light' ? 'sepia' : t === 'sepia' ? 'dark' : 'light')} className="h-9 px-2 rounded-lg bg-white/15 font-bold text-[11px]">{theme === 'dark' ? '🌙' : theme === 'sepia' ? '📜' : '☀️'}</button>
        </div>
        <div className="h-1 bg-white/10"><div className="h-1 bg-[#D4AF37] transition-[width] duration-150" style={{ width: `${Math.round(progress * 100)}%` }} /></div>
      </div>

      <div className="max-w-3xl mx-auto px-3 mt-4">
        {err && <div className="rounded-2xl p-5 border text-sm" style={{ background: T.card, color: T.ink }}>{err}<div className="mt-3"><button onClick={toContents} className="text-xs font-bold bg-[#0A2463] text-white px-3 py-2 rounded-lg">Back to contents</button></div></div>}
        {!err && !ch && <div className="rounded-2xl p-6 border space-y-3 animate-pulse" style={{ background: T.card }}>{[90, 100, 95, 98, 70, 100, 92].map((w, i) => <div key={i} className="h-3 rounded" style={{ width: `${w}%`, background: T.sub, opacity: 0.2 }} />)}</div>}
        {ch && (
          <article onCopy={block} onCut={block} onContextMenu={block} onDragStart={block}
            className="rounded-2xl px-5 sm:px-10 py-7 sm:py-10 shadow-sm border select-none" style={{ background: T.card, color: T.ink, borderColor: theme === 'dark' ? '#1F2A44' : '#E5E7EB', WebkitTouchCallout: 'none' } as any}>
            <p className="text-[11px] font-bold tracking-widest uppercase" style={{ color: '#B8860B' }}>{book.author ? `${title} · ${book.author}` : title}</p>
            <h1 className="font-black mt-2 mb-6 leading-tight break-words" style={{ fontSize: SIZES[size] + 9, fontFamily: 'var(--font-display, Georgia, serif)' }}>{ch.title}</h1>
            <div style={{ fontSize: SIZES[size], lineHeight: 1.75, fontFamily: 'Georgia, "Times New Roman", serif' }}>
              {paras.map((p, i) => p === '* * *'
                ? <p key={i} className="text-center my-6 tracking-[0.5em]" style={{ color: T.sub }}>* * *</p>
                // PLAYS (Dec 29): [stage direction] in italics; a speech is "NAME" + its lines, verse kept line by line
                // STUDY GUIDES (Dec 29): '## Heading' = a sub-heading, '• point' = a bullet point
                : p.startsWith('## ') ? <h2 key={i} className="font-black mt-6 mb-2 leading-snug" style={{ fontSize: '1.08em', color: theme === 'dark' ? '#F5D76E' : '#0A2463', fontFamily: 'var(--font-poppins, Arial, sans-serif)' }}>{p.slice(3)}</h2>
                : p.startsWith('• ') ? <p key={i} className="mb-2 break-words pl-5 -indent-4">{p}</p>
                : /^\[[\s\S]*\]$/.test(p) ? <p key={i} className="my-3 italic break-words" style={{ color: T.sub, fontSize: '0.92em' }}>{p.slice(1, -1)}</p>
                : p.includes('\n') ? <div key={i} className="mb-4 break-words">
                    <p className="font-black tracking-wide" style={{ fontSize: '0.8em', color: theme === 'dark' ? '#F5D76E' : '#9A6B00', fontFamily: 'var(--font-poppins, Arial, sans-serif)' }}>{p.split('\n')[0]}</p>
                    <p style={{ whiteSpace: 'pre-line', paddingLeft: '0.75em', lineHeight: 1.5 }}>{p.split('\n').slice(1).join('\n')}</p>
                  </div>
                : <p key={i} className="mb-4 break-words" style={{ textIndent: i === 0 || paras[i - 1] === '* * *' || /^(\[|## |• )/.test(paras[i - 1] || '') ? 0 : '1.5em' }}>{p}</p>)}
            </div>
            <p className="text-center text-xs mt-8" style={{ color: T.sub }}>— End of {ch.title.split(':')[0]} —</p>
          </article>
        )}
        {ch && (
          <div className="flex gap-2 mt-4">
            <button disabled={!prev} onClick={() => prev && go(prev.no)} className="flex-1 min-w-0 rounded-xl border py-3 px-3 text-left disabled:opacity-40" style={{ background: T.card, color: T.ink }}>
              <span className="block text-[10px] font-bold uppercase tracking-wider" style={{ color: T.sub }}>← Previous</span>
              <span className="block text-xs font-bold truncate">{prev ? prev.title : '—'}</span>
            </button>
            {next
              ? <button onClick={() => go(next.no)} className="flex-1 min-w-0 rounded-xl bg-[#0A2463] text-white py-3 px-3 text-right">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-white/70">Next →</span>
                  <span className="block text-xs font-bold truncate">{next.title}</span>
                </button>
              : <button onClick={() => router.push(`/text-practice?text=${encodeURIComponent(title)}`)} className="flex-1 min-w-0 rounded-xl bg-[#D4AF37] text-[#0A2463] py-3 px-3 font-black text-sm">🎯 Finished! Practise questions</button>}
          </div>
        )}
        {toc.length > 0 && idx >= 0 && <p className="text-center text-[11px] mt-2" style={{ color: T.sub }}>Part {idx + 1} of {toc.length}</p>}
      </div>
    </div>
  )
}
