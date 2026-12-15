'use client'
// DRAWBOARD: on-screen marker for Teach Mode.
// <DrawBoard pageKey="Sets-3" />  pageKey = the lesson section, so each section keeps its own drawings.
// Tools: pen (7 colours, 3 sizes), highlighter, eraser, undo, clear. Works with mouse, touch and stylus.
// While no tool is active the board lets clicks pass through, so the lesson stays usable.
// Marks are pinned to the PAGE, not the screen: each point is stored with the page scroll added, and the board
// redraws as the page scrolls, so a highlight stays on the words it was drawn on (Dec 14 fix).
// <DrawBoard pageKey=".." startOpen={false} /> shows only the small '✏️ Marker' button until it is tapped (flashcards).
import { useEffect, useRef, useState } from 'react'

const COLORS = [
  { c: '#D4AF37', n: 'Gold' }, { c: '#EF4444', n: 'Red' }, { c: '#2563EB', n: 'Blue' }, { c: '#16A34A', n: 'Green' },
  { c: '#9333EA', n: 'Purple' }, { c: '#F97316', n: 'Orange' }, { c: '#111827', n: 'Black' },
]
const SIZES = [3, 6, 10]

export default function DrawBoard({ pageKey = 'default', startOpen = true }) {
  const canvas = useRef(null)
  const pages = useRef({})          // pageKey -> array of strokes
  const current = useRef(null)
  const [tool, setTool] = useState('none')   // none | pen | highlighter | eraser
  const [color, setColor] = useState(COLORS[0].c)
  const [size, setSize] = useState(SIZES[1])
  const [open, setOpen] = useState(startOpen)
  const [, bump] = useState(0)

  const strokes = () => (pages.current[pageKey] = pages.current[pageKey] || [])

  const drawStroke = (ctx, s) => {
    const pts = s.pts; if (!pts.length) return
    ctx.save()
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'
    ctx.globalCompositeOperation = s.tool === 'eraser' ? 'destination-out' : 'source-over'
    ctx.globalAlpha = s.tool === 'highlighter' ? 0.35 : 1
    ctx.strokeStyle = s.color; ctx.lineWidth = s.width
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1])
    if (pts.length === 1) ctx.lineTo(pts[0][0] + 0.1, pts[0][1] + 0.1)
    for (let i = 1; i < pts.length - 1; i++) {           // smooth curve through midpoints
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my)
    }
    if (pts.length > 1) ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1])
    ctx.stroke(); ctx.restore()
  }

  // page scroll offset: points are saved in page coordinates, drawn shifted back by the current scroll
  const scroll = () => [window.scrollX || 0, window.scrollY || 0]
  const prep = ctx => { const dpr = window.devicePixelRatio || 1; const [sx, sy] = scroll(); ctx.setTransform(dpr, 0, 0, dpr, -sx * dpr, -sy * dpr) }
  const redraw = () => {
    const cv = canvas.current; if (!cv) return
    const ctx = cv.getContext('2d')
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height)
    prep(ctx)
    strokes().forEach(s => drawStroke(ctx, s))
  }

  // Size the canvas to the window (sharp on retina screens) and redraw on resize / page change
  useEffect(() => {
    const fit = () => {
      const cv = canvas.current; if (!cv) return
      const dpr = window.devicePixelRatio || 1
      cv.width = window.innerWidth * dpr; cv.height = window.innerHeight * dpr
      cv.style.width = window.innerWidth + 'px'; cv.style.height = window.innerHeight + 'px'
      redraw()
    }
    let raf = 0
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; redraw() }) }
    fit(); window.addEventListener('resize', fit); window.addEventListener('scroll', onScroll, { passive: true })
    return () => { window.removeEventListener('resize', fit); window.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf) }
  }, [pageKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const k = e => { if (e.key === 'Escape') setTool('none'); if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo() } }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  })

  const pos = e => { const [sx, sy] = scroll(); return [e.clientX + sx, e.clientY + sy] }
  const down = e => {
    if (tool === 'none') return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const width = tool === 'highlighter' ? size * 3 + 8 : tool === 'eraser' ? size * 4 + 14 : size
    current.current = { tool, color, width, pts: [pos(e)] }
    strokes().push(current.current); redraw()
  }
  const move = e => {
    if (!current.current) return
    current.current.pts.push(pos(e))
    const ctx = canvas.current.getContext('2d')
    prep(ctx)
    if (current.current.tool === 'pen' || current.current.tool === 'eraser') drawStroke(ctx, { ...current.current, pts: current.current.pts.slice(-3) })
    else redraw()   // highlighter is see-through, so redraw to avoid dark overlaps
  }
  const up = () => { if (current.current) { current.current = null; redraw(); bump(x => x + 1) } }
  const undo = () => { strokes().pop(); redraw(); bump(x => x + 1) }
  const clear = () => { pages.current[pageKey] = []; redraw(); bump(x => x + 1) }

  const btn = (active, extra = '') => `h-10 min-w-10 px-2.5 rounded-xl flex items-center justify-center text-sm font-black transition-all ${active ? 'bg-white text-[#0A2463] shadow-lg scale-105 ring-2 ring-[#D4AF37]' : 'bg-white/10 text-white hover:bg-white/20'} ${extra}`

  return (
    <>
      <canvas
        ref={canvas}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} onPointerCancel={up}
        className="fixed inset-0 z-[60]"
        style={{ pointerEvents: tool === 'none' ? 'none' : 'auto', touchAction: tool === 'none' ? 'auto' : 'none', cursor: tool === 'eraser' ? 'cell' : tool === 'none' ? 'default' : 'crosshair' }}
      />
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[70] max-w-[96vw]">
        {open ? (
          <div className="flex items-center gap-1.5 flex-wrap justify-center px-3 py-2 rounded-2xl shadow-2xl border border-white/20 backdrop-blur-xl" style={{ background: 'linear-gradient(135deg, rgba(10,36,99,0.92), rgba(30,77,181,0.88) 55%, rgba(147,51,234,0.85))' }}>
            <button title="Pen" onClick={() => setTool(tool === 'pen' ? 'none' : 'pen')} className={btn(tool === 'pen')}>✏️</button>
            <button title="Highlighter" onClick={() => setTool(tool === 'highlighter' ? 'none' : 'highlighter')} className={btn(tool === 'highlighter')}>🖍️</button>
            <button title="Eraser" onClick={() => setTool(tool === 'eraser' ? 'none' : 'eraser')} className={btn(tool === 'eraser')}>🧽</button>
            <span className="w-px h-7 bg-white/25 mx-0.5" />
            {COLORS.map(x => (
              <button key={x.c} title={x.n} onClick={() => { setColor(x.c); if (tool === 'none' || tool === 'eraser') setTool('pen') }}
                className={`w-7 h-7 rounded-full transition-all ${color === x.c && tool !== 'eraser' ? 'ring-[3px] ring-white scale-110' : 'ring-1 ring-white/40 hover:scale-110'}`}
                style={{ background: `radial-gradient(circle at 35% 30%, #ffffffaa, ${x.c} 45%)` }} />
            ))}
            <span className="w-px h-7 bg-white/25 mx-0.5" />
            {SIZES.map(sz => (
              <button key={sz} title={`Size ${sz}`} onClick={() => setSize(sz)} className={btn(size === sz, 'w-10')}>
                <span className="rounded-full bg-current" style={{ width: sz + 3, height: sz + 3 }} />
              </button>
            ))}
            <span className="w-px h-7 bg-white/25 mx-0.5" />
            <button title="Undo (Ctrl+Z)" onClick={undo} disabled={!strokes().length} className={btn(false, 'disabled:opacity-40')}>↶</button>
            <button title="Clear this page" onClick={clear} disabled={!strokes().length} className={btn(false, 'disabled:opacity-40 text-xs')}>🗑 Clear</button>
            <button title={tool === 'none' ? 'Drawing is off' : 'Stop drawing (Esc)'} onClick={() => setTool('none')} className={btn(tool === 'none', 'text-xs')}>{tool === 'none' ? '👆 Pointer' : '✋ Stop'}</button>
            <button title="Hide toolbar" onClick={() => { setOpen(false); setTool('none') }} className={btn(false, 'text-xs')}>▾</button>
          </div>
        ) : (
          <button onClick={() => setOpen(true)} className="px-4 py-2.5 rounded-full text-white font-black text-sm shadow-2xl border border-white/30" style={{ background: 'linear-gradient(135deg, #D4AF37, #EF4444 50%, #9333EA)' }}>✏️ Marker</button>
        )}
      </div>
    </>
  )
}
