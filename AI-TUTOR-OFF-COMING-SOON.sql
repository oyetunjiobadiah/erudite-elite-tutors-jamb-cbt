-- Erudite TestHub: show "COMING SOON" on the AI Tutor (students cannot ask questions; no cost).
-- Run in Supabase > SQL Editor. Takes effect at once, no redeploy needed.
update public.app_meta set value = jsonb_set(value::jsonb, '{active}', 'false')::text where key = 'ai_rules';
select key, value from public.app_meta where key = 'ai_rules';
