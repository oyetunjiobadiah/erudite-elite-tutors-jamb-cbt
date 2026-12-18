// PHASE K: makes the app INSTALLABLE ("Add to Home screen" / "Install app").
// Next.js turns this file into /manifest.webmanifest and links it on every page by itself (no layout change needed).
// Icons: public/icons/*.png and app/apple-icon.png (iPhone home screen).
import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Erudite TestHub - Erudite Elite Tutors JAMB CBT',
    short_name: 'Erudite TestHub',
    description: 'JAMB UTME CBT practice, lessons, live classes and mock exams by Erudite Elite Tutors.',
    id: '/dashboard',
    start_url: '/dashboard',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#0A2463',
    theme_color: '#0A2463',
    categories: ['education'],
    icons: [
      { src: '/icons/icon-192-v2.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512-v2.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512-v2.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
