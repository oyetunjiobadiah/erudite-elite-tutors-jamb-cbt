'use client'
// MY TUTORIAL (Phase E2) at /tutorial. Needs supabase-setup.sql section 8.
//  Students: join a tutorial centre with its access key (Premium + that centre's live classes), see / leave their centres.
//  Directors: register a tutorial (waits for the Super Admin), then see the access key, make a new key,
//             add teachers by email, change teachers back to students, remove members, open student reports (/admin).
//  Teachers of a centre: see the key and the member list.
//  Logos (SQL section 18): a logo is REQUIRED to register; students pick their tutorial from a searchable list with logos.
//  Classroom (SQL section 33, Dec 22): "🏫 Open classroom" -> /tutorial/class (assignments, mock tests, leaderboard, overview).
//  Dec 24 (section 37): this page is now a HUB. With tutorials it lists them (each opens its own space at /tutorial/class,
//  where Students, Settings, keys, plan, announcements, live classes and recordings live). Join / Register only show on
//  ?add=join / ?add=register, or when the account has no tutorial yet. Join handles PENDING (manual approval) and TUTOR keys.
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'   // keeps students logged in when offline
import { useProfile } from '../components/useProfile'
import { FONT_CLASSES, DISPLAY } from '../components/fonts'
import { brandOf, textOn, shade } from '../components/CentreManage'
import CentrePicker, { CentreLogo, uploadCentreLogo } from '../components/CentrePicker'
import { usePresence } from '../components/presence'
import { startPayment, naira as nairaOf } from '../components/payments'
import { useNoBuy } from '../components/playApp'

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

export default function TutorialPage() {
  const router = useRouter()
  usePresence('In My Tutorial')
  const [user, setUser] = useState<any>(null)
  const prof = useProfile(user)
  const [key, setKey] = useState('')
  const [pick, setPick] = useState<any>(null)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [add, setAdd] = useState<'' | 'join' | 'register'>('')
  const [requests, setRequests] = useState<any[]>([])
  const [showReg, setShowReg] = useState(false)
  const [reg, setReg] = useState({ name: '', city: '', address: '', phone: '', email: '', plan: 'basic' })
  const [logo, setLogo] = useState('')
  const [logoBusy, setLogoBusy] = useState(false)
  const [regMsg, setRegMsg] = useState('')
  const [setupMissing, setSetupMissing] = useState(false)
  const [plans, setPlans] = useState<any[]>([])
  // SELF-ENROLMENT (Dec 29): after picking a tutorial, 'key' = I'm already a student, 'enrol' = enrol myself and pay
  const [how, setHow] = useState<'key' | 'enrol'>('key')
  const [enrol, setEnrol] = useState<any>(null)
  const [paying, setPaying] = useState(false)
  const noBuy = useNoBuy()
  useEffect(() => {
    setEnrol(null); setHow('key')
    if (!pick?.id) return
    supabase.rpc('centre_enrol_info', { p_centre: pick.id }).then(({ data, error }: any) => setEnrol(error ? null : data), () => {})
  }, [pick?.id])
  const payEnrol = async () => {
    if (!pick || !enrol?.open) return
    if (!confirm(`Enrol in ${pick.name} for ${nairaOf(enrol.fee)}? You will pay securely with Paystack and join the tutorial straight away.`)) return
    setPaying(true); setMsg('')
    const e = await startPayment('enrol', { centre_id: pick.id })
    if (e) { setMsg('❌ ' + e); setPaying(false) }
  }

  useEffect(() => {
    try { const a = new URLSearchParams(window.location.search).get('add'); if (a === 'join' || a === 'register') { setAdd(a); if (a === 'register') setShowReg(true) } } catch {}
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
    loadRequests()
  }, [user])
  const loadRequests = () => supabase.rpc('my_join_requests').then((r: any) => setRequests(!r.error && Array.isArray(r.data) ? r.data : []), () => {})
  const goAdd = (a: '' | 'join' | 'register') => { setAdd(a); if (a === 'register') setShowReg(true); try { window.history.pushState(null, '', a ? `/tutorial?add=${a}` : '/tutorial'); window.scrollTo(0, 0) } catch {} }
  useEffect(() => { const back = () => { const a = new URLSearchParams(window.location.search).get('add'); setAdd(a === 'join' || a === 'register' ? a : '') }; window.addEventListener('popstate', back); return () => window.removeEventListener('popstate', back) }, [])
  const cancelRequest = async (r: any) => {
    if (!confirm(`Cancel your request to join ${r.name}?`)) return
    await supabase.from('centre_join_requests').delete().eq('centre_id', r.centre_id).eq('user_id', user.id); loadRequests()
  }

  const join = async () => {
    if (!key.trim() || !pick) return
    setBusy(true); setMsg('')
    try {
      const { data, error } = await supabase.rpc('join_centre', { p_key: key.trim(), p_centre: pick.id })
      if (error) throw error
      const res = String(data || ''), id = pick.id
      setKey(''); setPick(null); prof.reload(); loadRequests()
      if (res.startsWith('PENDING:')) setMsg(`⏳ Request sent to ${res.slice(8)}. You will see "Awaiting approval" until the tutorial approves you.`)
      else { setMsg(`🎉 ${res.startsWith('TUTOR:') ? 'You are now a tutor at ' + res.slice(6) : 'You joined ' + res}! Opening its space…`); setTimeout(() => router.push(`/tutorial/class?c=${id}`), 900) }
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
      if (pl && Number(pl.price_naira) === 0) setRegMsg(`✅ ${reg.name} is registered on the free Basic plan. Erudite Elite Tutors will check and activate it; open it from My Tutorial: its keys and payment are under Settings.`)
      else setRegMsg(`✅ ${reg.name} is registered and waiting for approval. Pay the yearly fee (${pl?.price_naira ? `${naira(pl.price_naira)}, ${pl.name} plan` : FEE}) to Erudite Elite Tutors; or pay online from your tutorial's Settings. Once paid, it is activated and its access keys appear there.`)
      setReg(r => ({ ...r, name: '', city: '', address: '', phone: '', plan: 'basic' })); setLogo(''); setShowReg(false); prof.reload(); setTimeout(() => goAdd(''), 2500)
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
  const hasAny = mine.length > 0 || requests.length > 0
  const showJoin = add === 'join' || !hasAny, showRegister = add === 'register' || !hasAny

  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF] pb-16`}>
      <div className="bg-[#0A2463] text-white px-4 py-4 sticky top-0 z-20 shadow-lg">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2">
          <div><p className="font-black text-lg" style={DISPLAY}>🏫 {add === 'join' ? 'Join a tutorial' : add === 'register' ? 'Register a tutorial' : 'My Tutorial'}</p><p className="text-[11px] text-[#D4AF37] font-bold">{add ? 'Erudite TestHub tutorials' : 'Your tutorials and classrooms'}</p></div>
          <button onClick={() => (add && hasAny) ? goAdd('') : router.push('/dashboard')} className="bg-white/10 border border-white/30 px-3 py-1.5 rounded-lg text-xs font-bold">← {add && hasAny ? 'My tutorials' : 'Dashboard'}</button>
        </div>
      </div>
      <div className="max-w-3xl mx-auto px-4 mt-4 space-y-4">
        {setupMissing && <p className="bg-yellow-50 border border-yellow-200 text-yellow-800 text-xs font-bold rounded-lg p-3">Tutorials are not switched on yet: the app owner needs to run the latest supabase-setup.sql (section 8).</p>}

        {!add && hasAny && (
          <>
            {mine.map((c: any) => {
              const st = statusOf(c), brand = brandOf(c), ink = textOn(brand)
              const staffHere = c.role === 'director' || c.role === 'teacher'
              const canEnter = c.active || staffHere
              return (
                <div key={c.centre_id} className="rounded-2xl overflow-hidden shadow-sm border bg-white">
                  <button disabled={!canEnter} onClick={() => router.push(`/tutorial/class?c=${c.centre_id}`)} className="w-full text-left p-4 flex items-center gap-3 disabled:opacity-80" style={{ background: `linear-gradient(120deg, ${brand}, ${shade(brand)})`, color: ink }}>
                    <CentreLogo url={c.logo_url} name={c.name} size={52} />
                    <span className="flex-1 min-w-0"><span className="block font-black text-lg break-words" style={DISPLAY}>{c.name}</span>
                      <span className="block text-[11px] font-bold opacity-80">{[ROLE_LABEL[c.role], c.city].filter(Boolean).join(' · ')}</span></span>
                    {canEnter && <span className="font-black text-sm whitespace-nowrap">Enter →</span>}
                  </button>
                  <div className="px-4 py-2.5 flex items-center gap-2 flex-wrap">
                    <span className={`text-[10px] font-bold px-2 py-1 rounded-full ${st.cls}`}>{st.t}</span>
                    {staffHere && usage(c) && <span className="text-[11px] font-bold text-[#0A2463]">{usage(c)}</span>}
                    {staffHere && c.waiting > 0 && <span className="text-[10px] font-black px-2 py-1 rounded-full bg-red-600 text-white">🙋 {c.waiting} waiting</span>}
                    <span className="flex-1" />
                    {c.role === 'student' && <button onClick={() => leave(c)} className="text-[11px] font-bold text-red-600">Leave</button>}
                  </div>
                </div>
              )
            })}
            {requests.map((r: any) => (
              <div key={r.centre_id} className="rounded-2xl border-2 border-dashed border-[#D4AF37] bg-[#FFFDF5] p-4 flex items-center gap-3 flex-wrap">
                <CentreLogo url={r.logo_url} name={r.name} size={48} />
                <div className="flex-1 min-w-[160px]"><p className="font-black text-[#0A2463] break-words">{r.name}</p><p className="text-xs font-bold text-[#B8860B]">⏳ Awaiting approval</p><p className="text-[11px] text-gray-500">The tutorial checks that you are their student. You get its classes and Premium once approved.</p></div>
                <button onClick={() => cancelRequest(r)} className="text-[11px] font-bold text-red-600 border border-red-200 rounded-lg px-2 py-1">Cancel request</button>
              </div>))}
            <div className="flex gap-2 flex-wrap pt-1">
              <button onClick={() => goAdd('join')} className="flex-1 min-w-[150px] bg-white border rounded-xl py-3 text-xs font-black text-[#0A2463]">＋ Join another tutorial</button>
              <button onClick={() => goAdd('register')} className="flex-1 min-w-[150px] bg-white border rounded-xl py-3 text-xs font-black text-[#0A2463]">🏫 Register a tutorial</button>
            </div>
            {msg && <p className="text-xs font-bold text-[#0A2463]">{msg}</p>}
          </>
        )}

        {!hasAny && !add && <p className="text-xs text-gray-600 px-1">You have not joined a tutorial yet. You still see Erudite Elite Tutors' own live classes. Join the tutorial you attend below, or register your own.</p>}
        {showJoin && <div className="bg-white rounded-2xl border p-4">
          <p className="font-black text-[#0A2463] text-lg" style={DISPLAY}>Join a tutorial</p>
          <p className="text-xs text-gray-500 mt-1">Find the tutorial you attend in the list, then type the student access key it gave you. Students of a subscribed tutorial get Premium and its live classes.</p>
          <div className="mt-2"><CentrePicker value={pick} onChange={(c: any) => { setPick(c); setKey(''); setMsg('') }} /></div>
          {pick && enrol?.open && !enrol.member && <div className="grid grid-cols-2 gap-2 mt-3">
            <button onClick={() => { setHow('key'); setMsg('') }} className={`rounded-xl border-2 p-3 text-left ${how === 'key' ? 'border-[#0A2463] bg-[#F5F7FF]' : 'border-gray-200'}`}>
              <p className="font-black text-sm text-[#0A2463]">🔑 I'm already a student</p><p className="text-[11px] text-gray-500 mt-0.5">Type the access key {pick.name} gave you.</p></button>
            <button onClick={() => { setHow('enrol'); setMsg('') }} className={`rounded-xl border-2 p-3 text-left ${how === 'enrol' ? 'border-[#D4AF37] bg-[#FFF8DC]' : 'border-gray-200'}`}>
              <p className="font-black text-sm text-[#0A2463]">📝 Enrol myself</p><p className="text-[11px] text-gray-500 mt-0.5">New here? Pay the fee and join now.</p></button>
          </div>}
          {pick && how === 'enrol' && enrol?.open && <div className="mt-3 rounded-xl border border-[#F3D27A] bg-[#FFFBEA] p-4">
            <p className="text-[11px] font-black tracking-widest text-[#B8860B]">ENROLMENT FEE</p>
            <p className="text-3xl font-black text-[#0A2463]" style={DISPLAY}>{nairaOf(enrol.fee)}</p>
            {enrol.note && <p className="text-sm text-gray-700 mt-1">{enrol.note}</p>}
            <p className="text-[11px] text-gray-500 mt-2">You join {pick.name} as soon as the payment goes through: its live classes, recordings, tests and assignments, plus Premium while the tutorial's plan is active. No access key needed.</p>
            {enrol.full ? <p className="text-sm font-bold text-red-700 mt-3">{pick.name} is full at the moment. Please contact the tutorial.</p>
              : noBuy ? <p className="text-sm font-bold text-[#0A2463] mt-3">To enrol, open Erudite TestHub in your web browser (Chrome) and pay there. Then come back to this app.</p>
              : <button disabled={paying} onClick={payEnrol} className="mt-3 w-full bg-[#0A2463] text-white font-black rounded-xl py-3 disabled:opacity-50">{paying ? 'Opening Paystack…' : `💳 Pay ${nairaOf(enrol.fee)} and enrol`}</button>}
          </div>}
          {pick && how === 'key' && <div className="flex gap-2 mt-2">
            <input value={key} onChange={e => setKey(e.target.value.toUpperCase())} onKeyDown={e => e.key === 'Enter' && join()} placeholder={`Access key of ${pick.name}`} aria-label={`Access key of ${pick.name}`} className="flex-1 min-w-0 border rounded-lg px-3 py-2 text-sm font-mono font-bold tracking-wider" />
            <button disabled={busy || !key.trim()} onClick={join} className="bg-[#D4AF37] text-[#0A2463] px-4 rounded-lg text-sm font-black disabled:opacity-40">Join</button>
          </div>}
          {msg && <p className="text-xs font-bold mt-2 text-[#0A2463]">{msg}</p>}
          <p className="text-[11px] text-gray-500 mt-2">Tutors: your director can give you a tutor key. Type it here the same way to join as a tutor.</p>
        </div>}

        {showRegister && <div className="bg-white rounded-2xl border p-4">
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
        </div>}
      </div>
    </div>
  )
}
