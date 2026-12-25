'use client'
// AI TUTOR: /tutor   (or /tutor?ctx=<question text> from Corrections "Ask Erudite AI")
// Students chat with "Erudite AI" (Claude, via app/api/tutor). Answers stream in and render maths with MathText.
// Daily allowance (SQL section 38): free 3 questions a day, Premium 15. Out of questions -> Get Premium / Talk to a human.
// The chat is kept on this phone only (localStorage eet_tutor_chat, newest 40 messages, per account via deviceOwner).
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'
import { FONT_CLASSES, DISPLAY } from '../components/fonts'
import MathText from '../components/MathText'
import { useNoBuy } from '../components/playApp'

type Msg = { role: 'user' | 'assistant', content: string }
const KEY = 'eet_tutor_chat'
const STARTERS = [
  'Explain how to solve quadratic equations by completing the square',
  'What is the difference between mitosis and meiosis?',
  'How do I balance a redox equation?',
  'Give me 3 tips for the Use of English paper',
  'Explain elasticity of demand with an example',
  'What are the types of federalism?',
]
const readChat = (): Msg[] => { try { const c = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(c) ? c : [] } catch { return [] } }

export default function TutorPage() {
  const router = useRouter()
  const noBuy = useNoBuy()
  const [user, setUser] = useState<any>(null)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [lim, setLim] = useState<any>(null)
  const [out, setOut] = useState(false)
  const [ctx, setCtx] = useState('')
  const end = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    setMsgs(readChat())
    try { const c = new URLSearchParams(window.location.search).get('ctx'); if (c) { setCtx(c.slice(0, 3000)); setText('Please explain this question to me.') } } catch {}
    supabase.auth.getSession().then(({ data }: any) => { if (!data.session?.user) router.push('/'); else setUser(data.session.user) })
  }, [router])
  const loadLim = () => supabase.rpc('my_ai_limits').then(({ data }: any) => { if (data) { setLim(data); setOut(data.left <= 0) } }, () => {})
  useEffect(() => { if (user) loadLim() }, [user])
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(msgs.slice(-40))) } catch {}; end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [msgs])

  const send = async (q?: string) => {
    const question = (q ?? text).trim()
    if (!question || busy) return
    const history: Msg[] = [...msgs, { role: 'user', content: question }]
    setMsgs([...history, { role: 'assistant', content: '' }]); setText(''); setBusy(true)
    const put = (s: string) => setMsgs(m => { const c = [...m]; c[c.length - 1] = { role: 'assistant', content: s }; return c })
    try {
      const { data } = await supabase.auth.getSession()
      const res = await fetch('/api/tutor', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token || ''}` }, body: JSON.stringify({ messages: history, context: ctx || undefined }) })
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({}))
        if (j.error === 'limit') { setOut(true); setMsgs(history.slice(0, -1)); setText(question); loadLim(); setBusy(false); return }
        put('⚠️ ' + (j.error || 'Could not reach the AI tutor. Check your internet and try again.'))
      } else {
        const left = res.headers.get('x-ai-left'); if (left != null) setLim((l: any) => ({ ...(l || {}), left: Number(left), limit: Number(res.headers.get('x-ai-limit') || l?.limit) }))
        const rd = res.body.getReader(), dec = new TextDecoder(); let acc = ''
        for (;;) { const { done, value } = await rd.read(); if (done) break; acc += dec.decode(value, { stream: true }); put(acc) }
        if (!acc.trim()) put('⚠️ No answer came back. Please try again.')
        setCtx('')
      }
    } catch { put('⚠️ You seem to be offline. The AI tutor needs internet.') }
    loadLim()   // a failed answer gives the question back: show the true count
    setBusy(false); setTimeout(() => box.current?.focus(), 50)
  }
  const clear = () => { if (confirm('Clear this chat?')) { setMsgs([]); setCtx('') } }

  return (
    <div className={`${FONT_CLASSES} min-h-[100dvh] bg-[#F5F7FF] flex flex-col`}>
      <div className="text-white px-4 py-3 sticky top-0 z-20 shadow-lg" style={{ background: 'linear-gradient(120deg,#0A2463,#4338CA 60%,#7C3AED)' }}>
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <button onClick={() => router.push('/dashboard')} className="font-bold text-sm">←</button>
          <div className="flex-1 min-w-0"><p className="font-black text-lg" style={DISPLAY}>🤖 Erudite AI Tutor</p>
            <p className="text-[11px] text-white/80">{lim?.active === false ? 'Coming soon' : lim ? (lim.staff ? 'Staff: unlimited' : `${lim.left} of ${lim.limit} questions left today${lim.premium ? ' (Premium)' : ''}`) : 'Ask anything about your JAMB subjects'}</p></div>
          {msgs.length > 0 && lim?.active !== false && <button onClick={clear} className="text-xs font-bold bg-white/15 border border-white/30 rounded-lg px-2.5 py-1.5">Clear</button>}
          <button onClick={() => router.push('/support')} className="text-xs font-black bg-[#D4AF37] text-[#0A2463] rounded-lg px-2.5 py-1.5 whitespace-nowrap">💬 Human</button>
        </div>
      </div>

      {lim && lim.active === false ? (
        // COMING SOON (user, Dec 24): shown while app_meta ai_rules.active = false (switch it on in Supabase, no redeploy)
        <div className="flex-1 max-w-3xl w-full mx-auto px-4 py-10 flex flex-col items-center text-center">
          <div className="w-24 h-24 rounded-3xl flex items-center justify-center text-5xl shadow-xl" style={{ background: 'linear-gradient(135deg,#4338CA,#7C3AED)' }}>🤖</div>
          <span className="mt-6 inline-block text-xs font-black tracking-widest bg-[#D4AF37] text-[#0A2463] px-3 py-1 rounded-full">COMING SOON</span>
          <h1 className="mt-3 text-2xl sm:text-3xl font-black text-[#0A2463]" style={DISPLAY}>Erudite AI Tutor is almost here</h1>
          <p className="mt-3 text-sm sm:text-base text-gray-600 max-w-md">Soon you can ask any JAMB question and get a clear, step-by-step explanation in seconds, any time of day. We'll let you know as soon as it's ready.</p>
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3 w-full max-w-xl text-left">
            {[['🧮', 'Step-by-step working', 'Maths, Physics, Chemistry and more'], ['💡', 'Explain any question', 'Straight from your corrections'], ['⚡', 'Answers in seconds', 'Day or night']].map(([i, t, d]) => (
              <div key={t} className="bg-white border rounded-2xl p-3"><p className="text-xl">{i}</p><p className="font-black text-sm text-[#0A2463] mt-1">{t}</p><p className="text-[11px] text-gray-500">{d}</p></div>))}
          </div>
          <p className="mt-8 text-sm text-gray-600">Need help right now?</p>
          <button onClick={() => router.push('/support')} className="mt-2 bg-[#0A2463] text-white font-black px-5 py-3 rounded-xl">💬 Talk to a human</button>
        </div>
      ) : (<>
      <div className="flex-1 max-w-3xl w-full mx-auto px-3 py-4 space-y-3">
        {msgs.length === 0 && (
          <div className="bg-white rounded-2xl border p-5">
            <p className="font-black text-[#0A2463] text-lg" style={DISPLAY}>Hi{user?.user_metadata?.full_name ? ' ' + String(user.user_metadata.full_name).split(' ')[0] : ''}! 👋</p>
            <p className="text-sm text-gray-600 mt-1">Ask me to explain a topic, solve a question step by step, or check your working. I follow the JAMB syllabus.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-4">{STARTERS.map(s => <button key={s} onClick={() => send(s)} disabled={busy || out} className="text-left text-sm bg-[#F5F7FF] border rounded-xl px-3 py-2.5 text-[#0A2463] font-semibold disabled:opacity-50">{s}</button>)}</div>
            <p className="text-[11px] text-gray-400 mt-4">AI can make mistakes. Check important facts with your notes or tutor. Chats are kept on this phone only.</p>
          </div>
        )}
        {ctx && <div className="bg-[#FFF8DC] border border-[#D4AF37] rounded-xl p-3 text-xs text-[#5c4500]"><b>About this question:</b> <span className="whitespace-pre-wrap break-words">{ctx.slice(0, 300)}{ctx.length > 300 ? '…' : ''}</span> <button onClick={() => setCtx('')} className="underline ml-1">remove</button></div>}
        {msgs.map((m, i) => (
          <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[88%] rounded-2xl px-4 py-3 text-[15px] leading-relaxed shadow-sm break-words ${m.role === 'user' ? 'bg-[#0A2463] text-white rounded-br-md whitespace-pre-wrap' : 'bg-white border text-[#14213D] rounded-bl-md'}`}>
              {m.role === 'user' ? m.content : m.content ? m.content.split(/\n{2,}/).map((p, j) => <div key={j} className="mb-2 last:mb-0 whitespace-pre-wrap"><MathText text={p} /></div>)
                : <span className="inline-flex gap-1 py-1"><span className="w-2 h-2 rounded-full bg-gray-400 animate-bounce" /><span className="w-2 h-2 rounded-full bg-gray-400 animate-bounce [animation-delay:150ms]" /><span className="w-2 h-2 rounded-full bg-gray-400 animate-bounce [animation-delay:300ms]" /></span>}
            </div>
          </div>
        ))}
        {out && (
          <div className="bg-white rounded-2xl border-2 border-[#D4AF37] p-4 text-center">
            <p className="font-black text-[#0A2463]">You've used today's {lim?.limit ?? ''} questions</p>
            <p className="text-xs text-gray-600 mt-1">{lim?.premium ? 'Your questions come back tomorrow.' : `Free plan: ${lim?.free_limit ?? 3} a day. Premium gets ${lim?.premium_limit ?? 15} a day.`}</p>
            <div className="flex gap-2 justify-center mt-3 flex-wrap">
              {!lim?.premium && !noBuy && <button onClick={() => router.push('/payment')} className="bg-[#D4AF37] text-[#0A2463] font-black px-4 py-2 rounded-lg text-sm">⭐ Get Premium</button>}
              <button onClick={() => router.push('/support')} className="bg-white border font-bold px-4 py-2 rounded-lg text-sm text-[#0A2463]">💬 Talk to a human</button>
            </div>
          </div>
        )}
        <div ref={end} className="h-2" />
      </div>

      <div className="sticky bottom-0 bg-white border-t px-3 py-3">
        <div className="max-w-3xl mx-auto flex gap-2 items-end">
          <textarea ref={box} value={text} onChange={e => setText(e.target.value)} rows={1} maxLength={2000} disabled={out}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
            placeholder={out ? 'No questions left today' : 'Ask a question…'} aria-label="Your question"
            className="flex-1 min-w-0 resize-none border rounded-xl px-3 py-2.5 text-[15px] max-h-40 disabled:bg-gray-50" />
          <button onClick={() => send()} disabled={busy || out || !text.trim()} className="bg-[#0A2463] text-white font-black px-4 py-2.5 rounded-xl disabled:opacity-40">{busy ? '…' : 'Send'}</button>
        </div>
      </div>
      </>)}
    </div>
  )
}
