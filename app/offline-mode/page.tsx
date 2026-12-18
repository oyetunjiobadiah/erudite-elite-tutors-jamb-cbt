'use client'
// "📥 Use offline" (dashboard menu): download the app + chosen subjects for use without internet (Dec 18).
import Link from 'next/link'
import OfflinePack, { OfflineBanner } from '../components/OfflinePack'
import { FONT_CLASSES, DISPLAY } from '../components/fonts'

export default function OfflineModePage() {
  return (
    <div className={`${FONT_CLASSES} min-h-screen bg-[#F5F7FF]`}>
      <div className="bg-[#0A2463] text-white px-4 py-4 shadow">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <p className="font-black text-lg" style={DISPLAY}>📥 Use offline</p>
          <Link href="/dashboard" className="text-xs font-bold bg-white/15 border border-white/20 rounded-lg px-3 py-2">← Dashboard</Link>
        </div>
      </div>
      <div className="max-w-2xl mx-auto p-4 space-y-4">
        <OfflineBanner />
        <OfflinePack />
        <div className="bg-white rounded-2xl border p-5 text-xs text-gray-600 space-y-1.5">
          <p className="font-black text-[#0A2463] text-sm">Good to know</p>
          <p>• Log in once while online. After that the app keeps you logged in on this phone, even offline.</p>
          <p>• Open the app from its icon (install it from the menu: 📲 Install the app) for the best offline use.</p>
          <p>• Download again after big updates, or when you change your subjects.</p>
          <p>• Clearing your browser data removes the downloaded subjects.</p>
        </div>
      </div>
    </div>
  )
}
