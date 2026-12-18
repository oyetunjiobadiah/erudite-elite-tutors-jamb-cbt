'use client'
// GET THE APP (Dec 15): the page the tutorial website's "Download the app" buttons open (https://<cbt-app>/get-app).
// Shows an Install button (Android / PC Chrome show their own install box; iPhone gets the Add to Home Screen steps)
// and "Open the app" (login page, or the dashboard if already signed in). Uses the same install code as the dashboard menu.
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { PwaSetup, useInstall, InstallHelp } from '../components/pwa'
import { FONT_CLASSES, DISPLAY } from '../components/fonts'

const FEATURES: [string, string][] = [
  ['📚', '30,000+ JAMB-style questions in 13 subjects'],
  ['⏱️', 'Real 2-hour mock exam, scored out of 400'],
  ['✅', 'Corrections with full explanations'],
  ['📈', 'Progress charts, weak topics and predicted score'],
  ['🎮', 'Games, streaks, badges and the Monthly Assessment'],
  ['📴', 'Keeps working when your data is off'],
]

export default function GetApp() {
  const router = useRouter()
  const ins = useInstall()
  const [help, setHelp] = useState(false)
  const [ready, setReady] = useState(false)
  const [done, setDone] = useState(false)
  useEffect(() => setReady(true), [])

  const install = async () => {
    if (ins.canInstall) { if (await ins.install()) setDone(true) }
    else setHelp(true)
  }

  return (
    <div className={`${FONT_CLASSES} min-h-[100dvh] bg-[#0A2463] text-white flex items-center justify-center px-4 py-10 relative overflow-hidden`}>
      <PwaSetup />
      <div className="absolute -top-24 -right-24 w-80 h-80 bg-[#D4AF37] opacity-20 rounded-full blur-3xl" />
      <div className="absolute -bottom-24 -left-24 w-80 h-80 bg-blue-500 opacity-25 rounded-full blur-3xl" />
      <div className="relative w-full max-w-md">
        <div className="text-center">
          <img src="/icons/icon-192.png" alt="Erudite Test Hub app icon" className="w-24 h-24 mx-auto rounded-3xl shadow-2xl ring-4 ring-[#D4AF37]/60" />
          <h1 className="text-3xl font-black mt-5 leading-tight" style={DISPLAY}>Erudite Elite <span className="text-[#D4AF37]">JAMB CBT</span></h1>
          <p className="text-sm text-white/80 mt-2">Practise for JAMB UTME like the real exam hall, on your phone or computer.</p>
        </div>

        <div className="bg-white text-[#0A2463] rounded-3xl shadow-2xl p-5 mt-6">
          <ul className="space-y-2.5">
            {FEATURES.map(([i, t]) => <li key={t} className="flex items-start gap-3 text-sm"><span className="text-lg leading-5" aria-hidden>{i}</span><span className="font-semibold">{t}</span></li>)}
          </ul>

          {ready && (ins.installed || done
            ? <p className="mt-5 text-center text-sm font-bold bg-green-50 border border-green-200 text-green-700 rounded-xl py-3">✅ The app is installed. Open it from your Home Screen.</p>
            : <button onClick={install} className="w-full mt-5 bg-[#D4AF37] hover:brightness-105 text-[#0A2463] font-black rounded-xl py-3.5 shadow-lg active:scale-[0.98] transition">
                📲 {ins.ios ? 'Add to my Home Screen' : 'Install the app (free)'}
              </button>)}
          <button onClick={() => router.push('/')} className="w-full mt-3 bg-[#0A2463] text-white font-black rounded-xl py-3.5 active:scale-[0.98] transition">
            Open the app now →
          </button>
          <p className="text-[11px] text-gray-500 text-center mt-3">No Play Store needed. It installs straight from your browser and takes very little space.</p>
        </div>

        <p className="text-center text-xs text-white/60 mt-5">
          <a href="https://eruditeelitetutors.netlify.app" className="underline">Erudite Elite Tutors</a> · <a href="/privacy" className="underline">Privacy</a> · <a href="/terms" className="underline">Terms</a>
        </p>
      </div>
      <InstallHelp open={help} onClose={() => setHelp(false)} />
    </div>
  )
}
