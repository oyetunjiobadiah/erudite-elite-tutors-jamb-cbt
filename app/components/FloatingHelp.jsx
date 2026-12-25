'use client'
// Floating help button (user, Dec 24): a small 🤖 bubble on the dashboard, bottom-left by default.
// - Tap: a small card with 🤖 Ask Erudite AI (/tutor) and 💬 Talk to a human (/support); unread support replies show as a badge.
// - Drag: move it anywhere; when let go it snaps to the nearest LEFT or RIGHT edge (never stays in the middle),
//   keeping its height. The spot is remembered on this phone (localStorage eet_help_pos {side, y}).
// Rendered through a portal because the dashboard's root sits inside a transformed parent ('fixed' would not stick).
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'

const SIZE = 56, GAP = 12
const clampY = y => Math.min(Math.max(y, 72), window.innerHeight - SIZE - GAP)

export default function FloatingHelp({ userId }) {
  const router = useRouter()
  const [ready, setReady] = useState(false)
  const [open, setOpen] = useState(false)
  const [unread, setUnread] = useState(0)
  const [soon, setSoon] = useState(false)   // AI tutor switched off -> 'Coming soon' tag
  const [pos, setPos] = useState({ side: 'left', y: 0 })        // resting place
  const [drag, setDrag] = useState(null)                         // {x, y} while dragging
  const start = useRef(null)

  useEffect(() => {
    let saved = null
    try { saved = JSON.parse(localStorage.getItem('eet_help_pos') || 'null') } catch {}
    const y = saved && typeof saved.y === 'number' ? saved.y : window.innerHeight - SIZE - 16
    setPos({ side: saved?.side === 'right' ? 'right' : 'left', y: clampY(y) })
    setReady(true)
    const fit = () => setPos(p => ({ ...p, y: clampY(p.y) }))
    window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit)
  }, [])
  useEffect(() => {
    if (!userId) return
    supabase.from('support_threads').select('user_unread').eq('user_id', userId).maybeSingle()
      .then(({ data }) => setUnread(data?.user_unread || 0), () => {})
    supabase.rpc('my_ai_limits').then(({ data }) => setSoon(data?.active === false), () => {})
  }, [userId])
  useEffect(() => { ['/tutor', '/support'].forEach(p => { try { router.prefetch(p) } catch {} }) }, [router])
  if (!ready || typeof document === 'undefined') return null

  const restX = pos.side === 'left' ? GAP : window.innerWidth - SIZE - GAP
  const down = e => {
    const r = e.currentTarget.getBoundingClientRect()
    start.current = { px: e.clientX, py: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, moved: false }
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch {}
  }
  const move = e => {
    const s = start.current; if (!s) return
    if (!s.moved && Math.hypot(e.clientX - s.px, e.clientY - s.py) < 6) return
    s.moved = true; setOpen(false)
    setDrag({ x: Math.min(Math.max(e.clientX - s.dx, 0), window.innerWidth - SIZE), y: Math.min(Math.max(e.clientY - s.dy, 0), window.innerHeight - SIZE) })
  }
  const up = e => {
    const s = start.current; start.current = null
    if (!s) return
    if (!s.moved) { setOpen(o => !o); return }
    const x = e.clientX - s.dx + SIZE / 2
    const next = { side: x < window.innerWidth / 2 ? 'left' : 'right', y: clampY(e.clientY - s.dy) }
    setPos(next); setDrag(null)
    try { localStorage.setItem('eet_help_pos', JSON.stringify(next)) } catch {}
  }
  const go = p => { setOpen(false); router.push(p) }
  const left = drag ? drag.x : restX, top = drag ? drag.y : pos.y
  const above = top > window.innerHeight / 2                       // open the card above when the bubble is low on the screen

  return createPortal(
    <>
      {open && <div className="fixed inset-0 z-[55]" onClick={() => setOpen(false)} />}
      {open && (
        <div className="fixed z-[57] w-64 bg-white rounded-2xl shadow-2xl border overflow-hidden"
          style={{ [pos.side]: GAP, ...(above ? { bottom: window.innerHeight - top + 8 } : { top: top + SIZE + 8 }) }}>
          <button onClick={() => go('/tutor')} className="w-full text-left px-4 py-3 flex items-center gap-3 hover:bg-[#F5F7FF]">
            <span className="text-2xl">🤖</span><span><span className="block font-black text-sm text-[#0A2463]">Ask Erudite AI {soon && <span className="ml-1 align-middle text-[9px] font-black tracking-wider bg-[#D4AF37] text-[#0A2463] px-1.5 py-0.5 rounded-full">COMING SOON</span>}</span><span className="block text-[11px] text-gray-500">Explain a topic or solve a question</span></span>
          </button>
          <button onClick={() => go('/support')} className="w-full text-left px-4 py-3 flex items-center gap-3 border-t hover:bg-[#F5F7FF]">
            <span className="text-2xl">💬</span><span className="flex-1"><span className="block font-black text-sm text-[#0A2463]">Talk to a human</span><span className="block text-[11px] text-gray-500">Payments, account, anything else</span></span>
            {unread > 0 && <span className="bg-red-600 text-white text-[10px] font-black rounded-full px-2 py-0.5">{unread}</span>}
          </button>
          <p className="text-[10px] text-gray-400 px-4 py-1.5 border-t bg-[#F9FAFB]">Tip: drag the 🤖 button to move it.</p>
        </div>
      )}
      <button onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { start.current = null; setDrag(null) }}
        aria-label={open ? 'Close help' : 'Help: AI tutor and support (drag to move)'} aria-expanded={open}
        className="fixed z-[56] rounded-full text-white text-2xl shadow-xl flex items-center justify-center select-none touch-none"
        style={{ left, top, width: SIZE, height: SIZE, background: 'linear-gradient(135deg,#4338CA,#7C3AED)', transition: drag ? 'none' : 'left .25s ease, top .25s ease', cursor: drag ? 'grabbing' : 'pointer' }}>
        {open ? '✕' : '🤖'}
        {!open && unread > 0 && <span className="absolute -top-1 -right-1 bg-red-600 text-white text-[10px] font-black rounded-full min-w-5 h-5 px-1 flex items-center justify-center ring-2 ring-white">{unread}</span>}
      </button>
    </>, document.body)
}
