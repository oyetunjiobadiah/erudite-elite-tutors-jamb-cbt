'use client'
// ALL LEVELS (Phase O) at /levels: the full XP ladder, where the student is now, what each level needs,
// and how XP is earned. Linked from the streak card (Home) and the badges panel (My Progress).
import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'   // keeps students logged in when offline
import { FONT_CLASSES, DISPLAY } from '../components/fonts'
import { useProfile } from '../components/useProfile'
import { useStreak, useMounted, computeBadges, LEVEL_LIST, XP_RULES } from '../components/Engage'

export default function LevelsPage() {
  const router = useRouter()
  const [user, setUser] = useState<any>(null)
  const [results, setResults] = useState<any[]>([])
  const prof = useProfile(user)
  const streak = useStreak()
  const mounted = useMounted()
  useEffect(() => {
    supabase.auth.getSession().then(({ data }: any) => { const u = data.session?.user; if (!u) router.push('/'); else setUser(u) })
    try { setResults(JSON.parse(localStorage.getItem('eet_results') || '[]')) } catch {}
  }, [router])
  const b = useMemo(() => mounted ? computeBadges({ results, streak, profile: prof.profile }) : computeBadges({ results: [], profile: null, local: false }), [mounted, results, streak, prof.profile])
  const cur = b.level.n - 1

  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF] pb-16`}>
      <div className="bg-[#0A2463] text-white px-4 py-4 sticky top-0 z-20 shadow-lg">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-2">
          <p className="font-black text-lg" style={DISPLAY}>🪜 All Levels</p>
          <button onClick={() => router.push('/dashboard')} className="bg-white/10 border border-white/30 px-3 py-1.5 rounded-lg text-xs font-bold">← Dashboard</button>
        </div>
      </div>
      <div className="max-w-2xl mx-auto px-4 mt-4 space-y-4">
        <div className="rounded-2xl p-5 text-white shadow-xl border-b-4 border-[#D4AF37] bg-gradient-to-br from-[#0A2463] to-[#6D28D9]">
          <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">YOU ARE ON LEVEL {b.level.n} OF {LEVEL_LIST.length}</p>
          <p className="font-black text-3xl mt-1" style={DISPLAY}>{LEVEL_LIST[cur]?.icon} {b.level.name}</p>
          <p className="text-sm text-white/80">{b.xp.toLocaleString()} XP so far</p>
          <div className="w-full h-3 rounded-full bg-white/15 mt-3 overflow-hidden"><div className="h-3 rounded-full" style={{ width: `${b.level.pct}%`, background: 'linear-gradient(90deg,#F5D76E,#D4AF37)' }} /></div>
          <p className="text-xs text-white/80 mt-1">{b.level.next ? `${(Number(b.level.to) - b.xp).toLocaleString()} XP more to reach ${b.level.next}` : 'You reached the top level. Legendary!'}</p>
        </div>

        <div className="bg-white rounded-2xl shadow p-4">
          <p className="font-black text-[#0A2463]" style={DISPLAY}>The ladder</p>
          <div className="mt-3 space-y-2">
            {[...LEVEL_LIST].map((l, i) => ({ l, i })).reverse().map(({ l, i }) => {
              const done = i < cur, here = i === cur
              const need = Math.max(0, l.xp - b.xp)
              return (
                <div key={l.name} className={`flex items-center gap-3 rounded-xl p-3 border ${here ? 'border-[#D4AF37] bg-[#FFFBEA] ring-2 ring-[#D4AF37]/40' : done ? 'border-green-200 bg-green-50' : 'border-gray-100 bg-gray-50'}`}>
                  <span className={`w-12 h-12 rounded-2xl flex items-center justify-center text-2xl shrink-0 ${done || here ? 'bg-white shadow' : 'bg-gray-200 grayscale opacity-60'}`}>{l.icon}</span>
                  <div className="flex-1 min-w-0">
                    <p className={`font-black break-words ${done || here ? 'text-[#0A2463]' : 'text-gray-500'}`}>Level {i + 1}: {l.name}</p>
                    <p className="text-[11px] text-gray-500">{l.tag}</p>
                    <p className="text-[11px] font-bold text-gray-600">{l.xp.toLocaleString()} XP</p>
                  </div>
                  <span className={`shrink-0 max-w-[6.5rem] text-center leading-tight text-[10px] font-black rounded-full px-2 py-1 ${here ? 'bg-[#D4AF37] text-[#0A2463]' : done ? 'bg-green-600 text-white' : 'bg-gray-200 text-gray-600'}`}>
                    {here ? 'YOU ARE HERE' : done ? '✓ Reached' : `🔒 ${need.toLocaleString()} XP to go`}
                  </span>
                </div>
              )
            })}
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow p-4">
          <p className="font-black text-[#0A2463]" style={DISPLAY}>How to earn XP</p>
          <div className="mt-2 divide-y">
            {XP_RULES.map(([what, xp]) => (
              <div key={String(what)} className="flex items-center justify-between gap-3 py-2">
                <p className="text-sm text-gray-700">{what}</p>
                <span className="text-xs font-black bg-[#0A2463] text-[#F5D76E] rounded-full px-2.5 py-1 whitespace-nowrap">+{xp} XP</span>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-gray-500 mt-2">You have earned {b.earned} of {b.list.length} badges. <a href="/my-progress" className="font-black text-[#0A2463] underline">See my badges</a></p>
        </div>
      </div>
    </div>
  )
}
