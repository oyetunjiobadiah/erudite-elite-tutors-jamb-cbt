-- Erudite TestHub: AI Tutor on/off switch for the Admin dashboard (section 38b). Run once in Supabase > SQL Editor.

-- ---------- 38b. AI TUTOR SWITCH IN ADMIN (user, Dec 25) ----------
-- Admin > 💬 Support & AI: switch the AI Tutor on/off ("Coming soon") and set the daily questions, without SQL.
create or replace function public.admin_ai_rules() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return coalesce((select value::jsonb from public.app_meta where key = 'ai_rules'), '{"free":3,"premium":15,"active":true}'::jsonb);
end $$;
grant execute on function public.admin_ai_rules() to authenticated;

create or replace function public.admin_set_ai_rules(p_active boolean, p_free int, p_premium int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if p_free < 0 or p_free > 100 or p_premium < 0 or p_premium > 500 then raise exception 'Choose 0-100 questions for free and 0-500 for Premium.'; end if;
  v := jsonb_build_object('active', p_active, 'free', p_free, 'premium', p_premium);
  insert into public.app_meta (key, value) values ('ai_rules', v::text) on conflict (key) do update set value = excluded.value;
  return v;
end $$;
grant execute on function public.admin_set_ai_rules(boolean, int, int) to authenticated;

notify pgrst, 'reload schema';
