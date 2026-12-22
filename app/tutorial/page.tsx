'use client'
// MY TUTORIAL (Phase E2) at /tutorial. Needs supabase-setup.sql section 8.
//  Students: join a tutorial centre with its access key (Premium + that centre's live classes), see / leave their centres.
//  Directors: register a tutorial (waits for the Super Admin), then see the access key, make a new key,
//             add teachers by email, change teachers back to students, remove members, open student reports (/admin).
//  Teachers of a centre: see the key and the member list.
//  Logos (SQL section 18): a logo is REQUIRED to register; students pick their tutorial from a searchable list with logos.
//  Classroom (SQL section 33, Dec 22): "🏫 Open classroom" -> /tutorial/class (assignments, mock tests, leaderboard, overview).
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'   // keeps students logged in when offline
import { useProfile } from '../components/useProfile'
import { FONT_CLASSES, DISPLAY } from '../components/fonts'
import { startPayment } from '../components/payments'
import { usePlayApp } from '../components/playApp'
import AnnouncementsAdmin from '../components/AnnouncementsAdmin'
import CentrePicker, { CentreLogo, uploadCentreLogo } from '../components/CentrePicker'

const FEE = process.env.NEXT_PUBLIC_CENTRE_FEE || 'N100,000'   // only used if the plans table (SQL section 10) is missing
const naira = (n: any) => n == null ? '' : 'N' + Number(n).toLocaleString()
const lim = (n: any) => n == null ? 'unlimited' : n
// plan + usage line, e.g. "Silver plan · 3/15 staff · 20/50 students"
const usage = (c: any) => c.plan_name ? `${c.plan_name} plan · ${c.staff_count ?? 0}/${lim(c.max_staff)} tutors · ${c.student_count ?? 0}/${lim(c.max_students)} students` : ''
const priceText = (n: any) => n == null ? 'Contact us' : Number(n) === 0 ? 'Free' : naira(n)
const TIER: Record<string, string> = { basic: '#64748B', bronze: '#B45309', silver: '#6B7280', gold: '#D4AF37', platinum: '#0E7490', diamond: '#7C3AED', elite: '#0A2463', grandmaster: '#9F1239' }
const fmtDate = (d: any) => d ? new Date(d).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : ''
const ROLE_LABEL: Record<string, string> = { director: 'Director', teacher: 'Tutor', student: 'Student' }
const errText = (e: any) => String(e?.message || e || 'Something went wrong').replace(/^.*?ERROR:\s*/, '')

function statusOf(c: any) {
  if (c.status === 'pending') return { t: '⏳ Waiting for approval', cls: 'bg-yellow-100 text-yellow-800' }
  if (c.status === 'suspended') return { t: '⛔ Suspended', cls: 'bg-red-100 text-red-700' }
  if (!c.active) return { t: `⚠️ Expired ${fmtDate(c.paid_until)}`, cls: 'bg-red-100 text-red-700' }
  return { t: `✅ Active${c.paid_until ? ` until ${fmtDate(c.paid_until)}` : ''}`, cls: 'bg-green-100 text-green-800' }
}

function ManageCentre({ c, me, plans, onChanged }: { c: any, me: string, plans: any[], onChanged?: () => void }) {
  const play = usePlayApp()   // Play Store app: centre fees are not paid here (Google Play rule)
  const plan = plans.find(p => p.code === c.plan)
  const fee = plan?.price_naira ? `${naira(plan.price_naira)} for the ${plan.name} plan` : FEE
  const free = plan && Number(plan.price_naira) === 0
  const director = c.role === 'director'
  const [key, setKey] = useState('')
  const [members, setMembers] = useState<any[]>([])
  const [email, setEmail] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [showAnn, setShowAnn] = useState(false)
  const load = async () => {
    const k = await supabase.from('centre_keys').select('access_key').eq('centre_id', c.centre_id).maybeSingle()
    setKey(k.data?.access_key || '')
    const m = await supabase.from('centre_members').select('*').eq('centre_id', c.centre_id).limit(5000)
    const rows = m.data || []
    const ids = rows.map((r: any) => r.user_id)
    let byId: Record<string, any> = {}
    if (ids.length) {
      const p = await supabase.from('profiles').select('id, full_name, email').in('id', ids)
      ;(p.data || []).forEach((x: any) => { byId[x.id] = x })
    }
    const order: Record<string, number> = { director: 0, teacher: 1, student: 2 }
    setMembers(rows.map((r: any) => ({ ...r, ...byId[r.user_id] })).sort((a: any, b: any) => (order[a.role] - order[b.role]) || String(a.full_name || a.email).localeCompare(String(b.full_name || b.email))))
  }
  useEffect(() => { load() }, [c.centre_id])
  const run = async (fn: () => PromiseLike<any>, ok: string) => {
    setBusy(true); setMsg('')
    try { const r = await fn(); if (r?.error) throw r.error; setMsg(ok); await load() } catch (e) { setMsg('❌ ' + errText(e)) }
    setBusy(false)
  }
  const newKey = () => { if (confirm('Make a new access key? The old key will stop working for new students (students who already joined stay).')) run(() => supabase.rpc('reset_centre_key', { p_centre: c.centre_id }), '✅ New key made. Share it only with your students.') }
  const addTeacher = () => email.trim() && run(async () => { const r = await supabase.rpc('add_centre_teacher', { p_centre: c.centre_id, p_email: email.trim() }); if (!r.error) setEmail(''); return r }, '✅ Tutor added. They can now host live classes for your students.')
  const demote = (m: any) => confirm(`Make ${m.full_name || m.email} a student again?`) && run(() => supabase.rpc('demote_centre_teacher', { p_centre: c.centre_id, p_user: m.user_id }), '✅ Changed to student.')
  const remove = (m: any) => confirm(`Remove ${m.full_name || m.email} from ${c.name}?`) && run(() => supabase.from('centre_members').delete().eq('centre_id', c.centre_id).eq('user_id', m.user_id), '✅ Removed.')
  const copy = () => { try { navigator.clipboard.writeText(key); setMsg('✅ Key copied.') } catch {} }
  const counts = { teachers: members.filter(m => m.role !== 'student').length, students: members.filter(m => m.role === 'student').length }
  const changeLogo = async (e: any) => {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    await run(async () => { const url = await uploadCentreLogo(file, me); return supabase.rpc('set_centre_logo', { p_centre: c.centre_id, p_logo: url }) }, '✅ Logo changed. Students see it in the list of tutorials.')
    onChanged?.()
  }

  return (
    <div className="mt-3 border-t pt-3">
      {director && (
        <label className="mb-3 flex items-center gap-3 bg-[#F5F7FF] rounded-xl p-2.5 cursor-pointer">
          <CentreLogo url={c.logo_url} name={c.name} size={44} />
          <span className="flex-1 text-xs"><b className="text-[#0A2463]">Tutorial logo</b><br /><span className="text-gray-500">{c.logo_url ? 'Students see it next to your name in the list.' : 'Add your logo so students can find you.'}</span></span>
          <span className="text-xs font-bold border rounded-lg px-3 py-1.5 bg-white">{busy ? '…' : c.logo_url ? 'Change' : 'Upload'}</span>
          <input type="file" accept="image/*" className="hidden" disabled={busy} onChange={changeLogo} />
        </label>)}
      {c.status !== 'active' ? <p className="text-xs text-gray-600">{c.status === 'pending' && free
        ? 'Your tutorial is registered on the free Basic plan. Erudite Elite Tutors will check and activate it; its access key then appears here.'
        : c.status === 'pending'
        ? `Your tutorial is registered. Pay the yearly fee (${fee}) online with Paystack below and it is activated at once, with its access key shown here. (Paying by transfer instead? Erudite Elite Tutors activates it once the payment is confirmed.)`
        : 'This tutorial is suspended. Please contact Erudite Elite Tutors.'}</p> : (
        <>
          <div className="bg-[#0A2463] text-white rounded-xl p-3 flex items-center gap-3 flex-wrap">
            <div className="flex-1 min-w-[150px]"><p className="text-[10px] font-black tracking-widest text-[#D4AF37]">STUDENT ACCESS KEY</p>
              <p className="font-mono font-black text-xl tracking-wider">{key || '—'}</p>
              <p className="text-[10px] text-white/70">Share it ONLY with your own students. They enter it under My Tutorial.</p></div>
            <button onClick={copy} className="bg-white/15 border border-white/30 px-3 py-1.5 rounded-lg text-xs font-bold">Copy</button>
            {director && <button disabled={busy} onClick={newKey} className="bg-[#D4AF37] text-[#0A2463] px-3 py-1.5 rounded-lg text-xs font-black disabled:opacity-50">New key</button>}
          </div>
          {!c.active && <p className="text-xs font-bold text-red-600 mt-2">The yearly subscription has expired: students lose Premium and you cannot start live classes until it is renewed.</p>}
        </>
      )}
      {director && plan && !free && c.status !== 'suspended' && !play && (
        <div className="mt-3 bg-[#FFF8DC] border border-[#D4AF37] rounded-xl p-3 flex items-center gap-3 flex-wrap">
          <p className="flex-1 min-w-[180px] text-xs text-[#0A2463]"><b>{c.status === 'pending' ? 'Activate your tutorial' : 'Renew your plan'}</b> · {plan.name} plan · {naira(plan.price_naira)} a year{c.status === 'active' && c.paid_until ? ` · the new year is added after ${fmtDate(c.paid_until)}` : ''}</p>
          <button disabled={busy} onClick={async () => { setBusy(true); setMsg(''); const err = await startPayment('centre', { centre_id: c.centre_id, plan: c.plan }); if (err) { setMsg('❌ ' + err); setBusy(false) } }} className="bg-[#0A2463] text-white px-4 py-2 rounded-lg text-xs font-black disabled:opacity-50">💳 Pay {naira(plan.price_naira)} with Paystack</button>
        </div>
      )}
      {director && c.status === 'active' && (
        <div className="mt-3">
          <p className="text-xs font-bold text-[#0A2463]">Add a tutor (they must have signed up in the app first)</p>
          <div className="flex gap-2 mt-1">
            <input value={email} onChange={e => setEmail(e.target.value)} placeholder="tutor's email" className="flex-1 min-w-0 border rounded-lg px-3 py-2 text-sm" />
            <button disabled={busy || !email.trim()} onClick={addTeacher} className="bg-[#0A2463] text-white px-3 rounded-lg text-xs font-bold disabled:opacity-40">Add tutor</button>
          </div>
        </div>
      )}
      {msg && <p className="text-xs font-bold mt-2 text-[#0A2463]">{msg}</p>}
      {c.active && (c.role === 'director' || c.role === 'teacher') && (
        <div className="mt-3">
          <button onClick={() => setShowAnn(v => !v)} className="text-xs font-black bg-[#D4AF37] text-[#0A2463] rounded-lg px-3 py-2">{showAnn ? 'Hide announcements' : '📢 Post an announcement to your students'}</button>
          {showAnn && <div className="mt-3"><AnnouncementsAdmin centreId={c.centre_id} centreName={c.name} /></div>}
        </div>
      )}
      {c.status === 'active' && (
        <div className="mt-3">
          <p className="text-xs font-black text-gray-500">MEMBERS · {counts.teachers} staff (director + tutors) · {counts.students} students</p>
          <div className="mt-1 max-h-80 overflow-y-auto divide-y border rounded-lg">
            {members.map(m => (
              <div key={m.user_id} className="p-2 flex items-center gap-2">
                <div className="flex-1 min-w-0"><p className="text-sm font-bold break-words">{m.full_name || '(no name)'} <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-100">{ROLE_LABEL[m.role]}</span></p>
                  <p className="text-[11px] text-gray-500 truncate">{m.email}</p></div>
                {director && m.role === 'teacher' && <button disabled={busy} onClick={() => demote(m)} className="text-[11px] font-bold px-2 py-1 border rounded">Make student</button>}
                {director && m.user_id !== me && m.role !== 'director' && <button disabled={busy} onClick={() => remove(m)} className="text-[11px] font-bold px-2 py-1 text-red-600 border border-red-200 rounded">Remove</button>}
              </div>
            ))}
            {!members.length && <p className="p-3 text-xs text-gray-500">No members yet. Share the access key with your students.</p>}
          </div>
        </div>
      )}
    </div>
  )
}

export default function TutorialPage() {
  const router = useRouter()
  const [user, setUser] = useState<any>(null)
  const prof = useProfile(user)
  const [key, setKey] = useState('')
  const [pick, setPick] = useState<any>(null)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<string>('')
  const [showReg, setShowReg] = useState(false)
  const [reg, setReg] = useState({ name: '', city: '', address: '', phone: '', email: '', plan: 'basic' })
  const [logo, setLogo] = useState('')
  const [logoBusy, setLogoBusy] = useState(false)
  const [regMsg, setRegMsg] = useState('')
  const [setupMissing, setSetupMissing] = useState(false)
  const [plans, setPlans] = useState<any[]>([])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      const u = data.session?.user
      if (!u) { router.push('/'); return }
      setUser(u); setReg(r => ({ ...r, email: u.email || '' }))
    })
  }, [router])
  useEffect(() => {
    if (!user) return
    supabase.rpc('my_centres').then((r: any) => setSetupMissing(!!r.error), () => setSetupMissing(true))
    supabase.from('centre_plans').select('*').order('sort').then((r: any) => setPlans(!r.error && Array.isArray(r.data) ? r.data : []), () => {})
  }, [user])

  const join = async () => {
    if (!key.trim() || !pick) return
    setBusy(true); setMsg('')
    try {
      const { data, error } = await supabase.rpc('join_centre', { p_key: key.trim(), p_centre: pick.id })
      if (error) throw error
      setMsg(`🎉 You joined ${data}! You now have Premium while ${data} is subscribed, and you will see its live classes.`)
      setKey(''); setPick(null); prof.reload()
    } catch (e) { setMsg('❌ ' + errText(e)) }
    setBusy(false)
  }
  const leave = async (c: any) => {
    if (!confirm(`Leave ${c.name}? You will stop seeing its live classes.`)) return
    const { error } = await supabase.from('centre_members').delete().eq('centre_id', c.centre_id).eq('user_id', user.id)
    if (error) alert('Could not leave: ' + errText(error)); else prof.reload()
  }
  const register = async () => {
    setRegMsg('')
    if (!reg.name.trim() || !reg.phone.trim()) { setRegMsg('❌ Enter the tutorial name and a phone number.'); return }
    if (!logo) { setRegMsg("❌ Upload your tutorial's logo. Erudite Elite Tutors uses it to check that the tutorial is real."); return }
    setBusy(true)
    try {
      const args: any = { p_name: reg.name, p_city: reg.city, p_address: reg.address, p_phone: reg.phone, p_email: reg.email, p_logo: logo }
      args.p_plan = plans.length ? reg.plan : 'basic'
      const { error } = await supabase.rpc('register_centre', args)
      if (error) throw error
      const pl = plans.find(p => p.code === reg.plan)
      if (pl && Number(pl.price_naira) === 0) setRegMsg(`✅ ${reg.name} is registered on the free Basic plan. Erudite Elite Tutors will check and activate it; your student access key then appears on this page.`)
      else setRegMsg(`✅ ${reg.name} is registered and waiting for approval. Pay the yearly fee (${pl?.price_naira ? `${naira(pl.price_naira)}, ${pl.name} plan` : FEE}) to Erudite Elite Tutors; once payment is confirmed your tutorial is activated and its student access key appears on this page.`)
      setReg(r => ({ ...r, name: '', city: '', address: '', phone: '', plan: 'basic' })); setLogo(''); setShowReg(false); prof.reload()
    } catch (e) { setRegMsg('❌ ' + errText(e)) }
    setBusy(false)
  }

  const pickLogo = async (e: any) => {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file || !user) return
    setLogoBusy(true); setRegMsg('')
    try { setLogo(await uploadCentreLogo(file, user.id)) } catch (err) { setRegMsg('❌ ' + errText(err)) }
    setLogoBusy(false)
  }

  if (!user || !prof.loaded) return <div className="min-h-screen flex items-center justify-center text-[#0A2463] font-bold">Loading…</div>
  const mine = prof.centres || []

  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF] pb-16`}>
      <div className="bg-[#0A2463] text-white px-4 py-4 sticky top-0 z-20 shadow-lg">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2">
          <div><p className="font-black text-lg" style={DISPLAY}>🏫 My Tutorial</p><p className="text-[11px] text-[#D4AF37] font-bold">Join the tutorial you attend, or register your own</p></div>
          <button onClick={() => router.push('/dashboard')} className="bg-white/10 border border-white/30 px-3 py-1.5 rounded-lg text-xs font-bold">← Dashboard</button>
        </div>
      </div>
      <div className="max-w-3xl mx-auto px-4 mt-4 space-y-4">
        {setupMissing && <p className="bg-yellow-50 border border-yellow-200 text-yellow-800 text-xs font-bold rounded-lg p-3">Tutorials are not switched on yet: the app owner needs to run the latest supabase-setup.sql (section 8).</p>}

        <div className="bg-white rounded-2xl border p-4">
          <p className="font-black text-[#0A2463] text-lg" style={DISPLAY}>My tutorials</p>
          {!mine.length && <p className="text-xs text-gray-500 mt-1">You have not joined a tutorial yet. You still see Erudite Elite Tutors' own live classes.</p>}
          <div className="space-y-3 mt-2">
            {mine.map((c: any) => {
              const st = statusOf(c)
              const staffHere = c.role === 'director' || c.role === 'teacher'
              return (
                <div key={c.centre_id} className="border rounded-xl p-3">
                  <div className="flex items-start gap-2 flex-wrap">
                    <CentreLogo url={c.logo_url} name={c.name} size={44} />
                    <div className="flex-1 min-w-[140px]"><p className="font-black text-[#0A2463]">{c.name}</p><p className="text-[11px] text-gray-500">{[c.city, ROLE_LABEL[c.role]].filter(Boolean).join(' · ')}</p>
                      {c.role !== 'student' && usage(c) && <p className="text-[11px] font-bold text-[#0A2463]">{usage(c)}</p>}</div>
                    <span className={`text-[10px] font-bold px-2 py-1 rounded-full ${st.cls}`}>{st.t}</span>
                  </div>
                  <div className="flex gap-2 mt-2 flex-wrap">
                    {(c.active || (staffHere && c.status === 'active')) && <button onClick={() => router.push(`/tutorial/class?c=${c.centre_id}`)} className="px-3 py-1.5 rounded-lg text-xs font-black bg-[#D4AF37] text-[#0A2463]">🏫 Open classroom</button>}
                    {staffHere && <button onClick={() => setOpen(open === c.centre_id ? '' : c.centre_id)} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#0A2463] text-white">{open === c.centre_id ? 'Close' : '⚙️ Manage'}</button>}
                    {staffHere && c.active && <button onClick={() => router.push('/admin')} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white border">📊 Student reports</button>}
                    {c.role === 'student' && <button onClick={() => leave(c)} className="px-3 py-1.5 rounded-lg text-xs font-bold text-red-600 border border-red-200">Leave</button>}
                  </div>
                  {staffHere && open === c.centre_id && <ManageCentre c={c} me={user.id} plans={plans} onChanged={prof.reload} />}
                </div>
              )
            })}
          </div>
        </div>

        <div className="bg-white rounded-2xl border p-4">
          <p className="font-black text-[#0A2463] text-lg" style={DISPLAY}>Join a tutorial</p>
          <p className="text-xs text-gray-500 mt-1">Find the tutorial you attend in the list, then type the student access key it gave you. Students of a subscribed tutorial get Premium and its live classes.</p>
          <div className="mt-2"><CentrePicker value={pick} onChange={(c: any) => { setPick(c); setKey(''); setMsg('') }} /></div>
          {pick && <div className="flex gap-2 mt-2">
            <input value={key} onChange={e => setKey(e.target.value.toUpperCase())} onKeyDown={e => e.key === 'Enter' && join()} placeholder={`Access key of ${pick.name}`} aria-label={`Access key of ${pick.name}`} className="flex-1 min-w-0 border rounded-lg px-3 py-2 text-sm font-mono font-bold tracking-wider" />
            <button disabled={busy || !key.trim()} onClick={join} className="bg-[#D4AF37] text-[#0A2463] px-4 rounded-lg text-sm font-black disabled:opacity-40">Join</button>
          </div>}
          {msg && <p className="text-xs font-bold mt-2 text-[#0A2463]">{msg}</p>}
        </div>

        <div className="bg-white rounded-2xl border p-4">
          <div className="flex items-center justify-between gap-2">
            <div><p className="font-black text-[#0A2463] text-lg" style={DISPLAY}>Own a tutorial? Register it</p>
              <p className="text-xs text-gray-500 mt-1">Get your own space: your teachers host live classes only your students see, you follow every student's results, and your students get Premium. {plans.some(p => p.active && p.price_naira) ? `${plans.some(p => p.active && Number(p.price_naira) === 0) ? 'Free Basic plan; paid' : 'Yearly'} plans from ${naira(Math.min(...plans.filter(p => p.active && p.price_naira).map(p => p.price_naira)))} a year.` : `Yearly fee: ${FEE}.`}</p></div>
            {!showReg && <button onClick={() => setShowReg(true)} className="bg-[#0A2463] text-white px-3 py-2 rounded-lg text-xs font-bold whitespace-nowrap">Register</button>}
          </div>
          {showReg && (
            <div className="grid gap-2 mt-3">
              <input value={reg.name} onChange={e => setReg({ ...reg, name: e.target.value })} placeholder="Tutorial name, e.g. Exam Scholars Tutorial" className="border rounded-lg px-3 py-2 text-sm" />
              <label className={`flex items-center gap-3 rounded-xl p-3 cursor-pointer border-2 ${logo ? 'border-green-300 bg-green-50' : 'border-dashed border-[#0A2463]/40 bg-[#F5F7FF]'}`}>
                <CentreLogo url={logo} name={reg.name || 'Logo'} size={56} />
                <span className="flex-1 text-xs"><b className="text-[#0A2463] text-sm">Tutorial logo <span className="text-red-600">*</span></b><br />
                  <span className="text-gray-500">{logoBusy ? 'Uploading…' : logo ? '✅ Logo ready. Tap to change it.' : 'Required. A clear picture of your tutorial\'s logo (JPG or PNG). We use it to confirm your tutorial is real, and students see it in the list.'}</span></span>
                <span className="text-xs font-bold border rounded-lg px-3 py-1.5 bg-white whitespace-nowrap">{logo ? 'Change' : 'Upload'}</span>
                <input type="file" accept="image/*" className="hidden" disabled={logoBusy} onChange={pickLogo} />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input value={reg.city} onChange={e => setReg({ ...reg, city: e.target.value })} placeholder="City / town" className="border rounded-lg px-3 py-2 text-sm min-w-0" />
                <input value={reg.phone} onChange={e => setReg({ ...reg, phone: e.target.value })} placeholder="Phone number" className="border rounded-lg px-3 py-2 text-sm min-w-0" />
              </div>
              <input value={reg.address} onChange={e => setReg({ ...reg, address: e.target.value })} placeholder="Address" className="border rounded-lg px-3 py-2 text-sm" />
              <input value={reg.email} onChange={e => setReg({ ...reg, email: e.target.value })} placeholder="Contact email" className="border rounded-lg px-3 py-2 text-sm" />
              {plans.some(p => p.active) && (
                <div className="mt-1">
                  <p className="text-sm font-black text-[#0A2463]" style={DISPLAY}>Choose a yearly plan</p>
                  <p className="text-[11px] text-gray-500">Every plan: 1 director + your tutors, private live classes, Premium for all your students, student reports.</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-3">
                    {plans.filter(p => p.active).map(p => {
                      const on = reg.plan === p.code, col = TIER[p.code] || '#0A2463'
                      return (
                        <button key={p.code} type="button" onClick={() => setReg({ ...reg, plan: p.code })} aria-pressed={on}
                          className={`relative text-left rounded-2xl overflow-hidden bg-white transition-all ${on ? 'ring-4 ring-[#D4AF37] shadow-xl -translate-y-0.5' : 'border border-gray-200 shadow-sm hover:shadow-md'}`}>
                          <div className="px-4 py-2.5 text-white flex items-center justify-between" style={{ background: col }}>
                            <span className="font-black tracking-wide" style={DISPLAY}>{p.name}</span>
                            {on && <span className="text-[10px] font-black bg-white text-[#0A2463] px-2 py-0.5 rounded-full">✓ CHOSEN</span>}
                          </div>
                          <div className="p-4">
                            <p className="text-2xl font-black text-[#0A2463] leading-none">{priceText(p.price_naira)}{p.price_naira ? <span className="text-xs font-bold text-gray-500"> /year</span> : null}</p>
                            <ul className="mt-3 space-y-1.5 text-[12px] text-gray-700">
                              <li className="flex gap-2"><span className="text-green-600 font-black">✓</span><span>1 director</span></li>
                              <li className="flex gap-2"><span className="text-green-600 font-black">✓</span><span>Up to <b>{lim(p.max_staff)}</b> tutors / admins</span></li>
                              <li className="flex gap-2"><span className="text-green-600 font-black">✓</span><span>Up to <b>{lim(p.max_students)}</b> students, all Premium</span></li>
                            </ul>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
              <p className="text-[11px] text-gray-500">You (this account) become the tutorial's Director.</p>
              <div className="flex gap-2">
                <button disabled={busy || logoBusy} onClick={register} className="flex-1 bg-[#0A2463] text-white py-2.5 rounded-lg text-sm font-black disabled:opacity-50">Submit registration</button>
                <button onClick={() => setShowReg(false)} className="px-4 border rounded-lg text-sm font-bold">Cancel</button>
              </div>
            </div>
          )}
          {regMsg && <p className="text-xs font-bold mt-2 text-[#0A2463]">{regMsg}</p>}
        </div>
      </div>
    </div>
  )
}
