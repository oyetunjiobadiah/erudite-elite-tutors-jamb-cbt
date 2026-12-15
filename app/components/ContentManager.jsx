'use client'
// Phase G: CONTENT tab of the Admin / Tutor Dashboard (staff: teacher, admin, super_admin).
//  ❓ Questions        - see every question of a topic (built-in + added in the app), add new ones, edit, hide / delete,
//                        with a live preview (MathText + Diagram) and optional picture upload.
//  📥 Bulk import      - paste or upload a JSON array in the app's question format; every question is checked first.
//  📎 Notes & handouts - extra notes, PDF / image handouts and links per topic (shown in the Learning Portal).
// Data: supabase-setup.sql section 13 (question_bank_extra, question_edits, topic_resources, Storage bucket 'content').
// The built-in files in /public/questions are never changed: hides and edits are stored separately and applied when loading.
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import MathText from './MathText'
import Diagram from './Diagram'
import { SUBJECTS, TOPICS } from '../data/topics'
import { qKey, loadContent } from './contentStore'

const DISPLAY = { fontFamily: 'var(--font-display), Georgia, serif' }
const L = ['A', 'B', 'C', 'D', 'E']
const MAX_MB = 20
const inputCls = 'w-full border rounded-lg px-3 py-2 text-sm outline-none focus:border-[#0A2463] bg-white'
const btn = (c = 'bg-[#0A2463] text-white') => `px-3 py-1.5 rounded-lg text-xs font-bold ${c} disabled:opacity-40`
const safeName = (n) => String(n || 'file').toLowerCase().replace(/[^a-z0-9.\-]+/g, '-').slice(-80)
const topicMatch = (qTopic, topic) => (qTopic || '').toLowerCase().includes(topic.toLowerCase())

async function uploadFile(file, folder) {
  if (!file) return { error: 'Choose a file' }
  if (file.size > MAX_MB * 1024 * 1024) return { error: `File is bigger than ${MAX_MB} MB` }
  const path = `${folder}/${Date.now()}-${safeName(file.name)}`
  const { error } = await supabase.storage.from('content').upload(path, file, { contentType: file.type || undefined, upsert: false })
  if (error) return { error: error.message }
  const { data } = supabase.storage.from('content').getPublicUrl(path)
  return { url: data?.publicUrl }
}

// Check one question in the app's format. Returns an error message or '' when fine.
export function checkQuestion(q, subject) {
  if (!q || typeof q !== 'object') return 'not a question object'
  if (!String(q.question || '').trim()) return 'question text is empty'
  if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 5) return 'needs 2 to 5 options'
  if (q.options.some(o => !String(o ?? '').trim())) return 'an option is empty'
  if (!Number.isInteger(q.correct) || q.correct < 0 || q.correct >= q.options.length) return '"correct" must be 0 (A) to ' + (q.options.length - 1)
  const topics = TOPICS[subject] || []
  if (!q.topic || !topics.some(t => topicMatch(q.topic, t))) return `topic "${q.topic || ''}" is not a ${subject} topic`
  if (q.diagram !== undefined && q.diagram !== null && (typeof q.diagram !== 'object' || !q.diagram.type)) return 'diagram must be an object with a "type"'
  return ''
}

function Picker({ subject, setSubject, topic, setTopic, allTopics }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      <select value={subject} onChange={e => { setSubject(e.target.value); setTopic('') }} className={inputCls}>
        {SUBJECTS.map(s => <option key={s.name} value={s.name}>{s.icon} {s.name}</option>)}
      </select>
      <select value={topic} onChange={e => setTopic(e.target.value)} className={inputCls}>
        <option value="">{allTopics ? 'All topics' : 'Choose a topic'}</option>
        {(TOPICS[subject] || []).map(t => <option key={t} value={t}>{t}</option>)}
      </select>
    </div>
  )
}

// ---------------- question form (add / edit) ----------------
function QuestionForm({ subject, initial, onCancel, onSave, folder }) {
  const [q, setQ] = useState(() => ({
    topic: initial?.topic || '', question: initial?.question || '', options: initial?.options?.length ? [...initial.options] : ['', '', '', ''],
    correct: initial?.correct ?? 0, explanation: initial?.explanation || '',
  }))
  const [diagramText, setDiagramText] = useState(initial?.diagram && initial.diagram.type !== 'image' ? JSON.stringify(initial.diagram, null, 1) : '')
  const [image, setImage] = useState(initial?.image_url || (initial?.diagram?.type === 'image' ? initial.diagram.src : ''))
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const topics = TOPICS[subject] || []
  const topicOk = topics.some(t => topicMatch(q.topic, t))
  const topicValue = topicOk ? (topics.find(t => t === q.topic) || q.topic) : ''

  let diagram = null, diagramErr = ''
  if (diagramText.trim()) { try { diagram = JSON.parse(diagramText); if (!diagram?.type) diagramErr = 'The diagram needs a "type"' } catch { diagramErr = 'Diagram is not valid JSON' } }
  const preview = { ...q, diagram: diagram || (image ? { type: 'image', src: image, alt: 'Question figure' } : null) }

  const setOpt = (i, v) => setQ(x => ({ ...x, options: x.options.map((o, k) => k === i ? v : o) }))
  const pickImage = async (f) => {
    if (!f) return
    if (!/^image\//.test(f.type)) { setMsg('Choose a picture (PNG / JPG)'); return }
    setBusy(true); setMsg('Uploading picture...')
    const r = await uploadFile(f, folder)
    setBusy(false)
    if (r.error) setMsg('❌ ' + r.error); else { setImage(r.url); setMsg('Picture added.') }
  }
  const save = async () => {
    const out = { ...q, question: q.question.trim(), options: q.options.map(o => o.trim()), explanation: q.explanation.trim() }
    const err = checkQuestion(out, subject) || diagramErr
    if (err) { setMsg('❌ ' + err); return }
    setBusy(true); setMsg('Saving...')
    const res = await onSave({ ...out, diagram: diagram || null, image_url: diagram ? null : (image || null) })
    setBusy(false)
    if (res) setMsg('❌ ' + res)
  }

  return (
    <div className="border-2 border-[#D4AF37] rounded-2xl p-4 bg-[#FFFDF5]">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-2">
          <label className="text-xs font-bold text-gray-600">Topic</label>
          <select value={topicValue} onChange={e => setQ(x => ({ ...x, topic: e.target.value }))} className={inputCls}>
            <option value="">Choose a topic</option>
            {topics.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
          <label className="text-xs font-bold text-gray-600">Question <span className="font-normal text-gray-400">(maths between $ signs, e.g. $x^2 + 3x$)</span></label>
          <textarea value={q.question} onChange={e => setQ(x => ({ ...x, question: e.target.value }))} rows={3} className={inputCls} placeholder="Type the question" />
          <label className="text-xs font-bold text-gray-600">Options <span className="font-normal text-gray-400">(tick the correct one)</span></label>
          {q.options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <input type="radio" name="correct" checked={q.correct === i} onChange={() => setQ(x => ({ ...x, correct: i }))} aria-label={`Option ${L[i]} is correct`} className="w-4 h-4 accent-green-600" />
              <span className="font-black text-sm w-4">{L[i]}</span>
              <input value={o} onChange={e => setOpt(i, e.target.value)} className={inputCls} placeholder={`Option ${L[i]}`} />
              {q.options.length > 2 && <button type="button" onClick={() => setQ(x => ({ ...x, options: x.options.filter((_, k) => k !== i), correct: x.correct === i ? 0 : x.correct > i ? x.correct - 1 : x.correct }))} className="text-red-600 font-black px-1" aria-label={`Remove option ${L[i]}`}>✕</button>}
            </div>
          ))}
          {q.options.length < 5 && <button type="button" onClick={() => setQ(x => ({ ...x, options: [...x.options, ''] }))} className="text-xs font-bold text-[#0A2463] underline">+ Add option {L[q.options.length]}</button>}
          <label className="text-xs font-bold text-gray-600 block">Explanation / working <span className="font-normal text-gray-400">(shown in corrections - make it full and clear)</span></label>
          <textarea value={q.explanation} onChange={e => setQ(x => ({ ...x, explanation: e.target.value }))} rows={4} className={inputCls} placeholder="Explain why the answer is correct, step by step" />
          <label className="text-xs font-bold text-gray-600 block">Picture (optional)</label>
          <div className="flex items-center gap-2 flex-wrap">
            <label className={btn('bg-white border text-[#0A2463] cursor-pointer')}>📷 {image ? 'Change picture' : 'Upload picture'}<input type="file" accept="image/*" className="hidden" onChange={e => pickImage(e.target.files?.[0])} /></label>
            {image && <button type="button" onClick={() => setImage('')} className={btn('bg-red-50 text-red-700')}>Remove picture</button>}
          </div>
          <details className="text-xs">
            <summary className="font-bold text-gray-600 cursor-pointer">Advanced: diagram code (JSON, see Diagram.jsx types)</summary>
            <textarea value={diagramText} onChange={e => setDiagramText(e.target.value)} rows={4} className={`${inputCls} font-mono text-xs mt-1`} placeholder='{"type":"venn2","a":"A","b":"B","both":"3"}' />
            {diagramErr && <p className="text-red-600 font-bold">{diagramErr}</p>}
          </details>
        </div>
        <div>
          <p className="text-xs font-bold text-gray-600 mb-1">Preview (as students will see it)</p>
          <div className="bg-white border rounded-xl p-3">
            <p className="text-[11px] font-bold text-[#D4AF37]">{subject}{q.topic ? ` • ${q.topic}` : ''}</p>
            <p className="font-bold text-[#0A2463] text-sm mt-1"><MathText text={q.question || '…'} /></p>
            {preview.diagram && <Diagram data={preview.diagram} />}
            <div className="space-y-1 mt-2">
              {q.options.map((o, i) => <div key={i} className={`border-2 rounded-lg px-3 py-1.5 text-xs font-bold ${q.correct === i ? 'border-green-500 bg-green-50' : 'border-gray-200'}`}>{L[i]}. <MathText text={o || '…'} /></div>)}
            </div>
            {q.explanation && <p className="text-xs text-gray-700 mt-2 bg-[#F5F7FF] rounded-lg p-2">💡 <MathText text={q.explanation} /></p>}
          </div>
        </div>
      </div>
      {msg && <p className="text-xs font-bold mt-3 text-[#0A2463]">{msg}</p>}
      <div className="flex gap-2 mt-3">
        <button onClick={save} disabled={busy} className={btn('bg-green-600 text-white px-4 py-2 text-sm')}>💾 Save question</button>
        <button onClick={onCancel} disabled={busy} className={btn('bg-white border px-4 py-2 text-sm')}>Cancel</button>
      </div>
    </div>
  )
}

// ---------------- questions tab ----------------
function QuestionsTab() {
  const [subject, setSubject] = useState('Mathematics')
  const [topic, setTopic] = useState('')
  const [builtIn, setBuiltIn] = useState([])
  const [extras, setExtras] = useState([])
  const [edits, setEdits] = useState({})
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [show, setShow] = useState(20)
  const [form, setForm] = useState(null) // {mode:'add'} | {mode:'extra', row} | {mode:'builtin', q}
  const [msg, setMsg] = useState('')
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!topic) return
    let off = false
    setLoading(true); setShow(20); setForm(null)
    ;(async () => {
      let file = []
      try { const r = await fetch(`/questions/${subject.toLowerCase()}.json`); if (r.ok) file = await r.json() } catch {}
      const [{ data: ex }, c] = await Promise.all([
        supabase.from('question_bank_extra').select('*').eq('subject', subject).order('created_at', { ascending: false }).limit(5000),
        loadContent(subject, { fresh: true }),
      ])
      if (off) return
      setBuiltIn((Array.isArray(file) ? file : []).filter(q => topicMatch(q.topic, topic)))
      setExtras((ex || []).filter(r => topicMatch(r.topic, topic)))
      setEdits(c.edits || {})
      setLoading(false)
    })()
    return () => { off = true }
  }, [subject, topic, tick])

  const reload = (m) => { setMsg(m || ''); setForm(null); setTick(t => t + 1) }

  const rows = useMemo(() => {
    const a = extras.map(r => ({ kind: 'extra', row: r, q: { ...r, diagram: r.diagram || (r.image_url ? { type: 'image', src: r.image_url } : null) } }))
    const b = builtIn.map(q => { const e = edits[qKey(q)]; return { kind: 'builtin', q: e?.action === 'replace' ? { ...q, ...e.data } : q, orig: q, edit: e } })
    const all = [...a, ...b]
    const s = search.trim().toLowerCase()
    return s ? all.filter(x => (x.q.question + ' ' + (x.q.options || []).join(' ')).toLowerCase().includes(s)) : all
  }, [extras, builtIn, edits, search])

  const saveNew = async (q) => {
    const { error } = await supabase.from('question_bank_extra').insert({ subject, topic: q.topic, question: q.question, options: q.options, correct: q.correct, explanation: q.explanation, diagram: q.diagram, image_url: q.image_url })
    if (error) return error.message
    reload('✅ Question added. Students get it in exams and flashcards straight away.')
  }
  const saveExtra = (row) => async (q) => {
    const { error } = await supabase.from('question_bank_extra').update({ topic: q.topic, question: q.question, options: q.options, correct: q.correct, explanation: q.explanation, diagram: q.diagram, image_url: q.image_url }).eq('id', row.id)
    if (error) return error.message
    reload('✅ Question updated.')
  }
  const saveBuiltin = (orig) => async (q) => {
    const data = { topic: q.topic, question: q.question, options: q.options, correct: q.correct, explanation: q.explanation, diagram: q.diagram || (q.image_url ? { type: 'image', src: q.image_url, alt: 'Question figure' } : orig.diagram || null) }
    const { error } = await supabase.from('question_edits').upsert({ subject, qkey: qKey(orig), action: 'replace', data }, { onConflict: 'subject,qkey' })
    if (error) return error.message
    reload('✅ Built-in question corrected (the original file is kept; your version is used everywhere).')
  }
  const hide = async (orig, on) => {
    const { error } = on
      ? await supabase.from('question_edits').upsert({ subject, qkey: qKey(orig), action: 'hide', data: null }, { onConflict: 'subject,qkey' })
      : await supabase.from('question_edits').delete().eq('subject', subject).eq('qkey', qKey(orig))
    if (error) { setMsg('❌ ' + error.message); return }
    reload(on ? '🙈 Question hidden: students will not get it.' : '↩️ Question restored to the original.')
  }
  const removeExtra = async (row) => {
    if (!confirm('Delete this question for good?')) return
    const { error } = await supabase.from('question_bank_extra').delete().eq('id', row.id)
    if (error) { setMsg('❌ ' + error.message); return }
    reload('🗑️ Question deleted.')
  }
  const toggleActive = async (row) => {
    const { error } = await supabase.from('question_bank_extra').update({ active: !row.active }).eq('id', row.id)
    if (error) { setMsg('❌ ' + error.message); return }
    reload(row.active ? '🙈 Question hidden.' : '👁️ Question shown again.')
  }
  const folder = `questions/${safeName(subject)}`

  return (
    <div>
      <Picker subject={subject} setSubject={setSubject} topic={topic} setTopic={setTopic} />
      {!topic ? <p className="text-center text-sm text-gray-500 py-8">Choose a subject and a topic to see and manage its questions.</p> : (
        <div className="mt-3">
          <div className="flex gap-2 flex-wrap items-center">
            <input value={search} onChange={e => { setSearch(e.target.value); setShow(20) }} placeholder="🔍 Search questions" className={`${inputCls} flex-1 min-w-[180px]`} />
            <button onClick={() => { setForm({ mode: 'add' }); setMsg('') }} className={btn('bg-green-600 text-white px-4 py-2 text-sm')}>+ Add question</button>
          </div>
          <p className="text-[11px] text-gray-500 mt-1">{loading ? 'Loading...' : `${builtIn.length} built-in + ${extras.length} added in the app • ${Object.values(edits).filter(e => e.action === 'hide').length} hidden / ${Object.values(edits).filter(e => e.action === 'replace').length} corrected in ${subject}`}</p>
          {msg && <p className="text-xs font-bold text-[#0A2463] bg-[#FFF8DC] border border-[#D4AF37] rounded-lg px-3 py-2 mt-2">{msg}</p>}
          {form?.mode === 'add' && <div className="mt-3"><QuestionForm subject={subject} folder={folder} initial={{ topic }} onCancel={() => setForm(null)} onSave={saveNew} /></div>}
          <div className="space-y-2 mt-3">
            {rows.slice(0, show).map((x, i) => {
              const k = x.kind === 'extra' ? x.row.id : qKey(x.orig) + i
              const editing = form && ((form.mode === 'extra' && x.kind === 'extra' && form.row.id === x.row.id) || (form.mode === 'builtin' && x.kind === 'builtin' && form.q === x.orig))
              if (editing) return <div key={k}><QuestionForm subject={subject} folder={folder} initial={x.kind === 'extra' ? x.row : x.q} onCancel={() => setForm(null)} onSave={x.kind === 'extra' ? saveExtra(x.row) : saveBuiltin(x.orig)} /></div>
              const hidden = x.kind === 'builtin' ? x.edit?.action === 'hide' : !x.row.active
              return (
                <div key={k} className={`border rounded-xl p-3 bg-white ${hidden ? 'opacity-50' : ''}`}>
                  <div className="flex justify-between gap-2 flex-wrap">
                    <div className="flex gap-1 flex-wrap">
                      <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${x.kind === 'extra' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-700'}`}>{x.kind === 'extra' ? 'ADDED IN APP' : 'BUILT-IN'}</span>
                      {x.edit?.action === 'replace' && <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">CORRECTED</span>}
                      {hidden && <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-red-100 text-red-700">HIDDEN</span>}
                      <span className="text-[10px] text-gray-500 font-bold">{x.q.topic}</span>
                    </div>
                    <div className="flex gap-1 flex-wrap">
                      {!hidden && <button onClick={() => { setForm(x.kind === 'extra' ? { mode: 'extra', row: x.row } : { mode: 'builtin', q: x.orig }); setMsg('') }} className={btn('bg-[#0A2463] text-white')}>✏️ Edit</button>}
                      {x.kind === 'builtin'
                        ? <>{x.edit?.action === 'replace' && <button onClick={() => hide(x.orig, false)} className={btn('bg-white border')}>↩️ Original</button>}
                            <button onClick={() => hide(x.orig, !hidden)} className={btn(hidden ? 'bg-green-600 text-white' : 'bg-white border text-red-700')}>{hidden ? '👁️ Show' : '🙈 Hide'}</button></>
                        : <><button onClick={() => toggleActive(x.row)} className={btn('bg-white border')}>{hidden ? '👁️ Show' : '🙈 Hide'}</button>
                            <button onClick={() => removeExtra(x.row)} className={btn('bg-red-600 text-white')}>🗑️ Delete</button></>}
                    </div>
                  </div>
                  <p className="text-sm font-bold text-[#0A2463] mt-2"><MathText text={x.q.question} /></p>
                  {x.q.diagram && <Diagram data={x.q.diagram} />}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 mt-2">
                    {(x.q.options || []).map((o, j) => <div key={j} className={`text-xs px-2 py-1 rounded border ${j === x.q.correct ? 'border-green-500 bg-green-50 font-bold' : 'border-gray-200'}`}>{L[j]}. <MathText text={o} /></div>)}
                  </div>
                  {x.q.explanation && <details className="mt-1"><summary className="text-[11px] font-bold text-gray-500 cursor-pointer">Explanation</summary><p className="text-xs text-gray-700 mt-1"><MathText text={x.q.explanation} /></p></details>}
                </div>
              )
            })}
          </div>
          {rows.length > show && <button onClick={() => setShow(s => s + 20)} className="w-full mt-3 bg-white border rounded-xl py-2 text-sm font-bold">Show more ({rows.length - show} left)</button>}
          {!loading && !rows.length && <p className="text-center text-sm text-gray-500 py-6">No questions found.</p>}
        </div>
      )}
    </div>
  )
}

// ---------------- bulk import tab ----------------
function ImportTab() {
  const [subject, setSubject] = useState('Mathematics')
  const [text, setText] = useState('')
  const [checked, setChecked] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const readFile = (f) => { if (!f) return; const r = new FileReader(); r.onload = () => { setText(String(r.result || '')); setChecked(null) }; r.readAsText(f) }

  const check = async () => {
    setMsg(''); setChecked(null)
    let raw = text.trim()
    if (!raw) { setMsg('Paste the questions or choose a .json file first.'); return }
    if (raw.startsWith(',')) raw = raw.slice(1)          // a paste-ready fragment (starts with a comma)
    if (!raw.startsWith('[')) raw = `[${raw}]`
    let arr
    try { arr = JSON.parse(raw) } catch (e) { setMsg('❌ This is not valid JSON: ' + e.message); return }
    if (!Array.isArray(arr)) arr = [arr]
    setBusy(true)
    let existing = new Set()
    try {
      const r = await fetch(`/questions/${subject.toLowerCase()}.json`)
      if (r.ok) (await r.json()).forEach(q => existing.add(qKey(q)))
    } catch {}
    const { data: ex } = await supabase.from('question_bank_extra').select('question').eq('subject', subject).limit(10000)
    ;(ex || []).forEach(q => existing.add(qKey(q)))
    const good = [], bad = [], dup = []
    const seen = new Set()
    arr.forEach((q, i) => {
      const err = checkQuestion(q, subject)
      if (err) { bad.push(`#${i + 1}: ${err}`); return }
      const k = qKey(q)
      if (existing.has(k) || seen.has(k)) { dup.push(i + 1); return }
      seen.add(k)
      const topic = (TOPICS[subject] || []).find(t => t === q.topic) || q.topic
      good.push({ subject, topic, question: String(q.question).trim(), options: q.options.map(o => String(o).trim()), correct: q.correct, explanation: String(q.explanation || '').trim(), diagram: q.diagram || null })
    })
    setBusy(false)
    setChecked({ good, bad, dup, total: arr.length })
  }

  const doImport = async () => {
    if (!checked?.good.length) return
    setBusy(true)
    let done = 0
    for (let i = 0; i < checked.good.length; i += 200) {
      const part = checked.good.slice(i, i + 200)
      const { error } = await supabase.from('question_bank_extra').insert(part)
      if (error) { setBusy(false); setMsg(`❌ Stopped after ${done} questions: ${error.message}`); return }
      done += part.length
      setMsg(`Importing... ${done} of ${checked.good.length}`)
    }
    setBusy(false); setChecked(null); setText('')
    setMsg(`✅ ${done} questions imported into ${subject}. Students get them straight away.`)
  }

  return (
    <div className="space-y-3">
      <div className="bg-[#F5F7FF] rounded-xl p-3 text-xs text-gray-700">
        <p className="font-bold text-[#0A2463]">Format (same as the app's question files):</p>
        <pre className="whitespace-pre-wrap font-mono text-[11px] mt-1">{'[ { "topic": "Sets", "question": "If $n(A)=5$ ...", "options": ["2","3","4","5"],\n    "correct": 1, "explanation": "Working ...", "diagram": { "type": "venn2", ... } } ]'}</pre>
        <p className="mt-1">"correct": 0 = A, 1 = B, 2 = C, 3 = D. "diagram" is optional. Every topic must be one of the subject's dashboard topics. Repeats of existing questions are skipped.</p>
      </div>
      <select value={subject} onChange={e => { setSubject(e.target.value); setChecked(null) }} className={inputCls}>
        {SUBJECTS.map(s => <option key={s.name} value={s.name}>{s.icon} {s.name}</option>)}
      </select>
      <div className="flex gap-2 flex-wrap">
        <label className={btn('bg-white border text-[#0A2463] cursor-pointer px-4 py-2 text-sm')}>📂 Choose .json file<input type="file" accept=".json,application/json,text/plain" className="hidden" onChange={e => readFile(e.target.files?.[0])} /></label>
        <span className="text-xs text-gray-500 self-center">or paste below</span>
      </div>
      <textarea value={text} onChange={e => { setText(e.target.value); setChecked(null) }} rows={8} className={`${inputCls} font-mono text-xs`} placeholder='[ { "topic": "...", "question": "...", "options": ["...","...","...","..."], "correct": 0, "explanation": "..." } ]' />
      <button onClick={check} disabled={busy} className={btn('bg-[#0A2463] text-white px-4 py-2 text-sm')}>🔎 Check questions</button>
      {checked && (
        <div className="border rounded-xl p-3 bg-white">
          <p className="text-sm font-bold"><span className="text-green-700">✅ {checked.good.length} ready</span> • <span className="text-red-700">❌ {checked.bad.length} with problems</span> • <span className="text-gray-600">↺ {checked.dup.length} repeats skipped</span> <span className="text-gray-400">(of {checked.total})</span></p>
          {checked.bad.length > 0 && <ul className="text-xs text-red-700 mt-2 list-disc pl-5 max-h-40 overflow-y-auto">{checked.bad.slice(0, 50).map((b, i) => <li key={i}>{b}</li>)}{checked.bad.length > 50 && <li>... and {checked.bad.length - 50} more</li>}</ul>}
          {checked.good.length > 0 && <button onClick={doImport} disabled={busy} className={btn('bg-green-600 text-white px-4 py-2 text-sm mt-3')}>📥 Import {checked.good.length} questions into {subject}</button>}
        </div>
      )}
      {msg && <p className="text-xs font-bold text-[#0A2463] bg-[#FFF8DC] border border-[#D4AF37] rounded-lg px-3 py-2">{msg}</p>}
    </div>
  )
}

// ---------------- notes & handouts tab ----------------
function ResourcesTab() {
  const [subject, setSubject] = useState('Mathematics')
  const [topic, setTopic] = useState('')
  const [items, setItems] = useState([])
  const [kind, setKind] = useState('note')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [url, setUrl] = useState('')
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!topic) return
    supabase.from('topic_resources').select('*').eq('subject', subject).eq('topic', topic).order('sort').order('created_at').then(({ data }) => setItems(data || []))
  }, [subject, topic, tick])

  const add = async () => {
    setMsg('')
    if (!title.trim()) { setMsg('❌ Give it a title'); return }
    let link = null
    if (kind === 'note' && !body.trim()) { setMsg('❌ Type the note'); return }
    if (kind === 'link') { if (!/^https:\/\//.test(url.trim())) { setMsg('❌ The link must start with https://'); return } link = url.trim() }
    setBusy(true)
    if (kind === 'pdf' || kind === 'image') {
      if (!file) { setBusy(false); setMsg('❌ Choose the file to upload'); return }
      if (kind === 'pdf' && file.type !== 'application/pdf') { setBusy(false); setMsg('❌ Choose a PDF file'); return }
      if (kind === 'image' && !/^image\//.test(file.type)) { setBusy(false); setMsg('❌ Choose a picture'); return }
      setMsg('Uploading...')
      const r = await uploadFile(file, `resources/${safeName(subject)}`)
      if (r.error) { setBusy(false); setMsg('❌ ' + r.error); return }
      link = r.url
    }
    const { error } = await supabase.from('topic_resources').insert({ subject, topic, kind, title: title.trim(), body: body.trim(), url: link, sort: items.length })
    setBusy(false)
    if (error) { setMsg('❌ ' + error.message); return }
    setTitle(''); setBody(''); setUrl(''); setFile(null)
    setMsg('✅ Added. Students see it under "From your tutors" in the Learning Portal.'); setTick(t => t + 1)
  }
  const remove = async (r) => {
    if (!confirm(`Remove "${r.title}"?`)) return
    const { error } = await supabase.from('topic_resources').delete().eq('id', r.id)
    if (error) { setMsg('❌ ' + error.message); return }
    setTick(t => t + 1)
  }

  return (
    <div>
      <Picker subject={subject} setSubject={setSubject} topic={topic} setTopic={setTopic} />
      {!topic ? <p className="text-center text-sm text-gray-500 py-8">Choose a subject and a topic.</p> : (
        <div className="mt-3 space-y-3">
          <div className="border-2 border-[#D4AF37] rounded-2xl p-4 bg-[#FFFDF5] space-y-2">
            <p className="font-bold text-[#0A2463] text-sm">Add to {topic}</p>
            <div className="flex gap-1 flex-wrap">
              {[['note', '📝 Note'], ['pdf', '📄 PDF'], ['image', '🖼️ Picture'], ['link', '🔗 Link']].map(([k, lbl]) => <button key={k} onClick={() => { setKind(k); setFile(null) }} className={btn(kind === k ? 'bg-[#0A2463] text-white' : 'bg-white border')}>{lbl}</button>)}
            </div>
            <input value={title} onChange={e => setTitle(e.target.value)} className={inputCls} placeholder="Title, e.g. Extra worked examples on Sets" />
            <textarea value={body} onChange={e => setBody(e.target.value)} rows={kind === 'note' ? 6 : 2} className={inputCls} placeholder={kind === 'note' ? 'Type the note (maths between $ signs)' : 'Short description (optional)'} />
            {(kind === 'pdf' || kind === 'image') && <input type="file" accept={kind === 'pdf' ? 'application/pdf' : 'image/*'} onChange={e => setFile(e.target.files?.[0] || null)} className="text-xs" />}
            {kind === 'link' && <input value={url} onChange={e => setUrl(e.target.value)} className={inputCls} placeholder="https://..." />}
            <button onClick={add} disabled={busy} className={btn('bg-green-600 text-white px-4 py-2 text-sm')}>➕ Add</button>
          </div>
          {msg && <p className="text-xs font-bold text-[#0A2463] bg-[#FFF8DC] border border-[#D4AF37] rounded-lg px-3 py-2">{msg}</p>}
          {items.length === 0 ? <p className="text-center text-sm text-gray-500 py-4">Nothing added for this topic yet.</p> : items.map(r => (
            <div key={r.id} className="border rounded-xl p-3 bg-white flex justify-between items-start gap-2">
              <div className="min-w-0">
                <p className="font-bold text-sm text-[#0A2463]">{({ note: '📝', pdf: '📄', image: '🖼️', link: '🔗' })[r.kind]} {r.title}</p>
                {r.body && <p className="text-xs text-gray-600 mt-1 line-clamp-3 whitespace-pre-line">{r.body}</p>}
                {r.url && <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-xs font-bold text-[#0A2463] underline break-all">Open</a>}
              </div>
              <button onClick={() => remove(r)} className={btn('bg-red-600 text-white')}>🗑️</button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default function ContentManager() {
  const [sub, setSub] = useState('questions')
  return (
    <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-sm border">
      <h2 className="font-black text-[#0A2463] text-lg" style={DISPLAY}>Content</h2>
      <p className="text-xs text-gray-500 mb-3">Add, correct or hide questions, import many at once, and add notes and handouts. Changes reach students straight away.</p>
      <div className="flex gap-1.5 flex-wrap mb-4">
        {[['questions', '❓ Questions'], ['import', '📥 Bulk import'], ['resources', '📎 Notes & handouts']].map(([k, lbl]) => (
          <button key={k} onClick={() => setSub(k)} className={`px-3 py-2 rounded-lg text-xs font-bold ${sub === k ? 'bg-[#D4AF37] text-[#0A2463]' : 'bg-[#F5F7FF]'}`}>{lbl}</button>
        ))}
      </div>
      {sub === 'questions' && <QuestionsTab />}
      {sub === 'import' && <ImportTab />}
      {sub === 'resources' && <ResourcesTab />}
    </div>
  )
}
