'use client'
// HELP & SUPPORT (live chat with the Erudite team): /support
// One conversation per student (SQL section 38, support_threads/messages). Admins and teachers answer in Admin > Support;
// the student gets a notice and sees the reply here (checks every 6 s while open). Also links to the AI tutor and WhatsApp.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'
import { FONT_CLASSES, DISPLAY } from '../components/fonts'

const when = (d: string) => new Date(d).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const WHATSAPP = 'https://wa.me/2349115199457?text=' + encodeURIComponent('Hello Erudite TestHub support, I need help with the app.')

export default function SupportPage() {
  const router = useRouter()
  const [user, setUser] = useState<any>(null)
  const [thread, setThread] = useState<any>(null)
  const [msgs, setMsgs] = useState<any[] | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => { supabase.auth.getSession().then(({ data }: any) => { if (!data.session?.user) router.push('/'); else setUser(data.session.user) }) }, [router])
  const load = useCallback(async () => {
    if (!user) return
    const t = await supabase.from('support_threads').select('*').eq('user_id', user.id).maybeSingle()
    if (t.error) { setErr('Live chat is not set up yet. Please use WhatsApp for now.'); setMsgs([]); return }
    setThread(t.data)
    if (!t.data) { setMsgs([]); return }
    const m = await supabase.from('support_messages').select('*').eq('thread_id', t.data.id).order('id').limit(500)
    setMsgs(m.data || [])
    if (t.data.user_unread) supabase.rpc('read_support').then(() => {}, () => {})
  }, [user])
  useEffect(() => { load(); const i = setInterval(() => { if (document.visibilityState === 'visible') load() }, 6000); return () => clearInterval(i) }, [load])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [msgs?.length])

  const send = async () => {
    const b = text.trim(); if (!b || busy) return
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('send_support_message', { p_body: b })
    if (error) setErr(String(error.message || 'Could not send.').replace(/^.*?ERROR:\s*/, ''))
    else { setText(''); await load() }
    setBusy(false)
  }

  return (
    <div className={`${FONT_CLASSES} min-h-[100dvh] bg-[#F5F7FF] flex flex-col`}>
      <div className="bg-[#0A2463] text-white px-4 py-3 sticky top-0 z-20 shadow-lg">
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <button onClick={() => router.back()} className="font-bold text-sm">←</button>
          <div className="flex-1 min-w-0"><p className="font-black text-lg" style={DISPLAY}>💬 Help &amp; Support</p><p className="text-[11px] text-[#D4AF37] font-bold">Chat with the Erudite TestHub team</p></div>
          <button onClick={() => router.push('/tutor')} className="text-xs font-black bg-white/15 border border-white/30 rounded-lg px-2.5 py-1.5 whitespace-nowrap">🤖 AI Tutor</button>
        </div>
      </div>
      <div className="flex-1 max-w-3xl w-full mx-auto px-3 py-4 space-y-3">
        <div className="bg-white rounded-2xl border p-4 text-sm text-gray-700">
          <p className="font-black text-[#0A2463]">How can we help?</p>
          <p className="mt-1">Write to us about payments, your account, your tutorial or anything not working. A member of the team replies here, usually within a few hours (8 am – 8 pm). You get a notification when we reply.</p>
          <p className="mt-2 text-xs">For a quick answer to a subject question, ask the <button onClick={() => router.push('/tutor')} className="font-bold text-[#4338CA] underline">AI Tutor</button>. Urgent? <a href={WHATSAPP} target="_blank" rel="noreferrer" className="font-bold text-[#128C7E] underline">WhatsApp us</a>.</p>
        </div>
        {msgs === null ? <p className="text-center text-sm text-gray-500">Loading…</p> : msgs.map(m => (
          <div key={m.id} className={`flex ${m.from_staff ? 'justify-start' : 'justify-end'}`}>
            <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 shadow-sm ${m.from_staff ? 'bg-white border rounded-bl-md' : 'bg-[#0A2463] text-white rounded-br-md'}`}>
              {m.from_staff && <p className="text-[10px] font-black text-[#B8860B] tracking-widest">ERUDITE SUPPORT</p>}
              <p className="text-[15px] whitespace-pre-wrap break-words">{m.body}</p>
              <p className={`text-[10px] mt-1 ${m.from_staff ? 'text-gray-400' : 'text-white/60'}`}>{when(m.created_at)}</p>
            </div>
          </div>
        ))}
        {thread?.status === 'closed' && <p className="text-center text-xs text-gray-500">This conversation was marked as solved. Write again any time to reopen it.</p>}
        {err && <p className="text-center text-xs font-bold text-red-600">{err}</p>}
        <div ref={end} className="h-2" />
      </div>
      <div className="sticky bottom-0 bg-white border-t px-3 py-3">
        <div className="max-w-3xl mx-auto flex gap-2 items-end">
          <textarea value={text} onChange={e => setText(e.target.value)} rows={2} maxLength={2000} placeholder="Type your message…" aria-label="Your message"
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
            className="flex-1 min-w-0 resize-none border rounded-xl px-3 py-2.5 text-[15px]" />
          <button onClick={send} disabled={busy || !text.trim()} className="bg-[#0A2463] text-white font-black px-4 py-2.5 rounded-xl disabled:opacity-40">{busy ? '…' : 'Send'}</button>
        </div>
      </div>
    </div>
  )
}
