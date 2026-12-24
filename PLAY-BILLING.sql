-- Erudite TestHub: Google Play Billing (section 34 of supabase-setup.sql). Safe to run more than once.

-- =====================================================================
-- ---------- 34. GOOGLE PLAY BILLING (Dec 23) ----------
-- Premium bought inside the Play Store app is checked by the server (app/api/play/verify) and recorded in payments
-- with provider 'play'. The Google service-account key can be stored here instead of a Netlify environment variable
-- (Netlify limits the total size of environment variables): Table Editor -> app_secrets -> Insert row:
--   key = google_play_service_account   value = the whole JSON key file from Google Cloud.
-- Nobody but the server (service role) can read this table.
-- =====================================================================
create table if not exists public.app_secrets (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from public, anon, authenticated;
grant all on public.app_secrets to service_role;

notify pgrst, 'reload schema';
