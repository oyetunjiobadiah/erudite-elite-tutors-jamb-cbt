# Erudite Elite Tutors CBT: launch checklist (Netlify)

Work down this list once. Tick each box as you finish it. Never paste a secret key into a chat: secret keys go **only** into Netlify.

---

## 1. Put all the new files in your project

- [ ] Unzip `phase-K-L-files.zip` into your main project folder (the folder with `package.json`). When asked, choose **Replace**.
- [ ] Check that these folders now exist:
  - `public/icons`
  - `netlify/functions` (it should hold 5 files: `daily-reminders`, `finalize-monthly`, `class-reminders`, `weekly-backup` and `weekly-parent-report`, each ending `.mts`)
  - `app/privacy`, `app/terms` and `app/api/notify/push`
- [ ] Press **Ctrl + S** on any file you pasted by hand, then run `npm run dev` once on your computer and open the app. There should be no red error screen.
- [ ] Push to GitHub (or drag-and-drop deploy) so Netlify gets the new code.

## 2. Supabase (database)

- [ ] **SQL Editor > New query.** Paste the **whole** `supabase-setup.sql` and click **Run**. It is safe to run again.
- [ ] **Authentication > URL Configuration:**
  - **Site URL** = your Netlify address, e.g. `https://eruditetesthub.netlify.app`.
  - **Redirect URLs**: add `https://eruditetesthub.netlify.app/**`.
- [ ] **Authentication > Users:** confirm your own account is there. `profiles.role` should be `super_admin` (you set this earlier).
- [ ] **Storage:** you should see the buckets `avatars`, `content`, `centre-logos` (public) and `backups` (private).

## 3. Netlify environment variables

Go to **Site configuration > Environment variables > Add a variable** for each line below.

**Already set (keep them):**

| Name | What it is |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | your Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the Supabase anon (public) key |

**Needed for the new features:**

| Name | Where to get it | Needed for |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` 🔒 | Supabase > Project Settings > API > service_role | payments, Monthly Assessment, emails, notifications, backups |
| `PAYSTACK_SECRET_KEY` 🔒 | Paystack > Settings > API Keys & Webhooks (use `sk_test_...` first) | payments |
| `NEXT_PUBLIC_SITE_URL` | your site address, e.g. `https://eruditetesthub.netlify.app` | links in emails and payments |
| `RESEND_API_KEY` 🔒 | resend.com > API Keys | emails |
| `EMAIL_FROM` | e.g. `Erudite Elite Tutors <noreply@yourdomain.com>` (domain verified in Resend) | emails to students |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Admin dashboard > 📢 Announcements > **Make my push keys** | phone notifications |
| `VAPID_PRIVATE_KEY` 🔒 | made on the same screen as the public key | phone notifications |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | your support email | contact line on the Privacy and Terms pages |
| `NEXT_PUBLIC_SUPPORT_PHONE` | your support phone / WhatsApp | contact line on the Privacy and Terms pages |

🔒 = secret: never share it, and never put it in a name that starts with `NEXT_PUBLIC_`.

**Optional (only if you want to change the default):**

| Name | Default |
|---|---|
| `PREMIUM_PRICE_NAIRA` and `NEXT_PUBLIC_PREMIUM_PRICE` | `5000` (set both to the same number) |
| `NEXT_PUBLIC_CENTRE_FEE` | text shown to tutorials when there are no plans |
| `EMAIL_MONTHLY_REMINDER` | `on` (set `off` to stop Monthly Assessment emails) |
| `PARENT_REPORTS` | `on` (set `off` to stop the Sunday parent report emails) |
| `BACKUP_KEEP` | `8` (how many weekly backups to keep) |
| `VAPID_SUBJECT` | your site address (or `mailto:you@yourdomain.com`) |

**For testing only (remove afterwards):**

- [ ] `MONTHLY_ALWAYS_OPEN` = `on` opens the Monthly Assessment every day. **Delete this variable before launch.**

**Then redeploy:**

- [ ] **Deploys > Trigger deploy > Clear cache and deploy site.** Every change of a variable needs this.
- [ ] **Logs > Functions:** you should see `daily-reminders`, `finalize-monthly`, `class-reminders`, `weekly-backup` and `weekly-parent-report` marked **Scheduled**.

## 4. Paystack

- [ ] **Settings > API Keys & Webhooks > Webhook URL:** `https://eruditetesthub.netlify.app/api/paystack/webhook`
- [ ] With the **test** secret key, buy Premium using Paystack's test card. Premium should switch on, and a receipt should appear on the ⭐ Premium page.
- [ ] Complete Paystack's business verification, then change `PAYSTACK_SECRET_KEY` to the **live** key (`sk_live_...`) and redeploy.

## 5. Emails (Resend)

- [ ] **Resend > Domains > Add domain.** Add the DNS records it shows at your domain seller and wait for "Verified".
- [ ] Set `EMAIL_FROM` to an address on that domain, then redeploy.
- [ ] Test it: post an announcement with **📧 Also send it by email** ticked, sent to "Tutors & admins only".

## 6. Phone notifications

- [ ] Admin dashboard > 📢 Announcements > **Make my push keys**. Copy both keys into Netlify (section 3), then redeploy.
- [ ] On your phone, open the site in **Chrome**. Go to menu > **📲 Install the app**, then open the app from your Home Screen.
- [ ] In the app, go to 🔔 bell (or My Profile) > **Turn on notifications** > Allow > **Send me a test**. The message should pop up.
- [ ] **iPhone:** use Safari > Share > **Add to Home Screen**, open the app from the Home Screen, then turn notifications on there (needs iOS 16.4 or newer).

## 7. Test on a phone AND a computer

- [ ] Sign up a new test student, with phone, state and a tutorial access key. Check you get the 1-month free trial banner.
- [ ] Log in and log out. Try a second account on the same phone: each account should see only its own history.
- [ ] Dashboard: Question of the Day, Word of the Day (🔊 button), My Progress, and Exam History with corrections.
- [ ] One paper in each mode:
  - Full Mock (English + 3)
  - Exam Mode
  - Quick Practice
  - Study Mode
  - Practice by Topic (including a Literature "Drama Texts" topic)
  - Novel practice
  - all 3 games
- [ ] During a Mock, switch to another app and come back. You should see the red "You left the exam screen" warning, and the timer should have kept running.
- [ ] Monthly Assessment (with `MONTHLY_ALWAYS_OPEN=on`): start, refresh the page (the time is kept), submit, then check the leaderboard. Remove the variable afterwards.
- [ ] Learning Portal: notes, flashcards, Teach Mode and the Premium lock card. As a tutor: Live Class > Start, then check a student sees **Join** and gets a phone notification.
- [ ] My Tutorial: register a test centre with a logo, approve it in Admin, join it with its key, and check the student gets Premium.
- [ ] Admin: give and remove Premium, Questions & Notes (add one question), Payments list, Announcements, and Export CSV.
- [ ] **Offline:** open a few subjects, then turn on airplane mode. The app should still open, and practice should still work.
- [ ] Open `/privacy` and `/terms`, and read them through once.

## 8. Backups

- [ ] Automatic: every Sunday 02:00 (Lagos time) the important tables are saved to Supabase > Storage > `backups` > `<date>/`. The newest 8 weeks are kept.
- [ ] After the first Sunday, open the `backups` bucket and check that a dated folder with `.json.gz` files is there.
- [ ] Extra safety: on the Supabase Pro plan, daily database backups are also kept under **Database > Backups**.
- [ ] Also keep your code safe on GitHub, plus a copy of the question banks (`public/questions`) and notes (`public/notes`).

## 9. Before you announce the launch

- [ ] Have a lawyer read `/privacy` and `/terms`.
  - These pages were written for the Nigeria Data Protection Act 2023, but they are a template, not legal advice.
  - Check the refund rule (duplicate or mistaken payments refunded within 14 days; otherwise no refund once Premium starts) and change it in `app/terms/page.tsx` if your rule is different.
- [ ] Set `NEXT_PUBLIC_SUPPORT_EMAIL` / `NEXT_PUBLIC_SUPPORT_PHONE`, so students know how to reach you.
- [ ] **Deleting an account on request:** Supabase > Authentication > Users > ⋯ > **Delete user**. Their profile, results and phones are removed automatically. Payment records stay for the tax law period.
- [ ] Remove `MONTHLY_ALWAYS_OPEN` and change Paystack to the **live** key.
- [ ] If a secret key ever leaks: make a new one at its provider, replace it in Netlify, then redeploy.

## Still waiting on you (not needed for launch)

- **Wounds to Wings** (the JAMB Use of English text): the PDF or page photos. Then its question bank and notes will be added. Until then, mock English uses normal English questions.
- **Once Upon an Elephant**, the 6 African poems, The Telephone Call, The Stone, Digging and Still I Rise: the texts, if you ever get them.

## 10. Growth features (Dec 15)
- [ ] Run `npm install react-icons` once (the About page, badges and growth dashboard use it), and push `package.json` + `package-lock.json`.
- [ ] Run the whole `supabase-setup.sql` again (section 24 adds streaks, school + parent fields, invites, leaderboards and the growth numbers).
- [ ] Test: answer the Question of the Day → the streak card shows **Studied today**. Sign up a second account with your invite code, finish a 20-question test with it → your account gets 7 free Premium days and a notice.
- [ ] Admin → **📈 Growth** → check the numbers, then **Copy investor summary** for pitch decks.
- [ ] Parent reports go out by email every Sunday at 6 pm (Lagos) to students who switched them on at My Profile (needs Resend set up, section 5).
