-- Erudite TestHub: AI TUTOR + LIVE SUPPORT CHAT (section 38 of supabase-setup.sql). Run once in Supabase > SQL Editor. Safe to run again.
-- ---------- 38. AI TUTOR + LIVE SUPPORT CHAT (user, Dec 24) ----------
-- AI TUTOR: students ask questions; the server (app/api/tutor) asks Claude. Each question uses 1 from today's allowance
-- (Lagos day): free plan app_meta ai_rules.free (default 3), Premium ai_rules.premium (default 15), staff unlimited.
-- Change the numbers in Table Editor > app_meta > ai_rules, e.g. {"free":3,"premium":15,"active":true}.
-- SUPPORT: one conversation per student with the Erudite team (admins / teachers answer in Admin > Support).
insert into public.app_meta (key, value) values ('ai_rules', '{"free":3,"premium":15,"active":true}') on conflict (key) do nothing;

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day     date not null,
  n       int  not null default 0,
  primary key (user_id, day)
);
alter table public.ai_usage enable row level security;
drop policy if exists "see own ai usage" on public.ai_usage;
create policy "see own ai usage" on public.ai_usage for select to authenticated using (user_id = auth.uid() or public.is_admin());
grant select on public.ai_usage to authenticated;

create or replace function public.premium_of(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = p_user and (premium_until > now() or role in ('teacher','admin','super_admin')))
      or exists (select 1 from public.centre_members m where m.user_id = p_user and public.centre_active(m.centre_id))
$$;
revoke all on function public.premium_of(uuid) from public, anon, authenticated;

create or replace function public.ai_limits_of(p_user uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb; prem boolean; staff boolean; lim int; used int; d date := (now() at time zone 'Africa/Lagos')::date;
begin
  select coalesce((select value::jsonb from public.app_meta where key = 'ai_rules'), '{}'::jsonb) into r;
  select coalesce(role in ('teacher','admin','super_admin'), false) into staff from public.profiles where id = p_user;
  prem := public.premium_of(p_user);
  lim := case when coalesce(staff, false) then 1000 when prem then coalesce((r->>'premium')::int, 15) else coalesce((r->>'free')::int, 3) end;
  select coalesce((select n from public.ai_usage where user_id = p_user and day = d), 0) into used;
  return jsonb_build_object('active', coalesce((r->>'active')::boolean, true), 'premium', prem, 'staff', coalesce(staff, false),
    'limit', lim, 'used', used, 'left', greatest(lim - used, 0), 'free_limit', coalesce((r->>'free')::int, 3), 'premium_limit', coalesce((r->>'premium')::int, 15));
end $$;
revoke all on function public.ai_limits_of(uuid) from public, anon, authenticated;

-- the student's own allowance (for the chat screen)
create or replace function public.my_ai_limits() returns jsonb language sql stable security definer set search_path = public as $$
  select public.ai_limits_of(auth.uid()) $$;
grant execute on function public.my_ai_limits() to authenticated;

-- server only: use one question (returns the allowance; ok=false when none left)
create or replace function public.ai_claim(p_user uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare l jsonb; d date := (now() at time zone 'Africa/Lagos')::date;
begin
  perform pg_advisory_xact_lock(hashtext('ai:' || p_user::text));
  l := public.ai_limits_of(p_user);
  if not (l->>'active')::boolean then return l || '{"ok":false,"reason":"off"}'; end if;
  if (l->>'left')::int <= 0 then return l || '{"ok":false,"reason":"limit"}'; end if;
  insert into public.ai_usage (user_id, day, n) values (p_user, d, 1) on conflict (user_id, day) do update set n = public.ai_usage.n + 1;
  return public.ai_limits_of(p_user) || '{"ok":true}';
end $$;
revoke all on function public.ai_claim(uuid) from public, anon, authenticated;
grant execute on function public.ai_claim(uuid) to service_role;

-- give the question back when the AI could not answer (network / service error)
create or replace function public.ai_refund(p_user uuid) returns void language sql security definer set search_path = public as $$
  update public.ai_usage set n = greatest(n - 1, 0) where user_id = p_user and day = (now() at time zone 'Africa/Lagos')::date $$;
revoke all on function public.ai_refund(uuid) from public, anon, authenticated;
grant execute on function public.ai_refund(uuid) to service_role;

-- ===== live support chat =====
create table if not exists public.support_threads (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null unique references auth.users(id) on delete cascade,
  status      text not null default 'open' check (status in ('open','closed')),
  last_at     timestamptz not null default now(),
  last_text   text,
  staff_unread int not null default 0,
  user_unread  int not null default 0,
  created_at  timestamptz not null default now()
);
create table if not exists public.support_messages (
  id         bigserial primary key,
  thread_id  uuid not null references public.support_threads(id) on delete cascade,
  sender_id  uuid references auth.users(id) on delete set null,
  from_staff boolean not null default false,
  body       text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists support_messages_thread on public.support_messages (thread_id, id);
alter table public.support_threads enable row level security;
alter table public.support_messages enable row level security;
drop policy if exists "own thread or staff" on public.support_threads;
create policy "own thread or staff" on public.support_threads for select to authenticated using (user_id = auth.uid() or public.is_staff());
drop policy if exists "own messages or staff" on public.support_messages;
create policy "own messages or staff" on public.support_messages for select to authenticated
  using (public.is_staff() or exists (select 1 from public.support_threads t where t.id = thread_id and t.user_id = auth.uid()));
grant select on public.support_threads, public.support_messages to authenticated;
revoke insert, update, delete on public.support_threads, public.support_messages from anon, authenticated;

-- a student writes to the team (or staff reply with p_thread). 20 messages / 10 min each.
create or replace function public.send_support_message(p_body text, p_thread uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare t record; b text := trim(coalesce(p_body, '')); staff boolean := public.is_staff(); recent int;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if b = '' then raise exception 'Type a message first.'; end if;
  if length(b) > 2000 then raise exception 'Please keep a message under 2,000 characters.'; end if;
  select count(*) into recent from public.support_messages where sender_id = auth.uid() and created_at > now() - interval '10 minutes';
  if recent >= 20 and not staff then raise exception 'You are sending messages too fast. Please wait a few minutes.'; end if;
  if p_thread is not null and staff then
    select * into t from public.support_threads where id = p_thread;
    if not found then raise exception 'Conversation not found'; end if;
    insert into public.support_messages (thread_id, sender_id, from_staff, body) values (t.id, auth.uid(), t.user_id <> auth.uid(), b);
    if t.user_id <> auth.uid() then
      update public.support_threads set last_at = now(), last_text = left(b, 140), user_unread = user_unread + 1, staff_unread = 0, status = 'open' where id = t.id;
      insert into public.notices (user_id, kind, title, body) values (t.user_id, 'support', '💬 Erudite support replied', left(b, 200) || case when length(b) > 200 then '…' else '' end);
    end if;
    return t.id;
  end if;
  insert into public.support_threads (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  select * into t from public.support_threads where user_id = auth.uid();
  insert into public.support_messages (thread_id, sender_id, from_staff, body) values (t.id, auth.uid(), false, b);
  update public.support_threads set last_at = now(), last_text = left(b, 140), staff_unread = staff_unread + 1, user_unread = 0, status = 'open' where id = t.id;
  return t.id;
end $$;
grant execute on function public.send_support_message(text, uuid) to authenticated;

-- mark read (student: own thread; staff: any) and open/close (staff)
create or replace function public.read_support(p_thread uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_thread is null then update public.support_threads set user_unread = 0 where user_id = auth.uid();
  elsif public.is_staff() then update public.support_threads set staff_unread = 0 where id = p_thread; end if;
end $$;
grant execute on function public.read_support(uuid) to authenticated;

create or replace function public.set_support_status(p_thread uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  if p_status not in ('open','closed') then raise exception 'Unknown status'; end if;
  update public.support_threads set status = p_status where id = p_thread;
end $$;
grant execute on function public.set_support_status(uuid, text) to authenticated;

-- staff inbox: newest first, with the student's name
create or replace function public.support_inbox(p_status text default 'open') returns table (id uuid, user_id uuid, name text, email text, phone text,
  status text, last_at timestamptz, last_text text, staff_unread int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  return query select t.id, t.user_id, coalesce(nullif(p.full_name, ''), p.email), p.email, p.phone, t.status, t.last_at, t.last_text, t.staff_unread
    from public.support_threads t left join public.profiles p on p.id = t.user_id
   where p_status = 'all' or t.status = p_status order by t.last_at desc limit 300;
end $$;
grant execute on function public.support_inbox(text) to authenticated;



notify pgrst, 'reload schema';
