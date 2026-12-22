// PRIVACY POLICY (Phase L). Written for the Nigeria Data Protection Act 2023 (NDPA).
// Please have it checked by your lawyer before launch; edit the text below if anything differs in your business.
import LegalPage, { contactLine, type LegalSection } from '../components/LegalPage'

export const metadata = { title: 'Privacy Policy - Erudite Elite Tutors' }

const sections: LegalSection[] = [
  { h: 'Who we are', p: [
    'This app (the Erudite Elite Tutors JAMB CBT app) is run by Erudite Elite Tutors, Lagos, Nigeria ("we", "us"). We decide how your personal data is used, so we are the data controller under the Nigeria Data Protection Act 2023 (NDPA).',
  ] },
  { h: 'What we collect', list: [
    'Account details: your name, email address, password (stored in scrambled form by our login provider; we can never see it), phone number, state, and, if you add them, a nickname and profile photo.',
    'Learning records: the subjects you choose, your answers, scores, JAMB score estimates, exam history, topics practised, game scores and Monthly Assessment results.',
    'Tutorial membership: the tutorial centre(s) you join and your role there (student, tutor or director).',
    'Payments: the amount, date, reference and status of each payment. Your card or bank details are entered on Paystack\'s secure page and are never seen or stored by us.',
    'Notification settings: whether you want emails, and, if you turn on phone notifications, the notification address your browser gives us for this phone.',
    'Exam-session checks: during CBT papers we count how many times you leave the exam screen, and during the Monthly Assessment the server keeps your paper, answers and times.',
    'Technical data: basic logs (such as time of a request and error messages) kept by our hosting providers to keep the service safe and working.',
  ] },
  { h: 'Why we use it', list: [
    'To run your account and the app: exams, corrections, notes, progress charts, live classes and the leaderboard (needed to provide the service you signed up for).',
    'To give you Premium and process payments, receipts and renewals (contract and legal record-keeping).',
    'So your tutorial centre\'s director and tutors can follow your progress and help you (contract with you and your centre).',
    'To send reminders and announcements by email or phone notification. You can switch emails off on My Profile and phone notifications off at any time (your consent).',
    'To keep exams fair and the service secure, for example stopping fake scores and cheating in the Monthly Assessment (our legitimate interest).',
    'To meet legal duties, for example keeping payment records.',
  ] },
  { h: 'Who can see your data', list: [
    'You can see all your own data in the app.',
    'If you join a tutorial centre: its director and tutors can see your name, contact details and results. Other centres cannot.',
    'Erudite Elite Tutors administrators can see accounts and results to run the service and help you.',
    'Other students see only your name or nickname and score on the Monthly Leaderboard.',
    'We never sell your personal data, and we do not show advertising based on it.',
  ] },
  { h: 'Service providers we use', p: [
    'We use trusted companies to run the app. They only process your data for us and must keep it safe:',
  ], list: [
    'Supabase: database, login and file storage.',
    'Netlify: hosting of the website and its server functions.',
    'Paystack: card, bank and transfer payments.',
    'Resend: sending emails.',
    'Google, Apple, Mozilla or Microsoft push services: delivering phone notifications you turned on.',
    'Zoom, Google Meet or similar: only when you choose to join a live class link.',
  ] },
  { h: 'Data stored outside Nigeria', p: [
    'Some of these providers store data on servers outside Nigeria. When this happens we rely on the safeguards allowed by the NDPA, such as the providers\' data protection agreements and security standards.',
  ] },
  { h: 'How long we keep it', list: [
    'Account and learning data: for as long as your account is open. You can delete your account yourself at any time on My Profile or at /delete-account (deleted at once); if you ask us to delete it, we do so within 30 days.',
    'Payment records: as long as Nigerian tax and accounting law requires (usually 6 years).',
    'Progress saved on your own phone or computer (for offline use) stays there until you log out on a shared phone, clear the browser data or another account takes over that device.',
  ] },
  { h: 'Your rights', p: [
    'Under the NDPA you have the right to: be told how your data is used; get a copy of your data; correct it; have it deleted; object to or restrict some uses; withdraw consent (for example to emails or notifications) at any time; and receive your data in a form you can take elsewhere.',
    'You can change your name, nickname, photo, phone, state and notification choices yourself on My Profile. For anything else, contact us (see below). We reply within 30 days. If you are not satisfied, you can complain to the Nigeria Data Protection Commission (NDPC).',
  ] },
  { h: 'Students under 18', p: [
    'Many JAMB candidates are under 18. If you are under 18, please use the app with the knowledge and permission of your parent or guardian. A parent or guardian may contact us to see, correct or delete their child\'s data.',
  ] },
  { h: 'Keeping your data safe', p: [
    'Your data travels over encrypted connections. Database security rules make sure each person, tutor and centre can only reach the data they are allowed to see. Payments are handled by Paystack. Exam answers for the Monthly Assessment are kept on the server so scores cannot be faked. No system is perfect: please use a strong password and never share it.',
  ] },
  { h: 'Data on your device', p: [
    'The app saves some things in your browser (local storage), such as unfinished exams, recent results and your chosen subjects, so it works quickly and offline. It also saves pages and question banks on your phone for offline use. We do not use advertising cookies.',
  ] },
  { h: 'Changes to this policy', p: [
    'We may update this policy. The date at the top shows the latest version; for important changes we will also tell you in the app.',
  ] },
  { h: 'Contact', p: [contactLine()] },
]

export default function PrivacyPage() {
  return <LegalPage title="Privacy Policy" sections={sections} other={{ href: '/terms', label: 'Terms of Use' }}
    intro="This policy explains what personal data the Erudite Elite Tutors app collects, why, who can see it and the choices you have. By using the app you agree to this policy." />
}
