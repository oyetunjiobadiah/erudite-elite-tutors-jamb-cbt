'use client'
// Phase H: browser helpers for Paystack payments (the server routes are in app/api/paystack/).
import { supabase } from '../../lib/supabase'
import './offlineAuth'   // keeps students logged in when offline

// Shown on screen only; the real price is set on the server (PREMIUM_PRICE_NAIRA, default 5000).
export const PREMIUM_PRICE = Number(process.env.NEXT_PUBLIC_PREMIUM_PRICE) || 5000
export const naira = (n) => 'N' + Math.round(Number(n || 0)).toLocaleString('en-NG')
export const fmtDate = (d) => d ? new Date(d).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : ''
export const daysLeft = (d) => d ? Math.ceil((new Date(d).getTime() - Date.now()) / 86400000) : null

// purpose 'premium', or 'centre' with { centre_id, plan }. Sends the student to Paystack's secure payment page.
// Returns an error message (string) if the payment could not start; on success the page navigates away.
export async function startPayment(purpose, extra = {}) {
  try {
    const { data } = await supabase.auth.getSession()
    const token = data?.session?.access_token
    if (!token) return 'Please log in again.'
    const r = await fetch('/api/paystack/initialize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ purpose, ...extra }),
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || !j.authorization_url) return j.error || 'Could not start the payment. Check your internet and try again.'
    try { localStorage.setItem('eet_pay_ref', j.reference) } catch {}
    window.location.href = j.authorization_url
    return ''
  } catch {
    return 'Could not reach the payment server. Check your internet and try again.'
  }
}
