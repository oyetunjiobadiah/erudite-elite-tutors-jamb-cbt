'use client'
// DICTIONARY: /dictionary  (or /dictionary?w=<word>)
// English dictionary for students: pronunciation (IPA + listen), every meaning by part of speech, examples,
// synonyms and antonyms (tap one to look it up), recent searches.
// Words come from the free Free Dictionary API (api.dictionaryapi.dev, no key needed). Looked-up words are kept on the
// phone (localStorage eet_dict, newest 300) so they open again offline, and the 366 Word of the Day words
// (public/words.json) always work offline.
// BROWSE (user, Dec 24): the page opens on the full A-Z word list (public/dict/<letter>.json, 39,813 headwords from
// SCOWL size 60, english + british, plurals/-ed/-ing folded in; licence public/dict/COPYRIGHT.txt). Typing filters the
// list as you type (words starting with what you typed); tap a word or press Search to open its meaning.
import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { FONT_CLASSES, DISPLAY } from '../components/fonts'
import { usePresence } from '../components/presence'

type Sense = { definition: string, example?: string, synonyms?: string[], antonyms?: string[] }
type Entry = { word: string, phonetic?: string, audio?: string, meanings: { pos: string, senses: Sense[], synonyms: string[], antonyms: string[] }[], source: string }

const API = 'https://api.dictionaryapi.dev/api/v2/entries/en/'
const clean = (w: string) => w.trim().toLowerCase().replace(/[^a-z' -]/g, '').slice(0, 40)
const readCache = (): Record<string, Entry> => { try { return JSON.parse(localStorage.getItem('eet_dict') || '{}') } catch { return {} } }
const saveCache = (w: string, e: Entry) => {
  try {
    const all = readCache(); all[w] = e
    const keys = Object.keys(all); if (keys.length > 300) keys.slice(0, keys.length - 300).forEach(k => delete all[k])
    localStorage.setItem('eet_dict', JSON.stringify(all))
  } catch {}
}
const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('')
const PAGE = 300
const letterCache: Record<string, string[]> = {}
async function loadLetter(l: string): Promise<string[]> {
  if (letterCache[l]) return letterCache[l]
  try { const r = await fetch(`/dict/${l}.json`); const d = r.ok ? await r.json() : []; letterCache[l] = Array.isArray(d) ? d : []; return letterCache[l] } catch { return [] }
}
// OFFLINE MEANINGS (Dec 29): every word in the A-Z list has its own entry in public/dict/def/<first 2 letters>.json
// (WordNet meanings, synonyms, antonyms, examples + a British IPA guide), so a meaning always shows, even offline.
const defCache: Record<string, Record<string, any>> = {}
const defKey = (w: string) => { const k = w.toLowerCase().replace(/[^a-z]/g, '').slice(0, 2); return k ? (k + '_').slice(0, 2) : '__' }
async function offlineEntry(w: string): Promise<Entry | null> {
  const k = defKey(w)
  try {
    if (!defCache[k]) { const r = await fetch(`/dict/def/${k}.json`); defCache[k] = r.ok ? await r.json() : {} }
    const d = defCache[k] || {}
    const e = d[w] || d[Object.keys(d).find(x => x.toLowerCase() === w.toLowerCase()) || '']
    if (!e) return null
    const syn: string[] = e.syn || [], ant: string[] = e.ant || []
    return { word: w, phonetic: e.ipa || '', meanings: (e.m || []).map((m: any, i: number) => ({ pos: m.p, senses: (m.d || []).map((x: string, j: number) => ({ definition: x, example: j === 0 ? m.e : undefined })), synonyms: i === 0 ? syn : [], antonyms: i === 0 ? ant : [] })), source: 'Erudite TestHub Dictionary (WordNet 3.0, Princeton University)' }
  } catch { return null }
}
// SPEAK (Dec 29): the recorded sound when there is one; if it is missing or fails to play, the phone's own voice
// reads the word (before, a failed recording left the button silent).
function sayWord(word: string, audio?: string) {
  const tts = () => {
    try {
      const synth = window.speechSynthesis; if (!synth) return
      synth.cancel()
      const u = new SpeechSynthesisUtterance(word)
      const vs = synth.getVoices()
      const v = vs.find(x => /en[-_]GB/i.test(x.lang)) || vs.find(x => /en[-_](NG|US|AU|IN)/i.test(x.lang)) || vs.find(x => /^en/i.test(x.lang))
      if (v) u.voice = v
      u.lang = v?.lang || 'en-GB'; u.rate = 0.9
      synth.speak(u)
    } catch {}
  }
  if (!audio) return tts()
  try {
    const a = new Audio(audio.startsWith('//') ? 'https:' + audio : audio)
    let done = false
    const fail = () => { if (!done) { done = true; tts() } }
    a.onerror = fail
    a.onplaying = () => { done = true }
    const p = a.play(); if (p && typeof p.catch === 'function') p.catch(fail)
    setTimeout(() => { if (!done && a.paused) fail() }, 2500)
  } catch { tts() }
}
const readRecent = (): string[] => { try { return JSON.parse(localStorage.getItem('eet_dict_recent') || '[]') } catch { return [] } }

function fromApi(list: any[]): Entry {
  const first = list[0] || {}
  const phon = list.flatMap((x: any) => x.phonetics || [])
  const audio = (phon.find((p: any) => /-uk\.mp3$/.test(p.audio || '')) || phon.find((p: any) => p.audio))?.audio || ''
  const byPos: Record<string, { pos: string, senses: Sense[], synonyms: string[], antonyms: string[] }> = {}
  for (const x of list) for (const m of x.meanings || []) {
    const k = m.partOfSpeech || 'other'
    byPos[k] = byPos[k] || { pos: k, senses: [], synonyms: [], antonyms: [] }
    for (const d of m.definitions || []) byPos[k].senses.push({ definition: d.definition, example: d.example, synonyms: d.synonyms, antonyms: d.antonyms })
    byPos[k].synonyms.push(...(m.synonyms || [])); byPos[k].antonyms.push(...(m.antonyms || []))
  }
  const meanings = Object.values(byPos).map(m => ({ ...m, senses: m.senses.slice(0, 8), synonyms: [...new Set(m.synonyms)].slice(0, 12), antonyms: [...new Set(m.antonyms)].slice(0, 12) }))
  return { word: first.word, phonetic: first.phonetic || phon.find((p: any) => p.text)?.text || '', audio, meanings, source: 'Free Dictionary API (Wiktionary)' }
}

export default function Dictionary() {
  const router = useRouter()
  usePresence('Using the Dictionary 📖')
  const [q, setQ] = useState('')
  const [entry, setEntry] = useState<Entry | null>(null)
  const [state, setState] = useState<'idle' | 'loading' | 'none' | 'offline'>('idle')
  const [recent, setRecent] = useState<string[]>([])
  const [wotd, setWotd] = useState<any[]>([])
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setRecent(readRecent())
    fetch('/words.json').then(r => r.ok ? r.json() : []).then(d => setWotd(Array.isArray(d) ? d : []), () => {})
    const w = new URLSearchParams(window.location.search).get('w')
    if (w) look(w); else input.current?.focus()
    const back = () => { const x = new URLSearchParams(window.location.search).get('w'); if (x) look(x, false); else { setEntry(null); setState('idle'); setQ('') } }
    window.addEventListener('popstate', back); return () => window.removeEventListener('popstate', back)
  }, [])

  const look = async (raw: string, push = true) => {
    const w = clean(raw); if (!w) return
    setQ(w); setState('loading'); setEntry(null)
    if (push) try { window.history.pushState(null, '', `/dictionary?w=${encodeURIComponent(w)}`) } catch {}
    const r = [w, ...readRecent().filter(x => x !== w)].slice(0, 20); setRecent(r)
    try { localStorage.setItem('eet_dict_recent', JSON.stringify(r)) } catch {}
    const cached = readCache()[w]
    if (cached) { setEntry(cached); setState('idle'); return }
    // 1) our own dictionary (instant, offline); then add the recorded pronunciation from the online one if it has it
    const off = await offlineEntry(w)
    if (off) {
      setEntry(off); setState('idle'); window.scrollTo(0, 0)
      fetch(API + encodeURIComponent(w)).then(r => r.ok ? r.json() : null).then(j => {
        if (!j) return
        const on = fromApi(j)
        setEntry(cur => cur && cur.word === off.word ? { ...cur, audio: on.audio || undefined, phonetic: cur.phonetic || on.phonetic } : cur)
      }, () => {})
      return
    }
    try {
      const res = await fetch(API + encodeURIComponent(w))
      if (res.status === 404) throw new Error('none')
      if (!res.ok) throw new Error('net')
      const e = fromApi(await res.json()); saveCache(w, e); setEntry(e); setState('idle')
    } catch (err: any) {
      const local = wotd.find(x => x.word.toLowerCase() === w) || (await fetch('/words.json').then(r => r.json()).catch(() => [])).find?.((x: any) => x.word.toLowerCase() === w)
      if (local) { setEntry({ word: local.word, phonetic: local.ipa, meanings: [{ pos: local.pos, senses: [{ definition: local.meaning, example: local.example }], synonyms: local.synonyms || [], antonyms: local.antonyms || [] }], source: 'Erudite TestHub Word of the Day' }); setState('idle') }
      else setState(err?.message === 'none' ? 'none' : (typeof navigator !== 'undefined' && !navigator.onLine) ? 'offline' : 'none')
    }
    window.scrollTo(0, 0)
  }
  const speak = () => sayWord(entry?.word || '', entry?.audio)
  useEffect(() => { try { window.speechSynthesis?.getVoices() } catch {} }, [])   // loads the phone's voices early
  const Chip = ({ w, kind }: { w: string, kind: 'syn' | 'ant' }) => <button onClick={() => look(w)} className={`text-xs font-bold px-2.5 py-1 rounded-full border ${kind === 'syn' ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]' : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'}`}>{w}</button>
  const today = wotd.length ? wotd[Math.floor((Date.now() + 3600e3) / 864e5) % wotd.length] : null

  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF] pb-16`}>
      <div className="bg-[#0A2463] text-white px-4 py-3 sticky top-0 z-20 shadow-lg">
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <button onClick={() => router.back()} className="font-bold text-sm">← Back</button>
          <p className="font-black tracking-wide flex-1 text-center pr-10" style={DISPLAY}>📖 Dictionary</p>
        </div>
        <form onSubmit={e => { e.preventDefault(); look(q) }} className="max-w-3xl mx-auto flex gap-2 mt-3">
          <input ref={input} value={q} onChange={e => setQ(e.target.value)} placeholder="Type any English word…" aria-label="Word to look up" autoCapitalize="none" autoCorrect="off"
            className="flex-1 min-w-0 rounded-xl px-4 py-3 text-base text-white placeholder-white bg-white/15 border border-white/30 outline-none focus:bg-white/20" />
          <button className="bg-[#D4AF37] text-[#0A2463] font-black px-5 rounded-xl">Search</button>
        </form>
      </div>
      <div className="max-w-3xl mx-auto px-4 mt-4 space-y-4">
        {state === 'loading' && <p className="text-center text-sm text-gray-500 mt-6">Looking up “{q}”…</p>}
        {state === 'none' && <div className="bg-white rounded-2xl border p-5"><p className="font-black text-[#0A2463]">No entry for “{q}”</p><p className="text-sm text-gray-600 mt-1">Check the spelling, or try the base form (e.g. “run” for “running”).</p></div>}
        {state === 'offline' && <div className="bg-white rounded-2xl border p-5"><p className="font-black text-[#0A2463]">You are offline</p><p className="text-sm text-gray-600 mt-1">New words need the internet. Words you looked up before, and every Word of the Day, still open offline.</p></div>}

        {entry && (
          <div className="bg-white rounded-2xl border p-5">
            <div className="flex items-start gap-3 flex-wrap">
              <div className="flex-1 min-w-0">
                <h1 className="text-4xl font-black text-[#0A2463] break-words" style={DISPLAY}>{entry.word}</h1>
                {entry.phonetic && <p className="text-lg text-[#B8860B] font-bold mt-1">{entry.phonetic}</p>}
              </div>
              <button onClick={speak} className="bg-[#0A2463] text-white font-black px-4 py-2.5 rounded-xl text-sm">🔊 Listen</button>
            </div>
            {entry.meanings.map((m, i) => (
              <div key={i} className="mt-5">
                <p className="inline-block text-xs font-black uppercase tracking-widest bg-[#EEF2FF] text-[#3730A3] px-3 py-1 rounded-full">{m.pos}</p>
                <ol className="mt-2 space-y-3 list-decimal pl-5">
                  {m.senses.map((d, j) => (
                    <li key={j} className="text-[15px] text-gray-800 leading-relaxed">{d.definition}
                      {d.example && <p className="text-sm text-gray-500 italic mt-0.5">“{d.example}”</p>}
                    </li>))}
                </ol>
                {m.synonyms.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5 items-center"><span className="text-xs font-black text-gray-500 mr-1">Synonyms:</span>{m.synonyms.map(w => <Chip key={w} w={w} kind="syn" />)}</div>}
                {m.antonyms.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5 items-center"><span className="text-xs font-black text-gray-500 mr-1">Antonyms:</span>{m.antonyms.map(w => <Chip key={w} w={w} kind="ant" />)}</div>}
              </div>))}
            <p className="text-[10px] text-gray-400 mt-5">Source: {entry.source}</p>
          </div>
        )}

        {!entry && state !== 'loading' && (
          <>
            {today && (
              <button onClick={() => look(today.word)} className="w-full text-left bg-gradient-to-r from-[#0A2463] to-[#6D28D9] text-white rounded-2xl p-5">
                <p className="text-[11px] font-black tracking-widest text-[#FDE047]">WORD OF THE DAY</p>
                <p className="text-2xl font-black mt-1" style={DISPLAY}>{today.word}</p>
                <p className="text-sm text-white/80">{today.pos} · {today.meaning}</p>
              </button>)}
            {recent.length > 0 && (
              <div className="bg-white rounded-2xl border p-4">
                <div className="flex items-center"><p className="font-black text-[#0A2463] flex-1">Recent searches</p>
                  <button onClick={() => { setRecent([]); try { localStorage.removeItem('eet_dict_recent') } catch {} }} className="text-[11px] font-bold text-gray-500">Clear</button></div>
                <div className="flex flex-wrap gap-2 mt-2">{recent.map(w => <button key={w} onClick={() => look(w)} className="text-sm font-bold px-3 py-1.5 rounded-full bg-[#F5F7FF] border text-[#0A2463]">{w}</button>)}</div>
              </div>)}
            <WordBrowser typed={q} onPick={look} />
            <p className="text-[10px] text-gray-400 px-1">Word list: SCOWL (Kevin Atkinson). Meanings: Free Dictionary API (Wiktionary).</p>
          </>
        )}
      </div>
    </div>
  )
}

// full word list: A-Z bar + list that grows as you scroll; filters by what is typed in the search box
function WordBrowser({ typed, onPick }: { typed: string, onPick: (w: string) => void }) {
  const [letter, setLetter] = useState('a')
  const [words, setWords] = useState<string[] | null>(null)
  const [shown, setShown] = useState(PAGE)
  const [total, setTotal] = useState(0)
  const more = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const prefix = clean(typed).replace(/[ ']/g, '')
  const active = /^[a-z]/.test(prefix) ? prefix[0] : letter
  useEffect(() => { fetch('/dict/index.json').then(r => r.json()).then(d => setTotal(d.total || 0), () => {}) }, [])
  useEffect(() => { let a = true; setWords(null); loadLetter(active).then(w => { if (a) { setWords(w); setShown(PAGE) } }); return () => { a = false } }, [active])
  const list = (words || []).filter(w => !prefix || w.startsWith(prefix))
  useEffect(() => {
    const el = more.current; if (!el) return
    const io = new IntersectionObserver(e => { if (e[0].isIntersecting) setShown(n => n + PAGE) }, { rootMargin: '600px' })
    io.observe(el); return () => io.disconnect()
  }, [words, prefix])
  const pick = (l: string) => { setLetter(l); setShown(PAGE); try { top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) } catch {} }
  return (
    <div ref={top} className="bg-white rounded-2xl border scroll-mt-36">
      <div className="sticky top-[116px] z-10 bg-white rounded-t-2xl border-b px-2 py-2">
        <div className="flex flex-wrap justify-center gap-1">
          {LETTERS.map(l => <button key={l} onClick={() => pick(l)} disabled={!!prefix}
            className={`w-8 h-8 rounded-lg text-sm font-black uppercase ${active === l ? 'bg-[#0A2463] text-white' : 'bg-[#F5F7FF] text-[#0A2463]'} disabled:opacity-60`}>{l}</button>)}
        </div>
      </div>
      <div className="px-4 pt-3 flex items-baseline gap-2">
        <p className="font-black text-[#0A2463] text-2xl uppercase" style={DISPLAY}>{prefix ? `“${prefix}…”` : active}</p>
        <p className="text-xs text-gray-500">{words ? `${list.length.toLocaleString()} word${list.length === 1 ? '' : 's'}` : 'Loading…'}{!prefix && total ? ` · ${total.toLocaleString()} in the dictionary` : ''}</p>
      </div>
      {words && !list.length && <p className="px-4 py-4 text-sm text-gray-500">No word in the list starts with “{prefix}”. Press Search to look it up anyway.</p>}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-2 px-2 pb-3 pt-1">
        {list.slice(0, shown).map(w => <button key={w} onClick={() => onPick(w)} className="text-left px-2 py-2 rounded-lg text-[15px] text-[#14213D] hover:bg-[#F5F7FF] active:bg-[#EEF2FF] break-words">{w}</button>)}
      </div>
      {list.length > shown && <div ref={more} className="text-center pb-4"><button onClick={() => setShown(n => n + PAGE)} className="text-xs font-bold text-[#0A2463] border rounded-lg px-4 py-2">Show more</button></div>}
      {words && list.length > 0 && list.length <= shown && !prefix && active !== 'z' && <div className="text-center pb-4"><button onClick={() => pick(LETTERS[LETTERS.indexOf(active) + 1])} className="text-xs font-black text-white bg-[#0A2463] rounded-lg px-4 py-2">Next: {LETTERS[LETTERS.indexOf(active) + 1].toUpperCase()} →</button></div>}
    </div>
  )
}
