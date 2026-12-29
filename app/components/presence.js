'use client'
// WHO IS ONLINE + GAMES ACTIVITY (user, Dec 29; supabase-setup.sql section 40)
//  usePresence('Practising Physics')  -> tells the server "I am here, doing X" now and every 60 s while the page
//                                         is open and visible (Community > Online reads it with who_is_online()).
//  logGame('trivia', 'visit' | 'play') -> counts game visits and plays for the staff report (admin_game_report).
// Both are fire-and-forget: offline, signed out, or before the SQL is run they do nothing and never show an error.
import { useEffect } from 'react'
import { supabase } from '../../lib/supabase'

let lastPing = { at: 0, activity: '' }
async function ping(activity) {
  try {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    // the same activity is not sent again within 45 s (pages that mount twice, quick page changes)
    if (activity === lastPing.activity && Date.now() - lastPing.at < 45e3) return
    lastPing = { at: Date.now(), activity }
    const { data } = await supabase.auth.getSession()
    if (!data?.session?.user) return
    await supabase.rpc('ping_presence', { p_activity: String(activity || '').slice(0, 60) })
  } catch {}
}

export function usePresence(activity) {
  useEffect(() => {
    if (!activity) return
    ping(activity)
    const t = setInterval(() => ping(activity), 60e3)
    const vis = () => { if (document.visibilityState === 'visible') { lastPing.at = 0; ping(activity) } }
    document.addEventListener('visibilitychange', vis)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis) }
  }, [activity])
}

export function logGame(game, kind) {
  try {
    supabase.auth.getSession().then(({ data }) => {
      if (!data?.session?.user) return
      supabase.rpc('log_game', { p_game: game, p_kind: kind }).then(() => {}, () => {})
    }, () => {})
  } catch {}
}

// "just now", "3 min ago", "2 h ago"
export function seenAgo(iso, now = Date.now()) {
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000)
  if (s < 90) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  return `${Math.round(s / 3600)} h ago`
}
