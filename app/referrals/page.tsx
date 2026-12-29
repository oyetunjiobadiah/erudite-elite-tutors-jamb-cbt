'use client'
// REFER & EARN: /referrals (user, Dec 29; supabase-setup.sql section 41)
// - the student's invite code + share on WhatsApp / copy link
// - 7 free Premium days for each friend who signs up and finishes a first test (unchanged, section 24)
// - 20% COMMISSION when an invited friend buys Premium (Paystack or Google Play); paid by the admin to the bank
//   account saved here. Every invited friend is listed with their plan (Premium / free Premium days / free plan)
//   so the student can encourage those on the free plan, with a ready-made WhatsApp message.
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import '../components/offlineAuth'
import { FONT_CLASSES, DISPLAY } from '../components/fonts'
import { PREMIUM_PRICE, naira, fmtDate } from '../components/payments'
import { usePresence } from '../components/presence'

const errText = (e: any) => String(e?.message || e || 'Something went wrong').replace(/^.*?ERROR:\s*/, '')
const siteOrigin = () => (process.env.NEXT_PUBLIC_SITE_URL || (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/+$/, '')
const PLAN: Record<string, [string, string]> = {
  premium: ['⭐ Premium', 'bg-[#FFF8DC] text-[#92400E] border-[#F3D27A]'],
  bonus: ['🎁 Free Premium days', 'bg-[#EEF2FF] text-[#3730A3] border-[#C7D2FE]'],
  free: ['Free plan', 'bg-gray-100 text-gray-600 border-gray-200'],
}

export default function ReferralsPage() {
  const router = useRouter()
  usePresence('On Refer & Earn 🎁')
  const [r, setR] = useState<any>(null)
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState(false)
  const [acct, setAcct] = useState({ bank: '', number: '', name: '' })
  const [edit, setEdit] = useState(false)
  const [saving, setSaving] = useState(false)
  const [note, setNote] = useState('')

  const load = () => supabase.rpc('my_referrals').then(({ data, error }: any) => {
    if (error) { setErr(/my_referrals|function/i.test(error.message || '') ? 'Refer & Earn is not switched on yet (run section 41 of supabase-setup.sql).' : errText(error)); return }
    setErr(''); setR(data)
    if (data?.account) setAcct({ bank: data.account.bank || '', number: data.account.number || '', name: data.account.name || '' })
    else setEdit(true)
  }, (e: any) => setErr(errText(e)))
  useEffect(() => {
    supabase.auth.getSession().then(({ data }: any) => { if (!data.session?.user) router.push('/'); else load() })
  }, [router]) // eslint-disable-line react-hooks/exhaustive-deps

  const rate = Math.round(Number(r?.rate ?? 0.2) * 100)
  const per = Math.floor(PREMIUM_PRICE * Number(r?.rate ?? 0.2))
  const link = r?.code ? `${siteOrigin()}/?ref=${r.code}` : ''
  const msg = `I'm preparing for JAMB on the Erudite TestHub app: real JAMB-style CBT mocks, full lesson notes for all 13 subjects, games and daily practice. Join me with my invite code ${r?.code || ''}: ${link}`
  const nudge = (name: string) => `Hi ${name.split(' ')[0]}! 👋 How is your JAMB prep on Erudite TestHub going? Premium unlocks the full lesson notes, all flashcards, unlimited games and mocks for a whole year (only ${naira(PREMIUM_PRICE)}). It really helps. Open the app > Menu > Get Premium. Let's score high together! 💪`
  const copy = async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch {} }
  const save = async () => {
    setSaving(true); setNote('')
    const { error } = await supabase.rpc('save_payout_account', { p_bank: acct.bank, p_account: acct.number.replace(/\D/g, ''), p_name: acct.name })
    setSaving(false)
    if (error) { setNote(errText(error)); return }
    setNote('✅ Bank account saved.'); setEdit(false); load()
  }
  const invitees: any[] = r?.invitees || []
  const counts = { premium: invitees.filter(i => i.plan === 'premium').length, bonus: invitees.filter(i => i.plan === 'bonus').length, free: invitees.filter(i => i.plan === 'free').length }

  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF] pb-16`}>
      <div className="bg-[#0A2463] text-white px-4 py-3 sticky top-0 z-20 shadow-lg">
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <button onClick={() => router.push('/dashboard')} className="font-bold text-sm shrink-0">← Dashboard</button>
          <p className="font-black flex-1 text-center truncate">🎁 Refer & Earn</p>
          <span className="w-16" />
        </div>
      </div>
      <div className="max-w-3xl mx-auto px-3 mt-4 space-y-4">
        {err && <div className="bg-white rounded-2xl border p-4 text-sm text-gray-700">{err}</div>}

        <div className="rounded-3xl p-5 text-white shadow-xl relative overflow-hidden" style={{ background: 'linear-gradient(135deg,#0A2463 0%,#1E4DB5 55%,#B8860B 100%)' }}>
          <span className="absolute -top-12 -right-10 w-40 h-40 rounded-full bg-[#F5D76E]/30 blur-2xl" />
          <p className="text-[11px] font-black tracking-widest text-[#F5D76E]">INVITE FRIENDS • EARN MONEY</p>
          <p className="text-2xl font-black mt-1 leading-tight" style={DISPLAY}>Earn {rate}% every time a friend you invite buys Premium</p>
          <p className="text-sm text-white/85 mt-1">That's <b className="text-[#F5D76E]">{naira(per)}</b> for each {naira(PREMIUM_PRICE)} Premium plan, paid to your bank account. You still get <b>7 free Premium days</b> when a friend signs up and finishes their first test.</p>
          <div className="mt-4 flex items-center gap-2 flex-wrap">
            <span className="font-mono font-black tracking-[0.25em] text-xl bg-white/10 border border-white/25 rounded-xl px-3 py-1.5">{r?.code || '······'}</span>
            <a href={r?.code ? `https://wa.me/?text=${encodeURIComponent(msg)}` : undefined} target="_blank" rel="noopener noreferrer" className="px-3 py-2 rounded-xl text-xs font-black bg-[#25D366]">💬 Share on WhatsApp</a>
            <button onClick={copy} disabled={!link} className="px-3 py-2 rounded-xl text-xs font-bold bg-white/10 border border-white/25">{copied ? '✓ Copied' : '🔗 Copy link'}</button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
          {[[String(r?.invited ?? '–'), 'friends joined'], [String(counts.premium), 'on Premium'], [naira(r?.earned || 0), 'earned'], [naira(r?.pending || 0), 'waiting to be paid']].map(([v, l]) => (
            <div key={l} className="bg-white rounded-2xl border p-3"><p className="text-xl font-black text-[#0A2463] truncate">{v}</p><p className="text-[10px] font-bold text-gray-500">{l}</p></div>
          ))}
        </div>

        <div className="bg-white rounded-2xl border p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="font-black text-[#0A2463]">🏦 Where we pay your commission</p>
            {!edit && r?.account && <button onClick={() => setEdit(true)} className="text-xs font-bold text-[#0A2463] underline">Change</button>}
          </div>
          {!edit && r?.account
            ? <p className="text-sm text-gray-700 mt-2"><b>{r.account.name}</b> · {r.account.bank} · {r.account.number.replace(/^(\d{3})\d{4}/, '$1••••')}</p>
            : <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3">
                <input value={acct.bank} onChange={e => setAcct({ ...acct, bank: e.target.value })} placeholder="Bank (e.g. GTBank, OPay)" className="border rounded-xl px-3 py-2.5 text-sm" />
                <input value={acct.number} onChange={e => setAcct({ ...acct, number: e.target.value.replace(/\D/g, '').slice(0, 10) })} inputMode="numeric" placeholder="10-digit account number" className="border rounded-xl px-3 py-2.5 text-sm" />
                <input value={acct.name} onChange={e => setAcct({ ...acct, name: e.target.value })} placeholder="Account name" className="border rounded-xl px-3 py-2.5 text-sm" />
                <button onClick={save} disabled={saving} className="sm:col-span-3 bg-[#0A2463] text-white font-black rounded-xl py-2.5 text-sm disabled:opacity-50">{saving ? 'Saving…' : 'Save bank account'}</button>
              </div>}
          {note && <p className="text-xs font-bold mt-2">{note}</p>}
          <p className="text-[11px] text-gray-500 mt-2">Commissions are paid by Erudite Elite Tutors after the friend's payment clears. Use an account in your own name (or your parent's).</p>
        </div>

        <div className="bg-white rounded-2xl border p-4">
          <p className="font-black text-[#0A2463]">👥 Friends you invited ({invitees.length})</p>
          <p className="text-xs text-gray-500 mt-0.5">{counts.premium} on Premium · {counts.bonus} on free Premium days · {counts.free} on the free plan. Friends on the free plan have not bought Premium yet: send them a friendly nudge!</p>
          <div className="mt-3 divide-y">
            {!r && !err && <p className="text-sm text-gray-500 py-4 text-center">Loading…</p>}
            {r && !invitees.length && <p className="text-sm text-gray-500 py-6 text-center">No friends yet. Share your code above to start earning! 🚀</p>}
            {invitees.map((f, k) => {
              const [label, cls] = PLAN[f.plan] || PLAN.free
              return (
                <div key={k} className="py-3 flex items-center gap-3 flex-wrap">
                  <div className="flex-1 min-w-[150px]">
                    <p className="font-bold text-sm text-[#0A2463]">{f.name}</p>
                    <p className="text-[11px] text-gray-500">Joined {fmtDate(f.joined)}{f.tested ? ' · finished a test ✓' : ' · no test yet'}{f.plan !== 'free' && f.premium_until ? ` · Premium until ${fmtDate(f.premium_until)}` : ''}</p>
                  </div>
                  <span className={`text-[11px] font-black border rounded-full px-2.5 py-1 ${cls}`}>{label}</span>
                  {f.earned > 0 && <span className="text-xs font-black text-green-700">+{naira(f.earned)}</span>}
                  {f.plan !== 'premium' && <a href={`https://wa.me/?text=${encodeURIComponent(nudge(f.name))}`} target="_blank" rel="noopener noreferrer" className="text-[11px] font-black bg-[#25D366] text-white rounded-lg px-2.5 py-1.5">💬 Nudge</a>}
                </div>
              )
            })}
          </div>
        </div>

        {(r?.commissions || []).length > 0 && (
          <div className="bg-white rounded-2xl border p-4">
            <p className="font-black text-[#0A2463]">💰 My commissions</p>
            <div className="mt-2 divide-y">
              {r.commissions.map((c: any, k: number) => (
                <div key={k} className="py-2 flex items-center gap-2 text-sm">
                  <span className="flex-1 min-w-0 truncate">{c.name} bought Premium ({naira(c.paid)}) · {fmtDate(c.at)}</span>
                  <span className="font-black text-[#0A2463]">{naira(c.amount)}</span>
                  <span className={`text-[10px] font-black rounded-full px-2 py-0.5 ${c.status === 'paid' ? 'bg-green-100 text-green-800' : c.status === 'cancelled' ? 'bg-gray-100 text-gray-500' : 'bg-yellow-100 text-yellow-800'}`}>{c.status === 'paid' ? `Paid ${c.paid_at ? fmtDate(c.paid_at) : ''}` : c.status === 'cancelled' ? 'Cancelled' : 'Waiting'}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
