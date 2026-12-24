'use client'
// Admin > 💬 Support: the live-chat inbox (SQL section 38). Staff (teacher/admin/super_admin) see every student's
// conversation, newest first, with unread counts; open one, reply (the student gets a notice), mark solved / reopen.
// Refreshes every 10 s while open.
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'

const when = d => new Date(d).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const err = e => String(e?.message || e || 'Something went wrong').replace(/^.*?ERROR:\s*/, '')

export default function SupportAdmin() {
  const [filter, setFilter] = useState('open')
  const [list, setList] = useState(null)
  const [cur, setCur] = useState(null)
  const [msgs, setMsgs] = useState([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const end = useRef(null)
  const loadList = useCallback(async () => {
    const { data, error } = await supabase.rpc('support_inbox', { p_status: filter })
    if (error) { setMsg('Support chat is not set up yet: run section 38 of supabase-setup.sql.'); setList([]); return }
    setList(data || [])
  }, [filter])
  const loadMsgs = useCallback(async (t) => {
    if (!t) return
    const { data } = await supabase.from('support_messages').select('*').eq('thread_id', t.id).order('id').limit(500)
    setMsgs(data || [])
    if (t.staff_unread) supabase.rpc('read_support', { p_thread: t.id }).then(() => {}, () => {})
  }, [])
  useEffect(() => { loadList(); const i = setInterval(() => { loadList(); if (cur) loadMsgs(cur) }, 10000); return () => clearInterval(i) }, [loadList, loadMsgs, cur])
  useEffect(() => { if (cur) loadMsgs(cur) }, [cur, loadMsgs])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [msgs.length])
  const reply = async () => {
    const b = text.trim(); if (!b || !cur) return
    setBusy(true); setMsg('')
    const { error } = await supabase.rpc('send_support_message', { p_body: b, p_thread: cur.id })
    if (error) setMsg('❌ ' + err(error)); else { setText(''); await loadMsgs(cur); loadList() }
    setBusy(false)
  }
  const setStatus = async (s) => { const { error } = await supabase.rpc('set_support_status', { p_thread: cur.id, p_status: s }); if (error) setMsg('❌ ' + err(error)); else { setCur({ ...cur, status: s }); loadList() } }
  const unread = (list || []).reduce((a, t) => a + (t.staff_unread || 0), 0)

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-4 [&>*]:min-w-0">
      <div className={`bg-white rounded-2xl border p-3 ${cur ? 'hidden lg:block' : ''}`}>
        <div className="flex items-center gap-2"><p className="font-black text-[#0A2463] flex-1">💬 Conversations{unread ? ` · ${unread} unread` : ''}</p></div>
        <div className="flex gap-1 mt-2">{[['open', 'Open'], ['closed', 'Solved'], ['all', 'All']].map(([k, l]) => <button key={k} onClick={() => setFilter(k)} className={`px-3 py-1.5 rounded-lg text-xs font-bold ${filter === k ? 'bg-[#0A2463] text-white' : 'bg-[#F5F7FF]'}`}>{l}</button>)}</div>
        {msg && !cur && <p className="text-xs text-red-600 font-bold mt-2">{msg}</p>}
        <div className="mt-2 divide-y max-h-[70vh] overflow-y-auto">
          {list === null ? <p className="text-xs text-gray-500 p-2">Loading…</p> : !list.length ? <p className="text-xs text-gray-500 p-2">No conversations here.</p> : list.map(t => (
            <button key={t.id} onClick={() => setCur(t)} className={`w-full text-left p-2.5 rounded-lg ${cur?.id === t.id ? 'bg-[#EEF2FF]' : 'hover:bg-[#F5F7FF]'}`}>
              <div className="flex items-center gap-2"><p className="font-bold text-sm text-[#0A2463] flex-1 break-words">{t.name || 'Student'}</p>{t.staff_unread > 0 && <span className="bg-red-600 text-white text-[10px] font-black rounded-full px-2">{t.staff_unread}</span>}</div>
              <p className="text-[11px] text-gray-500 truncate">{t.last_text}</p><p className="text-[10px] text-gray-400">{when(t.last_at)}</p>
            </button>))}
        </div>
      </div>
      {cur ? (
        <div className="bg-white rounded-2xl border flex flex-col min-h-[60vh]">
          <div className="p-3 border-b flex items-center gap-2 flex-wrap">
            <button onClick={() => setCur(null)} className="lg:hidden text-sm font-bold">←</button>
            <div className="flex-1 min-w-[160px]"><p className="font-black text-[#0A2463] break-words">{cur.name}</p><p className="text-[11px] text-gray-500 [overflow-wrap:anywhere]">{[cur.email, cur.phone].filter(Boolean).join(' · ')}</p></div>
            {cur.status === 'open' ? <button onClick={() => setStatus('closed')} className="text-xs font-bold px-3 py-1.5 rounded-lg bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]">✓ Mark solved</button>
              : <button onClick={() => setStatus('open')} className="text-xs font-bold px-3 py-1.5 rounded-lg border">Reopen</button>}
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2 max-h-[60vh]">
            {msgs.map(m => (
              <div key={m.id} className={`flex ${m.from_staff ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-2xl px-3 py-2 ${m.from_staff ? 'bg-[#0A2463] text-white' : 'bg-[#F5F7FF] border'}`}>
                  <p className="text-sm whitespace-pre-wrap break-words">{m.body}</p><p className={`text-[10px] mt-0.5 ${m.from_staff ? 'text-white/60' : 'text-gray-400'}`}>{when(m.created_at)}</p>
                </div>
              </div>))}
            <div ref={end} />
          </div>
          {msg && <p className="text-xs font-bold text-red-600 px-3">{msg}</p>}
          <div className="p-3 border-t flex gap-2 items-end">
            <textarea value={text} onChange={e => setText(e.target.value)} rows={2} maxLength={2000} placeholder="Type your reply…" className="flex-1 min-w-0 border rounded-xl px-3 py-2 text-sm resize-none"
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); reply() } }} />
            <button onClick={reply} disabled={busy || !text.trim()} className="bg-[#0A2463] text-white font-black px-4 py-2 rounded-xl text-sm disabled:opacity-40">Reply</button>
          </div>
        </div>
      ) : <div className="hidden lg:flex bg-white rounded-2xl border items-center justify-center text-sm text-gray-500 min-h-[40vh]">Choose a conversation</div>}
    </div>
  )
}
