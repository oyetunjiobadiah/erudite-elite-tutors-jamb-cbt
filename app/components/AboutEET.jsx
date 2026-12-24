'use client'
// ABOUT ERUDITE ELITE TUTORS: dashboard tab /erudite-elite-tutors (menu '🌟 About Erudite Elite Tutors' + Home card).
// Content is taken from the tutorial website (EET_SITE). Enroll / pay / website buttons open the site in a NEW tab.
// To change the flyer: replace public/eet/flyer.jpg (any size; portrait looks best). Logo: public/eet/logo.jpg.
// To change phone numbers, links or classes: edit the constants below.
// Icons: real brand logos for socials (react-icons/fa6) and line icons elsewhere (react-icons/lu). Needs: npm install react-icons
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DISPLAY } from './fonts'
// Real brand logos (Font Awesome 6 brands) + clean line icons (Lucide), from the react-icons package: npm install react-icons
import { FaWhatsapp, FaInstagram, FaYoutube, FaTiktok, FaFacebookF, FaLinkedinIn } from 'react-icons/fa6'
import { LuBookOpen, LuMonitor, LuGraduationCap, LuGlobe, LuFlaskConical, LuDrama, LuChartColumn, LuTarget, LuLandmark, LuBookMarked, LuBrain, LuClipboardCheck, LuTrophy, LuCheck, LuPhone, LuMail, LuExpand, LuX, LuArrowUpRight, LuSparkles } from 'react-icons/lu'

export const EET_SITE = 'https://eruditeelitetutors.netlify.app'
const WHATSAPP = '2349115199457'
const wa = text => `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(text)}`
const PHONES = [['+234 911 519 9457', '+2349115199457'], ['+234 701 397 4063', '+2347013974063'], ['+234 706 954 8388', '+2347069548388']]
const EMAIL = 'eruditeelitetutors@gmail.com'
const SOCIAL = [
  [FaWhatsapp, 'WhatsApp community', 'https://chat.whatsapp.com/IuI4MUp0dwZ2nZbquOulfC?mode=gi_t', '#25D366'],
  [FaWhatsapp, 'WhatsApp channel', 'https://whatsapp.com/channel/0029Vb7a2V73bbVBmSZ7UG21', '#25D366'],
  [FaInstagram, 'Instagram', 'https://www.instagram.com/eruditeelitetutors', 'linear-gradient(45deg,#F58529,#DD2A7B 50%,#8134AF 75%,#515BD4)'],
  [FaYoutube, 'YouTube', 'https://youtube.com/@eruditeelitetutors', '#FF0000'],
  [FaTiktok, 'TikTok', 'https://www.tiktok.com/@eruditeelitetutors', '#000000'],
  [FaFacebookF, 'Facebook', 'https://www.facebook.com/Oyetunji.Obadiah.Samuel', '#1877F2'],
  [FaLinkedinIn, 'LinkedIn', 'https://www.linkedin.com/in/erudite-elite-tutors-8a131a418', '#0A66C2'],
]
const SERVICES = [
  [LuBookOpen, 'Structured tutorials', 'WAEC, JAMB and Post-UTME lessons across every department.'],
  [LuMonitor, 'CBT practice', 'Constant CBT drills with the best past questions.'],
  [LuGraduationCap, 'Admission guidance', 'Registration, correction, screening, cut-off marks and step-by-step processing.'],
  [LuGlobe, 'Online & flexible', 'Interactive online classes, with free lectures and affordable premium sessions.'],
]
const DEPTS = [
  [LuFlaskConical, 'Science', ['Use of English', 'Physics', 'Chemistry', 'Biology', 'Mathematics']],
  [LuDrama, 'Arts', ['Use of English', 'Government', 'Lit-in-English', 'CRS', 'IRS']],
  [LuChartColumn, 'Commercial', ['Use of English', 'Economics', 'Principles of Accounting', 'Commerce', 'Mathematics']],
]
const CLASSES = [
  [LuTarget, 'JAMB-UTME Exclusive Class', 'All-inclusive lessons across all departmental subjects, plus the monthly JAMB mock assessment.'],
  [LuLandmark, 'Post-UTME Mastery Class', 'Comprehensive lessons across all departmental subjects.'],
  [LuBookMarked, "O'level Tutorials", 'WAEC / NECO / GCE standard lectures with adequate CBT practice.'],
  [LuBrain, '4-In-1 JAMB Practice Pack', 'Past questions and drills.'],
  [LuClipboardCheck, 'JAMB UTME Mock Test', 'Monthly mock test in real CBT style.'],
]
const RESULTS = [
  [323, 'Ifeoluwa', 'Their timely motivation and utmost attention seriously boosted my morale and brought out the very best in me.'],
  [320, 'Michael', 'Physics became my best subject and I even had the highest score in it.'],
  [314, 'Timileyin', 'If you are looking for a place that truly cares about your academic success, I highly recommend joining EET.'],
  [306, 'Success', 'Their guidance and motivation were top-notch!'],
  [304, 'Collins', 'They trained me with the best CBT past questions, ensuring that I find every given question simple.'],
]
// TUTOR PHOTOS: put each picture in public/eet/tutors/ with the file name in the 4th column (.jpg, .jpeg, .png or .webp),
// e.g. public/eet/tutors/oyetunji-obadiah.jpg. Square-ish photos with the face in the middle look best. No photo = initials.
const TUTORS = [
  ['Oyetunji Obadiah (Sir Obadiah)', 'Founder & CEO', 'Electrical/Electronics Eng., UNILAG', 'oyetunji-obadiah'],
  ['Okpoko Michael', 'Co-founder · Physics', 'Mechanical Engineering, UNILAG', 'okpoko-michael'],
  ['Olumuwagun Daniel', 'Co-founder · Mathematics', 'Civil Engineering, UNILAG', 'olumuwagun-daniel'],
  ['Oyeleke Anjolaoluwa', 'Lit-in-English & CRS', 'Law, UNILAG', 'oyeleke-anjolaoluwa'],
  ['Ifichukwu Best', 'Government', 'Law, UNIZIK', 'ifichukwu-best'],
  ['Madu Amarachi', 'Biology & Chemistry', 'MBBS, UNILAG', 'madu-amarachi'],
  ['Nwofia Jedidah', 'Accounting & Economics', 'Accounting, UNILAG', 'nwofia-jedidah'],
]
const PHOTO_EXT = ['jpg', 'jpeg', 'png', 'webp', 'JPG', 'JPEG', 'PNG']
const UPDATES = ['JAMB registration & correction guides', 'Post-UTME & screening updates', 'Admission processing (step-by-step support)', 'School cut-off marks & requirements', 'Proven tips to boost your chances of admission']

const ext = { target: '_blank', rel: 'noopener noreferrer' }
const GOLD = '#D4AF37'
const btn = 'inline-flex items-center justify-center gap-2'
const Out = () => <LuArrowUpRight className="w-4 h-4 opacity-80" aria-hidden="true" />
const ini = n => n.split(' ').slice(0, 2).map(x => x[0]).join('')

// Tutor photo: tries public/eet/tutors/<file>.jpg, .jpeg, .png, .webp in turn; shows the initials if none exists.
function TutorPhoto({ name, file, onView }) {
  const [k, setK] = useState(0)
  const img = useRef(null)
  // A missing photo can fail BEFORE React attaches onError (server-rendered page), so check once the page is live.
  useEffect(() => { const im = img.current; if (im && im.complete && im.naturalWidth === 0) setK(x => x + 1) }, [k])
  const box = 'w-24 h-24 sm:w-28 sm:h-28 shrink-0 rounded-full ring-4 ring-[#D4AF37] shadow-md overflow-hidden'
  if (k >= PHOTO_EXT.length) return <span className={`${box} flex items-center justify-center font-black text-2xl text-[#0A2463]`} style={{ background: 'linear-gradient(135deg,#FFF8DC,#F5D76E)' }}>{ini(name)}</span>
  const src = `/eet/tutors/${file}.${PHOTO_EXT[k]}`
  return (
    <button type="button" onClick={() => onView(src, name)} className={`${box} bg-[#FFF8DC]`} aria-label={`View ${name}'s photo`}>
      <img ref={img} src={src} alt={name} onError={() => setK(x => x + 1)} className="w-full h-full object-cover object-top text-transparent" />
    </button>
  )
}

export default function AboutEET() {
  const [flyer, setFlyer] = useState(false)
  const [dept, setDept] = useState(0)
  const [photo, setPhoto] = useState(null)
  const enroll = EET_SITE + '/#pay'
  return (
    <div className="mt-4 space-y-4 pb-6">
      {/* HERO */}
      <div className="relative overflow-hidden rounded-3xl text-white shadow-2xl border border-[#D4AF37]/40" style={{ background: 'radial-gradient(120% 90% at 85% 0%, #1E4DB5 0%, #0A2463 45%, #050f2e 100%)' }}>
        <div className="absolute -top-24 -right-16 w-72 h-72 rounded-full blur-3xl opacity-40" style={{ background: GOLD }} />
        <div className="absolute -bottom-24 -left-20 w-72 h-72 rounded-full blur-3xl opacity-25 bg-purple-500" />
        <div className="relative p-6 md:p-8 grid grid-cols-1 md:grid-cols-[1fr_auto] gap-6 items-center">
          <div>
            <div className="flex items-center gap-3">
              <img src="/eet/logo.jpg" alt="Erudite Elite Tutors logo" className="w-16 h-16 rounded-full ring-2 ring-[#D4AF37] shadow-lg" />
              <div>
                <p className="text-[11px] font-black tracking-[0.25em] text-[#D4AF37]">ERUDITE ELITE TUTORS</p>
                <p className="text-xs italic text-white/80">Knowledge today, excellence forever.</p>
              </div>
            </div>
            <h2 className="mt-5 text-3xl md:text-4xl font-black leading-tight" style={DISPLAY}>Professional WAEC, JAMB &amp; Post-UTME coaching.</h2>
            <p className="mt-3 text-sm text-white/80 max-w-xl">Expert tutoring, CBT practice and admission guidance. Welcome to a home of indomitable scholars.</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <a href={enroll} {...ext} className={`${btn} px-5 py-3 rounded-xl font-black text-sm text-[#0A2463] shadow-lg hover:scale-[1.02] transition`} style={{ background: `linear-gradient(135deg, #F5D76E, ${GOLD})` }}><LuGraduationCap className="w-5 h-5" aria-hidden="true" />Enroll &amp; pay online</a>
              <a href={wa('Hello Erudite Elite Tutors, I want to enroll.')} {...ext} className={`${btn} px-5 py-3 rounded-xl font-black text-sm bg-[#25D366] hover:bg-[#1EBE5B] text-white shadow-lg`}><FaWhatsapp className="w-5 h-5" aria-hidden="true" />Chat on WhatsApp</a>
              <a href={EET_SITE} {...ext} className={`${btn} px-5 py-3 rounded-xl font-bold text-sm bg-white/10 border border-white/25 hover:bg-white/20`}><LuGlobe className="w-4 h-4" aria-hidden="true" />Visit our website<Out /></a>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 md:w-64">
            {[['323', 'Top JAMB score'], ['5', 'Scores 300+ shown'], ['7', 'Expert tutors'], ['2025', 'Established']].map(([v, l]) => (
              <div key={l} className="rounded-2xl p-3 text-center bg-white/10 border border-white/15 backdrop-blur">
                <p className="text-xl font-black text-[#D4AF37] inline-flex items-center gap-1">{v === '323' && <LuTrophy className="w-4 h-4" aria-hidden="true" />}{v}</p><p className="text-[10px] text-white/75 mt-0.5">{l}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="relative border-t border-white/10 bg-black/20 px-4 py-2 overflow-hidden whitespace-nowrap text-xs font-bold text-[#D4AF37]">
          <span className="inline-flex items-center gap-1.5"><LuTrophy className="w-3.5 h-3.5" aria-hidden="true" />323 · 320 · 314 · 306 · 304 in JAMB 2026 · WAEC · JAMB · POST-UTME · From aspirant to admitted student</span>
        </div>
      </div>

      {/* FLYER + ABOUT */}
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,320px)_1fr] gap-4 items-start">
        <button onClick={() => setFlyer(true)} className="group relative rounded-3xl overflow-hidden shadow-xl border-4 border-[#D4AF37] bg-white text-left" aria-label="Open the tutorial flyer">
          <img src="/eet/flyer.jpg" alt="JAMB UTME Tutorial flyer" className="w-full h-auto block group-hover:scale-[1.02] transition" />
          <span className="absolute top-3 left-3 bg-red-600 text-white text-[10px] font-black px-2.5 py-1 rounded-full shadow animate-pulse">NOW ENROLLING</span>
          <span className="absolute bottom-3 right-3 bg-[#0A2463]/90 text-white text-[11px] font-bold px-3 py-1.5 rounded-full inline-flex items-center gap-1.5"><LuExpand className="w-3.5 h-3.5" aria-hidden="true" />Tap to view</span>
        </button>
        <div className="bg-white rounded-3xl p-5 md:p-6 shadow-sm border">
          <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">ABOUT US</p>
          <h3 className="text-xl font-black text-[#0A2463] mt-1" style={DISPLAY}>Raising exceptional scholars since 23 April 2025</h3>
          <p className="text-sm text-gray-600 mt-3 leading-relaxed">Erudite Elite Tutors is dedicated to the academic fortification of students, particularly JAMBITES and university aspirants. We provide structured WAEC, JAMB and Post-UTME tutorials, CBT preparation, admission guidance and academic consultation for students across Nigeria.</p>
          <p className="text-sm text-gray-600 mt-2 leading-relaxed">We are your trusted space for everything JAMB, O'LEVEL (WASSCE / NECO / GCE), POST-UTME, admission processing and academic guidance.</p>
          <p className="font-bold text-sm text-[#0A2463] mt-4">We keep you updated with:</p>
          <ul className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5">{UPDATES.map(u => <li key={u} className="text-xs text-gray-700 flex gap-2"><LuCheck className="w-4 h-4 shrink-0 text-green-600" aria-hidden="true" />{u}</li>)}</ul>
        </div>
      </div>

      {/* SERVICES */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {SERVICES.map(([Icon, t, d]) => (
          <div key={t} className="bg-white rounded-2xl p-4 border shadow-sm hover:shadow-md transition">
            <span className="w-11 h-11 rounded-xl flex items-center justify-center bg-[#FFF8DC] text-[#B8860B]"><Icon className="w-5 h-5" aria-hidden="true" /></span>
            <p className="font-black text-[#0A2463] text-sm mt-2">{t}</p><p className="text-[11px] text-gray-500 mt-1">{d}</p>
          </div>
        ))}
      </div>

      {/* CLASSES */}
      <div className="bg-white rounded-3xl p-5 md:p-6 shadow-sm border">
        <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">OUR CLASSES</p>
        <h3 className="text-xl font-black text-[#0A2463] mt-1" style={DISPLAY}>No confusion. No misinformation.</h3>
        <p className="text-xs text-gray-500 mt-1">Just clear, reliable guidance from aspirant to admitted student.</p>
        <div className="mt-4 rounded-2xl p-4 text-white" style={{ background: 'linear-gradient(135deg,#0A2463,#1E4DB5)' }}>
          <p className="font-black inline-flex items-center gap-2"><LuTarget className="w-5 h-5 text-[#D4AF37]" aria-hidden="true" />JAMB-UTME classes: pick your department</p>
          <div className="flex gap-2 mt-3 flex-wrap">{DEPTS.map(([Icon, n], k) => <button key={n} onClick={() => setDept(k)} className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black transition ${dept === k ? 'bg-[#D4AF37] text-[#0A2463]' : 'bg-white/10 text-white border border-white/20'}`}><Icon className="w-3.5 h-3.5" aria-hidden="true" />{n}</button>)}</div>
          <div className="flex flex-wrap gap-1.5 mt-3">{DEPTS[dept][2].map(s => <span key={s} className="inline-flex items-center gap-1 text-[11px] font-bold bg-white/15 rounded-full px-2.5 py-1"><LuCheck className="w-3 h-3" aria-hidden="true" />{s}</span>)}</div>
          <a href={enroll} {...ext} className={`${btn} mt-4 px-4 py-2 rounded-xl text-xs font-black text-[#0A2463]`} style={{ background: GOLD }}>Enroll for JAMB classes<Out /></a>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-3">
          {CLASSES.map(([Icon, t, d]) => (
            <div key={t} className="rounded-2xl p-4 border-2 border-[#F3E7B5] bg-gradient-to-br from-white to-[#FFFBEA] flex flex-col">
              <span className="w-10 h-10 rounded-xl flex items-center justify-center bg-[#0A2463] text-[#D4AF37]"><Icon className="w-5 h-5" aria-hidden="true" /></span><p className="font-black text-[#0A2463] text-sm mt-2">{t}</p><p className="text-[11px] text-gray-600 mt-1 flex-1">{d}</p>
              <a href={wa(`Hello Erudite Elite Tutors, I want to enroll for the ${t}.`)} {...ext} className={`${btn} mt-3 text-xs font-black text-white bg-[#25D366] hover:bg-[#1EBE5B] rounded-lg py-2`}><FaWhatsapp className="w-4 h-4" aria-hidden="true" />Ask / enroll</a>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-gray-500 mt-3">Current fees and online payment (card, bank transfer or USSD, secured by Paystack) are on our website: <a href={enroll} {...ext} className="font-bold text-[#0A2463] underline">Enroll &amp; pay</a></p>
      </div>

      {/* RESULTS */}
      <div className="rounded-3xl p-5 md:p-6 shadow-sm border border-[#D4AF37]/50" style={{ background: 'linear-gradient(135deg,#FFFBEA,#FFFFFF)' }}>
        <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">RESULTS FROM OUR 2026 JAMBITES</p>
        <h3 className="text-xl font-black text-[#0A2463] mt-1" style={DISPLAY}>Real students, real scores.</h3>
        <div className="flex gap-3 overflow-x-auto pb-2 mt-4 snap-x">
          {RESULTS.map(([sc, n, q]) => (
            <div key={n} className="snap-start shrink-0 w-60 rounded-2xl p-4 bg-white border shadow-sm">
              <p className="text-3xl font-black text-[#0A2463]" style={DISPLAY}>{sc}<span className="text-xs text-gray-400 font-bold">/400</span></p>
              <p className="text-[11px] text-gray-600 mt-2 italic leading-relaxed">“{q}”</p>
              <p className="text-xs font-black text-[#D4AF37] mt-2">– {n}</p>
            </div>
          ))}
        </div>
      </div>

      {/* TUTORS */}
      <div className="bg-white rounded-3xl p-5 md:p-6 shadow-sm border">
        <p className="text-[11px] font-black tracking-widest text-[#D4AF37]">TUTORS BOARD</p>
        <h3 className="text-xl font-black text-[#0A2463] mt-1" style={DISPLAY}>The team behind your success</h3>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-4">
          {TUTORS.map(([n, r, d, f]) => (
            <div key={n} className="flex flex-col items-center text-center rounded-2xl p-4 bg-[#F5F7FF] border border-[#E6EBFA]">
              <TutorPhoto name={n} file={f} onView={(src, name) => setPhoto({ src, name })} />
              <p className="font-bold text-sm text-[#0A2463] mt-3 leading-tight">{n}</p>
              <p className="text-[11px] font-bold text-[#B8860B] mt-1">{r}</p>
              <p className="text-[10px] text-gray-500 mt-0.5">{d}</p>
            </div>
          ))}
        </div>
      </div>

      {/* CONTACT */}
      <div className="rounded-3xl p-5 md:p-6 text-white shadow-xl" style={{ background: 'linear-gradient(135deg,#0A2463,#050f2e)' }}>
        <h3 className="text-xl font-black" style={DISPLAY}>Contact us</h3>
        <p className="text-xs text-white/70">Questions? Reach us on any of these.</p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4">
          <div className="rounded-2xl p-4 bg-white/10 border border-white/15">
            <p className="text-xs font-black text-[#D4AF37] inline-flex items-center gap-1.5"><LuPhone className="w-3.5 h-3.5" aria-hidden="true" />CALL OR WHATSAPP</p>
            {PHONES.map(([t, n]) => <a key={n} href={`tel:${n}`} className="block text-sm font-bold mt-1.5 hover:text-[#D4AF37]">{t}</a>)}
            <p className="text-xs font-black text-[#D4AF37] mt-3 flex items-center gap-1.5"><LuMail className="w-3.5 h-3.5" aria-hidden="true" />EMAIL</p>
            <a href={`mailto:${EMAIL}`} className="block text-sm font-bold mt-1 break-all hover:text-[#D4AF37]">{EMAIL}</a>
          </div>
          <div className="rounded-2xl p-4 bg-white/10 border border-white/15">
            <p className="text-xs font-black text-[#D4AF37]">COMMUNITY &amp; SOCIALS</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">{SOCIAL.map(([Icon, t, u, bg]) => (
              <a key={t} href={u} {...ext} aria-label={`${t} (opens in a new tab)`} className="group flex items-center gap-2.5 rounded-xl px-2.5 py-2 bg-white/5 hover:bg-white/15 border border-white/10 transition">
                <span className="w-8 h-8 shrink-0 rounded-lg flex items-center justify-center text-white shadow" style={{ background: bg }}><Icon className="w-[18px] h-[18px]" aria-hidden="true" /></span>
                <span className="text-xs font-bold flex-1">{t}</span><LuArrowUpRight className="w-4 h-4 text-white/40 group-hover:text-white" aria-hidden="true" />
              </a>))}</div>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <a href={enroll} {...ext} className={`${btn} px-5 py-3 rounded-xl font-black text-sm text-[#0A2463]`} style={{ background: `linear-gradient(135deg, #F5D76E, ${GOLD})` }}><LuGraduationCap className="w-5 h-5" aria-hidden="true" />Enroll now<Out /></a>
          <a href={EET_SITE} {...ext} className={`${btn} px-5 py-3 rounded-xl font-bold text-sm bg-white/10 border border-white/25`}><LuGlobe className="w-4 h-4" aria-hidden="true" />Open the full website<Out /></a>
        </div>
        <p className="text-[10px] text-white/50 mt-3">Buttons with an arrow open our website or WhatsApp in a new tab, so your place in the app is kept.</p>
      </div>

      {photo && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[100] bg-black/85 flex items-center justify-center p-4" onClick={() => setPhoto(null)} role="dialog" aria-label={`${photo.name}'s photo`}>
          <div className="relative max-h-full text-center" onClick={e => e.stopPropagation()}>
            <img src={photo.src} alt={photo.name} className="max-h-[75vh] w-auto max-w-full rounded-2xl shadow-2xl ring-4 ring-[#D4AF37] mx-auto" />
            <p className="text-white font-bold mt-3">{photo.name}</p>
            <button onClick={() => setPhoto(null)} className={`${btn} mt-3 px-4 py-2 rounded-xl font-bold text-sm bg-white`}><LuX className="w-4 h-4" aria-hidden="true" />Close</button>
          </div>
        </div>, document.body)}

      {flyer && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[100] bg-black/85 flex items-center justify-center p-4" onClick={() => setFlyer(false)} role="dialog" aria-label="Tutorial flyer">
          <div className="relative max-h-full" onClick={e => e.stopPropagation()}>
            <img src="/eet/flyer.jpg" alt="JAMB UTME Tutorial flyer" className="max-h-[80vh] w-auto max-w-full rounded-2xl shadow-2xl" />
            <div className="flex gap-2 justify-center mt-3 flex-wrap">
              <a href={enroll} {...ext} className={`${btn} px-4 py-2 rounded-xl font-black text-sm text-[#0A2463]`} style={{ background: GOLD }}><LuGraduationCap className="w-4 h-4" aria-hidden="true" />Enroll &amp; pay<Out /></a>
              <a href={wa('Hello Erudite Elite Tutors, I saw your JAMB UTME tutorial flyer and I want to enroll.')} {...ext} className={`${btn} px-4 py-2 rounded-xl font-black text-sm bg-[#25D366] text-white`}><FaWhatsapp className="w-4 h-4" aria-hidden="true" />WhatsApp</a>
              <button onClick={() => setFlyer(false)} className={`${btn} px-4 py-2 rounded-xl font-bold text-sm bg-white`}><LuX className="w-4 h-4" aria-hidden="true" />Close</button>
            </div>
          </div>
        </div>, document.body)}
    </div>
  )
}

// HOME CARD (sixth card at the top of Dashboard Home, beside the Monthly Assessment).
// onOpen opens the About tab; Enroll goes straight to the website's payment section in a new tab.
export function EETCard({ onOpen }) {
  return (
    <div className="relative overflow-hidden rounded-2xl text-white shadow-xl border border-[#D4AF37]/60" style={{ background: 'radial-gradient(130% 120% at 100% 0%, #1E4DB5 0%, #0A2463 50%, #050f2e 100%)' }}>
      <span className="absolute -top-12 -right-12 w-40 h-40 rounded-full blur-3xl opacity-40" style={{ background: GOLD }} />
      <div className="relative p-4 flex gap-4">
        <button onClick={onOpen} className="shrink-0 w-24 sm:w-28 rounded-xl overflow-hidden ring-2 ring-[#D4AF37] shadow-lg self-start" aria-label="About Erudite Elite Tutors">
          <img src="/eet/flyer.jpg" alt="JAMB UTME Tutorial flyer" className="w-full h-auto block" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <img src="/eet/logo.jpg" alt="" className="w-7 h-7 rounded-full ring-2 ring-[#D4AF37]" />
            <span className="text-[10px] font-black tracking-widest text-[#D4AF37]">NOW ENROLLING</span>
          </div>
          <p className="font-black text-lg leading-tight mt-1.5" style={DISPLAY}>Erudite Elite Tutors</p>
          <p className="text-xs text-white/75 mt-1">JAMB-UTME, Post-UTME &amp; O'level classes with CBT practice and admission guidance.</p>
          <p className="text-[11px] font-bold text-[#D4AF37] mt-1.5 flex items-center gap-1"><LuTrophy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />323 · 320 · 314 · 306 · 304 in JAMB 2026</p>
          <div className="flex flex-wrap gap-2 mt-3">
            <button onClick={onOpen} className={`${btn} px-3 py-2 rounded-lg text-xs font-black text-[#0A2463]`} style={{ background: `linear-gradient(135deg, #F5D76E, ${GOLD})` }}><LuSparkles className="w-4 h-4" aria-hidden="true" />Learn more</button>
            <a href={EET_SITE + '/#pay'} {...ext} className={`${btn} px-3 py-2 rounded-lg text-xs font-black bg-white/10 border border-white/25 hover:bg-white/20`}><LuGraduationCap className="w-4 h-4" aria-hidden="true" />Enroll<Out /></a>
          </div>
        </div>
      </div>
    </div>
  )
}
