'use client'
// PLAY STORE APP DETECTOR (Dec 18). Google Play does not allow selling Premium with Paystack inside an app from
// the Play Store, so when the app runs as the Play Store app, every "Get Premium" / pay button is hidden.
// Students can still pay on the website; Premium then works in the Play app too (same account).
//
// How the Play app is recognised (only inside that app, never on the normal website):
//   - the first page opened by the Play app has a referrer "android-app://<package id>", or
//   - the start address has ?src=play (set this as the Start URL in PWABuilder: /dashboard?src=play).
// The answer is kept in sessionStorage: it lasts while the Play app is open and never leaks into Chrome tabs.
// GOOGLE PLAY BILLING (Dec 23): when the Play app was built with Play Billing on (PWABuilder: "Enable Play Billing"),
// Chrome gives it window.getDigitalGoodsService. Then Premium IS sold in the Play app, through Google Play
// (components/playBilling.js), and the buy buttons show again. Websites in a browser keep using Paystack.
import { useEffect, useState } from 'react'

const KEY = 'eet_play_app'

export function detectPlayApp() {
  if (typeof window === 'undefined') return false
  try {
    if (sessionStorage.getItem(KEY) === '1') return true
    const ref = document.referrer || ''
    const q = new URLSearchParams(window.location.search)
    if (ref.startsWith('android-app://') || q.get('src') === 'play') {
      sessionStorage.setItem(KEY, '1')
      return true
    }
  } catch {}
  return false
}

export function isPlayApp() { return detectPlayApp() }

// React hook: false on the server and first paint (no hydration mismatch), then the real answer.
export function usePlayApp() {
  const [play, setPlay] = useState(false)
  useEffect(() => { setPlay(detectPlayApp()) }, [])
  return play
}

// true when this is the Play app AND Google Play Billing is available in it
export function canPlayBill() {
  if (typeof window === 'undefined') return false
  return detectPlayApp() && typeof window.getDigitalGoodsService === 'function' && typeof window.PaymentRequest === 'function'
}

// React hook for buy buttons: true = hide them (Play app without Play Billing). Website and Play-with-billing = false.
export function useNoBuy() {
  const [v, setV] = useState(false)
  useEffect(() => { setV(detectPlayApp() && !canPlayBill()) }, [])
  return v
}
