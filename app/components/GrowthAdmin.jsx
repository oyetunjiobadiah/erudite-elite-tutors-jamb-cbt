'use client'
// OWNER'S GROWTH DASHBOARD (Admin > 📈 Growth; admins only). Numbers come from supabase-setup.sql section 24 (admin_growth).
// "Active" = a student who studied that day (a test, practice, Question of the Day or Word of the Day quiz).
// The "Copy investor summary" button gives a short text with the headline numbers for pitch decks and partner emails.
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DISPLAY } from './fonts'
import { LuUsers, LuUserPlus, LuActivity, LuRepeat, LuStar, LuWallet, LuTarget, LuTrophy, LuGift, LuBuilding2, LuCopy, LuCheck, LuTable, LuChartLine } from 'react-icons/lu'

const NAVY = '#1E4DB5', GOLD = '#D4AF37'
const n0 = v => (v == null ? '–' : Number(v).toLocaleString('en-NG'))
const pct = v => (v == null ? '–' : `${v}%`)
const naira = v => 'N' + Number(v || 0).toLocaleString('en-NG')
const short = d => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

function Tile({ Icon, label, value, sub }) {
  return (
    <div className="bg-white rounded-2xl border p-4">
      <div className="flex items-center gap-2 text-gray-500"><Icon className="w-4 h-4" aria-hidden="true" /><p className="text-[11px] font-bold">{label}</p></div>
      <p className="text-2xl font-black text-[#0A2463] mt-1">{value}</p>
      {sub && <p className="text-[11px] text-gray-500 mt-0.5">{sub}</p>}
    </div>
  )
}

// one series per chart (no legend needed); hover or tap a day to read its value
function DayChart({ title, series, field, kind }) {
  const [hi, setHi] = useState(null)
  const W = 600, H = 170, P = { l: 34, r: 8, t: 12, b: 22 }
  const max = Math.max(1, ...series.map(d => d[field] || 0))
  const top = max <= 10 ? 10 : Math.ceil(max / 10) * 10
  const step = (W - P.l - P.r) / Math.max(1, series.length)
  const x = i => P.l + step * i + step / 2
  const y = v => P.t + (H - P.t - P.b) * (1 - v / top)
  const ticks = [0, top / 2, top]
  const line = series.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d[field] || 0).toFixed(1)}`).join(' ')
  const cur = hi == null ? series[series.length - 1] : series[hi]
  return (
    <div className="bg-white rounded-2xl border p-4">
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-black text-[#0A2463] text-sm">{title}</p>
        {cur && <p className="text-xs text-gray-500"><b className="text-[#0A2463] text-base">{n0(cur[field])}</b> · {short(cur.day)}</p>}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto mt-2" role="img" aria-label={title} onMouseLeave={() => setHi(null)}>
        {ticks.map(t => <g key={t}><line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke="#E5E7EB" strokeWidth="1" /><text x={P.l - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill="#6B7280">{t}</text></g>)}
        {kind === 'bar'
          ? series.map((d, i) => { const v = d[field] || 0, bw = Math.max(2, step - 2); return v ? <path key={i} d={`M${x(i) - bw / 2},${y(0)} V${y(v) + 2} Q${x(i) - bw / 2},${y(v)} ${x(i) - bw / 2 + 2},${y(v)} H${x(i) + bw / 2 - 2} Q${x(i) + bw / 2},${y(v)} ${x(i) + bw / 2},${y(v) + 2} V${y(0)} Z`} fill={hi === i ? '#B8860B' : GOLD} /> : null })
          : <><path d={`${line} L${x(series.length - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill={NAVY} opacity="0.08" /><path d={line} fill="none" stroke={NAVY} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" /></>}
        {hi != null && <>{kind !== 'bar' && <line x1={x(hi)} x2={x(hi)} y1={P.t} y2={y(0)} stroke="#9CA3AF" strokeDasharray="3 3" />}{kind !== 'bar' && <circle cx={x(hi)} cy={y(series[hi][field] || 0)} r="4.5" fill={NAVY} stroke="#fff" strokeWidth="2" />}</>}
        {[0, Math.floor((series.length - 1) / 2), series.length - 1].map(i => series[i] && <text key={i} x={x(i)} y={H - 6} textAnchor="middle" fontSize="10" fill="#6B7280">{short(series[i].day)}</text>)}
        {series.map((d, i) => <rect key={'h' + i} x={x(i) - step / 2} y={P.t} width={step} height={H - P.t - P.b} fill="transparent" onMouseEnter={() => setHi(i)} onClick={() => setHi(i)}><title>{`${short(d.day)}: ${d[field] || 0}`}</title></rect>)}
      </svg>
    </div>
  )
}

export default function GrowthAdmin() {
  const [days, setDays] = useState(30)
  const [g, setG] = useState(null)
  const [err, setErr] = useState('')
  const [table, setTable] = useState(false)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    let alive = true; setErr('')
    supabase.rpc('admin_growth', { p_days: days }).then(r => { if (!alive) return; if (r.error) setErr(r.error.message || 'Could not load'); else setG(r.data) }, e => alive && setErr(String(e?.message || e)))
    return () => { alive = false }
  }, [days])
  const series = g?.series || []
  const summary = useMemo(() => g ? [
    'Erudite Elite Tutors JAMB CBT app: growth snapshot (' + new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) + ')',
    `• ${n0(g.students)} registered students (${n0(g.newN)} new in the last ${g.days} days)`,
    `• ${n0(g.mau)} monthly active students, ${n0(g.wau)} weekly active, ${n0(g.dau)} today`,
    g.d7 != null ? `• Week-1 retention: ${g.d7}% of new students still studying after 7 days` : '',
    `• ${n0(g.papers)} tests taken and ${n0(g.questions)} questions answered in the last ${g.days} days`,
    g.avgJamb != null ? `• Average JAMB-style score ${g.avgJamb}/400; ${pct(g.pass200)} of papers at 200+, ${pct(g.pass250)} at 250+` : '',
    `• ${n0(g.premium)} students with Premium access, ${n0(g.paying)} paying in the last 12 months; revenue ${naira(g.revenueAll)} to date`,
    `• ${n0(g.centres)} partner tutorial centres on the platform; ${n0(g.referrals)} students joined through friend invites`,
    '• 13 JAMB subjects, 30,000+ practice questions, full lesson notes for every syllabus topic',
  ].filter(Boolean).join('\n') : '', [g])
  const copy = async () => { try { await navigator.clipboard.writeText(summary); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch {} }

  if (err) return <div className="bg-white rounded-2xl border p-5 text-sm text-gray-600">Growth numbers are not available yet: {err}. Run the latest supabase-setup.sql (section 24) in the Supabase SQL Editor.</div>
  if (!g) return <div className="bg-white rounded-2xl border p-5 text-sm text-gray-500">Loading growth numbers…</div>
  const maxState = Math.max(1, ...(g.states || []).map(s => s.students))
  return (
    <div className="space-y-4 mt-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div><h2 className="font-black text-[#0A2463] text-xl" style={DISPLAY}>Growth dashboard</h2><p className="text-xs text-gray-500">How the app is growing. Share the summary with investors and partners.</p></div>
        <div className="flex gap-2 flex-wrap">
          <select value={days} onChange={e => setDays(Number(e.target.value))} className="border rounded-lg px-2 py-2 text-sm font-bold bg-white" aria-label="Period">
            <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={180}>Last 180 days</option>
          </select>
          <button onClick={copy} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-black text-[#0A2463]" style={{ background: GOLD }}>{copied ? <LuCheck className="w-4 h-4" aria-hidden="true" /> : <LuCopy className="w-4 h-4" aria-hidden="true" />}{copied ? 'Copied' : 'Copy investor summary'}</button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile Icon={LuUsers} label="Students" value={n0(g.students)} sub={`${n0(g.users)} accounts in all`} />
        <Tile Icon={LuUserPlus} label={`New in ${g.days} days`} value={n0(g.newN)} sub={`${n0(g.new7)} in the last 7 days`} />
        <Tile Icon={LuActivity} label="Active students" value={n0(g.mau)} sub={`${n0(g.wau)} this week · ${n0(g.dau)} today`} />
        <Tile Icon={LuRepeat} label="Week-1 retention" value={pct(g.d7)} sub={g.cohort ? `of ${n0(g.cohort)} students who joined 1-5 weeks ago` : 'needs students who joined 1-5 weeks ago'} />
        <Tile Icon={LuStar} label="Premium now" value={n0(g.premium)} sub={`${n0(g.trial)} on the free trial · ${n0(g.paying)} paid (12 months)`} />
        <Tile Icon={LuWallet} label={`Revenue, ${g.days} days`} value={naira(g.revenueN)} sub={`${naira(g.revenueAll)} to date`} />
        <Tile Icon={LuTarget} label="Avg JAMB-style score" value={g.avgJamb != null ? `${g.avgJamb}/400` : '–'} sub={`${n0(g.cbtPapers)} full papers · ${pct(g.pass250)} at 250+`} />
        <Tile Icon={LuGift} label="Friend invites" value={n0(g.referrals)} sub={`${n0(g.referralsDone)} finished a test · ${n0(g.centres)} tutorial centres`} />
      </div>

      <div className="flex justify-end"><button onClick={() => setTable(!table)} className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0A2463] underline">{table ? <LuChartLine className="w-4 h-4" aria-hidden="true" /> : <LuTable className="w-4 h-4" aria-hidden="true" />}{table ? 'Show charts' : 'Show as table'}</button></div>
      {table ? (
        <div className="bg-white rounded-2xl border p-4 overflow-x-auto">
          <table className="w-full text-sm"><thead><tr className="text-left text-gray-500 text-xs"><th className="py-1">Day</th><th className="text-right">Active students</th><th className="text-right">New sign-ups</th></tr></thead>
            <tbody>{[...series].reverse().map(d => <tr key={d.day} className="border-t"><td className="py-1">{short(d.day)}</td><td className="text-right font-bold">{d.active}</td><td className="text-right">{d.signups}</td></tr>)}</tbody></table>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <DayChart title="Active students per day" series={series} field="active" kind="line" />
          <DayChart title="New sign-ups per day" series={series} field="signups" kind="bar" />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="bg-white rounded-2xl border p-4">
          <p className="font-black text-[#0A2463] text-sm inline-flex items-center gap-2"><LuTrophy className="w-4 h-4" aria-hidden="true" />Results ({g.days} days)</p>
          {[['200 and above', g.pass200], ['250 and above', g.pass250], ['300 and above', g.pass300]].map(([l, v]) => (
            <div key={l} className="mt-3"><div className="flex justify-between text-xs"><span className="text-gray-600">{l}</span><b className="text-[#0A2463]">{pct(v)}</b></div>
              <div className="h-2 rounded-full bg-gray-100 mt-1"><div className="h-2 rounded-full" style={{ width: `${v || 0}%`, background: NAVY }} /></div></div>))}
          <p className="text-[11px] text-gray-500 mt-3">Share of Full Mock, Exam Mode and Monthly Assessment papers at each JAMB score.</p>
        </div>
        <div className="bg-white rounded-2xl border p-4">
          <p className="font-black text-[#0A2463] text-sm inline-flex items-center gap-2"><LuBuilding2 className="w-4 h-4" aria-hidden="true" />Students by state</p>
          {(g.states || []).length ? g.states.map(s => (
            <div key={s.name} className="mt-2"><div className="flex justify-between text-xs"><span className="text-gray-600">{s.name}</span><b className="text-[#0A2463]">{n0(s.students)}</b></div>
              <div className="h-2 rounded-full bg-gray-100 mt-1"><div className="h-2 rounded-full" style={{ width: `${s.students / maxState * 100}%`, background: GOLD }} /></div></div>))
            : <p className="text-xs text-gray-500 mt-2">No states recorded yet.</p>}
        </div>
      </div>

      <div className="bg-[#0A2463] text-white rounded-2xl p-4">
        <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">INVESTOR SUMMARY (copy and paste)</p>
        <pre className="whitespace-pre-wrap text-xs mt-2 font-sans text-white/90">{summary}</pre>
      </div>
    </div>
  )
}
