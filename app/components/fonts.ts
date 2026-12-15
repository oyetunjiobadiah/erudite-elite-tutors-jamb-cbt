// App fonts (Phase E4): Poppins for text, Playfair Display for headings and the brand name.
// next/font downloads them at build time and serves them from your own site (fast, works offline after first load).
// Use: <div className={`${bodyFont.className} ${displayFont.variable}`}> ... <h1 className="font-display"> (see DISPLAY below)
import { Poppins, Playfair_Display } from 'next/font/google'

export const bodyFont = Poppins({ subsets: ['latin'], weight: ['400', '500', '600', '700', '800', '900'], display: 'swap' })
export const displayFont = Playfair_Display({ subsets: ['latin'], weight: ['600', '700', '800', '900'], display: 'swap', variable: '--font-display' })
// inline style for headings: style={DISPLAY}
export const DISPLAY = { fontFamily: 'var(--font-display), Georgia, serif' }
export const FONT_CLASSES = `${bodyFont.className} ${displayFont.variable}`
