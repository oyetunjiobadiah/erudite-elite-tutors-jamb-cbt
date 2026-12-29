'use client'
// ADMIN / TUTOR DASHBOARD (Phase E) at /admin. Needs supabase-setup.sql sections 5-7.
// Who sees it: teachers, admins and the Super Admin (profiles.role), plus the older app_metadata / NEXT_PUBLIC_TEACHER_EMAILS tutors.
//  - Users tab: list + search + filter; admins give/remove Premium (1 year) and set roles.
//    Only the Super Admin can add or remove admins (also enforced by the database).
//  - Student Reports tab: a student's online results, per-subject averages, score trend and weak topics.
//  - Export: all online results as a CSV spreadsheet.
//  - Tutorial centres (Phase E2, supabase-setup.sql section 8): a Centre filter on Users; centre directors/teachers see
//    only their own centres' students (the database decides). Admins get a Centres tab: approve / renew (+1 year),
//    suspend, create a tutorial, see access keys and member counts.
import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'   // keeps students logged in when offline
import { useProfile, premiumActive } from '../components/useProfile'
import { FONT_CLASSES, DISPLAY } from '../components/fonts'
import ContentManager from '../components/ContentManager'
import PaymentsAdmin from '../components/PaymentsAdmin'
import GrowthAdmin from '../components/GrowthAdmin'
import PrizesAdmin from '../components/PrizesAdmin'
import SupportAdmin from '../components/SupportAdmin'
import AnnouncementsAdmin from '../components/AnnouncementsAdmin'
import { CentreLogo, uploadCentreLogo } from '../components/CentrePicker'
import GamesReport from '../components/GamesReport'
import ReferralsAdmin from '../components/ReferralsAdmin'
import EnrolmentsAdmin from '../components/EnrolmentsAdmin'

const fmtDate = (d: any) => d ? new Date(d).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : ''
const pct = (s: number, t: number) => t ? Math.round(s / t * 100) : 0
const ROLE_LABEL: Record<string, string> = { student: 'Student', teacher: 'Teacher', admin: 'Admin', super_admin: 'Super Admin' }
const ROLE_STYLE: Record<string, string> = { student: 'bg-gray-100 text-gray-700', teacher: 'bg-blue-100 text-blue-800', admin: 'bg-purple-100 text-purple-800', super_admin: 'bg-[#D4AF37] text-[#0A2463]' }

function Bar({ label, value, sub }: { label: string, value: number, sub?: string }) {
  const color = value >= 70 ? 'bg-green-600' : value >= 50 ? 'bg-[#D4AF37]' : 'bg-red-500'
  return (
    <div className="mb-2">
      <div className="flex justify-between text-xs font-bold"><span className="truncate pr-2">{label}</span><span>{value}%{sub ? ` · ${sub}` : ''}</span></div>
      <div className="h-2.5 bg-gray-200 rounded-full mt-1 overflow-hidden"><div className={`h-full ${color}`} style={{ width: `${Math.max(2, value)}%` }} /></div>
    </div>
  )
}

export default function AdminPage() {
  const router = useRouter()
  const [user, setUser] = useState<any>(null)
  const [checked, setChecked] = useState(false)
  const prof = useProfile(user)
  const [tab, setTab] = useState<'users' | 'reports' | 'centres' | 'content' | 'payments' | 'announce' | 'growth' | 'prizes' | 'referrals' | 'support'>('users')
  const [people, setPeople] = useState<any[]>([])
  const [loadErr, setLoadErr] = useState('')
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [busy, setBusy] = useState('')
  const [student, setStudent] = useState<any>(null)
  const [results, setResults] = useState<any[]>([])
  const [resLoading, setResLoading] = useState(false)
  const [centreList, setCentreList] = useState<any[]>([])
  const [members, setMembers] = useState<any[]>([])
  const [keys, setKeys] = useState<Record<string, string>>({})
  const [centreF, setCentreF] = useState('')
  // opened from My Tutorial (/admin?centre=<id>): show only that tutorial's members
  useEffect(() => { try { const c = new URLSearchParams(window.location.search).get('centre'); if (c) { setCentreF(c); setTab('users') } } catch {} }, [])
  const [newC, setNewC] = useState({ name: '', city: '', email: '', years: 1, plan: 'basic', logo: '' })
  const [plans, setPlans] = useState<any[]>([])
  const [cMsg, setCMsg] = useState('')

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      const u = data.session?.user
      if (!u) { router.push('/'); return }
      setUser(u); setChecked(true)
    })
  }, [router])

  const loadPeople = async () => {
    setLoadErr('')
    const { data, error } = await supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(5000)
    if (error) setLoadErr('Could not load users. Has supabase-setup.sql (sections 5-7) been run in Supabase? ' + error.message)
    setPeople(data || [])
  }
  useEffect(() => { if (prof.loaded && prof.staff) loadPeople() }, [prof.loaded, prof.staff])

  const loadCentres = async () => {
    try {
      const m = await supabase.from('centre_members').select('centre_id, user_id, role').limit(50000)
      if (m.error) return   // section 8 not run yet
      setMembers(m.data || [])
      const pl = await supabase.from('centre_plans').select('*').order('sort')
      if (!pl.error) setPlans(pl.data || [])
      if (prof.admin) {
        const c = await supabase.from('centres').select('*').order('created_at', { ascending: false }).limit(5000)
        setCentreList(c.data || [])
        const k = await supabase.from('centre_keys').select('*').limit(5000)
        const km: Record<string, string> = {}; (k.data || []).forEach((x: any) => { km[x.centre_id] = x.access_key }); setKeys(km)
      } else {
        setCentreList((prof.centreStaff || []).map((c: any) => ({ id: c.centre_id, name: c.name, city: c.city, status: c.status, paid_until: c.paid_until })))
      }
    } catch {}
  }
  useEffect(() => { if (prof.loaded && prof.staff) loadCentres() }, [prof.loaded, prof.staff, prof.admin, prof.centreStaff?.length])
  const centreName = useMemo(() => { const m: Record<string, string> = {}; centreList.forEach(c => { m[c.id] = c.name }); return m }, [centreList])
  const centresOf = useMemo(() => {
    const m: Record<string, string[]> = {}
    members.forEach(x => { if (centreName[x.centre_id]) (m[x.user_id] = m[x.user_id] || []).push(centreName[x.centre_id]) })
    return m
  }, [members, centreName])
  const centreRun = async (fn: () => PromiseLike<any>, ok: string) => {
    setCMsg(''); setBusy('centre')
    try { const r = await fn(); if (r?.error) throw r.error; setCMsg(ok); await loadCentres(); await loadPeople() } catch (e: any) { setCMsg('❌ ' + (e?.message || e)) }
    setBusy('')
  }
  const approve = (c: any) => confirm(`${c.status === 'active' ? 'Renew' : 'Approve'} ${c.name} for 1 year?`) && centreRun(() => supabase.rpc('approve_centre', { p_centre: c.id, p_years: 1 }), `✅ ${c.name} is active.`)
  const setStatus = (c: any, status: string) => confirm(`${status === 'suspended' ? 'Suspend' : 'Re-activate'} ${c.name}?`) && centreRun(() => supabase.from('centres').update({ status }).eq('id', c.id), '✅ Saved.')
  const createCentre = () => newC.name.trim() && centreRun(async () => {
    const args: any = { p_name: newC.name, p_city: newC.city, p_director_email: newC.email, p_years: newC.years, p_plan: plans.length ? newC.plan : 'basic' }
    if (newC.logo) args.p_logo = newC.logo
    const r = await supabase.rpc('admin_create_centre', args)
    if (!r.error) setNewC({ name: '', city: '', email: '', years: 1, plan: 'basic', logo: '' }); return r
  }, '✅ Tutorial created and active. Its access key is shown below.')
  // logos: upload into the admin's own folder of the 'centre-logos' bucket
  const logoFile = async (e: any, then: (url: string) => PromiseLike<any> | void) => {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file || !user) return
    setCMsg(''); setBusy('centre')
    try { const url = await uploadCentreLogo(file, user.id); await then(url) } catch (err: any) { setCMsg('❌ ' + (err?.message || err)) }
    setBusy('')
  }
  const changeLogo = (c: any) => (e: any) => logoFile(e, url => centreRun(() => supabase.rpc('set_centre_logo', { p_centre: c.id, p_logo: url }), `✅ Logo of ${c.name} changed.`))
  const setPlan = (c: any, plan: string) => confirm(`Move ${c.name} to the ${plans.find(p => p.code === plan)?.name || plan} plan?`) && centreRun(() => supabase.from('centres').update({ plan }).eq('id', c.id), '✅ Plan changed.')
  const naira = (n: any) => n == null ? '' : 'N' + Number(n).toLocaleString()
  const cStatus = (c: any) => c.status !== 'active' ? c.status : (c.paid_until && new Date(c.paid_until).getTime() < Date.now() ? 'expired' : 'active')

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    const inCentre = (id: string) => members.some(m => m.user_id === id && m.centre_id === centreF)
    return people.filter(p => {
      if (centreF === 'none' && (centresOf[p.id] || []).length) return false
      if (centreF && centreF !== 'none' && !inCentre(p.id)) return false
      if (s && !`${p.full_name || ''} ${p.email || ''}`.toLowerCase().includes(s)) return false
      if (filter === 'students') return (p.role || 'student') === 'student'
      if (filter === 'premium') return premiumActive(p)
      if (filter === 'free') return (p.role || 'student') === 'student' && !premiumActive(p)
      if (filter === 'staff') return p.role !== 'student'
      return true
    })
  }, [people, q, filter, centreF, members, centresOf])

  const counts = useMemo(() => ({
    all: people.length,
    students: people.filter(p => (p.role || 'student') === 'student').length,
    premium: people.filter(premiumActive).length,
    staff: people.filter(p => p.role && p.role !== 'student').length,
  }), [people])

  const update = async (p: any, patch: any, what: string) => {
    if (!confirm(`${what} for ${p.full_name || p.email}?`)) return
    setBusy(p.id)
    const { error } = await supabase.from('profiles').update(patch).eq('id', p.id)
    setBusy('')
    if (error) { alert('Not saved: ' + error.message); return }
    await loadPeople()
  }
  const giveYear = (p: any) => {
    const base = premiumActive(p) ? new Date(p.premium_until) : new Date()
    base.setFullYear(base.getFullYear() + 1)
    update(p, { premium_until: base.toISOString() }, `Give Premium until ${fmtDate(base)}`)
  }
  const removePremium = (p: any) => update(p, { premium_until: null }, 'Remove Premium')
  const setRole = (p: any, role: string) => update(p, { role }, `Change role to ${ROLE_LABEL[role]}`)

  const openStudent = async (p: any) => {
    setStudent(p); setTab('reports'); setResLoading(true)
    const { data } = await supabase.from('exam_results').select('*').eq('user_id', p.id).order('created_at', { ascending: false }).limit(300)
    setResults(data || []); setResLoading(false)
    window.scrollTo({ top: 0 })
  }

  const report = useMemo(() => {
    if (!results.length) return null
    const avg = Math.round(results.reduce((s, r) => s + pct(r.score, r.total), 0) / results.length)
    const avgJamb = Math.round(results.reduce((s, r) => s + (r.jamb_score ?? Math.round(r.score / Math.max(1, r.total) * 400)), 0) / results.length)
    const subj: Record<string, { s: number, t: number }> = {}
    const top: Record<string, { s: number, t: number }> = {}
    results.forEach(r => {
      Object.entries(r.per_subject || {}).forEach(([k, v]: any) => { subj[k] = subj[k] || { s: 0, t: 0 }; subj[k].s += v.score || 0; subj[k].t += v.total || 0 })
      Object.entries(r.per_topic || {}).forEach(([k, v]: any) => { top[k] = top[k] || { s: 0, t: 0 }; top[k].s += v.score || 0; top[k].t += v.total || 0 })
    })
    const subjects = Object.entries(subj).map(([k, v]) => ({ k, p: pct(v.s, v.t), n: v.t })).sort((a, b) => a.p - b.p)
    const weak = Object.entries(top).filter(([, v]) => v.t >= 3).map(([k, v]) => ({ k: k.replace('|', ' – '), p: pct(v.s, v.t), n: v.t }))
      .filter(x => x.p < 50).sort((a, b) => a.p - b.p).slice(0, 10)
    const trend = [...results].slice(0, 20).reverse().map(r => pct(r.score, r.total))
    return { avg, avgJamb, subjects, weak, trend }
  }, [results])

  const exportCsv = async () => {
    setBusy('csv')
    const { data, error } = await supabase.from('exam_results').select('*').order('created_at', { ascending: false }).limit(20000)
    setBusy('')
    if (error) { alert('Could not export: ' + error.message); return }
    const byId: Record<string, any> = {}; people.forEach(p => { byId[p.id] = p })
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const rows = [['Date', 'Name', 'Email', 'Phone', 'State', 'Mode', 'Subjects', 'Topic', 'Score', 'Total', 'Percent', 'JAMB /400']]
    ;(data || []).forEach((r: any) => rows.push([new Date(r.created_at).toLocaleString(), byId[r.user_id]?.full_name || '', byId[r.user_id]?.email || '', byId[r.user_id]?.phone || '', byId[r.user_id]?.state || '',
      r.mode || '', (r.subjects || []).join(' + '), r.topic || '', r.score, r.total, pct(r.score, r.total), r.jamb_score ?? '']))
    const blob = new Blob(['﻿' + rows.map(r => r.map(esc).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `exam-results-${new Date().toISOString().slice(0, 10)}.csv`; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }

  if (!checked || !prof.loaded) return <div className="min-h-screen flex items-center justify-center text-[#0A2463] font-bold">Loading…</div>
  if (!prof.staff) return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center bg-[#F5F7FF]">
      <p className="text-4xl">🔒</p><p className="font-black text-[#0A2463] mt-2">This page is for tutors and admins only.</p>
      <p className="text-xs text-gray-500 mt-3 max-w-sm">Signed in as <b>{user?.email || 'unknown'}</b>. The app reads your role as <b>{prof.role}</b>{prof.profileError ? <> ({prof.profileError})</> : null}.</p>
      <button onClick={() => router.push('/dashboard')} className="mt-4 bg-[#0A2463] text-white font-bold px-4 py-2 rounded-lg text-sm">Back to Dashboard</button>
    </div>
  )

  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF] pb-16`}>
      <div className="bg-[#0A2463] text-white px-4 py-4 sticky top-0 z-20 shadow-lg">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-2">
          <div>
            <p className="font-black text-lg" style={DISPLAY}>🛡️ Admin / Tutor Dashboard</p>
            <p className="text-[11px] text-[#D4AF37] font-bold">{prof.globalStaff || prof.admin ? (ROLE_LABEL[prof.role] || 'Tutor') : (prof.centreStaff || []).map((c: any) => `${c.role === 'director' ? 'Director' : 'Teacher'}, ${c.name}`).join(' · ')} · {user?.email}</p>
          </div>
          <button onClick={() => router.push('/dashboard')} className="bg-white/10 border border-white/30 px-3 py-1.5 rounded-lg text-xs font-bold">← Dashboard</button>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 mt-4">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[['Users', counts.all], ['Students', counts.students], ['Premium active', counts.premium], ['Staff', counts.staff]].map(([l, v]) => (
            <div key={l as string} className="bg-white rounded-xl p-4 border"><p className="text-2xl font-black text-[#0A2463]">{v as number}</p><p className="text-xs text-gray-500 font-bold">{l}</p></div>
          ))}
        </div>

        <div className="flex gap-2 mt-4 flex-wrap">
          <button onClick={() => setTab('users')} className={`px-4 py-2 rounded-lg text-sm font-bold ${tab === 'users' ? 'bg-[#0A2463] text-white' : 'bg-white border'}`}>👥 Users</button>
          <button onClick={() => setTab('reports')} className={`px-4 py-2 rounded-lg text-sm font-bold ${tab === 'reports' ? 'bg-[#0A2463] text-white' : 'bg-white border'}`}>📊 Student Reports</button>
          {prof.admin && <button onClick={() => setTab('centres')} className={`px-4 py-2 rounded-lg text-sm font-bold ${tab === 'centres' ? 'bg-[#0A2463] text-white' : 'bg-white border'}`}>🏫 Tutorial Centres{centreList.filter(c => c.status === 'pending').length ? ` (${centreList.filter(c => c.status === 'pending').length} new)` : ''}</button>}
          {prof.globalStaff && <button onClick={() => setTab('content')} className={`px-4 py-2 rounded-lg text-sm font-bold ${tab === 'content' ? 'bg-[#0A2463] text-white' : 'bg-white border'}`}>📚 Questions & Notes</button>}
          {prof.admin && <button onClick={() => setTab('growth')} className={`px-4 py-2 rounded-lg text-sm font-bold ${tab === 'growth' ? 'bg-[#0A2463] text-white' : 'bg-white border'}`}>📈 Growth</button>}
          {prof.admin && <button onClick={() => setTab('payments')} className={`px-4 py-2 rounded-lg text-sm font-bold ${tab === 'payments' ? 'bg-[#0A2463] text-white' : 'bg-white border'}`}>💳 Payments</button>}
          {prof.admin && <button onClick={() => setTab('prizes')} className={`px-4 py-2 rounded-lg text-sm font-bold ${tab === 'prizes' ? 'bg-[#0A2463] text-white' : 'bg-white border'}`}>🏆 Prizes</button>}
          {prof.admin && <button onClick={() => setTab('referrals')} className={`px-4 py-2 rounded-lg text-sm font-bold ${tab === 'referrals' ? 'bg-[#0A2463] text-white' : 'bg-white border'}`}>💰 Referrals</button>}
          {prof.globalStaff && <button onClick={() => setTab('support')} className={`px-4 py-2 rounded-lg text-sm font-bold ${tab === 'support' ? 'bg-[#0A2463] text-white' : 'bg-white border'}`}>💬 Support & AI</button>}
          {prof.globalStaff && <button onClick={() => setTab('announce')} className={`px-4 py-2 rounded-lg text-sm font-bold ${tab === 'announce' ? 'bg-[#0A2463] text-white' : 'bg-white border'}`}>📢 Announcements</button>}
          <button onClick={exportCsv} disabled={busy === 'csv'} className="px-4 py-2 rounded-lg text-sm font-bold bg-green-600 text-white disabled:opacity-50">{busy === 'csv' ? 'Exporting…' : '⬇ Export results (CSV)'}</button>
        </div>

        {loadErr && <p className="mt-3 bg-red-50 border border-red-200 text-red-700 text-xs font-bold rounded-lg p-3">{loadErr}</p>}

        {tab === 'users' && (
          <div className="mt-4">
            <div className="flex gap-2 flex-wrap">
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name or email…" className="flex-1 min-w-[200px] border rounded-lg px-3 py-2 text-sm" />
              <select value={filter} onChange={e => setFilter(e.target.value)} className="border rounded-lg px-3 py-2 text-sm font-bold">
                <option value="all">All users</option><option value="students">Students</option><option value="premium">Premium active</option>
                <option value="free">Free students</option><option value="staff">Teachers & admins</option>
              </select>
              {centreList.length > 0 && (
                <select value={centreF} onChange={e => setCentreF(e.target.value)} className="border rounded-lg px-3 py-2 text-sm font-bold max-w-full">
                  <option value="">All centres</option>
                  {prof.admin && <option value="none">Erudite Elite (no centre)</option>}
                  {centreList.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
            </div>
            {!prof.admin && <p className="text-[11px] text-gray-500 mt-2">You can view users and open reports. Only admins can change Premium or roles.</p>}
            <div className="mt-3 space-y-2">
              {shown.map(p => {
                const prem = premiumActive(p)
                const role = p.role || 'student'
                const canRole = prof.admin && p.id !== user?.id && (prof.superAdmin || !['admin', 'super_admin'].includes(role))
                return (
                  <div key={p.id} className="bg-white rounded-xl border p-3 flex flex-col md:flex-row md:items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-sm text-[#0A2463] [overflow-wrap:anywhere]">{p.full_name || '(no name)'} <span className={`ml-1 inline-block whitespace-nowrap text-[10px] px-2 py-0.5 rounded-full ${ROLE_STYLE[role]}`}>{ROLE_LABEL[role]}</span></p>
                      <p className="text-xs text-gray-500 [overflow-wrap:anywhere]">{p.email}</p>
                      {(p.phone || p.state) && <p className="text-[11px] text-gray-500 truncate">{[p.phone && `📞 ${p.phone}`, p.state && `📍 ${p.state}`].filter(Boolean).join(' · ')}</p>}
                      {(centresOf[p.id] || []).length > 0 && <p className="text-[11px] text-[#0A2463] font-bold [overflow-wrap:anywhere]">🏫 {centresOf[p.id].join(', ')}</p>}
                      <p className={`text-[11px] font-bold mt-0.5 ${prem ? 'text-green-700' : 'text-gray-400'}`}>{prem ? `⭐ ${p.trial_until && new Date(p.trial_until).getTime() === new Date(p.premium_until).getTime() ? 'Free trial' : 'Premium'} until ${fmtDate(p.premium_until)}` : p.premium_until ? `Premium expired ${fmtDate(p.premium_until)}` : 'Free plan'}</p>
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      <button onClick={() => openStudent(p)} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white border">📊 Report</button>
                      {prof.admin && <button disabled={busy === p.id} onClick={() => giveYear(p)} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#D4AF37] text-[#0A2463] disabled:opacity-50">{prem ? '+1 year Premium' : 'Give Premium (1 year)'}</button>}
                      {prof.admin && p.premium_until && <button disabled={busy === p.id} onClick={() => removePremium(p)} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-red-50 text-red-700 border border-red-200 disabled:opacity-50">Remove Premium</button>}
                      {canRole && (
                        <select value={role} disabled={busy === p.id} onChange={e => setRole(p, e.target.value)} className="border rounded-lg px-2 py-1.5 text-xs font-bold">
                          <option value="student">Student</option><option value="teacher">Teacher</option>
                          {prof.superAdmin && <option value="admin">Admin</option>}
                          {prof.superAdmin && <option value="super_admin">Super Admin</option>}
                        </select>
                      )}
                    </div>
                  </div>
                )
              })}
              {!shown.length && !loadErr && <p className="text-center text-sm text-gray-500 py-8">No users match.</p>}
            </div>
          </div>
        )}

        {tab === 'content' && prof.globalStaff && <ContentManager />}
        {tab === 'announce' && prof.globalStaff && <AnnouncementsAdmin isAdmin={prof.admin} centres={centreList} showKeys={prof.superAdmin} />}
        {tab === 'growth' && prof.admin && <GrowthAdmin />}
        {tab === 'prizes' && prof.admin && <PrizesAdmin />}
        {tab === 'referrals' && prof.admin && <ReferralsAdmin />}
        {tab === 'support' && prof.globalStaff && <SupportAdmin isAdmin={prof.admin} />}
        {tab === 'payments' && prof.admin && <PaymentsAdmin people={people} centres={centreList} plans={plans} onChanged={() => { loadPeople(); loadCentres() }} />}
        {tab === 'payments' && prof.admin && <EnrolmentsAdmin />}

        {tab === 'centres' && prof.admin && (
          <div className="mt-4 space-y-3">
            <div className="bg-white rounded-xl border p-4">
              <p className="font-black text-[#0A2463]">➕ Create a tutorial centre</p>
              <p className="text-[11px] text-gray-500">For a tutorial that has paid you. The director must have signed up in the app first (leave the email empty to set it later). Tutorials can also register themselves under My Tutorial; they appear below as pending.</p>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-2 mt-2 [&>*]:min-w-0">
                <input value={newC.name} onChange={e => setNewC({ ...newC, name: e.target.value })} placeholder="Tutorial name" className="border rounded-lg px-3 py-2 text-sm md:col-span-2" />
                <input value={newC.city} onChange={e => setNewC({ ...newC, city: e.target.value })} placeholder="City" className="border rounded-lg px-3 py-2 text-sm" />
                <select value={newC.years} onChange={e => setNewC({ ...newC, years: Number(e.target.value) })} className="border rounded-lg px-3 py-2 text-sm font-bold">
                  <option value={1}>Paid: 1 year</option><option value={2}>Paid: 2 years</option><option value={3}>Paid: 3 years</option>
                </select>
                {plans.length > 0 && <select value={newC.plan} onChange={e => setNewC({ ...newC, plan: e.target.value })} className="border rounded-lg px-3 py-2 text-sm font-bold">
                  {plans.map(p => <option key={p.code} value={p.code}>{p.name}{p.price_naira ? ` – ${naira(p.price_naira)}` : p.price_naira === 0 ? ' – Free' : ''} ({p.max_staff ?? '∞'} tutors / {p.max_students ?? '∞'} students)</option>)}
                </select>}
                <input value={newC.email} onChange={e => setNewC({ ...newC, email: e.target.value })} placeholder="Director's email (their app account)" className={`border rounded-lg px-3 py-2 text-sm ${plans.length ? 'md:col-span-2' : 'md:col-span-3'}`} />
                <label className="md:col-span-4 flex items-center gap-3 border border-dashed rounded-lg p-2 cursor-pointer">
                  <CentreLogo url={newC.logo} name={newC.name || 'Logo'} size={40} />
                  <span className="flex-1 text-xs text-gray-600">{newC.logo ? '✅ Logo ready' : 'Logo (optional for you; tutorials that register themselves must upload one)'}</span>
                  <span className="text-xs font-bold border rounded-lg px-3 py-1.5 bg-white">{newC.logo ? 'Change' : 'Upload logo'}</span>
                  <input type="file" accept="image/*" className="hidden" disabled={busy === 'centre'} onChange={e => logoFile(e, url => setNewC(x => ({ ...x, logo: url })))} />
                </label>
                <button disabled={busy === 'centre' || !newC.name.trim()} onClick={createCentre} className="bg-[#0A2463] text-white rounded-lg text-sm font-black py-2 disabled:opacity-40">Create</button>
              </div>
            </div>
            {cMsg && <p className="text-xs font-bold text-[#0A2463]">{cMsg}</p>}
            {centreList.map(c => {
              const st = cStatus(c)
              const mem = members.filter(m => m.centre_id === c.id)
              const dir = people.find(p => p.id === c.director_id)
              const plan = plans.find(p => p.code === c.plan)
              return (
                <div key={c.id} className="bg-white rounded-xl border p-3 flex flex-col md:flex-row md:items-center gap-2">
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                  {c.logo_url ? <a href={c.logo_url} target="_blank" rel="noopener noreferrer" title="Open the logo"><CentreLogo url={c.logo_url} name={c.name} size={56} /></a> : <CentreLogo name={c.name} size={56} />}
                  <div className="flex-1 min-w-0">
                    <p className="font-black text-[#0A2463] text-sm">{c.name} <span className={`ml-1 text-[10px] px-2 py-0.5 rounded-full ${st === 'active' ? 'bg-green-100 text-green-800' : st === 'pending' ? 'bg-yellow-100 text-yellow-800' : 'bg-red-100 text-red-700'}`}>{st === 'active' ? `Active until ${fmtDate(c.paid_until)}` : st === 'expired' ? `Expired ${fmtDate(c.paid_until)}` : st === 'pending' ? 'Waiting for approval' : 'Suspended'}</span></p>
                    <p className="text-[11px] text-gray-500">{[c.city, c.phone, c.contact_email].filter(Boolean).join(' · ')}</p>
                    <p className="text-[11px] text-gray-600 [overflow-wrap:anywhere]">Director: {dir ? `${dir.full_name || ''} (${dir.email})` : c.director_id ? '…' : 'not set'} · {mem.filter(m => m.role === 'teacher').length}{plan ? `/${plan.max_staff ?? '∞'}` : ''} tutors · {mem.filter(m => m.role === 'student').length}{plan ? `/${plan.max_students ?? '∞'}` : ''} students</p>
                    {keys[c.id] && <p className="text-[11px] font-mono font-bold text-[#0A2463]">Key: {keys[c.id]}</p>}
                    {!c.logo_url && <p className="text-[11px] font-bold text-amber-700">⚠️ No logo{c.status === 'pending' ? ': check the tutorial is real before approving' : ''}</p>}
                    {c.logo_url && c.status === 'pending' && <p className="text-[11px] font-bold text-[#0A2463]">🔍 Tap the logo to check it before approving.</p>}
                  </div>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    {plans.length > 0 && <select value={c.plan || 'basic'} disabled={busy === 'centre'} onChange={e => setPlan(c, e.target.value)} className="border rounded-lg px-2 py-1.5 text-xs font-bold">
                      {plans.map(p => <option key={p.code} value={p.code}>{p.name}{p.price_naira ? ` ${naira(p.price_naira)}` : ''}</option>)}
                    </select>}
                    <button disabled={busy === 'centre'} onClick={() => approve(c)} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#D4AF37] text-[#0A2463] disabled:opacity-50">{c.status === 'pending' ? '✅ Approve (1 year)' : '+1 year'}</button>
                    {c.status === 'active' && <button disabled={busy === 'centre'} onClick={() => setStatus(c, 'suspended')} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-red-50 text-red-700 border border-red-200">Suspend</button>}
                    {c.status === 'suspended' && <button disabled={busy === 'centre'} onClick={() => setStatus(c, 'active')} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white border">Re-activate</button>}
                    <button onClick={() => { setCentreF(c.id); setTab('users') }} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white border">👥 Members</button>
                    <label className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white border cursor-pointer">🖼️ {c.logo_url ? 'Change logo' : 'Add logo'}<input type="file" accept="image/*" className="hidden" disabled={busy === 'centre'} onChange={changeLogo(c)} /></label>
                  </div>
                </div>
              )
            })}
            {!centreList.length && <p className="text-center text-sm text-gray-500 py-6">No tutorial centres yet.</p>}
          </div>
        )}

        {tab === 'reports' && (
          <div className="mt-4">
            <div className="bg-white rounded-xl border p-3 flex gap-2 items-center flex-wrap">
              <span className="text-xs font-bold text-gray-500">Student:</span>
              <select value={student?.id || ''} onChange={e => { const p = people.find(x => x.id === e.target.value); if (p) openStudent(p) }} className="flex-1 min-w-[200px] border rounded-lg px-2 py-2 text-sm font-bold">
                <option value="">Choose a student…</option>
                {people.map(p => <option key={p.id} value={p.id}>{p.full_name || p.email} ({p.email})</option>)}
              </select>
            </div>
            {prof.globalStaff && <div className="mt-3"><GamesReport userId={student?.id} name={student?.full_name || student?.email} /></div>}
            {!student ? <p className="text-center text-sm text-gray-500 py-8">Choose a student, or tap 📊 Report on the Users tab.</p>
              : resLoading ? <p className="text-center text-sm text-gray-500 py-8">Loading results…</p>
              : !report ? <p className="text-center text-sm text-gray-500 py-8">No online results yet for {student.full_name || student.email}. Results are saved online from now on, each time they finish an exam while signed in.</p>
              : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
                  <div className="bg-white rounded-xl border p-4">
                    <p className="font-black text-[#0A2463]">{student.full_name || student.email}</p>
                    <div className="grid grid-cols-3 gap-2 mt-3 text-center">
                      <div><p className="text-xl font-black text-[#0A2463]">{results.length}</p><p className="text-[10px] font-bold text-gray-500">Exams</p></div>
                      <div><p className="text-xl font-black text-[#0A2463]">{report.avg}%</p><p className="text-[10px] font-bold text-gray-500">Average</p></div>
                      <div><p className="text-xl font-black text-[#0A2463]">{report.avgJamb}</p><p className="text-[10px] font-bold text-gray-500">Avg JAMB /400</p></div>
                    </div>
                    <p className="text-xs font-bold text-gray-500 mt-4 mb-1">Score trend (last {report.trend.length} exams)</p>
                    <div className="flex items-end gap-1 h-28 border-b border-l px-1">
                      {report.trend.map((v, i) => <div key={i} title={`${v}%`} className={`flex-1 rounded-t ${v >= 70 ? 'bg-green-600' : v >= 50 ? 'bg-[#D4AF37]' : 'bg-red-500'}`} style={{ height: `${Math.max(3, v)}%` }} />)}
                    </div>
                  </div>
                  <div className="bg-white rounded-xl border p-4">
                    <p className="font-black text-[#0A2463] mb-2">Per-subject average</p>
                    {report.subjects.map(s => <Bar key={s.k} label={s.k} value={s.p} sub={`${s.n} Qs`} />)}
                  </div>
                  <div className="bg-white rounded-xl border p-4 md:col-span-2">
                    <p className="font-black text-[#0A2463] mb-1">⚠️ Weak topics (below 50%, at least 3 questions)</p>
                    {report.weak.length ? report.weak.map(w => <Bar key={w.k} label={w.k} value={w.p} sub={`${w.n} Qs`} />) : <p className="text-xs text-gray-500">No weak topics yet. 🎉</p>}
                  </div>
                  <div className="bg-white rounded-xl border p-4 md:col-span-2 overflow-x-auto">
                    <p className="font-black text-[#0A2463] mb-2">Recent exams</p>
                    <table className="w-full text-xs">
                      <thead><tr className="text-left text-gray-500"><th className="py-1 pr-2">Date</th><th className="pr-2">Mode</th><th className="pr-2">Subjects / topic</th><th className="pr-2">Score</th><th>JAMB</th></tr></thead>
                      <tbody>{results.slice(0, 50).map(r => (
                        <tr key={r.id} className="border-t"><td className="py-1 pr-2 whitespace-nowrap">{fmtDate(r.created_at)}</td><td className="pr-2">{r.mode}</td>
                          <td className="pr-2">{(r.subjects || []).join(' + ')}{r.topic ? ` – ${r.topic}` : ''}</td><td className="pr-2 font-bold">{r.score}/{r.total} ({pct(r.score, r.total)}%)</td><td>{r.jamb_score ?? ''}</td></tr>
                      ))}</tbody>
                    </table>
                  </div>
                </div>
              )}
          </div>
        )}
      </div>
    </div>
  )
}
