# Deploying the JAMB CBT app (GitHub + Netlify)

Do these parts in order. Secret keys go **only** into Netlify, never into GitHub or a chat.

## Part 1. Check it builds on your computer (10 minutes)

1. Open the project folder (the one with `package.json`) in VS Code, then open **Terminal > New Terminal**.
2. Install the packages (only needed once, or after new ones were added):
   ```bash
   npm install
   ```
3. Do a real production build. This is exactly what Netlify will do:
   ```bash
   npm run build
   ```
   - It ends with a list of pages and no red "Error" lines: go on to Part 2.
   - It shows an error: copy the whole error into the chat and wait for the fix. Netlify would fail with the same error.

## Part 2. Make sure secrets and big folders stay off GitHub

In the project folder there must be a file named `.gitignore` (with the dot). Open it, or create it, and make sure it contains at least these lines:

```
node_modules
.next
.env
.env.local
.env*.local
.netlify
```

`.env.local` holds your keys on your computer. It must **never** go to GitHub.

## Part 3. Push the app to GitHub

**If the app is NOT on GitHub yet:**

1. On github.com, click **+ > New repository**.
   - Name it, for example `jamb-cbt-app`.
   - Choose **Private**, because the question banks are your property.
   - Don't tick "Add a README". Click **Create repository**.
2. In the VS Code terminal, run these one at a time. Put your own GitHub address in the `remote add` line; GitHub shows it on the new repository's page.
   ```bash
   git init
   ```
   ```bash
   git add .
   ```
   ```bash
   git commit -m "JAMB CBT app"
   ```
   ```bash
   git branch -M main
   ```
   ```bash
   git remote add origin https://github.com/YOUR-USERNAME/jamb-cbt-app.git
   ```
   ```bash
   git push -u origin main
   ```
3. If it asks you to sign in, choose **Sign in with your browser**.

**If the app is already on GitHub**, just send the latest changes:
```bash
git add .
```
```bash
git commit -m "All new features"
```
```bash
git push
```

**Check:** on github.com, the repository shows `app`, `public`, `netlify`, `package.json` and `supabase-setup.sql`, and **no** `.env.local`, `node_modules` or `.next`.

## Part 4. Create the site on Netlify

1. On app.netlify.com, choose **Add new site > Import an existing project > GitHub**, then pick `jamb-cbt-app`. If you can't see it, click "Configure the Netlify app on GitHub" and allow that repository.
2. Netlify detects Next.js by itself. Leave these as they are:
   - Build command: `npm run build`
   - Publish directory: `.next`
3. **Before you click Deploy**, click **Add environment variables** and add every key from Part 5. If you skip this and click Deploy first, just add them afterwards and redeploy.
4. Click **Deploy**. The first build takes 3 to 6 minutes.
5. **Give it a nice address:** go to **Site configuration > General > Site details > Change site name**. For example, `eruditetesthub` gives `https://eruditetesthub.netlify.app`.

## Part 5. Environment variables

Add these under **Site configuration > Environment variables**. 🔒 = secret.

| Name | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase > Project Settings > API > Project URL (same as in your `.env.local`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase > Project Settings > API > anon public key |
| `SUPABASE_SERVICE_ROLE_KEY` 🔒 | Supabase > Project Settings > API > service_role |
| `NEXT_PUBLIC_SITE_URL` | `https://eruditetesthub.netlify.app` (your app's address from Part 4) |
| `NODE_VERSION` | `22` |
| `PAYSTACK_SECRET_KEY` 🔒 | Paystack > Settings > API Keys (start with `sk_test_...`) |
| `RESEND_API_KEY` 🔒 | resend.com > API Keys (when you set up emails) |
| `EMAIL_FROM` | e.g. `Erudite Elite Tutors <noreply@yourdomain.com>` (after your domain is verified in Resend) |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | eruditeelitetutors@gmail.com |
| `NEXT_PUBLIC_SUPPORT_PHONE` | +234 911 519 9457 |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` 🔒 | made later inside the app (Part 7) |

Tip: open your `.env.local` and copy the two `NEXT_PUBLIC_SUPABASE_...` values from there, so the live app uses the same Supabase project.

**After adding or changing any variable:** go to **Deploys > Trigger deploy > Clear cache and deploy site**.

## Part 6. Tell Supabase and Paystack the new address

1. **Supabase > Authentication > URL Configuration:**
   - Site URL: `https://eruditetesthub.netlify.app`
   - Redirect URLs: add `https://eruditetesthub.netlify.app/**`
   - Keep `http://localhost:3000/**` too, so it still works on your computer.
2. In **Supabase > SQL Editor**, run the whole `supabase-setup.sql` once more if you haven't run the latest one.
3. **Paystack > Settings > API Keys & Webhooks > Webhook URL:** `https://eruditetesthub.netlify.app/api/paystack/webhook`

## Part 7. First checks on the live app

1. Open `https://eruditetesthub.netlify.app`, log in with your Super Admin account and open the dashboard.
2. Do one Quick Practice and check that it shows up in Exam History.
3. Admin > 📢 Announcements > **Make my push keys**. Add the two keys to Netlify (Part 5), then **Clear cache and deploy site**.
4. Netlify > **Logs > Functions**: the 5 scheduled jobs should be listed (daily-reminders, finalize-monthly, class-reminders, weekly-backup, weekly-parent-report).
5. On your phone: open the address in Chrome > menu ⋮ > **Install app**. Or open `/get-app`.
6. Then go through `LAUNCH-CHECKLIST.md` sections 4 to 9: Paystack test payment, emails, phone notifications, and the phone + PC test list.

## Part 8. Link the website to the app

In the tutorial website's `index.html`, change this one line, then push or redeploy the website:
```
const CBT_APP_URL="https://eruditetesthub.netlify.app";
```
The "launching soon" message then turns into real links to the app and to `/get-app`.

## Updating the app later

Every time you change files: **save > `npm run build` (check for no errors) > `git add .` > `git commit -m "what changed"` > `git push`**. Netlify rebuilds by itself in a few minutes. If a deploy fails, open **Deploys > the failed deploy**, copy the red lines, and send them to me.
