// TERMS OF USE (Phase L). Please have them checked by your lawyer before launch; the refund rule (section 6)
// and the prices are your business decisions, so change them here if they differ.
import LegalPage, { contactLine, type LegalSection } from '../components/LegalPage'

export const metadata = { title: 'Terms of Use - Erudite Elite Tutors' }

// same setting and default as the payment page (app/components/payments.js)
const price = 'N' + (Number(process.env.NEXT_PUBLIC_PREMIUM_PRICE) || 5000).toLocaleString('en-US') + ' a year'

const sections: LegalSection[] = [
  { h: 'About these terms', p: [
    'These terms are an agreement between you and Erudite Elite Tutors, Lagos, Nigeria, for using the Erudite Elite Tutors JAMB CBT app. By creating an account or using the app you accept them. If you are under 18, your parent or guardian should read them with you.',
  ] },
  { h: 'Not an official JAMB service', p: [
    'This is an independent practice and learning app. It is not owned by, linked to or approved by the Joint Admissions and Matriculation Board (JAMB). Our JAMB scores out of 400 and predicted scores are practice estimates only; your real result depends on the real examination.',
  ] },
  { h: 'Your account', list: [
    'Give true details when you sign up and keep them up to date.',
    'One account is for one person. Do not share your login or let others use your Premium.',
    'Keep your password secret. You are responsible for what happens in your account.',
  ] },
  { h: 'Free use, free trial and Premium', list: [
    'Free accounts can use part of the lessons and flashcards and the practice tools shown as free.',
    'New student accounts get a 1-month (30-day) free Premium trial. When it ends, the account goes back to free unless Premium is bought.',
    `Premium is a yearly plan (currently ${price}). It lasts one year from the day it starts. Paying again before it ends adds another year after the current end date. It does NOT renew or charge you automatically.`,
    'Students of an active, paid-up tutorial centre on the app get Premium while that centre\'s yearly plan is active.',
    'Prices may change for future payments; a price change never affects time you have already paid for.',
  ] },
  { h: 'Payments', p: [
    'On the website, payments are made through Paystack; in the Google Play app, through Google Play. Premium starts automatically when the payment is confirmed. You get a receipt in the app (and by email when emails are set up). If you paid but Premium did not start, contact us with your payment reference.',
  ] },
  { h: 'Refunds', list: [
    'If you were charged twice or by mistake, tell us within 14 days and we will refund the extra payment.',
    'Because Premium gives instant access to all content, payments are otherwise not refundable once Premium has started, except where Nigerian consumer law requires a refund.',
  ] },
  { h: 'Tutorial centres', list: [
    'A tutorial centre joins on a yearly plan. Its director is responsible for the centre\'s tutors, students and secret access key.',
    'New centres become active only after Erudite Elite Tutors approves them. We may refuse or suspend a centre that breaks these terms.',
    'Each plan has limits on tutors and students. Centre staff may only use their students\' data to teach and support them.',
  ] },
  { h: 'Fair use and exam rules', list: [
    'Do not cheat, use another person\'s account, or try to change scores, especially in the Monthly Assessment. Cheating results may be removed from the leaderboard.',
    'Do not copy, download in bulk, share, sell or publish our questions, lesson notes or other content.',
    'Do not try to break, overload or get around the app\'s security.',
    'Be respectful in live classes and announcements. No bullying, hate, or sharing of other people\'s private details.',
  ] },
  { h: 'Prizes', list: [
    'Monthly Assessment cash prizes: the paper is open to every student, but only Premium members (paid Premium, or students of an active tutorial centre on the app) compete for the cash prizes. You must be Premium when you start the paper. The free trial does not count unless we announce otherwise.',
    'The prize amounts for each month are shown in the app before the paper opens. Winners are the highest JAMB scores among eligible students; equal scores are decided by the shorter time used, then the earlier submission.',
    'Winners are told in the app after the month ends and must give bank details (in their own name or a parent\'s or guardian\'s name) within 30 days, or the prize may be cancelled. We may ask for proof of identity before paying.',
    'Staff, tutors and their close family cannot win. Cheating, sharing answers, using more than one account or any attempt to change a score cancels the prize, and we may close the account.',
    'Prizes on tutorial tests are offered and paid by that tutorial centre, not by Erudite Elite Tutors. The centre is responsible for paying its winners.',
    'Prizes are won by skill (exam scores), not by chance. We may change or stop prizes for future months; prizes already confirmed will still be paid.',
  ] },
  { h: 'Our content', p: [
    'The questions, explanations, lesson notes, diagrams and design of the app belong to Erudite Elite Tutors (or are used with permission). You may use them for your own study only. Literature set texts and other works remain the property of their authors and publishers.',
  ] },
  { h: 'Live classes and links', p: [
    'Live classes use outside services such as Zoom or Google Meet, which have their own terms. We are not responsible for outside websites linked from the app.',
  ] },
  { h: 'Availability', p: [
    'We work hard to keep the app running, including offline practice, but we cannot promise it will never have errors or breaks. We may improve, change or remove features.',
  ] },
  { h: 'Responsibility', p: [
    'The app helps you prepare, but we cannot promise any particular exam score or admission. As far as the law allows, Erudite Elite Tutors is not responsible for indirect losses from using the app, and our total responsibility for any claim is limited to the amount you paid us in the last 12 months.',
  ] },
  { h: 'Suspending or closing accounts', p: [
    'We may suspend or close an account that breaks these terms. You may stop using the app at any time and ask us to delete your account (see the Privacy Policy).',
  ] },
  { h: 'Changes to these terms', p: [
    'We may update these terms. The date at the top shows the latest version. If you keep using the app after a change, you accept the new terms.',
  ] },
  { h: 'Law', p: [
    'These terms are governed by the laws of the Federal Republic of Nigeria. Disputes will be handled by the courts of Lagos State, Nigeria, after we have first tried to settle them with you directly.',
  ] },
  { h: 'Contact', p: [contactLine()] },
]

export default function TermsPage() {
  return <LegalPage title="Terms of Use" sections={sections} other={{ href: '/privacy', label: 'Privacy Policy' }}
    intro="Please read these terms before you use the Erudite Elite Tutors app. They explain your account, Premium, payments, refunds, tutorial centres and the rules that keep exams fair for everyone." />
}
