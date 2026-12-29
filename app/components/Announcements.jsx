'use client'
// Phase I: NOTIFICATIONS for students and staff.
//   NotificationBell  - 🔔 in the dashboard header with an unread count; opens a panel with
//                       ⏰ Reminders (worked out on the phone: Monthly Assessment today/tomorrow, live class now / later today,
//                          Premium ending within 7 days or just ended),
//                       📢 Announcements (table announcements, supabase-setup.sql section 15; opening the panel marks them read),
//                       🔔 Account updates (table notices, section 9 - the same ones AccountPopups shows once).
//   AnnouncementCard  - the newest unread announcements on Dashboard Home.
// Everything fails quietly (offline / SQL not run yet): the bell then shows reminders only.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '../../lib/supabase'
import { PushToggle } from './pwa'
import { premiumActive } from './useProfile'
import { monthInfo } from './MonthlyMock'
import { isPlayApp } from './playApp'
import { monthPeriod, monthKeyOf, practisedToday } from './Wrapped'

const DISPLAY = { fontFamily: 'var(--font-display), Georgia, serif' }
const ago = (d) => {
  const s = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return Math.floor(s / 60) + ' min ago'
  if (s < 86400) return Math.floor(s / 3600) + ' h ago'
  if (s < 7 * 86400) return Math.floor(s / 86400) + ' d ago'
  return new Date(d).toLocaleDateString([], { day: 'numeric', month: 'short' })
}
const timeOf = (d) => new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const today = () => new Date().toISOString().slice(0, 10)
const readSeen = () => { try { const v = JSON.parse(localStorage.getItem('eet_seen_rem') || '{}'); return v.day === today() ? v.keys || [] : [] } catch { return [] } }
const writeSeen = (keys) => { try { localStorage.setItem('eet_seen_rem', JSON.stringify({ day: today(), keys })) } catch {} }

// Reminders the phone can work out by itself (no server needed)
export function computeReminders({ prof, live = /** @type {any[]} */ ([]), upcoming = /** @type {any[]} */ ([]) } = {}) {
  const out = []
  const now = new Date()
  const mi = monthInfo(now)
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  if (mi.isOpen) out.push({ key: 'monthly-' + mi.key, icon: '📝', title: `The ${mi.label} Monthly Assessment is open today`, body: 'One attempt only. It closes at midnight.', go: '/leaderboard' })
  else if (tomorrow >= mi.start) out.push({ key: 'monthly-eve-' + mi.key, icon: '📝', title: 'Monthly Assessment is tomorrow', body: `The ${mi.label} paper opens at 12:00 midnight and closes at the end of the day.`, go: '/leaderboard' })
  live.slice(0, 2).forEach(c => out.push({ key: 'live-' + c.id, icon: '🔴', title: `Live class now: ${c.title}`, body: [c.centres?.name, c.subject, c.topic].filter(Boolean).join(' • '), url: c.meeting_url }))
  upcoming.filter(c => new Date(c.starts_at).getTime() - Date.now() < 24 * 3600e3).slice(0, 2)
    .forEach(c => out.push({ key: 'soon-' + c.id, icon: '🗓️', title: `Class at ${timeOf(c.starts_at)}: ${c.title}`, body: [c.centres?.name, c.subject, c.topic].filter(Boolean).join(' • ') }))
  // MONTHLY WRAPPED nudge (Dec 29): not practised today yet -> one reminder a day
  try {
    if (!prof?.staff && !practisedToday()) {
      const p = monthPeriod(monthKeyOf(Date.now()))
      const left = Math.max(1, Math.ceil((p.end - Date.now()) / 864e5))
      out.push({ key: 'mwrap-' + new Date(Date.now() + 3600e3).toISOString().slice(0, 10), icon: '📅', title: `Practise today to grow your ${p.short} Wrapped`, body: `${left} day${left === 1 ? '' : 's'} left before it unlocks. Every question counts!`, go: '/practice' })
    }
  } catch {}
  const pu = prof?.profile?.premium_until
  if (pu && !prof?.staff) {
    const days = Math.ceil((new Date(pu).getTime() - Date.now()) / 86400000)
    if (days > 0 && days <= 7) out.push({ key: 'prem-' + pu.slice(0, 10), icon: '⏰', title: `Your Premium ends in ${days} day${days === 1 ? '' : 's'}`, body: 'Renew now and the new year is added on.', go: '/payment' })
    else if (days <= 0 && days > -14 && !premiumActive(prof?.profile) && !prof?.premium) out.push({ key: 'prem-end-' + pu.slice(0, 10), icon: '⚠️', title: 'Your Premium has ended', body: 'Renew to unlock the full notes and flashcards again.', go: '/payment' })
  }
  return out
}

export function useNotifications(user, prof, liveInfo = {}) {
  const [anns, setAnns] = useState([])
  const [reads, setReads] = useState(new Set())
  const [notices, setNotices] = useState([])
  const [seenRem, setSeenRem] = useState([])
  const [mounted, setMounted] = useState(false)   // the clock is read only in the browser (Next.js prerender rule)
  useEffect(() => setMounted(true), [])
  const load = useCallback(async () => {
    if (!user?.id) return
    setSeenRem(readSeen())
    try {
      const nowIso = new Date().toISOString()
      const a = await supabase.from('announcements').select('*').order('created_at', { ascending: false }).limit(40)
      if (!a.error && Array.isArray(a.data)) {
        // the policy shows my own posts even before/after their dates; only show live ones in the bell
        setAnns(a.data.filter(x => x.starts_at <= nowIso && (!x.expires_at || x.expires_at > nowIso)))
        const r = await supabase.from('announcement_reads').select('announcement_id').eq('user_id', user.id)
        if (!r.error && Array.isArray(r.data)) setReads(new Set(r.data.map(x => x.announcement_id)))
      }
    } catch {}
    try {
      const n = await supabase.from('notices').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(20)
      if (!n.error && Array.isArray(n.data)) setNotices(n.data)
    } catch {}
  }, [user?.id])
  useEffect(() => { load(); const t = setInterval(load, 5 * 60000); return () => clearInterval(t) }, [load])

  const reminders = useMemo(() => mounted ? computeReminders({ prof, live: liveInfo.live, upcoming: liveInfo.upcoming }).filter(r => !(isPlayApp() && r.go === '/payment')) : [],  // Play Store app: no renew reminders
    [mounted, prof?.profile?.premium_until, prof?.staff, prof?.premium, liveInfo.live, liveInfo.upcoming]) // eslint-disable-line react-hooks/exhaustive-deps
  const sorted = useMemo(() => [...anns].sort((x, y) => (y.pinned - x.pinned) || (new Date(y.created_at) - new Date(x.created_at))), [anns])
  const unreadAnns = sorted.filter(a => !reads.has(a.id))
  const newRem = reminders.filter(r => !seenRem.includes(r.key))
  const unread = unreadAnns.length + newRem.length

  const markRead = async (ids) => {
    const todo = ids.filter(id => !reads.has(id))
    if (!todo.length || !user?.id) return
    setReads(s => new Set([...s, ...todo]))
    try { await supabase.from('announcement_reads').upsert(todo.map(id => ({ announcement_id: id, user_id: user.id })), { onConflict: 'announcement_id,user_id', ignoreDuplicates: true }) } catch {}
  }
  const markAll = () => {
    markRead(sorted.map(a => a.id))
    const keys = [...new Set([...seenRem, ...reminders.map(r => r.key)])]
    setSeenRem(keys); writeSeen(keys)
  }
  return { anns: sorted, reads, unreadAnns, notices, reminders, unread, markRead, markAll, reload: load }
}

const openLink = (router, link) => {
  if (!link) return
  if (link.startsWith('/')) router?.push(link)
  else window.open(link, '_blank', 'noopener,noreferrer')
}

export function NotificationBell({ n, router }) {
  const [open, setOpen] = useState(false)
  const [snapshot, setSnapshot] = useState(new Set())
  const show = () => { setSnapshot(new Set(n.reads)); setOpen(true); n.markAll() }
  return (
    <>
      <button onClick={show} aria-label={`Notifications${n.unread ? `, ${n.unread} new` : ''}`} className="relative w-10 h-10 rounded-full bg-white/10 border border-white/20 flex items-center justify-center text-lg">
        <span aria-hidden>🔔</span>
        {n.unread > 0 && <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-red-600 text-white text-[11px] font-black flex items-center justify-center border-2 border-[#0A2463]">{n.unread > 9 ? '9+' : n.unread}</span>}
      </button>
      {open && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[60] bg-black/40 flex justify-end" onClick={() => setOpen(false)}>
          <div className="bg-[#F5F7FF] w-full max-w-md h-full overflow-y-auto shadow-2xl text-gray-800" onClick={e => e.stopPropagation()} role="dialog" aria-label="Notifications">
            <div className="bg-[#0A2463] text-white px-4 py-4 flex items-center justify-between sticky top-0 z-10">
              <p className="font-black text-lg" style={DISPLAY}>🔔 Notifications</p>
              <button onClick={() => setOpen(false)} className="text-sm font-bold bg-white/15 rounded-lg px-3 py-1.5">Close</button>
            </div>
            <div className="p-4 space-y-5">
              <PushToggle compact />
              {n.reminders.length > 0 && (
                <section>
                  <p className="text-[11px] font-black tracking-widest text-gray-500 mb-2">⏰ REMINDERS</p>
                  <div className="space-y-2">{n.reminders.map(r => (
                    <div key={r.key} className="bg-[#FFF8DC] border border-[#D4AF37] rounded-xl p-3 flex gap-3">
                      <span className="text-xl" aria-hidden>{r.icon}</span>
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-sm text-[#0A2463]">{r.title}</p>
                        {r.body && <p className="text-xs text-gray-600 mt-0.5">{r.body}</p>}
                        {(r.go || r.url) && <button onClick={() => { setOpen(false); r.url ? window.open(r.url, '_blank', 'noopener,noreferrer') : router?.push(r.go) }} className="mt-2 text-xs font-black bg-[#0A2463] text-white rounded-lg px-3 py-1.5">{r.url ? 'Join now' : 'Open'}</button>}
                      </div>
                    </div>))}</div>
                </section>
              )}
              <section>
                <p className="text-[11px] font-black tracking-widest text-gray-500 mb-2">📢 ANNOUNCEMENTS</p>
                {!n.anns.length ? <p className="text-sm text-gray-500">No announcements yet.</p> : (
                  <div className="space-y-2">{n.anns.map(a => {
                    const isNew = !snapshot.has(a.id)
                    return (
                      <div key={a.id} className={`bg-white rounded-xl p-3 border ${isNew ? 'border-[#0A2463] shadow' : ''}`}>
                        <div className="flex items-start gap-2">
                          <p className="flex-1 font-bold text-sm text-[#0A2463]">{a.pinned && '📌 '}{a.title}</p>
                          {isNew && <span className="text-[10px] font-black bg-red-600 text-white rounded-full px-2 py-0.5">NEW</span>}
                        </div>
                        {a.body && <p className="text-sm text-gray-700 mt-1 whitespace-pre-line break-words">{a.body}</p>}
                        <div className="flex items-center gap-2 mt-2">
                          <p className="flex-1 text-[11px] text-gray-400">{a.audience === 'centre' ? '🏫 Your tutorial • ' : ''}{ago(a.created_at)}</p>
                          {a.link && <button onClick={() => { setOpen(false); openLink(router, a.link) }} className="text-xs font-black bg-[#D4AF37] text-[#0A2463] rounded-lg px-3 py-1.5">Open</button>}
                        </div>
                      </div>)
                  })}</div>
                )}
              </section>
              {n.notices.length > 0 && (
                <section>
                  <p className="text-[11px] font-black tracking-widest text-gray-500 mb-2">🔔 ACCOUNT UPDATES</p>
                  <div className="space-y-2">{n.notices.map(x => (
                    <div key={x.id} className="bg-white rounded-xl p-3 border">
                      <p className="font-bold text-sm">{x.title}</p>
                      {x.body && <p className="text-xs text-gray-600 mt-0.5">{x.body}</p>}
                      <p className="text-[11px] text-gray-400 mt-1">{ago(x.created_at)}</p>
                    </div>))}</div>
                </section>
              )}
            </div>
          </div>
        </div>, document.body)}
    </>
  )
}

// Newest unread announcements on Dashboard Home (pinned first, at most 2)
export function AnnouncementCard({ n, router }) {
  const list = n.unreadAnns.slice(0, 2)
  if (!list.length) return null
  return (
    <div className="mt-4 space-y-2">{list.map(a => (
      <div key={a.id} className="rounded-2xl p-4 bg-white border-l-4 border-[#D4AF37] shadow flex flex-col sm:flex-row sm:items-start gap-3">
        <span className="text-2xl hidden sm:block" aria-hidden>📢</span>
        <div className="flex-1 min-w-0">
          <p className="text-[10px] font-black tracking-widest text-[#D4AF37]">{a.audience === 'centre' ? 'FROM YOUR TUTORIAL' : 'ANNOUNCEMENT'}{a.pinned ? ' • 📌 PINNED' : ''}</p>
          <p className="font-black text-[#0A2463]">{a.title}</p>
          {a.body && <p className="text-sm text-gray-700 mt-1 whitespace-pre-line break-words line-clamp-4">{a.body}</p>}
        </div>
        <div className="flex gap-2 shrink-0">
          {a.link && <button onClick={() => { n.markRead([a.id]); openLink(router, a.link) }} className="text-xs font-black bg-[#0A2463] text-white rounded-lg px-3 py-2">Open</button>}
          <button onClick={() => n.markRead([a.id])} className="text-xs font-bold border rounded-lg px-3 py-2">Got it</button>
        </div>
      </div>))}</div>
  )
}
