'use client'
// FREE PLAN LIMITS (user, Dec 17)
//  - every game: 3 free plays a day (word, speed, maths, blitz, climb, match, trivia round)
//  - Challenge a Friend: 1 game a day (hosting or joining; checked on the server in create/join/start_challenge)
//  - Premium (or staff / an active tutorial centre) = unlimited.
// The server keeps the count (supabase-setup.sql section 30: claim_game_play, my_free_limits). If the server
// cannot be reached (offline, or the SQL has not been run yet) the phone keeps its own count in localStorage eet_plays.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../../lib/supabase'
import { useNoBuy } from './playApp'
import { logGame } from './presence'

export const FREE_GAME_PLAYS = 3
export const FREE_CHALLENGES = 1
export const GAME_NAMES = {
  word: 'Word Challenge', speed: 'Speed CBT Challenge', maths: 'Maths Sprint', blitz: 'True or False Blitz',
  climb: "Scholar's Climb", match: 'Memory Match', trivia: 'Trivia Mania', challenge: 'Challenge a Friend',
}
const lagosDay = () => new Date(Date.now() + 3600e3).toISOString().slice(0, 10)
const readLocal = () => { try { const v = JSON.parse(localStorage.getItem('eet_plays') || 'null'); return v && v.day === lagosDay() ? v : { day: lagosDay(), g: {} } } catch { return { day: lagosDay(), g: {} } } }
const writeLocal = (v) => { try { localStorage.setItem('eet_plays', JSON.stringify(v)) } catch {} }

// Call when a game STARTS. Returns { ok, left }. Premium -> always ok.
export async function claimPlay(game, premium) {
  const r = await claimPlayInner(game, premium)
  if (r.ok) logGame(game, 'play')        // games activity report (section 40), Premium plays included
  return r
}
async function claimPlayInner(game, premium) {
  if (premium) return { ok: true, left: 99 }
  try {
    const { data, error } = await supabase.rpc('claim_game_play', { p_game: game })
    if (error) throw error
    const v = readLocal(); v.g[game] = data.used; writeLocal(v)
    return { ok: !!data.ok, left: data.left }
  } catch {
    const v = readLocal(); const used = v.g[game] || 0
    if (used >= FREE_GAME_PLAYS) return { ok: false, left: 0 }
    v.g[game] = used + 1; writeLocal(v)
    return { ok: true, left: FREE_GAME_PLAYS - used - 1 }
  }
}

// Today's counts for labels. Returns { premium, plays: {game: n}, challengesLeft } (null while loading)
export function useFreeLimits(premium, tick = 0) {
  const [lim, setLim] = useState(/** @type {any} */ (null))
  useEffect(() => {
    let live = true
    if (premium) { setLim({ premium: true, plays: {}, challengesLeft: 99 }); return }
    const local = readLocal()
    setLim({ premium: false, plays: local.g, challengesLeft: null })
    supabase.rpc('my_free_limits').then(({ data, error }) => {
      if (!live || error || !data) return
      setLim({ premium: !!data.premium, plays: data.plays || {}, challengesLeft: data.challenges_left })
    }, () => {})
    return () => { live = false }
  }, [premium, tick])
  return lim
}
export const playsLeft = (lim, game) => !lim || lim.premium ? null : Math.max(0, FREE_GAME_PLAYS - ((lim.plays || {})[game] || 0))

// small label under a Play button
export function PlaysLeft({ lim, game, dark = false }) {
  const n = playsLeft(lim, game)
  if (n == null) return null
  return <p className={`text-[11px] font-bold mt-1.5 ${n === 0 ? 'text-red-500' : dark ? 'text-white/70' : 'text-gray-500'}`}>{n === 0 ? '🔒 No free plays left today' : `🎮 ${n} of ${FREE_GAME_PLAYS} free plays left today`}</p>
}

// pop-up when the free plays are used up
export function LimitModal({ game, onClose, onPremium }) {
  const play = useNoBuy()   // Play Store app: no buy button (Google Play rule)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!game || !mounted) return null
  const isCh = game === 'challenge'
  return createPortal(
    <div className="fixed inset-0 z-[100] bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div className="w-full max-w-sm bg-white rounded-3xl overflow-hidden shadow-2xl text-center" onClick={e => e.stopPropagation()}>
        <div className="bg-gradient-to-br from-[#0A2463] to-[#6D28D9] text-white p-6">
          <p className="text-5xl">🔒</p>
          <p className="font-black text-lg mt-2">{isCh ? "You've used today's free challenge" : `You've used today's ${FREE_GAME_PLAYS} free plays`}</p>
          <p className="text-sm text-white/80 mt-1">{GAME_NAMES[game] || 'This game'}</p>
        </div>
        <div className="p-5 text-sm text-gray-600 space-y-2">
          <p>On the free plan you get <b>{FREE_GAME_PLAYS} plays of each game</b> and <b>{FREE_CHALLENGES} Challenge a Friend game</b> every day.</p>
          <p><b className="text-[#0A2463]">Premium</b> unlocks unlimited games, unlimited challenges and every lesson, flashcard and feature in the app.</p>
          {!play && onPremium && <button onClick={onPremium} className="w-full mt-3 bg-[#D4AF37] text-[#0A2463] font-black rounded-xl py-3">⭐ Get Premium</button>}
          <button onClick={onClose} className="w-full bg-[#F5F7FF] text-[#0A2463] font-bold rounded-xl py-3">Come back tomorrow</button>
        </div>
      </div>
    </div>, document.body)
}
