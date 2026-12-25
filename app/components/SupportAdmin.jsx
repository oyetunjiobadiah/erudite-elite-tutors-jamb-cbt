'use client'
// Admin > 💬 Support: the live-chat inbox (SQL section 38). Staff (teacher/admin/super_admin) see every student's
// conversation, newest first, with unread counts; open one, reply (the student gets a notice), mark solved / reopen.
// Refreshes every 10 s while open.
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'

const when = d => new Date(d).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const err = e => String(e?.message || e || 'Something went wrong').replace(/^.*?ERROR:\s*/, '')

// AI Tutor switch (admins): on = students can ask; off = 'Coming soon' screen. Daily questions for free / Premium. (SQL 38b)
function AiTutorSwitch() {
  const [r, setR] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  useEffect(() => { supabase.rpc('admin_ai_rules').then(({ data, error }) => { if (error) setMsg('Run AI-TUTOR-ADMIN-SWITCH.sql in Supabase to use this switch.'); else setR({ active: data.active !== false, free: Number(data.free ?? 3), premium: Number(data.premium ?? 15) }) }, () => {}) }, [])
  const save = async (next) => {
    setBusy(true); setMsg('')
    const { data, error } = await supabase.rpc('admin_set_ai_rules', { p_active: next.active, p_free: next.free, p_premium: next.premium })
    if (error) setMsg('❌ ' + err(error)); else { setR({ active: data.active, free: data.free, premium: data.premium }); setMsg(data.active ? '✅ AI Tutor is ON. Students can ask questions now.' : '✅ AI Tutor is OFF. Students see "Coming soon".') }
    setBusy(false)
  }
  if (!r) return msg ? <div className="bg-white rounded-2xl border p-4 mb-4 text-xs text-gray-600">🤖 {msg}</div> : null
  return (
    <div className="bg-white rounded-2xl border p-4 mb-4">
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex-1 min-w-[200px]"><p className="font-black text-[#0A2463]">🤖 AI Tutor</p>
          <p className="text-[11px] text-gray-500">{r.active ? 'ON: students can ask questions (uses your Claude credit).' : 'OFF: students see a "Coming soon" screen. Nothing is charged.'}</p></div>
        <button role="switch" aria-checked={r.active} disabled={busy} onClick={() => save({ ...r, active: !r.active })}
          className={`relative w-16 h-9 rounded-full transition-colors disabled:opacity-50 ${r.active ? 'bg-green-600' : 'bg-gray-300'}`}>
          <span className={`absolute top-1 w-7 h-7 bg-white rounded-full shadow transition-all ${r.active ? 'left-8' : 'left-1'}`} />
        </button>
        <span className={`text-xs font-black ${r.active ? 'text-green-700' : 'text-gray-500'}`}>{r.active ? 'ON' : 'OFF'}</span>
      </div>
      <div className="flex items-end gap-3 flex-wrap mt-3">
        <label className="text-[11px] font-bold text-gray-600">Free questions / day<input type="number" min={0} max={100} value={r.free} onChange={e => setR({ ...r, free: Math.max(0, Number(e.target.value) || 0) })} className="block w-24 border rounded-lg px-2 py-1.5 text-sm mt-1" /></label>
        <label className="text-[11px] font-bold text-gray-600">Premium questions / day<input type="number" min={0} max={500} value={r.premium} onChange={e => setR({ ...r, premium: Math.max(0, Number(e.target.value) || 0) })} className="block w-24 border rounded-lg px-2 py-1.5 text-sm mt-1" /></label>
        <button disabled={busy} onClick={() => save(r)} className="bg-[#0A2463] text-white font-black px-4 py-2 rounded-lg text-xs disabled:opacity-40">Save limits</button>
      </div>
      {msg && <p className="text-xs font-bold text-[#0A2463] mt-2">{msg}</p>}
    </div>
  )
}

export default function SupportAdmin({ isAdmin = false }) {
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
    <>{isAdmin && <AiTutorSwitch />}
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
    </>
  )
}
