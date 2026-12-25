-- Erudite TestHub: switch the AI Tutor ON (after adding credit on platform.claude.com and ANTHROPIC_API_KEY on Netlify).
update public.app_meta set value = jsonb_set(value::jsonb, '{active}', 'true')::text where key = 'ai_rules';
select key, value from public.app_meta where key = 'ai_rules';
