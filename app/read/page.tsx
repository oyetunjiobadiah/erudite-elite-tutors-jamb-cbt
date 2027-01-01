'use client'
// IN-APP READER for the Literature Library and the Use of English text: /read?text=<title>
// - Finds the text's PDF in the Supabase "literature" bucket (a book uploaded in parts is read as one book).
// - Contents screen: chapters from public/texts/chapters.json (when the page count matches), otherwise found
//   by itself from headings such as "CHAPTER 3" / "ACT ONE" / "SCENE 2"; scanned PDFs with no text fall back to
//   groups of 10 pages. Short texts (poems) open straight away.
// - Reading screen: the pages of one chapter, drawn by pdf.js inside the app (works on phones, no download needed),
//   zoom, previous / next chapter, and the app remembers where the student stopped (localStorage eet_read).
// - Download PDF button for every part.
// - TEXT MODE (Dec 28): when the book is typed out in Supabase (SQL section 39, book_chapters), Contents lists the
//   text chapters and each one opens on its own page /read/chapter (clean text, no scans). The scanned pages are
//   are NOT offered once a book has text (user, Dec 29). Books not typed out yet work exactly as before.
// - DOWNLOADS (Dec 29): only staff (super admin, admin, tutors/teachers, tutorial directors and teachers) see
//   Download PDF / Open PDF. Students can read in the app but get no download link.
// Needs: npm install pdfjs-dist@4.10.38   and the worker file public/pdfjs/pdf.worker.min.js (same version).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'
import { LIT_TEXTS, LIT_BUCKET, findFiles, listLitFiles, canRead } from '../components/LiteratureLibrary'
import { FONT_CLASSES } from '../components/fonts'
import { useProfile } from '../components/useProfile'
import { usePresence } from '../components/presence'

type Ch = { t: string; p: number }          // p = first page (1-based, across all parts)
type PageRef = { d: number; n: number }      // document index + page number inside that document

const slug = (t: string) => t.replace(/^\s*the\s+/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20 }
const HEAD = /^\s*(chapter|act|scene|part|book|canto)\s+([0-9]{1,3}|[ivxlc]{1,7}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b[\s:.\-–—]*(.{0,60})/i
const tidy = (s: string) => s.replace(/\s+/g, ' ').trim()
const cap = (s: string) => s.toLowerCase().replace(/(^|\s|')\S/g, m => m.toUpperCase())

let pdfjsPromise: Promise<any> | null = null
const loadPdfjs = () => {
  if (!pdfjsPromise) pdfjsPromise = import('pdfjs-dist/legacy/build/pdf.mjs').then((m: any) => {
    m.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.js'
    return m
  })
  return pdfjsPromise
}

// one page, drawn only when it comes near the screen
function PdfPage({ doc, n, width, label }: { doc: any; n: number; width: number; label: string }) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ratio, setRatio] = useState(1.414)
  const [near, setNear] = useState(false)
  const [state, setState] = useState<'wait' | 'ok' | 'err'>('wait')
  useEffect(() => {
    const el = box.current; if (!el) return
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) setNear(true) }, { rootMargin: '900px 0px' })
    io.observe(el); return () => io.disconnect()
  }, [])
  useEffect(() => {
    if (!near || !doc || !width) return
    let alive = true, task: any = null
    ;(async () => {
      try {
        const page = await doc.getPage(n)
        const v1 = page.getViewport({ scale: 1 })
        if (!alive) return
        setRatio(v1.height / v1.width)
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        const vp = page.getViewport({ scale: (width / v1.width) * dpr })
        const c = canvas.current; if (!c) return
        c.width = Math.floor(vp.width); c.height = Math.floor(vp.height)
        task = page.render({ canvasContext: c.getContext('2d'), viewport: vp })
        await task.promise
        if (alive) setState('ok')
      } catch (e: any) { if (alive && e?.name !== 'RenderingCancelledException') setState('err') }
    })()
    return () => { alive = false; try { task?.cancel() } catch {} }
  }, [near, doc, n, width])
  return (
    <div ref={box} className="relative bg-white shadow-md mx-auto mb-3" style={{ width, height: width * ratio }}>
      <canvas ref={canvas} className="block w-full h-full" />
      {state !== 'ok' && <div className="absolute inset-0 flex items-center justify-center text-xs text-gray-400">{state === 'err' ? 'This page could not be shown' : 'Loading page…'}</div>}
      <span className="absolute bottom-1 right-2 text-[10px] text-gray-400">{label}</span>
    </div>
  )
}

export default function Reader() {
  const router = useRouter()
  const [title, setTitle] = useState('')
  const [err, setErr] = useState('')
  const [parts, setParts] = useState<{ name: string; url: string; dl: string }[]>([])
  const [docs, setDocs] = useState<any[]>([])
  const [pages, setPages] = useState<PageRef[]>([])
  const [chapters, setChapters] = useState<Ch[] | null>(null)
  const [finding, setFinding] = useState(false)
  const [cur, setCur] = useState<number | null>(null)     // chapter being read (null = contents)
  const [zoom, setZoom] = useState(1)
  const [wrapW, setWrapW] = useState(0)
  const wrap = useRef<HTMLDivElement>(null)
  const key = slug(title)
  usePresence(title ? `Reading ${title} 📖`.slice(0, 60) : '')
  const [user, setUser] = useState<any>(null)
  useEffect(() => { supabase.auth.getSession().then(({ data }: any) => setUser(data.session?.user || null), () => {}) }, [])
  const prof2 = useProfile(user)
  const canDownload = prof2.staff
  const [toc, setToc] = useState<{ no: number; title: string; words: number }[] | null>(null)   // null = still checking
  const textMode = !!toc?.length
  const wantPdf = toc !== null && !textMode
  const textMem = useMemo(() => { try { return JSON.parse(localStorage.getItem('eet_read_text') || '{}')[key] } catch { return null } }, [key])
  useEffect(() => {
    if (!key) return
    let alive = true
    // SPEED (Dec 29): the contents from the last visit show at once; the fresh list replaces them when it arrives
    let had = false
    try { const c = JSON.parse(localStorage.getItem('eet_book_' + key) || 'null'); if (Array.isArray(c?.toc) && c.toc.length) { setToc(c.toc); had = true } } catch {}
    supabase.rpc('book_toc', { p_slug: key }).then(({ data, error }: any) => {
      if (!alive) return
      if (!error && Array.isArray(data)) {
        setToc(data)
        try { const c = JSON.parse(localStorage.getItem('eet_book_' + key) || '{}') || {}; c.toc = data; localStorage.setItem('eet_book_' + key, JSON.stringify(c)) } catch {}
      } else if (!had) setToc([])
    }, () => { if (alive && !had) setToc([]) })
    return () => { alive = false }
  }, [key])
  const openText = (n: number, resume = false) => { try { sessionStorage.setItem('eet_toc_open', title) } catch {} ; router.push(`/read/chapter?text=${encodeURIComponent(title)}&ch=${n}${resume ? '&resume=1' : ''}`) }
  const info: any = LIT_TEXTS.find((x: any) => x.title === title) || {}

  // 1) which text, and its files + signed links
  useEffect(() => {
    supabase.auth.getSession().then(({ data }: any) => { if (!data.session?.user) router.push('/') })
    const t = new URLSearchParams(window.location.search).get('text') || ''
    const book: any = LIT_TEXTS.find((x: any) => x.title === t)
    if (!book) { router.replace('/literature'); return }
    setTitle(t)
    ;(async () => {
      try {
        const names = findFiles(book, await listLitFiles())
        if (!names.length) { setErr(`"${t}" has not been uploaded to the library yet.`); return }
        const store = supabase.storage.from(LIT_BUCKET)
        // SPEED (Dec 29): links are kept on the phone for 5 hours (they last 6). The same link also lets the
        // browser reuse the parts of the PDF it already downloaded.
        let saved: Record<string, any> = {}
        try { saved = JSON.parse(localStorage.getItem('eet_lit_urls') || '{}') } catch {}
        const out = await Promise.all(names.map(async (name: string) => {
          const c = saved[name]
          if (c && c.exp > Date.now() + 60 * 60e3) return { name, url: c.url, dl: c.dl || c.url }
          const [{ data }, { data: d2 }] = await Promise.all([
            store.createSignedUrl(name, 60 * 60 * 6),
            store.createSignedUrl(name, 60 * 60 * 6, { download: name.split('/').pop() }),
          ])
          const url = data?.signedUrl || store.getPublicUrl(name).data.publicUrl
          saved[name] = { url, dl: d2?.signedUrl || url, exp: Date.now() + 6 * 60 * 60e3 }
          return { name, url, dl: d2?.signedUrl || url }
        }))
        try { localStorage.setItem('eet_lit_urls', JSON.stringify(saved)) } catch {}
        setParts(out)
        // page counts from the last visit: the contents can show before the PDF has opened
        try {
          const pc = JSON.parse(localStorage.getItem('eet_lit_pages') || '{}')[names.join('|')]
          if (Array.isArray(pc) && pc.length === out.length) { const pg: PageRef[] = []; pc.forEach((n: number, i: number) => { for (let k = 1; k <= n; k++) pg.push({ d: i, n: k }) }); setPages(p => p.length ? p : pg) }
        } catch {}
      } catch { setErr('Could not open the library. Check your internet connection and try again.') }
    })()
  }, [router])

  // 2) open the PDFs with pdf.js
  useEffect(() => {
    if (!parts.length || !wantPdf || docs.length || !(canRead(title) || canDownload)) return
    let alive = true
    ;(async () => {
      try {
        const pdfjs = await loadPdfjs()
        // SPEED (Dec 29): pdf.js asks only for the bytes of the pages being shown (range requests), not the whole book
        const ds = await Promise.all(parts.map(p => pdfjs.getDocument({ url: p.url, disableAutoFetch: true, rangeChunkSize: 262144 }).promise))
        if (!alive) return
        const pg: PageRef[] = []
        ds.forEach((d, i) => { for (let n = 1; n <= d.numPages; n++) pg.push({ d: i, n }) })
        try { const all = JSON.parse(localStorage.getItem('eet_lit_pages') || '{}'); all[parts.map(p => p.name).join('|')] = ds.map(d => d.numPages); localStorage.setItem('eet_lit_pages', JSON.stringify(all)) } catch {}
        setDocs(ds); setPages(pg)
      } catch { if (alive) setErr('PDF') }
    })()
    return () => { alive = false }
  }, [parts, wantPdf, docs.length, title, canDownload])

  // 3) chapters: saved list -> headings in the text -> groups of 10 pages
  useEffect(() => {
    if (!pages.length || !key) return
    let alive = true
    const groups = (): Ch[] => {
      if (pages.length <= 12) return [{ t: pages.length === 1 ? 'The whole text' : `The whole text (${pages.length} pages)`, p: 1 }]
      const out: Ch[] = []
      for (let p = 1; p <= pages.length; p += 10) out.push({ t: `Pages ${p}–${Math.min(pages.length, p + 9)}`, p })
      return out
    }
    ;(async () => {
      try {
        const m: any = await fetch('/texts/chapters.json').then(r => r.ok ? r.json() : {}).catch(() => ({}))
        const saved = m?.[key]
        if (saved?.chapters?.length && Number(saved.pages) === pages.length) { if (alive) setChapters(saved.chapters); return }
      } catch {}
      const cacheKey = `eet_chap_${key}_${pages.length}`
      try { const c = JSON.parse(localStorage.getItem(cacheKey) || 'null'); if (Array.isArray(c) && c.length) { if (alive) setChapters(c); return } } catch {}
      if (pages.length <= 12) { setChapters(groups()); return }
      if (!docs.length) return            // the PDF is still opening (pages came from the last visit)
      setChapters(c => c || groups()); setFinding(true)
      let found: Ch[] = []
      let textPages = 0, lastAct = ''
      for (let i = 0; i < pages.length && alive; i++) {
        try {
          const page = await docs[pages[i].d].getPage(pages[i].n)
          const tc = await page.getTextContent()
          const lines: string[] = []
          let line = '', lastY: number | null = null
          for (const it of tc.items as any[]) {
            const y = Math.round(it.transform?.[5] ?? 0)
            if (lastY !== null && Math.abs(y - lastY) > 3) { if (tidy(line)) lines.push(tidy(line)); line = '' }
            line += it.str + (it.hasEOL ? ' ' : ''); lastY = y
          }
          if (tidy(line)) lines.push(tidy(line))
          if (lines.length) textPages++
          for (const l of lines.slice(0, 4)) {
            const h = l.match(HEAD)
            if (!h) continue
            const num = /^\d+$/.test(h[2]) ? h[2] : WORDS[h[2].toLowerCase()] ? String(WORDS[h[2].toLowerCase()]) : h[2].toUpperCase()
            const kind = h[1].toLowerCase()
            if (kind === 'act') lastAct = num
            const base = kind === 'scene' && lastAct ? `Act ${lastAct}, Scene ${num}` : `${cap(h[1])} ${num}`
            const label = `${base}${h[3] && !/^\d+$/.test(tidy(h[3])) ? ': ' + cap(tidy(h[3]).replace(/[.\s]+\d+$/, '')) : ''}`
            found.push({ t: label, p: i + 1, k: base } as any)   // tidied below (running headers, contents page)
            break
          }
        } catch {}
      }
      if (!alive) return
      // a contents page lists the headings first: for a heading found more than once, the LAST place is the real start
      {
        const runs: any[] = []
        for (const f of found as any[]) { const r = runs[runs.length - 1]; if (r && r.k === f.k && f.p - (r.last || r.p) <= 1) r.last = f.p; else runs.push({ ...f }) }
        const byKey = new Map<string, any>()
        for (const r of runs) byKey.set(r.k, r)
        found = Array.from(byKey.values()).sort((a, b) => a.p - b.p).map(r => ({ t: r.t, p: r.p }))
      }
      setFinding(false)
      // a heading on (almost) every page is a running header, not chapters
      if (found.length >= 2 && found.length < pages.length * 0.6 && textPages > pages.length / 3) {
        const list = found[0].p > 1 ? [{ t: 'Opening pages', p: 1 }, ...found] : found
        setChapters(list)
        try { localStorage.setItem(cacheKey, JSON.stringify(list)) } catch {}
      }
    })()
    return () => { alive = false }
  }, [pages, docs, key])

  // short texts (one group) open straight away; otherwise remember the last chapter
  const mem = useMemo(() => { try { return JSON.parse(localStorage.getItem('eet_read') || '{}')[key] } catch { return null } }, [key, cur])
  useEffect(() => { if (chapters && chapters.length === 1 && cur === null) setCur(0) }, [chapters, cur])
  const open = useCallback((i: number) => {
    setCur(i); window.scrollTo(0, 0)
    try { const all = JSON.parse(localStorage.getItem('eet_read') || '{}'); all[key] = { c: i, t: chapters?.[i]?.t, at: Date.now() }; localStorage.setItem('eet_read', JSON.stringify(all)) } catch {}
  }, [key, chapters])

  useEffect(() => {
    const measure = () => setWrapW(wrap.current?.clientWidth || 0)
    measure(); window.addEventListener('resize', measure); return () => window.removeEventListener('resize', measure)
  }, [cur])
  const pageW = Math.round(Math.min(Math.max(240, (wrapW || 384) - 24), 900) * zoom)

  const range = cur !== null && chapters ? [chapters[cur].p, (chapters[cur + 1]?.p || pages.length + 1) - 1] : [0, -1]
  const shown = pages.slice(Math.max(0, range[0] - 1), Math.max(0, range[1]))

  const Download = ({ small }: { small?: boolean }) => !canDownload ? null : (
    <div className={`flex flex-wrap gap-2 ${small ? '' : 'mt-3'}`}>
      {parts.map((p, i) => (
        <a key={p.name} href={p.dl} download className={`${small ? 'text-[11px] px-2.5 py-1.5' : 'text-xs px-3 py-2'} font-bold bg-[#D4AF37] text-[#0A2463] rounded-lg`}>⬇ Download PDF{parts.length > 1 ? ` (part ${i + 1})` : ''}</a>
      ))}
    </div>
  )

  // COMING SOON (Dec 29): full texts without a publisher's licence are closed to students (staff can still check them)
  if (title && !canRead(title) && prof2.loaded && !prof2.staff) {
    return (
      <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF] flex items-center justify-center p-4`}>
        <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 text-center border-t-4 border-[#D4AF37]">
          <p className="text-5xl">📖</p>
          <h1 className="font-black text-xl text-[#0A2463] mt-2">{title}: full text coming soon</h1>
          <p className="text-sm text-gray-600 mt-2">We are getting permission from the publisher to put the full text in the app. Meanwhile, the study guide covers the whole story, the characters, themes and key quotations.</p>
          <div className="flex flex-col gap-2 mt-5">
            <button onClick={() => router.push(`/summary?text=${encodeURIComponent(title)}`)} className="bg-[#7C3AED] text-white font-black py-3 rounded-xl">📝 Read the summary</button>
            <button onClick={() => router.push(`/text-practice?text=${encodeURIComponent(title)}`)} className="bg-[#D4AF37] text-[#0A2463] font-black py-3 rounded-xl">🎯 Practice questions</button>
            <button onClick={() => router.push('/literature')} className="border font-bold py-2.5 rounded-xl text-sm">← Back to Literature</button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#EEF1F8] pb-16`}>
      <div className="bg-[#0A2463] text-white px-3 py-3 sticky top-0 z-20 shadow-lg">
        <div className="max-w-4xl mx-auto flex items-center gap-2">
          <button onClick={() => cur !== null && chapters && chapters.length > 1 ? (setCur(null), window.scrollTo(0, 0)) : (window.history.length > 1 ? router.back() : router.push('/literature'))} className="font-bold text-sm shrink-0">← {cur !== null && chapters && chapters.length > 1 ? 'Contents' : 'Back'}</button>
          <p className="font-black text-sm flex-1 text-center truncate min-w-0">📖 {cur !== null && chapters ? chapters[cur].t : title}</p>
          {cur !== null && (
            <div className="flex items-center gap-1 shrink-0">
              <button aria-label="Smaller" onClick={() => setZoom(z => Math.max(0.6, +(z - 0.15).toFixed(2)))} className="w-8 h-8 rounded-lg bg-white/15 font-black">−</button>
              <button aria-label="Bigger" onClick={() => setZoom(z => Math.min(2.5, +(z + 0.15).toFixed(2)))} className="w-8 h-8 rounded-lg bg-white/15 font-black">+</button>
            </div>
          )}
        </div>
      </div>

      <div ref={wrap} className="max-w-4xl mx-auto px-3 mt-4">
        {err && err !== 'PDF' && !textMode && <div className="bg-white rounded-2xl p-5 shadow-sm border text-sm text-gray-700">{err}</div>}
        {err === 'PDF' && !textMode && (
          <div className="bg-white rounded-2xl p-5 shadow-sm border text-sm text-gray-700">
            <p className="font-bold">This phone could not show the book inside the app.</p>
            <p className="text-xs text-gray-500 mt-1">{canDownload ? "You can open it in your phone's PDF viewer or download it instead." : 'Please update Chrome (or open the app in Chrome) and try again.'}</p>
            <div className="flex flex-wrap gap-2 mt-3">{canDownload && parts.map((p, i) => <a key={p.name} href={p.url} target="_blank" rel="noreferrer" className="text-xs font-bold bg-[#0A2463] text-white px-3 py-2 rounded-lg">Open PDF{parts.length > 1 ? ` (part ${i + 1})` : ''}</a>)}</div>
            <Download />
          </div>
        )}

        {(!err || textMode) && cur === null && (
          <>
            <div className="bg-gradient-to-r from-[#0A2463] to-[#1E4DB5] text-white rounded-2xl p-5 border-b-4 border-[#D4AF37]">
              <p className="text-[#D4AF37] text-xs font-bold tracking-widest">{info.group === 'Use of English' ? 'USE OF ENGLISH • JAMB READING TEXT' : (info.group || 'LITERATURE').toUpperCase()}</p>
              <h1 className="text-xl font-black mt-1 break-words">{title}</h1>
              {info.author && <p className="text-white/80 text-xs mt-0.5">by {info.author}</p>}
              <p className="text-white/70 text-xs mt-2">{textMode ? `${toc!.some(c => /^study guide/i.test(c.title)) ? `Study guide by Erudite Elite Tutors (not the full text) · ${toc!.length} parts` : `${toc!.filter(c => /^(chapter|act)/i.test(c.title)).length || toc!.length} ${toc!.some(c => /^act/i.test(c.title)) ? 'scenes' : 'chapters'}`} · about ${Math.max(1, Math.round(toc!.reduce((a, c) => a + c.words, 0) / 200))} minutes of reading` : pages.length ? `${pages.length} pages` : 'Opening the book…'}</p>
              <div className="flex flex-wrap gap-2 mt-3">
                {textMode && textMem && toc!.some(c => c.no === textMem.c) && <button onClick={() => openText(textMem.c, true)} className="text-xs font-bold bg-white text-[#0A2463] px-3 py-2 rounded-lg">▶ Continue: {toc!.find(c => c.no === textMem.c)!.title}</button>}
                {textMode && !textMem && <button onClick={() => openText(toc![0].no)} className="text-xs font-bold bg-white text-[#0A2463] px-3 py-2 rounded-lg">▶ Start reading</button>}
                {!textMode && mem && chapters && chapters[mem.c] && <button onClick={() => open(mem.c)} className="text-xs font-bold bg-white text-[#0A2463] px-3 py-2 rounded-lg">▶ Continue: {chapters[mem.c].t}</button>}
                <button onClick={() => router.push(`/text-practice?text=${encodeURIComponent(title)}`)} className="text-xs font-bold bg-white/15 px-3 py-2 rounded-lg">🎯 Practice questions</button>
              </div>
              {parts.length > 0 && <Download />}
            </div>

            {textMode && (
              <div className="bg-white rounded-2xl p-4 mt-4 shadow-sm border">
                <p className="font-black text-[#0A2463] text-sm">Contents</p>
                <div className="mt-2 divide-y">
                  {toc!.map(c => {
                    const isCh = /^(chapter|act)/i.test(c.title)
                    const sc = c.title.match(/^act\s+(\d+),\s*scene\s+(\d+):\s*(.*)$/i)     // plays: "Act 1, Scene 2: A street"
                    const m = sc ? [c.title, `${sc[1]}.${sc[2]}`, sc[3]] : c.title.match(/^chapter\s+(\d+):\s*(.*)$/i)
                    return (
                      <button key={c.no} onClick={() => openText(c.no)} className="w-full text-left py-3 flex items-center gap-3 hover:bg-[#F5F7FF] rounded-lg px-2">
                        <span className={`w-8 h-8 shrink-0 rounded-full text-xs font-black flex items-center justify-center ${isCh ? 'bg-[#FFF8DC] border border-[#D4AF37] text-[#0A2463]' : 'bg-gray-100 text-gray-500'}`}>{m ? m[1] : '📄'}</span>
                        <span className="flex-1 min-w-0"><span className="block font-bold text-sm break-words">{m ? m[2] : c.title}</span><span className="block text-[11px] text-gray-500">{sc ? `Act ${sc[1]} · Scene ${sc[2]} · ` : m ? `Chapter ${m[1]} · ` : ''}{Math.max(1, Math.round(c.words / 200))} min read{textMem?.c === c.no ? ' · 📍 you stopped here' : ''}</span></span>
                        <span className="text-[#0A2463] font-black">›</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {!textMode && <div className="bg-white rounded-2xl p-4 mt-4 shadow-sm border">
              <p className="font-black text-[#0A2463] text-sm">Contents</p>
              {!chapters && <p className="text-xs text-gray-500 mt-2">Loading the chapters…</p>}
              {finding && <p className="text-[11px] text-gray-500 mt-1">Looking for the chapter headings in the book…</p>}
              <div className="mt-2 divide-y">
                {(chapters || []).map((c, i) => {
                  const end = (chapters![i + 1]?.p || pages.length + 1) - 1
                  return (
                    <button key={i} onClick={() => open(i)} className="w-full text-left py-3 flex items-center gap-3 hover:bg-[#F5F7FF] rounded-lg px-2">
                      <span className="w-8 h-8 shrink-0 rounded-full bg-[#FFF8DC] border border-[#D4AF37] text-[#0A2463] text-xs font-black flex items-center justify-center">{i + 1}</span>
                      <span className="flex-1 min-w-0"><span className="block font-bold text-sm break-words">{c.t}</span><span className="block text-[11px] text-gray-500">{end > c.p ? `Pages ${c.p}–${end}` : `Page ${c.p}`}</span></span>
                      <span className="text-[#0A2463] font-black">›</span>
                    </button>
                  )
                })}
              </div>
            </div>}
          </>
        )}

        {!err && cur !== null && chapters && (
          <>
            {/* zoomed pages scroll sideways inside this box (the page itself never scrolls sideways) */}
            <div className="overflow-x-auto -mx-3 px-3">
              {shown.map(pr => <PdfPage key={`${cur}-${pr.d}-${pr.n}-${pageW}`} doc={docs[pr.d]} n={pr.n} width={pageW} label={`${pages.indexOf(pr) + 1} / ${pages.length}`} />)}
            </div>
            <div className="flex gap-2 mt-4 max-w-xl mx-auto">
              <button disabled={cur === 0} onClick={() => open(cur - 1)} className="flex-1 bg-white border font-bold text-sm py-3 rounded-xl disabled:opacity-40">← Previous</button>
              {cur < chapters.length - 1
                ? <button onClick={() => open(cur + 1)} className="flex-1 bg-[#0A2463] text-white font-bold text-sm py-3 rounded-xl">Next →</button>
                : <button onClick={() => router.push(`/text-practice?text=${encodeURIComponent(title)}`)} className="flex-1 bg-[#D4AF37] text-[#0A2463] font-bold text-sm py-3 rounded-xl">Finished! Practise questions</button>}
            </div>
            {chapters.length > 1 && <p className="text-center text-[11px] text-gray-500 mt-2">{cur + 1} of {chapters.length}</p>}
            <div className="flex justify-center mt-3"><Download small /></div>
          </>
        )}
      </div>
    </div>
  )
}
