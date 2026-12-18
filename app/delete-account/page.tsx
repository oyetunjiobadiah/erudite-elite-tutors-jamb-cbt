// PUBLIC ACCOUNT DELETION PAGE (Google Play: "Delete account URL" in Play Console > App content > Data safety).
// Works for anyone: explains the steps; a signed-in visitor can delete right here.
import LegalPage, { contactLine, type LegalSection } from '../components/LegalPage'
import DeleteAccount from '../components/DeleteAccount'

export const metadata = { title: 'Delete your account - Erudite TestHub' }

const sections: LegalSection[] = [
  { h: 'Delete it yourself in the app', list: [
    'Open the Erudite TestHub app (or this website) and log in.',
    'Tap the menu, then 👤 My Profile.',
    'Scroll to the bottom, tap "I want to delete my account", type DELETE and confirm.',
    'Or, if you are logged in on this browser, use the button at the bottom of this page.',
  ] },
  { h: 'What is deleted', list: [
    'Your account and login, profile (name, nickname, phone, state, school, parent contact) and profile photo.',
    'Your exam results, progress, streaks, badges, game and trivia records, challenge records, study plan and notifications.',
    'Your community posts and answers, and your tutorial memberships.',
    'Deletion happens immediately when you confirm. Copies in our weekly backups are removed when those backups expire (within 8 weeks).',
  ] },
  { h: 'What is kept', list: [
    'Payment records (amount, date, reference) are kept for accounting and tax law, with the link to your account removed.',
    'Monthly Assessment leaderboard entries already published may be kept without your account link.',
  ] },
  { h: 'Cannot log in?', p: [
    'If you can no longer log in, ask us to delete your account for you. Tell us the email address you used to sign up. We will delete it within 30 days.',
    contactLine(),
  ] },
]

export default function DeleteAccountPage() {
  return (
    <LegalPage title="Delete your account" intro="You can delete your Erudite TestHub account (Erudite Elite Tutors JAMB CBT) at any time. This page explains how, and what happens to your data."
      sections={sections} other={{ href: '/privacy', label: 'Privacy Policy' }}>
      <DeleteAccount />
    </LegalPage>
  )
}
