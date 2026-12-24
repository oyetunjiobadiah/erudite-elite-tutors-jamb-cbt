# Google Play Billing: setup steps (Erudite TestHub)

Website / URL link in a browser: students keep paying with **Paystack** (nothing changes).
Play Store app: students pay with **Google Play** (Google keeps 15%). Premium is tied to the account, so it works everywhere.

## 1. Run the SQL (once)
Supabase -> SQL Editor -> paste `PLAY-BILLING.sql` -> Run. (It is also section 34 of supabase-setup.sql.)

## 2. Play Console
1. Set up a **payments (merchant) profile**: Play Console -> Settings -> Payments profile.
2. Upload a first version of the app (internal testing is enough) so you can create products.
3. Monetize -> Products -> **In-app products** -> Create product:
   - Product ID: `premium_1year` (exactly this, or set NEXT_PUBLIC_PLAY_PREMIUM_SKU on Netlify to your ID)
   - Name: Premium (1 year) - Price: N5,000 (or what you choose) -> Activate.
   - It is a ONE-TIME product, not a subscription: the student buys it again next year, like Paystack.

## 3. Service account (lets our server check purchases with Google)
1. Play Console -> Setup -> **API access** -> link a Google Cloud project -> create a **service account**.
2. In Google Cloud, create a **JSON key** for that service account and download it.
3. Back in Play Console -> Users and permissions -> invite the service account email ->
   give it **"View financial data"** and **"Manage orders and subscriptions"** for this app.
4. Save the key in Supabase (Netlify limits the total size of environment variables):
   Table Editor -> `app_secrets` -> Insert row -> key = `google_play_service_account`, value = paste the WHOLE JSON file.
   Never paste this key in chat or put it in GitHub.

## 4. Netlify environment variables
- `GOOGLE_PLAY_PACKAGE` = your app's package id (e.g. `com.eruditetesthub.app`, shown in PWABuilder / Play Console)
- optional `NEXT_PUBLIC_PLAY_PREMIUM_SKU` (only if your product ID is not `premium_1year`)
- optional `PLAY_PRICE_NAIRA` (the price written in your payment records; default = PREMIUM_PRICE_NAIRA or 5000)
Then Deploys -> Trigger deploy -> Clear cache and deploy site.

## 5. PWABuilder (when you build the Play package)
- Start URL: `/dashboard?src=play`
- Turn ON **"Enable Play Billing"** (Digital Goods API). Without it the Play app keeps hiding Premium, as before.

## 6. Test before going live
Play Console -> Setup -> License testing -> add your Gmail. Install from the internal testing link, buy Premium
(test cards are not charged), check that Premium turns on and the payment shows in Admin -> Payments as "Google Play".
