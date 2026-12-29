-- =====================================================================
-- Erudite Elite Tutors CBT: Supabase setup for the new features
-- Run ONCE in Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Safe to re-run (uses IF NOT EXISTS / DROP POLICY IF EXISTS).
-- =====================================================================

-- ---------- 1. MONTHLY ASSESSMENT + LEADERBOARD ----------
-- One row per student per month. Created when the student starts the paper
-- (so the attempt is used even if they leave), score filled in on submit.
create table if not exists public.monthly_mock_results (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  username     text not null,
  month        text not null,                 -- 'YYYY-MM'
  subjects     text[],
  score        int,
  total        int,
  jamb_score   int,                           -- out of 400
  per_subject  jsonb,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  unique (user_id, month)                     -- ONE attempt per month
);
create index if not exists monthly_mock_month_idx on public.monthly_mock_results (month, jamb_score desc);

alter table public.monthly_mock_results enable row level security;
drop policy if exists "leaderboard is public to students" on public.monthly_mock_results;
create policy "leaderboard is public to students" on public.monthly_mock_results
  for select to authenticated using (true);
drop policy if exists "students start their own attempt" on public.monthly_mock_results;
create policy "students start their own attempt" on public.monthly_mock_results
  for insert to authenticated with check (auth.uid() = user_id and score is null and jamb_score is null and finished_at is null);
-- a student can submit their score ONCE (only while it is still empty)
drop policy if exists "students submit their own score once" on public.monthly_mock_results;
create policy "students submit their own score once" on public.monthly_mock_results
  for update to authenticated using (auth.uid() = user_id and score is null) with check (auth.uid() = user_id);

-- ---------- 2. LIVE CLASSES ----------
create table if not exists public.live_classes (
  id           uuid primary key default gen_random_uuid(),
  title        text not null,
  subject      text,
  topic        text,
  meeting_url  text not null check (meeting_url ~* '^https://'),
  starts_at    timestamptz not null default now(),
  ends_at      timestamptz,
  created_by   uuid references auth.users(id),
  created_at   timestamptz not null default now()
);
alter table public.live_classes enable row level security;

-- Tutors are users whose Auth metadata has role = teacher / tutor / admin / owner.
-- Give a tutor the role by running (replace the email):
--   update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"teacher"}' where email = 'tutor@example.com';
-- The tutor must log out and in again afterwards.
create or replace function public.is_tutor() returns boolean language sql stable as $$
  -- app_metadata only: students cannot edit it themselves (they CAN edit user_metadata)
  select coalesce(lower(auth.jwt() -> 'app_metadata' ->> 'role') in ('teacher','tutor','admin','owner'), false)
$$;

drop policy if exists "everyone signed in can see classes" on public.live_classes;
create policy "everyone signed in can see classes" on public.live_classes
  for select to authenticated using (true);
drop policy if exists "tutors create classes" on public.live_classes;
create policy "tutors create classes" on public.live_classes
  for insert to authenticated with check (public.is_tutor());
drop policy if exists "tutors end or edit classes" on public.live_classes;
create policy "tutors end or edit classes" on public.live_classes
  for update to authenticated using (public.is_tutor()) with check (public.is_tutor());

-- ---------- 3. SYLLABUS BUCKET (read access) ----------
-- The app lists your syllabus bucket and makes View / Download links.
-- Replace 'syllabus' below with YOUR bucket name (and put the same name in .env.local as
-- NEXT_PUBLIC_SYLLABUS_BUCKET=yourbucketname). Signed-in students only need READ access.
drop policy if exists "students can read syllabus files" on storage.objects;
create policy "students can read syllabus files" on storage.objects
  for select to authenticated using (bucket_id = 'syllabus');

-- ---------- 4. LITERATURE BOOKS BUCKET (read access) ----------
-- The Literature Library (app/components/LiteratureLibrary.jsx) opens the 2026-2030 JAMB texts from a
-- Storage bucket named "literature" (or NEXT_PUBLIC_LITERATURE_BUCKET). Create the bucket (Private),
-- upload the PDFs, then run this so signed-in students can read them.
drop policy if exists "students can read literature books" on storage.objects;
create policy "students can read literature books" on storage.objects
  for select to authenticated using (bucket_id = 'literature');

-- =====================================================================
-- ---------- 5. ROLES, PREMIUM AND THE ADMIN / TUTOR DASHBOARD (Phase E) ----------
-- Every user gets a row in public.profiles (created automatically when they sign up).
--   role:          'student' (default) | 'teacher' | 'admin' | 'super_admin'
--   premium_until: Premium is active while this date is in the future (a yearly plan = now + 1 year).
-- Admins manage users from the app at /admin (no more SQL for Premium).
-- =====================================================================
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  email         text,
  full_name     text,
  role          text not null default 'student' check (role in ('student','teacher','admin','super_admin')),
  premium_until timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
-- if your project already had a profiles table, add any columns it is missing (safe to re-run)
alter table public.profiles add column if not exists email         text;
alter table public.profiles add column if not exists full_name     text;
alter table public.profiles add column if not exists role          text not null default 'student';
alter table public.profiles add column if not exists premium_until timestamptz;
alter table public.profiles add column if not exists created_at    timestamptz not null default now();
alter table public.profiles add column if not exists updated_at    timestamptz not null default now();
alter table public.profiles drop constraint if exists profiles_role_check;
create index if not exists profiles_email_idx on public.profiles (lower(email));

-- create a profile automatically for every new sign-up
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- add profiles for users who signed up before this table existed (keeps any old app_metadata role/premium)
insert into public.profiles (id, email, full_name, role, premium_until)
select u.id, u.email,
       coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', split_part(u.email, '@', 1)),
       case lower(coalesce(u.raw_app_meta_data ->> 'role', ''))
         when 'owner' then 'super_admin' when 'admin' then 'admin'
         when 'teacher' then 'teacher' when 'tutor' then 'teacher' else 'student' end,
       case when (u.raw_app_meta_data ->> 'premium') = 'true' then now() + interval '1 year' end
from auth.users u
on conflict (id) do nothing;
-- older profile rows: copy the email/name from the sign-up and turn unknown roles into 'student'
update public.profiles set role = 'student' where role is null or role not in ('student','teacher','admin','super_admin');
update public.profiles p
   set email = u.email,
       full_name = coalesce(p.full_name, u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', split_part(u.email, '@', 1))
  from auth.users u
 where u.id = p.id and (p.email is distinct from u.email or p.full_name is null);
alter table public.profiles add constraint profiles_role_check check (role in ('student','teacher','admin','super_admin'));

-- role helpers (security definer so policies can read profiles without looping)
create or replace function public.my_role() returns text language sql stable security definer set search_path = public as $$
  select coalesce((select role from public.profiles where id = auth.uid()), 'student')
$$;
create or replace function public.is_admin() returns boolean language sql stable as $$
  select public.my_role() in ('admin','super_admin')
$$;
create or replace function public.is_staff() returns boolean language sql stable as $$
  select public.my_role() in ('teacher','admin','super_admin')
$$;
-- tutors for Live Classes: the old app_metadata roles OR a staff role in profiles
create or replace function public.is_tutor() returns boolean language sql stable as $$
  select coalesce(lower(auth.jwt() -> 'app_metadata' ->> 'role') in ('teacher','tutor','admin','owner'), false) or public.is_staff()
$$;

alter table public.profiles enable row level security;
drop policy if exists "read own profile, staff read all" on public.profiles;
create policy "read own profile, staff read all" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_staff());
drop policy if exists "admins update profiles" on public.profiles;
create policy "admins update profiles" on public.profiles
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
-- (no insert/delete policies: rows come only from the trigger; students cannot change their own role or Premium)

-- Only the Super Admin can create or remove admins/super admins, and nobody can change their own role.
create or replace function public.guard_profile_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  -- run from the Supabase SQL Editor (no signed-in user): allowed, so the owner can make the first Super Admin
  if auth.uid() is null then return new; end if;
  if new.id <> old.id or new.email is distinct from old.email then raise exception 'id and email cannot be changed'; end if;
  if new.role is distinct from old.role then
    if old.id = auth.uid() then raise exception 'you cannot change your own role'; end if;
    if (new.role in ('admin','super_admin') or old.role in ('admin','super_admin')) and public.my_role() <> 'super_admin' then
      raise exception 'only the Super Admin can add or remove admins';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles for each row execute function public.guard_profile_update();

-- ---------- 6. EXAM RESULTS ONLINE (for tutor reports, progress charts, weak topics) ----------
create table if not exists public.exam_results (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade default auth.uid(),
  mode        text,
  subjects    text[],
  topic       text,
  score       int not null,
  total       int not null,
  jamb_score  int,
  per_subject jsonb,                 -- {"Mathematics": {"score": 30, "total": 40}, ...}
  per_topic   jsonb,                 -- {"Mathematics|Sets": {"score": 3, "total": 5}, ...}
  created_at  timestamptz not null default now()
);
create index if not exists exam_results_user_idx on public.exam_results (user_id, created_at desc);
alter table public.exam_results enable row level security;
drop policy if exists "students save their own results" on public.exam_results;
create policy "students save their own results" on public.exam_results
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "students read own results, staff read all" on public.exam_results;
create policy "students read own results, staff read all" on public.exam_results
  for select to authenticated using (user_id = auth.uid() or public.is_staff());

-- ---------- 7. MAKE YOURSELF SUPER ADMIN (run once; replace the email with yours) ----------
-- update public.profiles set role = 'super_admin' where lower(email) = lower('your-email@example.com');
-- Then sign out and back in. From then on, manage everyone (teachers, admins, Premium) at /admin.

-- =====================================================================
-- ---------- 8. TUTORIAL CENTRES (many tutorials on one app, Phase E2) ----------
-- A tutorial centre (e.g. "Exam Scholars") registers; its director runs it, its teachers host live classes
-- that ONLY its own students see. Students join with the centre's secret ACCESS KEY (menu: My Tutorial).
--  * Students of an ACTIVE, paid-up centre get Premium automatically while the centre is paid up.
--  * A student can belong to several centres.
--  * Centres can register themselves (status 'pending' until the Super Admin approves at /admin),
--    or the Super Admin / admins create them directly at /admin.
--  * Live classes with no centre are Erudite Elite's own classes: every signed-in student sees them.
-- Safe to re-run.
-- =====================================================================
create table if not exists public.centres (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  city          text,
  address       text,
  phone         text,
  contact_email text,
  director_id   uuid references auth.users(id) on delete set null,
  status        text not null default 'pending' check (status in ('pending','active','suspended')),
  paid_until    timestamptz,                     -- yearly fee: the centre (and its students' Premium) works until this date
  created_by    uuid references auth.users(id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now()
);
-- the secret access key lives in its own table so students can never read it
create table if not exists public.centre_keys (
  centre_id  uuid primary key references public.centres(id) on delete cascade,
  access_key text not null unique
);
create table if not exists public.centre_members (
  centre_id uuid not null references public.centres(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  role      text not null default 'student' check (role in ('director','teacher','student')),
  joined_at timestamptz not null default now(),
  primary key (centre_id, user_id)
);
create index if not exists centre_members_user_idx on public.centre_members (user_id);
alter table public.live_classes add column if not exists centre_id uuid references public.centres(id) on delete cascade;

-- helpers (security definer: they read the tables without looping through the policies)
create or replace function public.centre_role(c uuid) returns text language sql stable security definer set search_path = public as $$
  select role from public.centre_members where centre_id = c and user_id = auth.uid()
$$;
create or replace function public.centre_active(c uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.centres where id = c and status = 'active' and coalesce(paid_until, 'infinity'::timestamptz) > now())
$$;
create or replace function public.is_centre_staff(c uuid) returns boolean language sql stable as $$
  select coalesce(public.centre_role(c) in ('director','teacher'), false)
$$;
-- is the target user a member of a centre where I am director/teacher?
create or replace function public.my_centre_member(target uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.centre_members me join public.centre_members t on t.centre_id = me.centre_id
                 where me.user_id = auth.uid() and me.role in ('director','teacher') and t.user_id = target)
$$;
create or replace function public.in_a_centre(target uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.centre_members where user_id = target)
$$;
create or replace function public.new_centre_key() returns text language sql volatile as $$
  select upper(substr(md5(random()::text || clock_timestamp()::text), 1, 5) || '-' || substr(md5(clock_timestamp()::text || random()::text), 1, 5))
$$;

alter table public.centres enable row level security;
alter table public.centre_keys enable row level security;
alter table public.centre_members enable row level security;

drop policy if exists "see active centres, your own and all for admins" on public.centres;
create policy "see active centres, your own and all for admins" on public.centres
  for select to authenticated using (status = 'active' or director_id = auth.uid() or created_by = auth.uid() or public.is_admin() or public.centre_role(id) is not null);
drop policy if exists "admins edit centres" on public.centres;
create policy "admins edit centres" on public.centres
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admins delete centres" on public.centres;
create policy "admins delete centres" on public.centres
  for delete to authenticated using (public.is_admin());

drop policy if exists "centre staff and admins read the key" on public.centre_keys;
create policy "centre staff and admins read the key" on public.centre_keys
  for select to authenticated using (public.is_admin() or public.is_centre_staff(centre_id));

drop policy if exists "members see their centre lists" on public.centre_members;
create policy "members see their centre lists" on public.centre_members
  for select to authenticated using (user_id = auth.uid() or public.is_admin() or public.is_centre_staff(centre_id));
drop policy if exists "directors remove members, students leave" on public.centre_members;
create policy "directors remove members, students leave" on public.centre_members
  for delete to authenticated using (
    public.is_admin()
    or (public.centre_role(centre_id) = 'director' and user_id <> auth.uid())
    or (user_id = auth.uid() and role = 'student'));
drop policy if exists "admins change member roles" on public.centre_members;
create policy "admins change member roles" on public.centre_members
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
-- (joining, adding teachers and approving go through the functions below)

-- who can see whom: admins see everyone; centre directors/teachers see their own centre's members;
-- Erudite Elite's own teachers (profiles.role = teacher) see students who are not in any centre
drop policy if exists "read own profile, staff read all" on public.profiles;
create policy "read own profile, staff read all" on public.profiles
  for select to authenticated using (
    id = auth.uid() or public.is_admin() or public.my_centre_member(id)
    or (public.my_role() = 'teacher' and not public.in_a_centre(id)));
drop policy if exists "students read own results, staff read all" on public.exam_results;
create policy "students read own results, staff read all" on public.exam_results
  for select to authenticated using (
    user_id = auth.uid() or public.is_admin() or public.my_centre_member(user_id)
    or (public.my_role() = 'teacher' and not public.in_a_centre(user_id)));

-- live classes: centre classes only for that centre; classes with no centre = Erudite Elite (everyone)
drop policy if exists "everyone signed in can see classes" on public.live_classes;
create policy "everyone signed in can see classes" on public.live_classes
  for select to authenticated using (centre_id is null or public.is_admin() or public.centre_role(centre_id) is not null);
drop policy if exists "tutors create classes" on public.live_classes;
create policy "tutors create classes" on public.live_classes
  for insert to authenticated with check (
    (centre_id is null and public.is_tutor())
    or (centre_id is not null and public.is_centre_staff(centre_id) and public.centre_active(centre_id)));
drop policy if exists "tutors end or edit classes" on public.live_classes;
create policy "tutors end or edit classes" on public.live_classes
  for update to authenticated
  using ((centre_id is null and public.is_tutor()) or public.is_admin() or public.is_centre_staff(centre_id))
  with check ((centre_id is null and public.is_tutor()) or public.is_admin() or public.is_centre_staff(centre_id));

-- my centres (for the app): name, my role, whether the centre is active (paid up)
drop function if exists public.my_centres();   -- (section 10 replaces it with a longer version; dropping keeps re-runs working)
create or replace function public.my_centres()
returns table (centre_id uuid, name text, city text, role text, status text, paid_until timestamptz, active boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.city, m.role, c.status, c.paid_until, public.centre_active(c.id)
  from public.centre_members m join public.centres c on c.id = m.centre_id
  where m.user_id = auth.uid()
  union
  select c.id, c.name, c.city, 'director', c.status, c.paid_until, public.centre_active(c.id)
  from public.centres c
  where c.director_id = auth.uid() and not exists (select 1 from public.centre_members m where m.centre_id = c.id and m.user_id = auth.uid())
  order by 2
$$;

-- a student joins a centre with its access key
create or replace function public.join_centre(p_key text) returns text
language plpgsql security definer set search_path = public as $$
declare c record;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  select ce.* into c from public.centre_keys k join public.centres ce on ce.id = k.centre_id
   where upper(replace(k.access_key, ' ', '')) = upper(replace(trim(p_key), ' ', ''));
  if not found then raise exception 'That access key is not correct. Ask your tutorial for the right key.'; end if;
  if not public.centre_active(c.id) then raise exception 'This tutorial is not active on the app at the moment. Please tell your tutorial.'; end if;
  insert into public.centre_members (centre_id, user_id, role) values (c.id, auth.uid(), 'student')
  on conflict (centre_id, user_id) do nothing;
  return c.name;
end $$;

-- a director registers a tutorial (waits for the Super Admin's approval)
create or replace function public.register_centre(p_name text, p_city text, p_address text, p_phone text, p_email text) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the name of your tutorial'; end if;
  if (select count(*) from public.centres where created_by = auth.uid() and status = 'pending') >= 3 then
    raise exception 'You already have tutorials waiting for approval'; end if;
  insert into public.centres (name, city, address, phone, contact_email, director_id, created_by, status)
  values (trim(p_name), trim(p_city), trim(p_address), trim(p_phone), trim(p_email), auth.uid(), auth.uid(), 'pending')
  returning id into cid;
  return cid;
end $$;

-- admins: approve a pending centre or renew an active one (+ years); makes the key and the director's membership
create or replace function public.approve_centre(p_centre uuid, p_years int default 1) returns void
language plpgsql security definer set search_path = public as $$
declare c record;
begin
  if not public.is_admin() then raise exception 'Only admins can approve tutorials'; end if;
  select * into c from public.centres where id = p_centre;
  if not found then raise exception 'Tutorial not found'; end if;
  update public.centres set status = 'active',
         paid_until = greatest(coalesce(paid_until, now()), now()) + make_interval(years => greatest(p_years, 1))
   where id = p_centre;
  insert into public.centre_keys (centre_id, access_key) values (p_centre, public.new_centre_key()) on conflict (centre_id) do nothing;
  if c.director_id is not null then
    insert into public.centre_members (centre_id, user_id, role) values (p_centre, c.director_id, 'director')
    on conflict (centre_id, user_id) do update set role = 'director';
  end if;
end $$;

-- admins: create an active centre directly (the director must already have an account in the app)
create or replace function public.admin_create_centre(p_name text, p_city text, p_director_email text, p_years int default 1) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid; did uuid;
begin
  if not public.is_admin() then raise exception 'Only admins can create tutorials'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the name of the tutorial'; end if;
  if coalesce(trim(p_director_email), '') <> '' then
    select id into did from public.profiles where lower(email) = lower(trim(p_director_email));
    if did is null then raise exception 'No account with that email. Ask the director to sign up in the app first.'; end if;
  end if;
  insert into public.centres (name, city, director_id, contact_email, status, paid_until)
  values (trim(p_name), trim(p_city), did, nullif(trim(p_director_email), ''), 'pending', null) returning id into cid;
  perform public.approve_centre(cid, p_years);
  return cid;
end $$;

-- directors (and admins): make a new access key (the old one stops working)
create or replace function public.reset_centre_key(p_centre uuid) returns text
language plpgsql security definer set search_path = public as $$
declare k text := public.new_centre_key();
begin
  if not (public.is_admin() or coalesce(public.centre_role(p_centre) = 'director', false)) then raise exception 'Only the director can change the key'; end if;
  insert into public.centre_keys (centre_id, access_key) values (p_centre, k)
  on conflict (centre_id) do update set access_key = excluded.access_key;
  return k;
end $$;

-- directors (and admins): add a teacher by email (the teacher must already have an account)
create or replace function public.add_centre_teacher(p_centre uuid, p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid; nm text;
begin
  if not (public.is_admin() or coalesce(public.centre_role(p_centre) = 'director', false)) then raise exception 'Only the director can add teachers'; end if;
  select id, coalesce(full_name, email) into uid, nm from public.profiles where lower(email) = lower(trim(p_email));
  if uid is null then raise exception 'No account with that email. Ask the teacher to sign up in the app first.'; end if;
  insert into public.centre_members (centre_id, user_id, role) values (p_centre, uid, 'teacher')
  on conflict (centre_id, user_id) do update set role = case when public.centre_members.role = 'director' then 'director' else 'teacher' end;
  return nm;
end $$;

-- directors (and admins): turn a teacher back into a student of the centre
create or replace function public.demote_centre_teacher(p_centre uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or coalesce(public.centre_role(p_centre) = 'director', false)) then raise exception 'Only the director can change teachers'; end if;
  update public.centre_members set role = 'student' where centre_id = p_centre and user_id = p_user and role = 'teacher';
end $$;

revoke all on function public.join_centre(text), public.register_centre(text,text,text,text,text), public.approve_centre(uuid,int),
  public.admin_create_centre(text,text,text,int), public.reset_centre_key(uuid), public.add_centre_teacher(uuid,text),
  public.demote_centre_teacher(uuid,uuid), public.my_centres() from public, anon;
grant execute on function public.join_centre(text), public.register_centre(text,text,text,text,text), public.approve_centre(uuid,int),
  public.admin_create_centre(text,text,text,int), public.reset_centre_key(uuid), public.add_centre_teacher(uuid,text),
  public.demote_centre_teacher(uuid,uuid), public.my_centres() to authenticated;

-- =====================================================================
-- ---------- 9. ACCOUNT NOTICES (pop-up messages, Phase E3) ----------
-- When someone else changes your account (Premium given or removed, new role, added to a tutorial as teacher,
-- tutorial approved, renewed or suspended...), a notice is saved for you. The dashboard shows unseen notices
-- as a pop-up the next time you open the app. Safe to re-run.
-- =====================================================================
create table if not exists public.notices (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text,
  title      text not null,
  body       text,
  created_at timestamptz not null default now(),
  seen_at    timestamptz
);
create index if not exists notices_user_idx on public.notices (user_id, seen_at, created_at desc);
alter table public.notices enable row level security;
drop policy if exists "read own notices" on public.notices;
create policy "read own notices" on public.notices for select to authenticated using (user_id = auth.uid());
drop policy if exists "mark own notices seen" on public.notices;
create policy "mark own notices seen" on public.notices for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.notify(p_user uuid, p_kind text, p_title text, p_body text) returns void
language sql security definer set search_path = public as $$
  insert into public.notices (user_id, kind, title, body) values (p_user, p_kind, p_title, p_body)
$$;
revoke all on function public.notify(uuid, text, text, text) from public, anon, authenticated;
create or replace function public.nice_date(d timestamptz) returns text language sql immutable as $$ select to_char(d, 'FMDD Mon YYYY') $$;

-- Premium and role changes (made by an admin)
create or replace function public.notice_profile_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare was boolean := old.premium_until is not null and old.premium_until > now();
        now_on boolean := new.premium_until is not null and new.premium_until > now();
        label text;
begin
  if new.premium_until is distinct from old.premium_until then
    if now_on and not was then
      perform public.notify(new.id, 'premium', '⭐ You have been given Premium!',
        'Your Premium subscription is active until ' || public.nice_date(new.premium_until) || '. All lesson notes, flashcards and Teach Mode are now open to you.');
    elsif now_on and was and new.premium_until > old.premium_until then
      perform public.notify(new.id, 'premium', '⭐ Your Premium has been extended',
        'Your Premium subscription now runs until ' || public.nice_date(new.premium_until) || '.');
    elsif was and not now_on then
      perform public.notify(new.id, 'premium', 'Your Premium subscription has ended',
        'Your account is now on the free plan (the first 20% of each topic). Renew to open everything again.');
    end if;
  end if;
  if new.role is distinct from old.role then
    label := case new.role when 'super_admin' then 'Super Admin' when 'admin' then 'Admin' when 'teacher' then 'Teacher' else 'Student' end;
    perform public.notify(new.id, 'role', 'Your account role has changed',
      'You are now: ' || label || '.' || case when new.role in ('teacher','admin','super_admin')
        then ' Open the menu and tap "Admin / Tutor Dashboard" to see your new tools.' else '' end);
  end if;
  return new;
end $$;
drop trigger if exists profiles_notice on public.profiles;
create trigger profiles_notice after update on public.profiles for each row execute function public.notice_profile_change();

-- Tutorial membership changes made by a director or admin (joining with a key yourself gives no notice)
create or replace function public.notice_member_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare cname text; r text;
begin
  if tg_op = 'DELETE' then
    if old.user_id is distinct from auth.uid() then
      select name into cname from public.centres where id = old.centre_id;
      perform public.notify(old.user_id, 'centre', 'You were removed from ' || coalesce(cname, 'a tutorial'),
        'You no longer see its live classes or get Premium through it.');
    end if;
    return old;
  end if;
  if new.user_id is not distinct from auth.uid() then return new; end if;
  if tg_op = 'UPDATE' and new.role is not distinct from old.role then return new; end if;
  if tg_op = 'INSERT' and new.role = 'director' then return new; end if;   -- the director gets the 'tutorial is active' notice instead
  select name into cname from public.centres where id = new.centre_id;
  r := case new.role when 'director' then 'Director' when 'teacher' then 'Teacher' else 'Student' end;
  perform public.notify(new.user_id, 'centre',
    case when tg_op = 'INSERT' then 'You have been added to ' || cname else 'Your role at ' || cname || ' has changed' end,
    'You are now a ' || r || ' of ' || cname || '.' || case when new.role in ('director','teacher')
      then ' You can host live classes for its students and see their reports (menu: My Tutorial / Admin / Tutor Dashboard).'
      else ' You get Premium while the tutorial is subscribed, and you will see its live classes.' end);
  return new;
end $$;
drop trigger if exists centre_members_notice on public.centre_members;
create trigger centre_members_notice after insert or update or delete on public.centre_members for each row execute function public.notice_member_change();

-- Tutorial approved / renewed / suspended: tell the director (and the students when Premium starts or stops)
create or replace function public.notice_centre_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare was boolean := old.status = 'active' and coalesce(old.paid_until, 'infinity'::timestamptz) > now();
        is_on boolean := new.status = 'active' and coalesce(new.paid_until, 'infinity'::timestamptz) > now();
        m record;
begin
  if new.director_id is not null then
    if is_on and not was then
      perform public.notify(new.director_id, 'centre', '🎉 ' || new.name || ' is now active!',
        'Your tutorial is approved until ' || coalesce(public.nice_date(new.paid_until), 'further notice') || '. Open My Tutorial to see your student access key and add your teachers.');
    elsif is_on and was and new.paid_until is distinct from old.paid_until and new.paid_until > coalesce(old.paid_until, now()) then
      perform public.notify(new.director_id, 'centre', new.name || ' has been renewed', 'Your tutorial is now active until ' || public.nice_date(new.paid_until) || '.');
    elsif was and not is_on then
      perform public.notify(new.director_id, 'centre', new.name || ' is no longer active',
        case when new.status = 'suspended' then 'Your tutorial has been suspended. Please contact Erudite Elite Tutors.' else 'Your yearly subscription has ended. Renew it to bring back your students'' Premium and live classes.' end);
    end if;
    if new.plan is distinct from old.plan then
      perform public.notify(new.director_id, 'centre', new.name || ' plan changed', 'Your tutorial is now on the ' || initcap(new.plan) || ' plan.');
    end if;
  end if;
  if is_on is distinct from was then
    for m in select user_id from public.centre_members where centre_id = new.id and role = 'student' loop
      perform public.notify(m.user_id, 'premium',
        case when is_on then '⭐ Premium is on through ' || new.name else 'Premium through ' || new.name || ' has ended' end,
        case when is_on then 'Your tutorial is subscribed, so all lesson notes and flashcards are open to you.' else 'Your tutorial''s subscription has ended. Ask your tutorial to renew it.' end);
    end loop;
  end if;
  return new;
end $$;

-- =====================================================================
-- ---------- 10. TUTORIAL PLANS + LIMITS, AND STUDENT DETAILS (phone, state) ----------
-- Each tutorial is on a plan with a yearly price and limits on staff (director + teachers) and students.
-- Prices / limits live in the table centre_plans: change them any time in Supabase Table Editor.
-- Platinum and Grandmaster are switched off (active = false) until their prices and limits are decided.
-- =====================================================================
create table if not exists public.centre_plans (
  code         text primary key,
  name         text not null,
  price_naira  int,
  max_staff    int,          -- director + teachers; null = no limit
  max_students int,          -- null = no limit
  sort         int not null default 0,
  active       boolean not null default true
);
insert into public.centre_plans (code, name, price_naira, max_staff, max_students, sort, active) values
  ('basic',       'Basic',       50000,  5,  10,  1, true),
  ('silver',      'Silver',      200000, 15, 50,  2, true),
  ('gold',        'Gold',        500000, 30, 100, 3, true),
  ('platinum',    'Platinum',    null,   null, null, 4, false),
  ('grandmaster', 'Grandmaster', null,   null, null, 5, false)
on conflict (code) do nothing;
alter table public.centre_plans enable row level security;
drop policy if exists "everyone reads plans" on public.centre_plans;
create policy "everyone reads plans" on public.centre_plans for select to authenticated using (true);
drop policy if exists "admins edit plans" on public.centre_plans;
create policy "admins edit plans" on public.centre_plans for all to authenticated using (public.is_admin()) with check (public.is_admin());

alter table public.centres add column if not exists plan text not null default 'basic' references public.centre_plans(code);
drop trigger if exists centres_notice on public.centres;
create trigger centres_notice after update on public.centres for each row execute function public.notice_centre_change();

create or replace function public.centre_counts(c uuid, out staff int, out students int)
language sql stable security definer set search_path = public as $$
  select count(*) filter (where role in ('director','teacher'))::int, count(*) filter (where role = 'student')::int
  from public.centre_members where centre_id = c
$$;

-- my centres, now with plan, limits and member counts
drop function if exists public.my_centres();
create function public.my_centres()
returns table (centre_id uuid, name text, city text, role text, status text, paid_until timestamptz, active boolean,
               plan text, plan_name text, max_staff int, max_students int, staff_count int, student_count int)
language sql stable security definer set search_path = public as $$
  with mine as (
    select c.id, m.role from public.centre_members m join public.centres c on c.id = m.centre_id where m.user_id = auth.uid()
    union
    select c.id, 'director' from public.centres c
    where c.director_id = auth.uid() and not exists (select 1 from public.centre_members m where m.centre_id = c.id and m.user_id = auth.uid())
  )
  select c.id, c.name, c.city, mine.role, c.status, c.paid_until, public.centre_active(c.id),
         c.plan, p.name, p.max_staff, p.max_students, (public.centre_counts(c.id)).staff, (public.centre_counts(c.id)).students
  from mine join public.centres c on c.id = mine.id left join public.centre_plans p on p.code = c.plan
  order by c.name
$$;

-- joining respects the plan's student limit
create or replace function public.join_centre(p_key text) returns text
language plpgsql security definer set search_path = public as $$
declare c record; lim int;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  select ce.* into c from public.centre_keys k join public.centres ce on ce.id = k.centre_id
   where upper(replace(k.access_key, ' ', '')) = upper(replace(trim(p_key), ' ', ''));
  if not found then raise exception 'That access key is not correct. Ask your tutorial for the right key.'; end if;
  if not public.centre_active(c.id) then raise exception 'This tutorial is not active on the app at the moment. Please tell your tutorial.'; end if;
  if exists (select 1 from public.centre_members where centre_id = c.id and user_id = auth.uid()) then return c.name; end if;
  select max_students into lim from public.centre_plans where code = c.plan;
  if lim is not null and (public.centre_counts(c.id)).students >= lim then
    raise exception '% is full (% students on its plan). Please ask your tutorial to upgrade its plan.', c.name, lim;
  end if;
  insert into public.centre_members (centre_id, user_id, role) values (c.id, auth.uid(), 'student');
  return c.name;
end $$;

-- adding a teacher respects the plan's staff limit
create or replace function public.add_centre_teacher(p_centre uuid, p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid; nm text; cur text; lim int;
begin
  if not (public.is_admin() or coalesce(public.centre_role(p_centre) = 'director', false)) then raise exception 'Only the director can add teachers'; end if;
  select id, coalesce(full_name, email) into uid, nm from public.profiles where lower(email) = lower(trim(p_email));
  if uid is null then raise exception 'No account with that email. Ask the teacher to sign up in the app first.'; end if;
  select role into cur from public.centre_members where centre_id = p_centre and user_id = uid;
  if cur in ('director','teacher') then return nm; end if;
  select p.max_staff into lim from public.centres c join public.centre_plans p on p.code = c.plan where c.id = p_centre;
  if lim is not null and (public.centre_counts(p_centre)).staff >= lim then
    raise exception 'Your plan allows % staff (director + teachers). Remove a teacher or upgrade your plan.', lim;
  end if;
  insert into public.centre_members (centre_id, user_id, role) values (p_centre, uid, 'teacher')
  on conflict (centre_id, user_id) do update set role = 'teacher';
  return nm;
end $$;

-- registering chooses a plan
drop function if exists public.register_centre(text, text, text, text, text);
create or replace function public.register_centre(p_name text, p_city text, p_address text, p_phone text, p_email text, p_plan text default 'basic') returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the name of your tutorial'; end if;
  if not exists (select 1 from public.centre_plans where code = p_plan and active) then raise exception 'Choose a plan'; end if;
  if (select count(*) from public.centres where created_by = auth.uid() and status = 'pending') >= 3 then
    raise exception 'You already have tutorials waiting for approval'; end if;
  insert into public.centres (name, city, address, phone, contact_email, director_id, created_by, status, plan)
  values (trim(p_name), trim(p_city), trim(p_address), trim(p_phone), trim(p_email), auth.uid(), auth.uid(), 'pending', p_plan)
  returning id into cid;
  return cid;
end $$;

-- admins create a tutorial on a plan
drop function if exists public.admin_create_centre(text, text, text, int);
create or replace function public.admin_create_centre(p_name text, p_city text, p_director_email text, p_years int default 1, p_plan text default 'basic') returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid; did uuid;
begin
  if not public.is_admin() then raise exception 'Only admins can create tutorials'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the name of the tutorial'; end if;
  if not exists (select 1 from public.centre_plans where code = p_plan) then raise exception 'Unknown plan'; end if;
  if coalesce(trim(p_director_email), '') <> '' then
    select id into did from public.profiles where lower(email) = lower(trim(p_director_email));
    if did is null then raise exception 'No account with that email. Ask the director to sign up in the app first.'; end if;
  end if;
  insert into public.centres (name, city, director_id, contact_email, status, paid_until, plan)
  values (trim(p_name), trim(p_city), did, nullif(trim(p_director_email), ''), 'pending', null, p_plan) returning id into cid;
  perform public.approve_centre(cid, p_years);
  return cid;
end $$;

-- student details: phone number and state (asked at sign-up, or once in the dashboard for older accounts)
alter table public.profiles add column if not exists phone text;
alter table public.profiles add column if not exists state text;
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, phone, state)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
          nullif(trim(new.raw_user_meta_data ->> 'phone'), ''), nullif(trim(new.raw_user_meta_data ->> 'state'), ''))
  on conflict (id) do nothing;
  return new;
end $$;
-- copy phone/state that older sign-ups saved in their user metadata
update public.profiles p set phone = coalesce(p.phone, nullif(trim(u.raw_user_meta_data ->> 'phone'), '')),
                             state = coalesce(p.state, nullif(trim(u.raw_user_meta_data ->> 'state'), ''))
  from auth.users u where u.id = p.id and (p.phone is null or p.state is null)
  and (u.raw_user_meta_data ? 'phone' or u.raw_user_meta_data ? 'state');
-- a user saves their own details (they cannot touch role or Premium this way)
create or replace function public.update_my_details(p_name text, p_phone text, p_state text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) < 10 then raise exception 'Enter a valid phone number'; end if;
  if coalesce(trim(p_state), '') = '' then raise exception 'Choose your state'; end if;
  update public.profiles set full_name = coalesce(nullif(trim(p_name), ''), full_name), phone = trim(p_phone), state = trim(p_state)
   where id = auth.uid();
end $$;

revoke all on function public.my_centres(), public.register_centre(text,text,text,text,text,text),
  public.admin_create_centre(text,text,text,int,text), public.update_my_details(text,text,text), public.centre_counts(uuid) from public, anon;
grant execute on function public.my_centres(), public.register_centre(text,text,text,text,text,text),
  public.admin_create_centre(text,text,text,int,text), public.update_my_details(text,text,text), public.centre_counts(uuid) to authenticated;

-- =====================================================================
-- ---------- 11. NEW PLAN LIST + MY PROFILE (photo, nickname) (Phase E4, Dec 13) ----------
-- Plans (yearly): every tutorial has ONE director plus up to max_staff TUTORS (tutor = tutor/admin) and max_students students.
--   Basic (free) 2 tutors / 3 students | Bronze N50k 5 / 10 | Silver N100k 7 / 20 | Gold N200k 15 / 50
--   Platinum N500k 30 / 100 | Diamond N1m 50 / 200 | Elite N1.5m 70 / 500
-- The list is written ONCE (flag in app_meta); after that, edit prices/limits freely in Table Editor -> centre_plans.
-- =====================================================================
create table if not exists public.app_meta (key text primary key, value text);
alter table public.app_meta enable row level security;   -- no policies: only the SQL Editor can read/write it
do $$
begin
  if not exists (select 1 from public.app_meta where key = 'plans_v2') then
    insert into public.centre_plans (code, name, price_naira, max_staff, max_students, sort, active) values
      ('basic',    'Basic (Free)', 0,       2,  3,   1, true),
      ('bronze',   'Bronze',       50000,   5,  10,  2, true),
      ('silver',   'Silver',       100000,  7,  20,  3, true),
      ('gold',     'Gold',         200000,  15, 50,  4, true),
      ('platinum', 'Platinum',     500000,  30, 100, 5, true),
      ('diamond',  'Diamond',      1000000, 50, 200, 6, true),
      ('elite',    'Elite',        1500000, 70, 500, 7, true)
    on conflict (code) do update set name = excluded.name, price_naira = excluded.price_naira, max_staff = excluded.max_staff,
      max_students = excluded.max_students, sort = excluded.sort, active = excluded.active;
    update public.centre_plans set active = false where code = 'grandmaster';
    insert into public.app_meta (key, value) values ('plans_v2', now()::text);
  end if;
end $$;
-- GRANDMASTER (user, Dec 19): the old unlimited Grandmaster (no price) is gone; it is now N5,000,000/year, 100 tutors, 2,000 students.
-- Written once (key plans_v3), so later edits in the Table Editor survive re-runs.
do $$
begin
  if not exists (select 1 from public.app_meta where key = 'plans_v3') then
    insert into public.centre_plans (code, name, price_naira, max_staff, max_students, sort, active) values
      ('grandmaster', 'Grandmaster', 5000000, 100, 2000, 8, true)
    on conflict (code) do update set name = excluded.name, price_naira = excluded.price_naira, max_staff = excluded.max_staff,
      max_students = excluded.max_students, sort = excluded.sort, active = excluded.active;
    insert into public.app_meta (key, value) values ('plans_v3', now()::text);
  end if;
end $$;
comment on column public.centre_plans.max_staff is 'tutors (tutor/admin) allowed, NOT counting the one director; null = no limit';

-- the staff limit now counts tutors only (the director is extra)
create or replace function public.centre_counts(c uuid, out staff int, out students int)
language sql stable security definer set search_path = public as $$
  select count(*) filter (where role = 'teacher')::int, count(*) filter (where role = 'student')::int
  from public.centre_members where centre_id = c
$$;
create or replace function public.add_centre_teacher(p_centre uuid, p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid; nm text; cur text; lim int;
begin
  if not (public.is_admin() or coalesce(public.centre_role(p_centre) = 'director', false)) then raise exception 'Only the director can add tutors'; end if;
  select id, coalesce(full_name, email) into uid, nm from public.profiles where lower(email) = lower(trim(p_email));
  if uid is null then raise exception 'No account with that email. Ask the tutor to sign up in the app first.'; end if;
  select role into cur from public.centre_members where centre_id = p_centre and user_id = uid;
  if cur in ('director','teacher') then return nm; end if;
  select p.max_staff into lim from public.centres c join public.centre_plans p on p.code = c.plan where c.id = p_centre;
  if lim is not null and (public.centre_counts(p_centre)).staff >= lim then
    raise exception 'Your plan allows % tutors. Remove a tutor or upgrade your plan.', lim;
  end if;
  insert into public.centre_members (centre_id, user_id, role) values (p_centre, uid, 'teacher')
  on conflict (centre_id, user_id) do update set role = 'teacher';
  return nm;
end $$;

-- my profile: nickname (shown on the dashboard) and profile picture
alter table public.profiles add column if not exists nickname text;
alter table public.profiles add column if not exists avatar_url text;
create or replace function public.update_my_profile(p_name text, p_nickname text, p_phone text, p_state text, p_avatar_url text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter your full name'; end if;
  if coalesce(trim(p_phone), '') <> '' and length(regexp_replace(p_phone, '\D', '', 'g')) < 10 then raise exception 'Enter a valid phone number'; end if;
  if length(coalesce(p_nickname, '')) > 30 then raise exception 'Keep the nickname under 30 letters'; end if;
  if coalesce(p_avatar_url, '') <> '' and p_avatar_url !~* '^https://' then raise exception 'Invalid picture link'; end if;
  update public.profiles set full_name = trim(p_name), nickname = nullif(trim(p_nickname), ''),
         phone = nullif(trim(p_phone), ''), state = nullif(trim(p_state), ''), avatar_url = nullif(trim(p_avatar_url), '')
   where id = auth.uid();
end $$;
revoke all on function public.update_my_profile(text,text,text,text,text) from public, anon;
grant execute on function public.update_my_profile(text,text,text,text,text) to authenticated;

-- profile pictures: public Storage bucket "avatars"; each user may only write inside their own folder (<user id>/...)
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true) on conflict (id) do nothing;
drop policy if exists "anyone can view avatars" on storage.objects;
create policy "anyone can view avatars" on storage.objects for select using (bucket_id = 'avatars');
drop policy if exists "users upload own avatar" on storage.objects;
create policy "users upload own avatar" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "users change own avatar" on storage.objects;
create policy "users change own avatar" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "users delete own avatar" on storage.objects;
create policy "users delete own avatar" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- =====================================================================
-- ---------- 12. SIGN-UP: phone, state + optional tutorial access key (Phase E5, Dec 13) ----------
-- The sign-up page sends user_metadata {full_name, phone, state, centre_key}.
-- If a key was typed, the new student joins that tutorial straight away (same checks as join_centre).
-- A wrong or full key never blocks the sign-up: the student gets a pop-up telling them to join from My Tutorial.
create or replace function public.join_centre_at_signup(p_user uuid, p_key text) returns void
language plpgsql security definer set search_path = public as $$
declare c record; lim int;
begin
  if coalesce(trim(p_key), '') = '' then return; end if;
  select ce.* into c from public.centre_keys k join public.centres ce on ce.id = k.centre_id
   where upper(replace(k.access_key, ' ', '')) = upper(replace(trim(p_key), ' ', ''));
  if not found then
    perform public.notify(p_user, 'centre', 'Tutorial key not accepted',
      'The tutorial access key you typed when signing up was not correct. Ask your tutorial for the right key, then enter it in the menu: My Tutorial.');
    return;
  end if;
  if not public.centre_active(c.id) then
    perform public.notify(p_user, 'centre', c.name || ' is not active yet',
      'You could not join ' || c.name || ' because it is not active on the app at the moment. Try again later from the menu: My Tutorial.');
    return;
  end if;
  select max_students into lim from public.centre_plans where code = c.plan;
  if lim is not null and (public.centre_counts(c.id)).students >= lim then
    perform public.notify(p_user, 'centre', c.name || ' is full',
      c.name || ' has reached the number of students on its plan. Ask your tutorial to upgrade, then join from the menu: My Tutorial.');
    return;
  end if;
  insert into public.centre_members (centre_id, user_id, role) values (c.id, p_user, 'student')
  on conflict (centre_id, user_id) do nothing;   -- the member trigger sends the 'You have been added' pop-up
end $$;
revoke all on function public.join_centre_at_signup(uuid, text) from public, anon, authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, phone, state)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
          nullif(trim(new.raw_user_meta_data ->> 'phone'), ''), nullif(trim(new.raw_user_meta_data ->> 'state'), ''))
  on conflict (id) do nothing;
  begin
    perform public.join_centre_at_signup(new.id, new.raw_user_meta_data ->> 'centre_key');
  exception when others then null;   -- never let the tutorial key break a sign-up
  end;
  return new;
end $$;

-- =====================================================================
-- ---------- 13. CONTENT MANAGEMENT (Phase G, Dec 13) ----------
-- Staff (teacher / admin / super_admin in profiles.role) manage content inside the app (Admin Dashboard -> Content):
--   question_bank_extra : new questions added in the app or by bulk JSON import (merged with /public/questions/*.json)
--   question_edits      : changes to the built-in questions: hide one, or replace its text/options/answer/explanation
--   topic_resources     : extra notes, PDF / image handouts and links per topic (shown in the Learning Portal)
--   Storage bucket 'content' (public) holds uploaded images and PDFs.
-- Everyone can READ (the built-in question files are public too); only staff can WRITE.
create table if not exists public.question_bank_extra (
  id          uuid primary key default gen_random_uuid(),
  subject     text not null,
  topic       text not null,
  question    text not null,
  options     jsonb not null,
  correct     int  not null,
  explanation text default '',
  diagram     jsonb,
  image_url   text,
  active      boolean not null default true,
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint qbe_options check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 5),
  constraint qbe_correct check (correct >= 0 and correct < jsonb_array_length(options))
);
create index if not exists qbe_subject_idx on public.question_bank_extra (subject, topic);

create table if not exists public.question_edits (
  id          uuid primary key default gen_random_uuid(),
  subject     text not null,
  qkey        text not null,                -- first 160 characters of the original question, lower case, single spaces
  action      text not null check (action in ('hide','replace')),
  data        jsonb,                        -- for 'replace': {question, options, correct, explanation, topic, diagram}
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  updated_at  timestamptz not null default now(),
  unique (subject, qkey)
);

create table if not exists public.topic_resources (
  id          uuid primary key default gen_random_uuid(),
  subject     text not null,
  topic       text not null,
  kind        text not null check (kind in ('note','pdf','image','link')),
  title       text not null,
  body        text default '',
  url         text,
  sort        int not null default 0,
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint tr_url check (url is null or url ~ '^https://')
);
create index if not exists tr_subject_idx on public.topic_resources (subject, topic);

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists qbe_touch on public.question_bank_extra;
create trigger qbe_touch before update on public.question_bank_extra for each row execute function public.touch_updated_at();
drop trigger if exists qe_touch on public.question_edits;
create trigger qe_touch before update on public.question_edits for each row execute function public.touch_updated_at();

alter table public.question_bank_extra enable row level security;
alter table public.question_edits enable row level security;
alter table public.topic_resources enable row level security;
grant select on public.question_bank_extra, public.question_edits, public.topic_resources to anon, authenticated;
grant insert, update, delete on public.question_bank_extra, public.question_edits, public.topic_resources to authenticated;

drop policy if exists "everyone reads extra questions" on public.question_bank_extra;
create policy "everyone reads extra questions" on public.question_bank_extra for select using (active or public.is_staff());
drop policy if exists "staff manage extra questions" on public.question_bank_extra;
create policy "staff manage extra questions" on public.question_bank_extra for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists "everyone reads question edits" on public.question_edits;
create policy "everyone reads question edits" on public.question_edits for select using (true);
drop policy if exists "staff manage question edits" on public.question_edits;
create policy "staff manage question edits" on public.question_edits for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists "everyone reads topic resources" on public.topic_resources;
create policy "everyone reads topic resources" on public.topic_resources for select using (true);
drop policy if exists "staff manage topic resources" on public.topic_resources;
create policy "staff manage topic resources" on public.topic_resources for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- uploaded images and PDFs (public bucket, 20 MB per file)
insert into storage.buckets (id, name, public) values ('content', 'content', true) on conflict (id) do update set public = true;
drop policy if exists "staff upload content" on storage.objects;
create policy "staff upload content" on storage.objects for insert to authenticated
  with check (bucket_id = 'content' and public.is_staff());
drop policy if exists "staff change content" on storage.objects;
create policy "staff change content" on storage.objects for update to authenticated
  using (bucket_id = 'content' and public.is_staff());
drop policy if exists "staff delete content" on storage.objects;
create policy "staff delete content" on storage.objects for delete to authenticated
  using (bucket_id = 'content' and public.is_staff());

-- =====================================================================
-- ---------- 14. PAYMENTS (Phase H: Paystack, yearly plans) ----------
-- Students pay for Premium (N5,000 a year by default); tutorial directors pay their centre's yearly plan.
-- Rows are written ONLY by the server (app/api/paystack/* with the service-role key) or by admins
-- (admin_record_payment). A payment is applied once (apply_payment is idempotent):
--   premium -> profiles.premium_until = later of (now, current end) + 1 year
--   centre  -> centres.paid_until + 1 year, plan set, a pending centre becomes active (key + director made)
-- =====================================================================
-- REPAIR (Dec 15): an OLDER 'payments' table (from an earlier setup) without amount_kobo is kept
-- as payments_old_backup (data not lost) and a fresh table is made below.
do $$
declare r record;
begin
  if to_regclass('public.payments') is not null and not exists (
       select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'payments' and column_name = 'amount_kobo') then
    for r in select indexrelid::regclass::text as ix from pg_index where indrelid = 'public.payments'::regclass loop
      execute format('alter index %s rename to %I', r.ix, replace(r.ix, 'public.', '') || '_old');
    end loop;
    alter table public.payments rename to payments_old_backup;
    alter table public.payments_old_backup enable row level security;
    raise notice 'Old payments table kept as payments_old_backup';
  end if;
end $$;
create table if not exists public.payments (
  id           uuid primary key default gen_random_uuid(),
  reference    text not null unique,
  user_id      uuid references auth.users(id) on delete set null,
  email        text,
  purpose      text not null check (purpose in ('premium','centre')),
  centre_id    uuid references public.centres(id) on delete set null,
  plan         text,
  amount_kobo  bigint not null check (amount_kobo >= 0),
  currency     text not null default 'NGN',
  status       text not null default 'pending' check (status in ('pending','success','failed')),
  provider     text not null default 'paystack',
  channel      text,
  note         text,
  valid_until  timestamptz,
  paid_at      timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists payments_user_idx on public.payments (user_id, created_at desc);

alter table public.payments enable row level security;
drop policy if exists "own payments" on public.payments;
create policy "own payments" on public.payments for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
grant select on public.payments to authenticated;

create or replace function public.apply_payment(p_reference text) returns text
language plpgsql security definer set search_path = public as $$
declare p record; c record; v_until timestamptz;
begin
  select * into p from public.payments where reference = p_reference for update;
  if not found then raise exception 'Payment % not found', p_reference; end if;
  if p.status = 'success' then return 'already applied'; end if;
  if p.purpose = 'premium' then
    update public.profiles
       set premium_until = greatest(coalesce(premium_until, now()), now()) + interval '1 year'
     where id = p.user_id
     returning premium_until into v_until;
  else
    select * into c from public.centres where id = p.centre_id for update;
    if not found then raise exception 'Tutorial not found for payment %', p_reference; end if;
    update public.centres
       set paid_until = greatest(coalesce(paid_until, now()), now()) + interval '1 year',
           plan = coalesce(p.plan, plan),
           status = case when status = 'pending' then 'active' else status end
     where id = p.centre_id
     returning paid_until into v_until;
    insert into public.centre_keys (centre_id, access_key) values (p.centre_id, public.new_centre_key()) on conflict (centre_id) do nothing;
    if c.director_id is not null then
      insert into public.centre_members (centre_id, user_id, role) values (p.centre_id, c.director_id, 'director')
      on conflict (centre_id, user_id) do update set role = 'director';
    end if;
  end if;
  update public.payments set status = 'success', paid_at = coalesce(paid_at, now()), valid_until = v_until where id = p.id;
  return 'applied';
end $$;
revoke all on function public.apply_payment(text) from public, anon, authenticated;
grant execute on function public.apply_payment(text) to service_role;

-- admins: record a cash / bank-transfer payment ("mark as paid") and apply it at once
create or replace function public.admin_record_payment(p_purpose text, p_user uuid, p_centre uuid, p_amount_naira int, p_note text default null) returns text
language plpgsql security definer set search_path = public as $$
declare ref text := 'MANUAL-' || to_char(now(), 'YYYYMMDDHH24MISS') || '-' || substr(md5(random()::text), 1, 6);
        v_user uuid; v_plan text;
begin
  if not public.is_admin() then raise exception 'Only admins can record payments'; end if;
  if p_purpose not in ('premium','centre') then raise exception 'Unknown payment type'; end if;
  if p_purpose = 'premium' and p_user is null then raise exception 'Choose the student'; end if;
  v_user := p_user;
  if p_purpose = 'centre' then
    select director_id, plan into v_user, v_plan from public.centres where id = p_centre;
    if not found then raise exception 'Tutorial not found'; end if;
  end if;
  insert into public.payments (reference, user_id, email, purpose, centre_id, plan, amount_kobo, provider, note)
  values (ref, v_user, (select email from public.profiles where id = v_user),
          p_purpose, case when p_purpose = 'centre' then p_centre end, v_plan,
          greatest(coalesce(p_amount_naira, 0), 0)::bigint * 100, 'manual', p_note);
  perform public.apply_payment(ref);
  return ref;
end $$;
revoke all on function public.admin_record_payment(text, uuid, uuid, int, text) from public, anon;
grant execute on function public.admin_record_payment(text, uuid, uuid, int, text) to authenticated;

-- =====================================================================
-- ---------- 15. ANNOUNCEMENTS (Phase I: notifications) ----------
-- Staff post announcements; students see them in the 🔔 bell on the dashboard (unread count) and as a card on Home.
-- audience: all | students | free | premium | staff | centre (centre = only members of centre_id; posted by that
-- tutorial's director/tutors while it is active). Erudite Elite staff (teacher/admin/super_admin) post to the others.
-- =====================================================================
create table if not exists public.announcements (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (length(trim(title)) between 1 and 140),
  body        text not null default '' check (length(body) <= 4000),
  link        text check (link is null or link ~* '^https://' or link ~ '^/[A-Za-z0-9/_?=&.%-]*$'),
  audience    text not null default 'all' check (audience in ('all','students','free','premium','staff','centre')),
  centre_id   uuid references public.centres(id) on delete cascade,
  pinned      boolean not null default false,
  starts_at   timestamptz not null default now(),
  expires_at  timestamptz,
  created_by  uuid references auth.users(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  constraint ann_centre check ((audience = 'centre') = (centre_id is not null))
);
create index if not exists announcements_time_idx on public.announcements (starts_at desc);

create table if not exists public.announcement_reads (
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  user_id         uuid not null references auth.users(id) on delete cascade default auth.uid(),
  read_at         timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

-- am I Premium? (staff, own yearly Premium, old metadata flag, or member of an active tutorial)
create or replace function public.i_am_premium() returns boolean language sql stable security definer set search_path = public as $$
  select public.is_staff() or public.is_tutor()
      or coalesce((auth.jwt() -> 'app_metadata' ->> 'premium') = 'true', false)
      or exists (select 1 from public.profiles where id = auth.uid() and premium_until > now())
      or exists (select 1 from public.centre_members m where m.user_id = auth.uid() and public.centre_active(m.centre_id))
$$;
create or replace function public.can_see_announcement(p_audience text, p_centre uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case p_audience
    when 'all'      then true
    when 'students' then not public.is_staff()
    when 'staff'    then public.is_staff() or exists (select 1 from public.centre_members where user_id = auth.uid() and role in ('director','teacher'))
    when 'free'     then not public.i_am_premium()
    when 'premium'  then public.i_am_premium()
    when 'centre'   then public.centre_role(p_centre) is not null
    else false end
$$;

alter table public.announcements enable row level security;
drop policy if exists "see announcements" on public.announcements;
create policy "see announcements" on public.announcements for select to authenticated using (
  created_by = auth.uid() or public.is_admin()
  or (starts_at <= now() and (expires_at is null or expires_at > now()) and public.can_see_announcement(audience, centre_id)));
drop policy if exists "post announcements" on public.announcements;
create policy "post announcements" on public.announcements for insert to authenticated with check (
  created_by = auth.uid() and (
    public.is_admin()
    or (audience <> 'centre' and public.is_staff())
    or (audience = 'centre' and public.is_centre_staff(centre_id) and public.centre_active(centre_id))));
drop policy if exists "edit own announcements" on public.announcements;
create policy "edit own announcements" on public.announcements for update to authenticated
  using (created_by = auth.uid() or public.is_admin())
  with check (public.is_admin() or (created_by = auth.uid() and (audience <> 'centre' and public.is_staff()
              or audience = 'centre' and public.is_centre_staff(centre_id))));
drop policy if exists "delete own announcements" on public.announcements;
create policy "delete own announcements" on public.announcements for delete to authenticated
  using (created_by = auth.uid() or public.is_admin());
grant select, insert, update, delete on public.announcements to authenticated;

alter table public.announcement_reads enable row level security;
drop policy if exists "own reads" on public.announcement_reads;
create policy "own reads" on public.announcement_reads for select to authenticated using (user_id = auth.uid());
drop policy if exists "mark read" on public.announcement_reads;
create policy "mark read" on public.announcement_reads for insert to authenticated with check (user_id = auth.uid());
grant select, insert on public.announcement_reads to authenticated;

-- how many people have read each of my announcements (admins: any)
create or replace function public.announcement_read_counts(p_ids uuid[]) returns table (announcement_id uuid, reads bigint)
language sql stable security definer set search_path = public as $$
  select r.announcement_id, count(*) from public.announcement_reads r
  join public.announcements a on a.id = r.announcement_id
  where r.announcement_id = any(p_ids) and (a.created_by = auth.uid() or public.is_admin())
  group by r.announcement_id
$$;
grant execute on function public.announcement_read_counts(uuid[]) to authenticated;

-- =====================================================================
-- ---------- 16. EMAILS (Resend) ----------
-- Emails are sent by the server only (app/api/notify/*, the Paystack routes and the Netlify scheduled function
-- netlify/functions/daily-reminders.mts) with the SECRET service_role key. Students can switch emails off on My Profile.
-- =====================================================================
alter table public.profiles      add column if not exists email_ok    boolean not null default true;
alter table public.announcements add column if not exists emailed_at  timestamptz;
alter table public.announcements add column if not exists email_count int;

-- a student switches announcement / reminder emails on or off for themselves (payment receipts are always sent)
create or replace function public.set_my_email_ok(p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  update public.profiles set email_ok = coalesce(p_ok, true) where id = auth.uid();
end $$;
revoke all on function public.set_my_email_ok(boolean) from public, anon;
grant execute on function public.set_my_email_ok(boolean) to authenticated;

-- every person who can see an announcement (same rules as can_see_announcement) and has emails switched on
create or replace function public.announcement_recipients(p_id uuid)
returns table(user_id uuid, email text, full_name text)
language sql stable security definer set search_path = public as $$
  with a as (select * from public.announcements where id = p_id),
  u as (
    select p.id, p.email, p.full_name,
      (p.role in ('teacher','admin','super_admin')) as staff,
      (p.role in ('teacher','admin','super_admin')
        or coalesce((au.raw_app_meta_data ->> 'premium') = 'true', false)
        or lower(coalesce(au.raw_app_meta_data ->> 'role', '')) in ('teacher','tutor','admin','owner')
        or coalesce(p.premium_until > now(), false)
        or exists (select 1 from public.centre_members m where m.user_id = p.id and public.centre_active(m.centre_id))) as prem
    from public.profiles p left join auth.users au on au.id = p.id
    where p.email like '%_@_%' and p.email_ok
  )
  select u.id, u.email, u.full_name from u, a
   where case a.audience
     when 'all'      then true
     when 'students' then not u.staff
     when 'staff'    then u.staff or exists (select 1 from public.centre_members where user_id = u.id and role in ('director','teacher'))
     when 'free'     then not u.prem
     when 'premium'  then u.prem
     when 'centre'   then exists (select 1 from public.centre_members where user_id = u.id and centre_id = a.centre_id)
     else false end
$$;
revoke all on function public.announcement_recipients(uuid) from public, anon, authenticated;
grant execute on function public.announcement_recipients(uuid) to service_role;

-- which reminder emails were already sent (so nobody gets the same reminder twice); server only
create table if not exists public.email_log (
  kind    text not null,             -- premium_soon | premium_ended | monthly
  user_id uuid not null references auth.users(id) on delete cascade,
  key     text not null,             -- e.g. the Premium end date or the month
  sent_at timestamptz not null default now(),
  primary key (kind, user_id, key)
);
alter table public.email_log enable row level security;   -- no policies: only the service_role key can use it
-- only the server may mark an announcement as emailed (stops anyone re-sending the same email again and again)
create or replace function public.guard_announcement_email() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null then
    new.emailed_at := case when tg_op = 'INSERT' then null else old.emailed_at end;
    new.email_count := case when tg_op = 'INSERT' then null else old.email_count end;
  end if;
  return new;
end $$;
drop trigger if exists announcements_email_guard on public.announcements;
create trigger announcements_email_guard before insert or update on public.announcements
  for each row execute function public.guard_announcement_email();

-- =====================================================================
-- ---------- 17. FREE PREMIUM TRIAL for every student (Dec 13; 1 MONTH = 30 days since Dec 22, was 7 days) ----------
-- New accounts get Premium for 30 days (premium_until = trial_until = sign-up + 30 days). After that it ends and they pay.
-- Students who already had an account (and never had Premium) get the same 7 days ONCE, from the first run of this section.
-- Paying during the trial adds the full year ON TOP of the trial days left.
-- =====================================================================
alter table public.profiles add column if not exists trial_until timestamptz;

-- the Premium pop-ups now know about the trial
create or replace function public.notice_profile_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare was boolean := old.premium_until is not null and old.premium_until > now();
        now_on boolean := new.premium_until is not null and new.premium_until > now();
        is_trial boolean := new.trial_until is not null and new.premium_until = new.trial_until;
        label text;
begin
  if new.premium_until is distinct from old.premium_until then
    if now_on and not was and is_trial then
      perform public.notify(new.id, 'premium', '🎁 You have FREE Premium!',
        'Enjoy everything in the app until ' || public.nice_date(new.premium_until) || ': all lesson notes, flashcards, Teach Mode and Premium practice. After that, get Premium for a year to keep it.');
    elsif now_on and not was then
      perform public.notify(new.id, 'premium', '⭐ You have been given Premium!',
        'Your Premium subscription is active until ' || public.nice_date(new.premium_until) || '. All lesson notes, flashcards and Teach Mode are now open to you.');
    elsif now_on and was and new.premium_until > old.premium_until then
      perform public.notify(new.id, 'premium', '⭐ Your Premium has been extended',
        'Your Premium subscription now runs until ' || public.nice_date(new.premium_until) || '.');
    elsif was and not now_on then
      perform public.notify(new.id, 'premium', 'Your Premium subscription has ended',
        'Your account is now on the free plan (the first 20% of each topic). Renew to open everything again.');
    end if;
  end if;
  if new.role is distinct from old.role then
    label := case new.role when 'super_admin' then 'Super Admin' when 'admin' then 'Admin' when 'teacher' then 'Teacher' else 'Student' end;
    perform public.notify(new.id, 'role', 'Your account role has changed',
      'You are now: ' || label || '.' || case when new.role in ('teacher','admin','super_admin')
        then ' Open the menu and tap "Admin / Tutor Dashboard" to see your new tools.' else '' end);
  end if;
  return new;
end $$;

-- existing students: one free trial each, given once (flag in app_meta)
do $$ begin
  if not exists (select 1 from public.app_meta where key = 'trial_backfill_v1') then
    update public.profiles p set trial_until = now() + interval '7 days', premium_until = now() + interval '7 days'
     where p.role = 'student' and p.premium_until is null and p.trial_until is null
       and not exists (select 1 from public.payments pay where pay.user_id = p.id and pay.status = 'success');
    insert into public.app_meta (key, value) values ('trial_backfill_v1', now()::text);
  end if;
end $$;

-- 1-MONTH TRIAL (user, Dec 22): students who signed up in the last 30 days and never paid get their trial
-- stretched to 30 days after sign-up (once; flag trial_30_v1). Accounts on an active trial get the extra days.
do $$ begin
  if not exists (select 1 from public.app_meta where key = 'trial_30_v1') then
    update public.profiles p set trial_until = p.created_at + interval '30 days', premium_until = p.created_at + interval '30 days'
     where p.role = 'student' and p.trial_until is not null and p.premium_until = p.trial_until
       and p.created_at > now() - interval '30 days' and p.trial_until < p.created_at + interval '30 days'
       and not exists (select 1 from public.payments pay where pay.user_id = p.id and pay.status = 'success');
    insert into public.app_meta (key, value) values ('trial_30_v1', now()::text);
  end if;
end $$;

-- =====================================================================
-- ---------- 18. TUTORIAL LOGOS + TUTORIAL LIST (Dec 13) ----------
-- A tutorial must upload its LOGO to register (the Super Admin checks it is a real tutorial before approving).
-- Students pick their tutorial from a searchable list (name + logo + city) and type ITS access key.
-- Storage bucket 'centre-logos' (public): each user uploads only inside their own folder (<user id>/...); admins anywhere.
-- =====================================================================
alter table public.centres add column if not exists logo_url text;

insert into storage.buckets (id, name, public) values ('centre-logos', 'centre-logos', true) on conflict (id) do update set public = true;
-- FIX Dec 18: uploads with upsert need a SELECT policy too ("new row violates row-level security policy" without it).
drop policy if exists "anyone can view centre logos" on storage.objects;
create policy "anyone can view centre logos" on storage.objects for select using (bucket_id = 'centre-logos');
drop policy if exists "upload own centre logo" on storage.objects;
create policy "upload own centre logo" on storage.objects for insert to authenticated
  with check (bucket_id = 'centre-logos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists "change own centre logo" on storage.objects;
create policy "change own centre logo" on storage.objects for update to authenticated
  using (bucket_id = 'centre-logos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists "delete own centre logo" on storage.objects;
create policy "delete own centre logo" on storage.objects for delete to authenticated
  using (bucket_id = 'centre-logos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

create or replace function public.ok_logo(p text) returns boolean language sql immutable as $$
  select coalesce(p, '') ~* '^https://[^[:space:]"<>]+/storage/v1/object/public/centre-logos/[^[:space:]"<>]+$'
$$;

-- registering now NEEDS a logo
drop function if exists public.register_centre(text, text, text, text, text, text);
drop function if exists public.register_centre(text, text, text, text, text, text, text);
create function public.register_centre(p_name text, p_city text, p_address text, p_phone text, p_email text,
                                       p_plan text default 'basic', p_logo text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the name of your tutorial'; end if;
  if not public.ok_logo(p_logo) then raise exception 'Upload your tutorial''s logo'; end if;
  if not exists (select 1 from public.centre_plans where code = p_plan and active) then raise exception 'Choose a plan'; end if;
  if (select count(*) from public.centres where created_by = auth.uid() and status = 'pending') >= 3 then
    raise exception 'You already have tutorials waiting for approval'; end if;
  insert into public.centres (name, city, address, phone, contact_email, director_id, created_by, status, plan, logo_url)
  values (trim(p_name), trim(p_city), trim(p_address), trim(p_phone), trim(p_email), auth.uid(), auth.uid(), 'pending', p_plan, p_logo)
  returning id into cid;
  return cid;
end $$;
grant execute on function public.register_centre(text, text, text, text, text, text, text) to authenticated;

-- admins may add the logo when they create a tutorial (optional for them)
drop function if exists public.admin_create_centre(text, text, text, int, text);
drop function if exists public.admin_create_centre(text, text, text, int, text, text);
create function public.admin_create_centre(p_name text, p_city text, p_director_email text, p_years int default 1,
                                           p_plan text default 'basic', p_logo text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid; did uuid;
begin
  if not public.is_admin() then raise exception 'Only admins can create tutorials'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the name of the tutorial'; end if;
  if not exists (select 1 from public.centre_plans where code = p_plan) then raise exception 'Unknown plan'; end if;
  if coalesce(p_logo, '') <> '' and not public.ok_logo(p_logo) then raise exception 'Invalid logo'; end if;
  if coalesce(trim(p_director_email), '') <> '' then
    select id into did from public.profiles where lower(email) = lower(trim(p_director_email));
    if did is null then raise exception 'No account with that email. Ask the director to sign up in the app first.'; end if;
  end if;
  insert into public.centres (name, city, director_id, contact_email, status, paid_until, plan, logo_url)
  values (trim(p_name), trim(p_city), did, nullif(trim(p_director_email), ''), 'pending', null, p_plan, nullif(p_logo, '')) returning id into cid;
  perform public.approve_centre(cid, p_years);
  return cid;
end $$;
grant execute on function public.admin_create_centre(text, text, text, int, text, text) to authenticated;

-- the director (or an admin) changes the logo
create or replace function public.set_centre_logo(p_centre uuid, p_logo text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or coalesce(public.centre_role(p_centre) = 'director', false)
          or exists (select 1 from public.centres where id = p_centre and director_id = auth.uid())) then
    raise exception 'Only the director can change the logo'; end if;
  if not public.ok_logo(p_logo) then raise exception 'Invalid logo'; end if;
  update public.centres set logo_url = p_logo where id = p_centre;
end $$;
revoke all on function public.set_centre_logo(uuid, text) from public, anon;
grant execute on function public.set_centre_logo(uuid, text) to authenticated;

-- my centres, now with the logo
drop function if exists public.my_centres();
create function public.my_centres()
returns table (centre_id uuid, name text, city text, role text, status text, paid_until timestamptz, active boolean,
               plan text, plan_name text, max_staff int, max_students int, staff_count int, student_count int, logo_url text)
language sql stable security definer set search_path = public as $$
  with mine as (
    select c.id, m.role from public.centre_members m join public.centres c on c.id = m.centre_id where m.user_id = auth.uid()
    union
    select c.id, 'director' from public.centres c
    where c.director_id = auth.uid() and not exists (select 1 from public.centre_members m where m.centre_id = c.id and m.user_id = auth.uid())
  )
  select c.id, c.name, c.city, mine.role, c.status, c.paid_until, public.centre_active(c.id),
         c.plan, p.name, p.max_staff, p.max_students, (public.centre_counts(c.id)).staff, (public.centre_counts(c.id)).students, c.logo_url
  from mine join public.centres c on c.id = mine.id left join public.centre_plans p on p.code = c.plan
  order by c.name
$$;
grant execute on function public.my_centres() to authenticated;

-- the public list of ACTIVE tutorials (name, city, logo only: never keys or members); also on the sign-up page
create or replace function public.centre_directory(p_search text default '')
returns table (id uuid, name text, city text, logo_url text)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.city, c.logo_url from public.centres c
   where public.centre_active(c.id)
     and (coalesce(trim(p_search), '') = '' or c.name ilike '%' || trim(p_search) || '%' or coalesce(c.city, '') ilike '%' || trim(p_search) || '%')
   order by c.name limit 60
$$;
revoke all on function public.centre_directory(text) from public;
grant execute on function public.centre_directory(text) to anon, authenticated;

-- join the tutorial you CHOSE from the list: the key must belong to that tutorial
create or replace function public.join_centre(p_key text, p_centre uuid) returns text
language plpgsql security definer set search_path = public as $$
declare kc uuid; nm text;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  select name into nm from public.centres where id = p_centre;
  if nm is null then raise exception 'Choose your tutorial from the list'; end if;
  select k.centre_id into kc from public.centre_keys k
   where upper(replace(k.access_key, ' ', '')) = upper(replace(trim(p_key), ' ', ''));
  if kc is null or kc <> p_centre then raise exception 'That access key is not the key of %. Ask your tutorial for the right key.', nm; end if;
  return public.join_centre(p_key);
end $$;
revoke all on function public.join_centre(text, uuid) from public, anon;
grant execute on function public.join_centre(text, uuid) to authenticated;

-- sign-up: the new account gets the 1-month (30-day) trial; the chosen tutorial (centre_id) + key are checked together
create or replace function public.join_centre_at_signup(p_user uuid, p_key text, p_centre uuid) returns void
language plpgsql security definer set search_path = public as $$
declare kc uuid; nm text;
begin
  if coalesce(trim(p_key), '') = '' then return; end if;
  if p_centre is not null then
    select name into nm from public.centres where id = p_centre;
    select k.centre_id into kc from public.centre_keys k
     where upper(replace(k.access_key, ' ', '')) = upper(replace(trim(p_key), ' ', ''));
    if kc is distinct from p_centre then
      perform public.notify(p_user, 'centre', 'Tutorial key not accepted',
        'The access key you typed when signing up is not the key of ' || coalesce(nm, 'the tutorial you chose') || '. Ask your tutorial for the right key, then join from the menu: My Tutorial.');
      return;
    end if;
  end if;
  perform public.join_centre_at_signup(p_user, p_key);
end $$;
revoke all on function public.join_centre_at_signup(uuid, text, uuid) from public, anon, authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_centre uuid;
begin
  insert into public.profiles (id, email, full_name, phone, state, premium_until, trial_until)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)),
          nullif(trim(new.raw_user_meta_data ->> 'phone'), ''), nullif(trim(new.raw_user_meta_data ->> 'state'), ''),
          now() + interval '30 days', now() + interval '30 days')
  on conflict (id) do nothing;
  if found then
    begin
      perform public.notify(new.id, 'premium', '🎁 Welcome! You have 1 month of FREE Premium',
        'Enjoy everything in the app until ' || public.nice_date(now() + interval '30 days') || ': all lesson notes, flashcards, Teach Mode and Premium practice. After that, get Premium for a year (menu: Get Premium) to keep it.');
    exception when others then null;
    end;
  end if;
  begin
    begin v_centre := nullif(new.raw_user_meta_data ->> 'centre_id', '')::uuid; exception when others then v_centre := null; end;
    perform public.join_centre_at_signup(new.id, new.raw_user_meta_data ->> 'centre_key', v_centre);
  exception when others then null;   -- never let the tutorial key break a sign-up
  end;
  return new;
end $$;

-- =====================================================================
-- ---------- 19. SECURE MONTHLY ASSESSMENT (Phase J: anti-cheat) ----------
-- The server now sets the paper, keeps the answers, runs the clock and marks the script.
--  * monthly_papers: each student's paper WITH the answers. RLS on and NO policies, so no student can read it;
--    only the server (service_role, in app/api/monthly/route.ts) can.
--  * monthly_mock_results: students can still READ the leaderboard, but can no longer insert or update rows,
--    so nobody can type in a fake score. The server writes the row when the paper starts and when it is marked.
-- =====================================================================
create table if not exists public.monthly_papers (
  user_id      uuid not null references auth.users(id) on delete cascade,
  month        text not null,                  -- 'YYYY-MM'
  subjects     text[] not null,
  items        jsonb not null,                 -- [{subject, topic, novel, question, options, correct, explanation, diagram}]
  answers      jsonb not null default '{}'::jsonb,   -- last saved answers {index: option}
  started_at   timestamptz not null default now(),
  deadline     timestamptz not null,
  saved_at     timestamptz,
  submitted_at timestamptz,
  primary key (user_id, month)
);
alter table public.monthly_papers enable row level security;
-- (no policies on purpose: only the server can read or write this table)
revoke all on public.monthly_papers from anon, authenticated;

drop policy if exists "students start their own attempt" on public.monthly_mock_results;
drop policy if exists "students submit their own score once" on public.monthly_mock_results;
revoke insert, update, delete on public.monthly_mock_results from anon, authenticated;

-- =====================================================================
-- ---------- 20. SECURITY CHECK FIXES (Phase J2) ----------
-- (a) Profile photos: only a picture uploaded through the app (the user's own folder in the 'avatars' bucket)
--     can be saved as avatar_url, so nobody can point their photo at an outside web address.
-- (b) Exam results: impossible numbers are refused (e.g. 999/10 or 5000/400) and a student can save at most
--     60 results an hour, so the tutor reports cannot be flooded with fake scores.
-- =====================================================================
create or replace function public.guard_avatar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.avatar_url is not null and new.avatar_url is distinct from old.avatar_url
     and auth.uid() is not null and not public.is_admin()
     and new.avatar_url !~ ('^https://[A-Za-z0-9.-]+(:[0-9]+)?/storage/v1/object/public/avatars/' || new.id::text || '/[^?#]+([?][^#]*)?$') then
    raise exception 'Upload your photo from the My Profile page';
  end if;
  return new;
end $$;
drop trigger if exists guard_avatar on public.profiles;
create trigger guard_avatar before update of avatar_url on public.profiles
  for each row execute function public.guard_avatar();

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'exam_results_sane') then
    alter table public.exam_results add constraint exam_results_sane
      check (total between 1 and 1000 and score between 0 and total and (jamb_score is null or jamb_score between 0 and 400)) not valid;
  end if;
end $$;

create or replace function public.limit_exam_results() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and (select count(*) from public.exam_results
       where user_id = new.user_id and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Too many results saved in one hour. Try again later.';
  end if;
  return new;
end $$;
drop trigger if exists limit_exam_results on public.exam_results;
create trigger limit_exam_results before insert on public.exam_results
  for each row execute function public.limit_exam_results();

-- =====================================================================
-- ---------- 21. SPEED LIMITS FOR THE SERVER ROUTES (Phase J3) ----------
-- rate_hit(key, max, seconds): records one request for "key" (e.g. 'pay-init:<user id>') and answers
-- false when there were already "max" requests in the last "seconds". Server only (service_role).
-- =====================================================================
create table if not exists public.rate_hits (
  key  text not null,
  at   timestamptz not null default now()
);
create index if not exists rate_hits_key_idx on public.rate_hits (key, at);
alter table public.rate_hits enable row level security;
revoke all on public.rate_hits from anon, authenticated;

create or replace function public.rate_hit(p_key text, p_max int, p_window_s int) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform pg_advisory_xact_lock(hashtext(p_key));
  delete from public.rate_hits where key = p_key and at < now() - make_interval(secs => p_window_s);
  select count(*) into n from public.rate_hits where key = p_key;
  if n >= p_max then return false; end if;
  insert into public.rate_hits(key) values (p_key);
  -- now and then, clear old rows of every key
  if random() < 0.01 then delete from public.rate_hits where at < now() - interval '1 day'; end if;
  return true;
end $$;
revoke all on function public.rate_hit(text, int, int) from public, anon, authenticated;
grant execute on function public.rate_hit(text, int, int) to service_role;

-- =====================================================================
-- ---------- 22. PHONE PUSH NOTIFICATIONS (Dec 13) ----------
-- A phone that switches notifications on is saved here (one row per phone/browser). Only the server
-- (service_role key: app/api/notify/push, netlify/functions/*) reads the list and sends the messages.
-- =====================================================================
create table if not exists public.push_subscriptions (
  endpoint   text primary key check (endpoint ~ '^https://' and length(endpoint) < 1000),
  user_id    uuid not null references auth.users(id) on delete cascade,
  p256dh     text not null check (length(p256dh) between 60 and 120),
  auth       text not null check (length(auth) between 16 and 60),
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists "own phones" on public.push_subscriptions;
create policy "own phones" on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
drop policy if exists "remove own phones" on public.push_subscriptions;
create policy "remove own phones" on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());
revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;

-- save this phone for the signed-in person (a shared phone moves to whoever switched it on last); max 10 phones each
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_agent text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if coalesce(p_endpoint, '') !~ '^https://' or length(p_endpoint) >= 1000 then raise exception 'Unknown notification address'; end if;
  insert into public.push_subscriptions(endpoint, user_id, p256dh, auth, user_agent)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(p_agent, 200))
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
    user_agent = excluded.user_agent, created_at = now();
  delete from public.push_subscriptions where user_id = auth.uid() and endpoint in (
    select endpoint from public.push_subscriptions where user_id = auth.uid() order by created_at desc offset 10);
end $$;
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- announcements and live classes remember when they were sent to phones (so they are sent only once)
alter table public.announcements add column if not exists pushed_at  timestamptz;
alter table public.announcements add column if not exists push_count int;
alter table public.live_classes  add column if not exists pushed_at   timestamptz;
alter table public.live_classes  add column if not exists reminded_at timestamptz;

-- only the server may set these (same guard as emailed_at in section 16, now also covering the push columns)
create or replace function public.guard_announcement_email() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null then
    new.emailed_at := case when tg_op = 'INSERT' then null else old.emailed_at end;
    new.email_count := case when tg_op = 'INSERT' then null else old.email_count end;
    new.pushed_at := case when tg_op = 'INSERT' then null else old.pushed_at end;
    new.push_count := case when tg_op = 'INSERT' then null else old.push_count end;
  end if;
  return new;
end $$;
create or replace function public.guard_live_push() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null then
    new.pushed_at := case when tg_op = 'INSERT' then null else old.pushed_at end;
    new.reminded_at := case when tg_op = 'INSERT' then null else old.reminded_at end;
  end if;
  return new;
end $$;
drop trigger if exists live_classes_push_guard on public.live_classes;
create trigger live_classes_push_guard before insert or update on public.live_classes
  for each row execute function public.guard_live_push();

-- phones of everyone who can see an announcement (same audience rules as announcement_recipients, no email needed)
create or replace function public.announcement_push_targets(p_id uuid)
returns table(user_id uuid, endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public as $$
  with a as (select * from public.announcements where id = p_id),
  u as (
    select p.id,
      (p.role in ('teacher','admin','super_admin')) as staff,
      (p.role in ('teacher','admin','super_admin')
        or coalesce((au.raw_app_meta_data ->> 'premium') = 'true', false)
        or lower(coalesce(au.raw_app_meta_data ->> 'role', '')) in ('teacher','tutor','admin','owner')
        or coalesce(p.premium_until > now(), false)
        or exists (select 1 from public.centre_members m where m.user_id = p.id and public.centre_active(m.centre_id))) as prem
    from public.profiles p left join auth.users au on au.id = p.id
    where exists (select 1 from public.push_subscriptions s where s.user_id = p.id)
  )
  select s.user_id, s.endpoint, s.p256dh, s.auth
    from u join public.push_subscriptions s on s.user_id = u.id, a
   where s.user_id is distinct from a.created_by and case a.audience
     when 'all'      then true
     when 'students' then not u.staff
     when 'staff'    then u.staff or exists (select 1 from public.centre_members where user_id = u.id and role in ('director','teacher'))
     when 'free'     then not u.prem
     when 'premium'  then u.prem
     when 'centre'   then exists (select 1 from public.centre_members where user_id = u.id and centre_id = a.centre_id)
     else false end
$$;
revoke all on function public.announcement_push_targets(uuid) from public, anon, authenticated;
grant execute on function public.announcement_push_targets(uuid) to service_role;

-- phones of everyone who can see a live class (no centre = Erudite Elite = everyone; else that centre's members)
create or replace function public.live_push_targets(p_id uuid)
returns table(user_id uuid, endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public as $$
  select s.user_id, s.endpoint, s.p256dh, s.auth
    from public.push_subscriptions s, public.live_classes c
   where c.id = p_id and s.user_id is distinct from c.created_by
     and (c.centre_id is null or exists (select 1 from public.centre_members m where m.user_id = s.user_id and m.centre_id = c.centre_id))
$$;
revoke all on function public.live_push_targets(uuid) from public, anon, authenticated;
grant execute on function public.live_push_targets(uuid) to service_role;

-- =====================================================================
-- ---------- 23. WEEKLY BACKUPS (Phase L, Dec 13) ----------
-- netlify/functions/weekly-backup.mts copies the important tables every Sunday into this PRIVATE storage bucket
-- (Storage > backups > <date>/<table>.json.gz). No policies: only the server's service_role key can read or write it.
-- =====================================================================
insert into storage.buckets (id, name, public) values ('backups', 'backups', false) on conflict (id) do update set public = false;

-- =====================================================================
-- ---------- 24. GROWTH + ENGAGEMENT (Dec 15) ----------
-- Study streaks + badges, school/state leaderboards, parent weekly reports, invite-a-friend rewards,
-- and the owner's growth dashboard (Admin > Growth). Safe to re-run.
-- =====================================================================
alter table public.profiles add column if not exists school         text;
alter table public.profiles add column if not exists parent_email   text;
alter table public.profiles add column if not exists parent_phone   text;
alter table public.profiles add column if not exists parent_report  boolean not null default false;
alter table public.profiles add column if not exists referral_code  text;
alter table public.profiles add column if not exists referred_by    uuid references auth.users(id) on delete set null;
alter table public.profiles add column if not exists referral_rewarded boolean not null default false;
create unique index if not exists profiles_referral_code_idx on public.profiles (referral_code) where referral_code is not null;
create index if not exists profiles_referred_by_idx on public.profiles (referred_by) where referred_by is not null;

-- today's date in Lagos
create or replace function public.lagos_today() returns date language sql stable as $$
  select (now() at time zone 'Africa/Lagos')::date $$;

-- ---- STUDY STREAKS: one row per student per day they studied (exam, practice, Question of the Day, Word of the Day) ----
create table if not exists public.user_days (
  user_id uuid not null references auth.users(id) on delete cascade,
  day     date not null,
  primary key (user_id, day)
);
create index if not exists user_days_day_idx on public.user_days (day);
alter table public.user_days enable row level security;
drop policy if exists "read own study days" on public.user_days;
create policy "read own study days" on public.user_days for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.user_days from anon, authenticated;

-- streak numbers for one student: current run (counts if they studied today OR yesterday), best run, total days, last 7 days
create or replace function public.streak_of(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t date := public.lagos_today(); cur int := 0; best int := 0; run int := 0; prev date; d date; total int; week jsonb;
begin
  select count(*) into total from public.user_days where user_id = p_user;
  for d in select day from public.user_days where user_id = p_user order by day loop
    if prev is not null and d = prev + 1 then run := run + 1; else run := 1; end if;
    if run > best then best := run; end if;
    prev := d;
  end loop;
  if prev is not null and prev >= t - 1 then cur := run; end if;
  select coalesce(jsonb_agg(exists(select 1 from public.user_days u where u.user_id = p_user and u.day = g::date) order by g), '[]'::jsonb)
    into week from generate_series(t - 6, t, interval '1 day') g;
  return jsonb_build_object('current', cur, 'best', best, 'total', total, 'today', prev is not null and prev = t, 'week', week);
end $$;
revoke all on function public.streak_of(uuid) from public, anon, authenticated;

-- the app calls this when the student studies; returns their streak
create or replace function public.mark_active() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return null; end if;
  insert into public.user_days (user_id, day) values (auth.uid(), public.lagos_today()) on conflict do nothing;
  return public.streak_of(auth.uid());
end $$;
create or replace function public.my_streak() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else public.streak_of(auth.uid()) end $$;
revoke all on function public.mark_active() from public, anon;
grant execute on function public.mark_active() to authenticated;
revoke all on function public.my_streak() from public, anon;
grant execute on function public.my_streak() to authenticated;

-- ---- SCHOOL, PARENT CONTACT, WEEKLY PARENT REPORT (set by the student on My Profile) ----
create or replace function public.set_my_extras(p_school text, p_parent_email text, p_parent_phone text, p_parent_report boolean) returns void
language plpgsql security definer set search_path = public as $$
declare s text := nullif(regexp_replace(trim(coalesce(p_school, '')), '\s+', ' ', 'g'), '');
        e text := nullif(lower(trim(coalesce(p_parent_email, ''))), '');
        ph text := nullif(trim(coalesce(p_parent_phone, '')), '');
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if length(coalesce(s, '')) > 80 then raise exception 'Keep the school name under 80 letters'; end if;
  if e is not null and e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid parent email address'; end if;
  if ph is not null and length(regexp_replace(ph, '\D', '', 'g')) < 10 then raise exception 'Enter a valid parent phone number'; end if;
  update public.profiles set school = s, parent_email = e, parent_phone = ph,
         parent_report = coalesce(p_parent_report, false) and (e is not null or ph is not null)
   where id = auth.uid();
end $$;
revoke all on function public.set_my_extras(text,text,text,boolean) from public, anon;
grant execute on function public.set_my_extras(text,text,text,boolean) to authenticated;

-- school names already used (for the type-ahead on My Profile); names only, never who
create or replace function public.school_list(p_search text default '') returns table (name text, students bigint)
language sql stable security definer set search_path = public as $$
  select mode() within group (order by school) as name, count(*) as students from public.profiles
   where school is not null and (coalesce(p_search, '') = '' or school ilike '%' || p_search || '%')
   group by upper(regexp_replace(school, '[^A-Za-z0-9]+', '', 'g'))
   order by count(*) desc, 1 limit 30 $$;
revoke all on function public.school_list(text) from public, anon;
grant execute on function public.school_list(text) to authenticated;

-- ---- SCHOOL + STATE LEADERBOARDS ----
-- Each student's BEST JAMB score (Full Mock, Exam Mode, Monthly Assessment) in the last p_days days; groups ranked by the average of
-- those best scores. Only totals are shown, never names. A school needs 3+ students to appear (privacy); a state needs 2+.
create or replace function public.leaderboard_groups(p_kind text, p_days int default 30) returns table (name text, students bigint, avg_score int, top_score int)
language sql stable security definer set search_path = public as $$
  with best as (
    select r.user_id, max(r.jamb_score) as s from public.exam_results r
     where r.jamb_score is not null and r.mode in ('mock','exam','monthly')
       and r.created_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 366)))
     group by r.user_id),
  g as (
    select case when p_kind = 'school' then upper(regexp_replace(p.school, '[^A-Za-z0-9]+', '', 'g')) else p.state end as k,
           case when p_kind = 'school' then p.school else p.state end as label, b.s
      from best b join public.profiles p on p.id = b.user_id
     where (p_kind = 'school' and p.school is not null) or (p_kind = 'state' and p.state is not null))
  select mode() within group (order by label), count(*), round(avg(s))::int, max(s) from g
   where k is not null group by k
  having count(*) >= case when p_kind = 'school' then 3 else 2 end
   order by avg(s) desc, count(*) desc limit 50 $$;
revoke all on function public.leaderboard_groups(text,int) from public, anon;
grant execute on function public.leaderboard_groups(text,int) to authenticated;

-- ---- INVITE A FRIEND: the inviter gets 7 free Premium days when the friend finishes their first test of 20+ questions ----
-- (max 10 rewards a year per inviter; a friend can only be claimed in their first 14 days and never by themselves)
create or replace function public.my_referral() returns jsonb
language plpgsql security definer set search_path = public as $$
declare c text; tries int := 0; inv int; rew int;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  select referral_code into c from public.profiles where id = auth.uid();
  while c is null and tries < 20 loop
    tries := tries + 1;
    c := upper(substr(translate(md5(gen_random_uuid()::text || clock_timestamp()::text), '01', ''), 1, 6));
    if length(c) < 6 or exists(select 1 from public.profiles where referral_code = c) then c := null; continue; end if;
    update public.profiles set referral_code = c where id = auth.uid();
  end loop;
  select count(*), count(*) filter (where referral_rewarded) into inv, rew from public.profiles where referred_by = auth.uid();
  return jsonb_build_object('code', c, 'invited', inv, 'rewarded', rew, 'days', rew * 7);
end $$;
revoke all on function public.my_referral() from public, anon;
grant execute on function public.my_referral() to authenticated;

create or replace function public.claim_referral(p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare me public.profiles; ref uuid;
begin
  if auth.uid() is null then return 'signin'; end if;
  select * into me from public.profiles where id = auth.uid();
  if me.id is null then return 'noprofile'; end if;
  if me.referred_by is not null then return 'already'; end if;
  if me.created_at < now() - interval '14 days' then return 'too_late'; end if;
  select id into ref from public.profiles where referral_code = upper(trim(coalesce(p_code, '')));
  if ref is null then return 'unknown'; end if;
  if ref = auth.uid() then return 'self'; end if;
  update public.profiles set referred_by = ref where id = auth.uid();
  perform public.notify(ref, 'referral', '👋 A friend joined with your invite',
    coalesce(nullif(me.full_name, ''), 'A friend') || ' signed up with your invite code. When they finish their first test, you get 7 free Premium days.');
  return 'ok';
end $$;
revoke all on function public.claim_referral(text) from public, anon;
grant execute on function public.claim_referral(text) to authenticated;

create or replace function public.reward_referral() returns trigger
language plpgsql security definer set search_path = public as $$
declare me public.profiles; n int;
begin
  if coalesce(new.total, 0) < 20 then return new; end if;
  select * into me from public.profiles where id = new.user_id;
  if me.referred_by is null or me.referral_rewarded then return new; end if;
  update public.profiles set referral_rewarded = true where id = me.id and not referral_rewarded;
  if not found then return new; end if;
  select count(*) into n from public.notices where user_id = me.referred_by and kind = 'referral_reward' and created_at > now() - interval '365 days';
  if n >= 10 then return new; end if;
  update public.profiles set premium_until = greatest(coalesce(premium_until, now()), now()) + interval '7 days' where id = me.referred_by;
  -- the general 'Premium given/extended' notice from the profiles trigger is replaced by the clearer one below
  delete from public.notices where user_id = me.referred_by and kind = 'premium' and created_at = now();
  perform public.notify(me.referred_by, 'referral_reward', '🎉 You earned 7 free Premium days!',
    coalesce(nullif(me.full_name, ''), 'Your friend') || ' finished their first test, so 7 days were added to your Premium. Keep inviting friends!');
  return new;
end $$;
revoke all on function public.reward_referral() from public, anon, authenticated;
drop trigger if exists exam_results_referral on public.exam_results;
create trigger exam_results_referral after insert on public.exam_results for each row execute function public.reward_referral();

-- ---- PARENT WEEKLY REPORT (server only: netlify/functions/weekly-parent-report.mts) ----
create or replace function public.parent_report_rows() returns table (
  user_id uuid, full_name text, email text, parent_email text, papers bigint, questions bigint, correct bigint,
  best_jamb int, avg_jamb int, study_days bigint, streak jsonb, per_subject jsonb)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.email, p.parent_email,
    (select count(*) from public.exam_results r where r.user_id = p.id and r.created_at > now() - interval '7 days'),
    (select coalesce(sum(total), 0) from public.exam_results r where r.user_id = p.id and r.created_at > now() - interval '7 days'),
    (select coalesce(sum(score), 0) from public.exam_results r where r.user_id = p.id and r.created_at > now() - interval '7 days'),
    (select max(jamb_score) from public.exam_results r where r.user_id = p.id and r.mode in ('mock','exam','monthly') and r.created_at > now() - interval '7 days'),
    (select round(avg(jamb_score))::int from public.exam_results r where r.user_id = p.id and r.mode in ('mock','exam','monthly') and r.created_at > now() - interval '7 days'),
    (select count(*) from public.user_days d where d.user_id = p.id and d.day > public.lagos_today() - 7),
    public.streak_of(p.id),
    (select coalesce(jsonb_object_agg(s.k, jsonb_build_object('score', s.sc, 'total', s.tt)), '{}'::jsonb) from (
       select e.key as k, sum((e.value->>'score')::int) as sc, sum((e.value->>'total')::int) as tt
         from public.exam_results r, jsonb_each(coalesce(r.per_subject, '{}'::jsonb)) e
        where r.user_id = p.id and r.created_at > now() - interval '7 days'
          and jsonb_typeof(e.value) = 'object' and (e.value->>'total') ~ '^\d+$' and (e.value->>'score') ~ '^\d+$'
        group by e.key) s)
  from public.profiles p
  where p.parent_report and p.parent_email is not null $$;
revoke all on function public.parent_report_rows() from public, anon, authenticated;

-- ---- OWNER'S GROWTH DASHBOARD (Admin > Growth; admins only) ----
create or replace function public.admin_growth(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare n int := greatest(7, least(coalesce(p_days, 30), 180)); t date := public.lagos_today(); out jsonb;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  with cbt as (select * from public.exam_results where mode in ('mock','exam','monthly') and jamb_score is not null and created_at > now() - make_interval(days => n)),
  cohort as (select id, (created_at at time zone 'Africa/Lagos')::date as d0 from public.profiles
              where role = 'student' and created_at < now() - interval '7 days' and created_at > now() - interval '37 days')
  select jsonb_build_object(
    'days', n,
    'users', (select count(*) from public.profiles),
    'students', (select count(*) from public.profiles where role = 'student'),
    'new7', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'newN', (select count(*) from public.profiles where created_at > now() - make_interval(days => n)),
    'premium', (select count(*) from public.profiles where premium_until > now()),
    'trial', (select count(*) from public.profiles where premium_until > now() and trial_until = premium_until),
    'paying', (select count(distinct user_id) from public.payments where status = 'success' and purpose = 'premium' and created_at > now() - interval '365 days'),
    'revenueN', (select (coalesce(sum(amount_kobo), 0) / 100)::bigint from public.payments where status = 'success' and created_at > now() - make_interval(days => n)),
    'revenueAll', (select (coalesce(sum(amount_kobo), 0) / 100)::bigint from public.payments where status = 'success'),
    'centres', (select count(*) from public.centres where status = 'active'),
    'referrals', (select count(*) from public.profiles where referred_by is not null),
    'referralsDone', (select count(*) from public.profiles where referral_rewarded),
    'dau', (select count(*) from public.user_days where day = t),
    'wau', (select count(distinct user_id) from public.user_days where day > t - 7),
    'mau', (select count(distinct user_id) from public.user_days where day > t - 30),
    'd7', (select case when count(*) = 0 then null else round(100.0 * count(*) filter (where exists(
             select 1 from public.user_days u where u.user_id = c.id and u.day >= c.d0 + 7)) / count(*)) end from cohort c),
    'cohort', (select count(*) from cohort),
    'papers', (select count(*) from public.exam_results where created_at > now() - make_interval(days => n)),
    'questions', (select coalesce(sum(total), 0) from public.exam_results where created_at > now() - make_interval(days => n)),
    'cbtPapers', (select count(*) from cbt),
    'avgJamb', (select round(avg(jamb_score)) from cbt),
    'pass200', (select case when count(*) = 0 then null else round(100.0 * count(*) filter (where jamb_score >= 200) / count(*)) end from cbt),
    'pass250', (select case when count(*) = 0 then null else round(100.0 * count(*) filter (where jamb_score >= 250) / count(*)) end from cbt),
    'pass300', (select case when count(*) = 0 then null else round(100.0 * count(*) filter (where jamb_score >= 300) / count(*)) end from cbt),
    'series', (select jsonb_agg(jsonb_build_object('day', g::date,
                 'signups', (select count(*) from public.profiles p where (p.created_at at time zone 'Africa/Lagos')::date = g::date),
                 'active', (select count(*) from public.user_days u where u.day = g::date)) order by g)
               from generate_series(t - (n - 1), t, interval '1 day') g),
    'states', (select coalesce(jsonb_agg(x order by x.students desc), '[]'::jsonb) from (
                 select state as name, count(*) as students from public.profiles where state is not null and role = 'student'
                  group by state order by count(*) desc limit 8) x)
  ) into out;
  return out;
end $$;
revoke all on function public.admin_growth(int) from public, anon;
grant execute on function public.admin_growth(int) to authenticated;

-- =====================================================================
-- ---------- 25. STUDY PLAN + PRACTICE TIME (Phase O, Dec 16) ----------
-- Students plan what to read and when; the server sends a phone reminder about 5 minutes before
-- and another at the start time (netlify/functions/study-reminders.mts, every 5 minutes).
-- =====================================================================
alter table public.exam_results add column if not exists duration_s int;

create table if not exists public.study_sessions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade default auth.uid(),
  title       text not null check (length(btrim(title)) between 1 and 120),
  subject     text check (subject is null or length(subject) <= 40),
  topic       text check (topic is null or length(topic) <= 120),
  note        text check (note is null or length(note) <= 500),
  starts_at   timestamptz not null,
  minutes     int not null default 60 check (minutes between 5 and 600),
  repeat      text not null default 'none' check (repeat in ('none','daily','weekdays','weekly')),
  remind_before int not null default 5 check (remind_before in (0,5,10,15,30,60)),
  done_on     date,                -- last day it was ticked as done (Lagos date)
  soon_sent   timestamptz,         -- "starts in 5 minutes" sent for this starts_at
  start_sent  timestamptz,         -- "time to study" sent for this starts_at
  created_at  timestamptz not null default now()
);
create index if not exists study_sessions_user on public.study_sessions (user_id, starts_at);
create index if not exists study_sessions_due on public.study_sessions (starts_at) where start_sent is null;
alter table public.study_sessions enable row level security;
drop policy if exists "own plan read" on public.study_sessions;
create policy "own plan read" on public.study_sessions for select to authenticated using (user_id = auth.uid());
drop policy if exists "own plan add" on public.study_sessions;
create policy "own plan add" on public.study_sessions for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "own plan change" on public.study_sessions;
create policy "own plan change" on public.study_sessions for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "own plan delete" on public.study_sessions;
create policy "own plan delete" on public.study_sessions for delete to authenticated using (user_id = auth.uid());
grant select, insert, update, delete on public.study_sessions to authenticated;

-- at most 150 plan items per student; moving the time resets the reminders; only the server marks reminders sent
create or replace function public.guard_study_session() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.study_sessions where user_id = new.user_id) >= 150 then
      raise exception 'Your study plan is full (150 items). Delete some old ones first.';
    end if;
    if auth.uid() is not null then new.soon_sent := null; new.start_sent := null; end if;
  else
    new.user_id := old.user_id; new.created_at := old.created_at;
    if auth.uid() is not null then
      if new.starts_at is distinct from old.starts_at or new.remind_before is distinct from old.remind_before then
        new.soon_sent := null; new.start_sent := null;
      else
        new.soon_sent := old.soon_sent; new.start_sent := old.start_sent;
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists guard_study_session on public.study_sessions;
create trigger guard_study_session before insert or update on public.study_sessions
  for each row execute function public.guard_study_session();

-- =====================================================================
-- ---------- 26. COMMUNITY: public questions + answers, moderated (Phase O) ----------
-- No private messages (most students are under 18). Links, phone numbers and emails are refused.
-- Moderators = staff (teacher/admin/super_admin): hide/unhide, pin, ban/unban, clear reports.
-- 3 different reports hide a post or answer until a moderator looks at it.
-- =====================================================================
create table if not exists public.community_bans (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  until      timestamptz,             -- null = until a moderator lifts it
  reason     text,
  banned_by  uuid,
  created_at timestamptz not null default now()
);
alter table public.community_bans enable row level security;
drop policy if exists "see own ban, staff see all" on public.community_bans;
create policy "see own ban, staff see all" on public.community_bans for select to authenticated using (user_id = auth.uid() or public.is_staff());
grant select on public.community_bans to authenticated;

create or replace function public.community_banned(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.community_bans b where b.user_id = p_user and (b.until is null or b.until > now()))
$$;

create table if not exists public.community_posts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade default auth.uid(),
  subject      text not null default 'General' check (length(subject) <= 40),
  title        text not null check (length(btrim(title)) between 5 and 150),
  body         text not null default '' check (length(body) <= 3000),
  author_name  text,
  author_state text,
  author_avatar text,
  author_role  text,
  answer_count int not null default 0,
  report_count int not null default 0,
  solved       boolean not null default false,
  pinned       boolean not null default false,
  hidden       boolean not null default false,
  hidden_reason text,
  last_activity timestamptz not null default now(),
  created_at   timestamptz not null default now()
);
create index if not exists community_posts_feed on public.community_posts (pinned desc, last_activity desc);
create index if not exists community_posts_subject on public.community_posts (subject, last_activity desc);
create index if not exists community_posts_user on public.community_posts (user_id, created_at desc);

create table if not exists public.community_answers (
  id           uuid primary key default gen_random_uuid(),
  post_id      uuid not null references public.community_posts(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade default auth.uid(),
  body         text not null check (length(btrim(body)) between 2 and 3000),
  author_name  text,
  author_state text,
  author_avatar text,
  author_role  text,
  helpful      int not null default 0,
  report_count int not null default 0,
  best         boolean not null default false,
  hidden       boolean not null default false,
  hidden_reason text,
  created_at   timestamptz not null default now()
);
create index if not exists community_answers_post on public.community_answers (post_id, created_at);
create index if not exists community_answers_user on public.community_answers (user_id, created_at desc);

create table if not exists public.community_helpful (
  answer_id  uuid not null references public.community_answers(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (answer_id, user_id)
);

create table if not exists public.community_reports (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('post','answer')),
  target_id   uuid not null,
  reporter    uuid not null references auth.users(id) on delete cascade default auth.uid(),
  reason      text not null check (length(btrim(reason)) between 2 and 300),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid,
  unique (kind, target_id, reporter)
);
create index if not exists community_reports_open on public.community_reports (created_at desc) where resolved_at is null;

alter table public.community_posts enable row level security;
alter table public.community_answers enable row level security;
alter table public.community_helpful enable row level security;
alter table public.community_reports enable row level security;

drop policy if exists "read visible posts" on public.community_posts;
create policy "read visible posts" on public.community_posts for select to authenticated
  using (not hidden or user_id = auth.uid() or public.is_staff());
drop policy if exists "ask" on public.community_posts;
create policy "ask" on public.community_posts for insert to authenticated
  with check (user_id = auth.uid() and not public.community_banned(auth.uid()));
drop policy if exists "edit own post" on public.community_posts;
create policy "edit own post" on public.community_posts for update to authenticated
  using (user_id = auth.uid() or public.is_staff()) with check (user_id = auth.uid() or public.is_staff());
drop policy if exists "delete own post" on public.community_posts;
create policy "delete own post" on public.community_posts for delete to authenticated
  using (user_id = auth.uid() or public.is_staff());

drop policy if exists "read visible answers" on public.community_answers;
create policy "read visible answers" on public.community_answers for select to authenticated
  using ((not hidden or user_id = auth.uid() or public.is_staff())
         and exists (select 1 from public.community_posts p where p.id = post_id));
drop policy if exists "answer" on public.community_answers;
create policy "answer" on public.community_answers for insert to authenticated
  with check (user_id = auth.uid() and not public.community_banned(auth.uid())
              and exists (select 1 from public.community_posts p where p.id = post_id and not p.hidden));
drop policy if exists "edit own answer" on public.community_answers;
create policy "edit own answer" on public.community_answers for update to authenticated
  using (user_id = auth.uid() or public.is_staff()) with check (user_id = auth.uid() or public.is_staff());
drop policy if exists "delete own answer" on public.community_answers;
create policy "delete own answer" on public.community_answers for delete to authenticated
  using (user_id = auth.uid() or public.is_staff());

drop policy if exists "own helpful" on public.community_helpful;
create policy "own helpful" on public.community_helpful for select to authenticated using (user_id = auth.uid());
drop policy if exists "mark helpful" on public.community_helpful;
create policy "mark helpful" on public.community_helpful for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "unmark helpful" on public.community_helpful;
create policy "unmark helpful" on public.community_helpful for delete to authenticated using (user_id = auth.uid());

drop policy if exists "report" on public.community_reports;
create policy "report" on public.community_reports for insert to authenticated with check (reporter = auth.uid());
drop policy if exists "staff read reports" on public.community_reports;
create policy "staff read reports" on public.community_reports for select to authenticated using (public.is_staff() or reporter = auth.uid());

grant select, insert, update, delete on public.community_posts, public.community_answers to authenticated;
grant select, insert, delete on public.community_helpful to authenticated;
grant select, insert on public.community_reports to authenticated;

-- text checks: no links, emails or phone numbers (keeps students safe and stops spam)
create or replace function public.community_text_ok(t text) returns text
language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(t, ''), '[\s\-\.\(\)]', '', 'g');
begin
  if coalesce(t, '') ~* '(https?://|www\.|\.com\b|\.ng\b|\.net\b|\.org\b|wa\.me|t\.me/|bit\.ly)' then return 'Links are not allowed in the Community.'; end if;
  if coalesce(t, '') ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' then return 'Email addresses are not allowed in the Community.'; end if;
  if d ~ '(\+?234|0)[789][01][0-9]{8}' or d ~ '[0-9]{10,}' then return 'Phone numbers are not allowed in the Community.'; end if;
  return null;
end $$;

-- fills the author snapshot, enforces the text rules + speed limits, keeps moderator-only fields safe
create or replace function public.guard_community() returns trigger
language plpgsql security definer set search_path = public as $$
declare p record; msg text; n int; staff boolean := public.is_staff();
begin
  if tg_op = 'INSERT' then
    if public.community_banned(new.user_id) then raise exception 'You cannot post in the Community right now.'; end if;
    select full_name, nickname, state, avatar_url, role into p from public.profiles where id = new.user_id;
    new.author_name := coalesce(nullif(btrim(p.nickname), ''), split_part(coalesce(nullif(btrim(p.full_name), ''), 'Student'), ' ', 1));
    new.author_state := p.state; new.author_avatar := p.avatar_url;
    new.author_role := case when p.role in ('teacher','admin','super_admin') then 'tutor' else 'student' end;
    new.hidden := false; new.hidden_reason := null; new.report_count := 0; new.created_at := now();
    if tg_table_name = 'community_posts' then
      new.answer_count := 0; new.solved := false; new.pinned := false; new.last_activity := now();
      msg := coalesce(public.community_text_ok(new.title), public.community_text_ok(new.body));
      select count(*) into n from public.community_posts where user_id = new.user_id and created_at > now() - interval '1 hour';
      if n >= 8 and not staff then raise exception 'Slow down: you can ask 8 questions an hour.'; end if;
    else
      new.helpful := 0; new.best := false;
      msg := public.community_text_ok(new.body);
      select count(*) into n from public.community_answers where user_id = new.user_id and created_at > now() - interval '1 hour';
      if n >= 40 and not staff then raise exception 'Slow down: you can answer 40 times an hour.'; end if;
    end if;
    if msg is not null then raise exception '%', msg; end if;
  else -- UPDATE
    new.user_id := old.user_id; new.created_at := old.created_at;
    new.author_name := old.author_name; new.author_state := old.author_state; new.author_avatar := old.author_avatar; new.author_role := old.author_role;
    -- counts/flags changed by the app's own triggers and moderator functions (they set eet.sys) pass through
    if auth.uid() is not null and coalesce(current_setting('eet.sys', true), '') <> '1' then
      new.report_count := old.report_count;
      if not staff then new.hidden := old.hidden; new.hidden_reason := old.hidden_reason; end if;
      if tg_table_name = 'community_posts' then
        new.answer_count := old.answer_count;
        if not staff then new.pinned := old.pinned; new.last_activity := old.last_activity; end if;
        if new.title is distinct from old.title or new.body is distinct from old.body then
          msg := coalesce(public.community_text_ok(new.title), public.community_text_ok(new.body));
        end if;
      else
        new.post_id := old.post_id; new.helpful := old.helpful; new.best := old.best;
        if new.body is distinct from old.body then msg := public.community_text_ok(new.body); end if;
      end if;
      if msg is not null then raise exception '%', msg; end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists guard_community_posts on public.community_posts;
create trigger guard_community_posts before insert or update on public.community_posts for each row execute function public.guard_community();
drop trigger if exists guard_community_answers on public.community_answers;
create trigger guard_community_answers before insert or update on public.community_answers for each row execute function public.guard_community();

-- answer counts + "new answer" note to the asker
create or replace function public.community_answer_count() returns trigger
language plpgsql security definer set search_path = public as $$
declare pid uuid := coalesce(new.post_id, old.post_id); asker uuid; ttl text;
begin
  perform set_config('eet.sys', '1', true);
  update public.community_posts p set answer_count = (select count(*) from public.community_answers a where a.post_id = pid and not a.hidden),
    last_activity = case when tg_op = 'INSERT' then now() else p.last_activity end
  where p.id = pid returning user_id, title into asker, ttl;
  if tg_op = 'INSERT' and asker is not null and asker <> new.user_id then
    -- one unseen note per question (no flood of pop-ups)
    if not exists (select 1 from public.notices where user_id = asker and kind = 'community' and seen_at is null and body like '%' || pid::text || '%') then
      insert into public.notices (user_id, kind, title, body)
      values (asker, 'community', '💬 New answer to your question',
              '"' || left(ttl, 80) || '" has a new answer in the Community. (ref ' || pid::text || ')');
    end if;
  end if;
  return null;
end $$;
drop trigger if exists community_answer_count on public.community_answers;
create trigger community_answer_count after insert or delete or update of hidden on public.community_answers
  for each row execute function public.community_answer_count();

-- helpful votes (not on your own answer)
create or replace function public.community_helpful_count() returns trigger
language plpgsql security definer set search_path = public as $$
declare aid uuid := coalesce(new.answer_id, old.answer_id);
begin
  perform set_config('eet.sys', '1', true);
  if tg_op = 'INSERT' and exists (select 1 from public.community_answers where id = aid and user_id = new.user_id) then
    raise exception 'You cannot mark your own answer as helpful.';
  end if;
  update public.community_answers set helpful = (select count(*) from public.community_helpful h where h.answer_id = aid) where id = aid;
  return null;
end $$;
drop trigger if exists community_helpful_count on public.community_helpful;
create trigger community_helpful_count after insert or delete on public.community_helpful
  for each row execute function public.community_helpful_count();

-- reports: count distinct reporters; 3 reports hide it until a moderator checks; max 20 reports a day per student
create or replace function public.community_report_added() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform set_config('eet.sys', '1', true);
  if (select count(*) from public.community_reports where reporter = new.reporter and created_at > now() - interval '1 day') > 20 then
    raise exception 'You have sent many reports today. A moderator will look at them.';
  end if;
  select count(*) into n from public.community_reports where kind = new.kind and target_id = new.target_id and resolved_at is null;
  if new.kind = 'post' then
    update public.community_posts set report_count = n,
      hidden = case when n >= 3 then true else hidden end,
      hidden_reason = case when n >= 3 and not hidden then 'Waiting for a moderator (reported)' else hidden_reason end
    where id = new.target_id;
  else
    update public.community_answers set report_count = n,
      hidden = case when n >= 3 then true else hidden end,
      hidden_reason = case when n >= 3 and not hidden then 'Waiting for a moderator (reported)' else hidden_reason end
    where id = new.target_id;
  end if;
  return null;
end $$;
drop trigger if exists community_report_added on public.community_reports;
create trigger community_report_added after insert on public.community_reports
  for each row execute function public.community_report_added();

-- asker marks the best answer (one per question; also marks the question solved)
create or replace function public.community_mark_best(p_answer uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select ans.id, ans.post_id, p.user_id as asker into r from public.community_answers ans join public.community_posts p on p.id = ans.post_id where ans.id = p_answer;
  if r.id is null then raise exception 'Answer not found'; end if;
  if r.asker <> auth.uid() and not public.is_staff() then raise exception 'Only the person who asked can choose the best answer'; end if;
  perform set_config('eet.sys', '1', true);
  update public.community_answers set best = (id = p_answer) where post_id = r.post_id;
  update public.community_posts set solved = true where id = r.post_id;
end $$;

-- MODERATION (staff only)
create or replace function public.community_moderate(p_kind text, p_id uuid, p_action text, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Only tutors and admins can moderate'; end if;
  if p_kind not in ('post','answer') then raise exception 'Unknown item'; end if;
  perform set_config('eet.sys', '1', true);
  if p_action = 'hide' then
    if p_kind = 'post' then update public.community_posts set hidden = true, hidden_reason = coalesce(nullif(btrim(p_reason), ''), 'Removed by a moderator') where id = p_id;
    else update public.community_answers set hidden = true, hidden_reason = coalesce(nullif(btrim(p_reason), ''), 'Removed by a moderator') where id = p_id; end if;
  elsif p_action = 'show' then
    if p_kind = 'post' then update public.community_posts set hidden = false, hidden_reason = null, report_count = 0 where id = p_id;
    else update public.community_answers set hidden = false, hidden_reason = null, report_count = 0 where id = p_id; end if;
  elsif p_action = 'pin' and p_kind = 'post' then update public.community_posts set pinned = not pinned where id = p_id;
  elsif p_action <> 'clear' then raise exception 'Unknown action';
  end if;
  -- any moderator decision closes the open reports on that item
  update public.community_reports set resolved_at = now(), resolved_by = auth.uid()
  where kind = p_kind and target_id = p_id and resolved_at is null;
  if p_action = 'clear' then
    if p_kind = 'post' then update public.community_posts set report_count = 0 where id = p_id;
    else update public.community_answers set report_count = 0 where id = p_id; end if;
  end if;
end $$;

create or replace function public.community_ban(p_user uuid, p_days int, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Only tutors and admins can ban'; end if;
  if p_user = auth.uid() then raise exception 'You cannot ban yourself'; end if;
  if exists (select 1 from public.profiles where id = p_user and role in ('admin','super_admin')) and not public.is_admin() then
    raise exception 'Only admins can ban an admin';
  end if;
  if p_days is null or p_days <= 0 then
    delete from public.community_bans where user_id = p_user;   -- lift the ban
    return;
  end if;
  insert into public.community_bans (user_id, until, reason, banned_by)
  values (p_user, case when p_days >= 3650 then null else now() + make_interval(days => p_days) end, nullif(btrim(p_reason), ''), auth.uid())
  on conflict (user_id) do update set until = excluded.until, reason = excluded.reason, banned_by = excluded.banned_by, created_at = now();
  insert into public.notices (user_id, kind, title, body)
  values (p_user, 'community', '🚫 Community access paused',
          case when p_days >= 3650 then 'A moderator has stopped you from posting in the Community.'
               else 'A moderator has stopped you from posting in the Community for ' || p_days || ' day(s).' end
          || coalesce(' Reason: ' || nullif(btrim(p_reason), ''), ''));
end $$;

-- moderator queue: open reports with the reported text
create or replace function public.community_report_queue()
returns table (kind text, target_id uuid, reports bigint, reasons text, last_report timestamptz,
               body text, author_id uuid, author_name text, hidden boolean, post_id uuid)
language sql stable security definer set search_path = public as $$
  select r.kind, r.target_id, count(*), string_agg(distinct r.reason, ' | '), max(r.created_at),
         coalesce(p.title || ' — ' || p.body, a.body), coalesce(p.user_id, a.user_id), coalesce(p.author_name, a.author_name),
         coalesce(p.hidden, a.hidden), coalesce(p.id, a.post_id)
  from public.community_reports r
  left join public.community_posts p on r.kind = 'post' and p.id = r.target_id
  left join public.community_answers a on r.kind = 'answer' and a.id = r.target_id
  where r.resolved_at is null and public.is_staff()
  group by r.kind, r.target_id, p.title, p.body, a.body, p.user_id, a.user_id, p.author_name, a.author_name, p.hidden, a.hidden, p.id, a.post_id
  order by max(r.created_at) desc
  limit 200
$$;

create or replace function public.community_ban_list()
returns table (user_id uuid, name text, email text, until timestamptz, reason text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select b.user_id, coalesce(pr.full_name, ''), coalesce(pr.email, ''), b.until, b.reason, b.created_at
  from public.community_bans b left join public.profiles pr on pr.id = b.user_id
  where public.is_staff() and (b.until is null or b.until > now())
  order by b.created_at desc
$$;

revoke all on function public.community_mark_best(uuid) from public, anon;
revoke all on function public.community_moderate(text, uuid, text, text) from public, anon;
revoke all on function public.community_ban(uuid, int, text) from public, anon;
revoke all on function public.community_report_queue() from public, anon;
revoke all on function public.community_ban_list() from public, anon;
revoke all on function public.community_banned(uuid) from public, anon;
grant execute on function public.community_mark_best(uuid), public.community_moderate(text, uuid, text, text),
  public.community_ban(uuid, int, text), public.community_report_queue(), public.community_ban_list(),
  public.community_banned(uuid) to authenticated;

-- =====================================================================
-- ---------- 27. TRIVIA PROGRESS (no repeats across phones) (Phase O) ----------
-- seen = base64 bitset of trivia question ids already shown to this student.
-- =====================================================================
create table if not exists public.trivia_progress (
  user_id     uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  seen        text not null default '' check (length(seen) <= 20000),
  answered    int not null default 0 check (answered >= 0),
  correct     int not null default 0 check (correct >= 0),
  best_round  int not null default 0 check (best_round >= 0),
  best_streak int not null default 0 check (best_streak >= 0),
  rounds      int not null default 0 check (rounds >= 0),
  updated_at  timestamptz not null default now()
);
alter table public.trivia_progress enable row level security;
drop policy if exists "own trivia" on public.trivia_progress;
create policy "own trivia" on public.trivia_progress for select to authenticated using (user_id = auth.uid());
drop policy if exists "own trivia add" on public.trivia_progress;
create policy "own trivia add" on public.trivia_progress for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "own trivia change" on public.trivia_progress;
create policy "own trivia change" on public.trivia_progress for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update on public.trivia_progress to authenticated;

-- =====================================================================
-- 28. STREAK SAVER REMINDERS (Phase O6): phone notifications at 10 pm, 11 pm, 11:30 pm and 11:50 pm (Lagos)
--     to students who have NOT studied today. Sent by netlify/functions/streak-reminders.mts.
--     Students can switch them off (profiles.streak_alerts) on My Profile / My Study Plan.
-- =====================================================================
alter table public.profiles add column if not exists streak_alerts boolean not null default true;

create or replace function public.set_my_streak_alerts(p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please log in'; end if;
  update public.profiles set streak_alerts = coalesce(p_on, true) where id = auth.uid();
end $$;
revoke all on function public.set_my_streak_alerts(boolean) from public, anon;
grant execute on function public.set_my_streak_alerts(boolean) to authenticated;

-- who to nudge tonight: has a phone with notifications on, alerts not switched off, has NOT studied today,
-- and studied at least once in the last 30 days (so long-gone accounts are not pestered).
-- streak = the run that ends yesterday (0 = no streak to lose; the message then invites them to start one).
create or replace function public.streak_save_targets() returns table (user_id uuid, streak int, best int, name text)
language plpgsql stable security definer set search_path = public as $$
declare t date := public.lagos_today(); r record; n int; b int;
begin
  for r in
    select p.id, coalesce(nullif(p.nickname, ''), split_part(coalesce(p.full_name, ''), ' ', 1)) as nm
    from public.profiles p
    where coalesce(p.streak_alerts, true)
      and exists (select 1 from public.push_subscriptions s where s.user_id = p.id)
      and not exists (select 1 from public.user_days d where d.user_id = p.id and d.day = t)
      and exists (select 1 from public.user_days d where d.user_id = p.id and d.day >= t - 30)
  loop
    n := 0;
    while exists (select 1 from public.user_days d where d.user_id = r.id and d.day = t - 1 - n) and n < 3660 loop
      n := n + 1;
    end loop;
    b := coalesce((public.streak_of(r.id)->>'best')::int, 0);
    user_id := r.id; streak := n; best := b; name := r.nm;
    return next;
  end loop;
end $$;
revoke all on function public.streak_save_targets() from public, anon, authenticated;
grant execute on function public.streak_save_targets() to service_role;

-- refresh the API's table list so new columns are seen at once

-- ---------- 29. CHALLENGE A FRIEND: live race rooms with a join code (Dec 17) ----------
-- A student creates a challenge (Trivia race or Academic sprint), gets a 6-letter CODE and shares it (WhatsApp).
-- Friends enter the code to join the LOBBY (up to 1,000, Dec 19). When the host presses Start, the room locks: nobody
-- can join after that. Everyone sees the same question at the same time (the database BROADCASTS each question 1.5 s
-- early with its start time; phones show it at that moment). One try per question. Answers live in challenge_keys.
-- SCORING (user, Dec 19): 4+ players -> the first three correct answers get 10, 7.5 and 5 points and the round ends
-- after the third; 2-3 players -> only the first correct answer scores (10) and the round ends.
create table if not exists public.challenge_rooms (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique,
  host_id      uuid not null references auth.users(id) on delete cascade,
  kind         text not null check (kind in ('trivia', 'academic')),
  title        text not null default '',
  n            int  not null default 10,
  secs         int  not null default 20 check (secs between 5 and 120),
  max_players  int  not null default 1000,
  status       text not null default 'lobby' check (status in ('lobby', 'live', 'finished', 'cancelled')),
  cur          int  not null default 0,
  phase        text not null default 'question' check (phase in ('question', 'reveal')),
  q_started_at timestamptz,
  reveal_at    timestamptz,
  reveal       jsonb,
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  finished_at  timestamptz
);
create index if not exists challenge_rooms_host on public.challenge_rooms (host_id, created_at desc);
create table if not exists public.challenge_keys (
  room_id uuid primary key references public.challenge_rooms(id) on delete cascade,
  items   jsonb not null,           -- questions (no answers), handed out one at a time
  answers jsonb not null            -- [{a: index, e: explanation or fun fact}]
);
create table if not exists public.challenge_players (
  room_id    uuid not null references public.challenge_rooms(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  name       text not null default 'Player',
  avatar_url text,
  score      numeric(8,1) not null default 0,
  wrong      int not null default 0,
  win_ms     bigint not null default 0,
  joined_at  timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index if not exists challenge_players_user on public.challenge_players (user_id);
create table if not exists public.challenge_responses (
  room_id uuid not null,
  user_id uuid not null,
  q       int  not null,
  choice  int  not null,
  ok      boolean not null,
  ms      int  not null,
  at      timestamptz not null default now(),
  primary key (room_id, user_id, q),
  foreign key (room_id, user_id) references public.challenge_players(room_id, user_id) on delete cascade
);
-- 1,000 players + 10/7.5/5 scoring (Dec 19): prize places and player count are fixed when the game starts;
-- old whole-number scores (1 per round) become 10 per round so old and new games compare fairly.
alter table public.challenge_rooms add column if not exists places int not null default 1;
alter table public.challenge_rooms add column if not exists players int not null default 0;
alter table public.challenge_rooms alter column max_players set default 1000;
update public.challenge_rooms set max_players = 1000 where max_players = 50;
do $$ begin
  if (select data_type from information_schema.columns where table_schema = 'public' and table_name = 'challenge_players' and column_name = 'score') = 'integer' then
    alter table public.challenge_players alter column score drop default;
    alter table public.challenge_players alter column score type numeric(8,1) using score * 10;
    alter table public.challenge_players alter column score set default 0;
  end if;
end $$;
alter table public.challenge_responses add column if not exists pts numeric(4,1) not null default 0;
create index if not exists challenge_responses_q on public.challenge_responses (room_id, q);
create index if not exists challenge_players_rank on public.challenge_players (room_id, score desc, win_ms);
alter table public.challenge_rooms enable row level security;
alter table public.challenge_keys enable row level security;
alter table public.challenge_players enable row level security;
alter table public.challenge_responses enable row level security;
revoke insert, update, delete on public.challenge_rooms, public.challenge_players, public.challenge_responses from anon, authenticated;
revoke all on public.challenge_keys from anon, authenticated;
revoke all on public.challenge_responses from anon;

create or replace function public.in_challenge(p_room uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.challenge_players where room_id = p_room and user_id = auth.uid())
$$;
grant execute on function public.in_challenge(uuid) to authenticated;

-- players may read their own rooms and fellow players (this also lets the app get live updates)
drop policy if exists "challenge rooms: players read" on public.challenge_rooms;
create policy "challenge rooms: players read" on public.challenge_rooms for select to authenticated using (public.in_challenge(id));
drop policy if exists "challenge players: players read" on public.challenge_players;
create policy "challenge players: players read" on public.challenge_players for select to authenticated using (public.in_challenge(room_id));

-- live updates (Supabase Realtime); skipped where the publication does not exist
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'challenge_rooms') then
      alter publication supabase_realtime add table public.challenge_rooms;
    end if;
    -- (Dec 19) player rows are no longer streamed: with 1,000 players every score change went to every phone.
    -- The game now uses broadcasts (challenge_push below) and a light refresh.
    if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'challenge_players') then
      alter publication supabase_realtime drop table public.challenge_players;
    end if;
  end if;
end $$;

create or replace function public.challenge_name(p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(trim(p.nickname), ''), nullif(split_part(trim(coalesce(p.full_name, '')), ' ', 1), ''), 'Player')
  from public.profiles p where p.id = p_user
$$;
revoke all on function public.challenge_name(uuid) from public, anon, authenticated;

-- BROADCAST to every phone in the room (Supabase Realtime 'broadcast from the database', topic challenge:<room id>).
-- Never breaks the game: skipped where realtime.send does not exist, and any error is ignored (phones also refresh).
create or replace function public.challenge_push(p_room uuid, p_event text, p_payload jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then return; end if;
  begin
    execute 'select realtime.send($1, $2, $3, false)' using p_payload || jsonb_build_object('room', p_room), p_event, 'challenge:' || p_room::text;
  exception when others then null;
  end;
end $$;
revoke all on function public.challenge_push(uuid, text, jsonb) from public, anon, authenticated;

-- the top N of a room (scoreboard)
create or replace function public.challenge_top(p_room uuid, p_n int) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(t.j order by t.rk), '[]'::jsonb) from (
    select jsonb_build_object('id', p.user_id, 'name', p.name, 'avatar', p.avatar_url, 'score', p.score, 'wrong', p.wrong, 'host', p.user_id = r.host_id) as j,
           row_number() over (order by p.score desc, p.win_ms asc, p.wrong asc, p.joined_at asc) as rk
    from public.challenge_players p join public.challenge_rooms r on r.id = p.room_id
    where p.room_id = p_room order by p.score desc, p.win_ms asc, p.wrong asc, p.joined_at asc limit greatest(1, least(p_n, 100))
  ) t
$$;
revoke all on function public.challenge_top(uuid, int) from public, anon, authenticated;

-- ends the current round (the caller holds the room lock and has checked cur = p_q and phase = 'question')
create or replace function public.challenge_close_round(p_room uuid, p_q int, p_timeout boolean) returns void
language plpgsql security definer set search_path = public as $$
declare k jsonb; v_win jsonb; v_rev jsonb; v_ans int;
begin
  select answers -> p_q into k from public.challenge_keys where room_id = p_room;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.user_id, 'name', p.name, 'ms', x.ms, 'pts', x.pts) order by x.pts desc, x.ms asc), '[]'::jsonb) into v_win
  from public.challenge_responses x join public.challenge_players p on p.room_id = x.room_id and p.user_id = x.user_id
  where x.room_id = p_room and x.q = p_q and x.pts > 0;
  select count(*) into v_ans from public.challenge_responses where room_id = p_room and q = p_q;
  v_rev := jsonb_build_object('q', p_q, 'a', (k ->> 'a')::int, 'e', k -> 'e', 'winners', v_win,
    'winner', v_win -> 0 ->> 'name', 'winner_id', v_win -> 0 ->> 'id', 'ms', (v_win -> 0 ->> 'ms')::int,
    'timeout', p_timeout and jsonb_array_length(v_win) = 0, 'answered', v_ans);
  update public.challenge_rooms set phase = 'reveal', reveal_at = now(), reveal = v_rev where id = p_room;
  perform public.challenge_push(p_room, 'reveal', jsonb_build_object('cur', p_q, 'phase', 'reveal', 'reveal_at', now(), 'reveal', v_rev,
    'top', public.challenge_top(p_room, 10), 'answered', v_ans));
end $$;
revoke all on function public.challenge_close_round(uuid, int, boolean) from public, anon, authenticated;

-- FREE PLAN (user, Dec 17): free students may play ONE Challenge a Friend game a day (hosting or joining, trivia or
-- academic). A game counts once it has STARTED (a lobby that never started does not use the day's challenge).
-- Premium (or staff / active tutorial centre) = unlimited. Returns how many challenges are left today (99 = unlimited).
create or replace function public.challenge_free_left(p_except uuid default null) returns int
language plpgsql stable security definer set search_path = public as $$
declare v int;
begin
  if auth.uid() is null then return 0; end if;
  if public.i_am_premium() then return 99; end if;
  select count(distinct p.room_id) into v from public.challenge_players p join public.challenge_rooms r on r.id = p.room_id
  where p.user_id = auth.uid() and r.started_at is not null and r.id is distinct from p_except
    and (r.started_at at time zone 'Africa/Lagos')::date = public.lagos_today();
  return greatest(0, 1 - v);
end $$;
grant execute on function public.challenge_free_left(uuid) to authenticated;

create or replace function public.create_challenge(p_kind text, p_title text, p_items jsonb, p_answers jsonb, p_secs int)
returns json language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_n int; v_code text; v_id uuid; i int;
  abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  if me is null then raise exception 'Please log in first'; end if;
  if p_kind not in ('trivia', 'academic') then raise exception 'Unknown challenge type'; end if;
  if public.challenge_free_left() <= 0 then raise exception 'FREE_LIMIT: On the free plan you can play 1 Challenge a Friend game a day. Get Premium for unlimited challenges, or come back tomorrow.'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_typeof(p_answers) <> 'array' then raise exception 'Bad questions'; end if;
  v_n := jsonb_array_length(p_items);
  if v_n < 3 or v_n > 50 or jsonb_array_length(p_answers) <> v_n then raise exception 'A challenge needs 3 to 50 questions'; end if;
  if pg_column_size(p_items) > 600000 then raise exception 'These questions are too large'; end if;
  for i in 0 .. v_n - 1 loop
    if jsonb_typeof(p_answers -> i -> 'a') <> 'number' or (p_answers -> i ->> 'a')::int not between 0 and 4 then
      raise exception 'Bad answer key'; end if;
  end loop;
  if (select count(*) from public.challenge_rooms where host_id = me and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'You have created many challenges in the last hour. Please wait a little.'; end if;
  -- an unstarted room of mine is closed when I make a new one
  update public.challenge_rooms set status = 'cancelled' where host_id = me and status = 'lobby';
  loop
    v_code := '';
    for i in 1 .. 6 loop v_code := v_code || substr(abc, 1 + floor(random() * length(abc))::int, 1); end loop;
    exit when not exists (select 1 from public.challenge_rooms where code = v_code);
  end loop;
  insert into public.challenge_rooms (code, host_id, kind, title, n, secs)
  values (v_code, me, p_kind, left(coalesce(p_title, ''), 80), v_n, greatest(5, least(120, coalesce(p_secs, 20))))
  returning id into v_id;
  insert into public.challenge_keys (room_id, items, answers) values (v_id, p_items, p_answers);
  insert into public.challenge_players (room_id, user_id, name, avatar_url)
  select v_id, me, public.challenge_name(me), (select avatar_url from public.profiles where id = me);
  return json_build_object('id', v_id, 'code', v_code);
end $$;
grant execute on function public.create_challenge(text, text, jsonb, jsonb, int) to authenticated;

create or replace function public.join_challenge(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.challenge_rooms;
begin
  if me is null then raise exception 'Please log in first'; end if;
  select * into r from public.challenge_rooms where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')) for update;
  if not found then raise exception 'No challenge has that code. Check it and try again.'; end if;
  if exists (select 1 from public.challenge_players where room_id = r.id and user_id = me) then return r.id; end if;
  if public.challenge_free_left(r.id) <= 0 then raise exception 'FREE_LIMIT: On the free plan you can play 1 Challenge a Friend game a day. Get Premium for unlimited challenges, or come back tomorrow.'; end if;
  if r.status = 'cancelled' then raise exception 'That challenge was cancelled by its host.'; end if;
  if r.status <> 'lobby' then raise exception 'That challenge has already started, so nobody new can join. Ask for a new code.'; end if;
  -- a code is only valid for 30 minutes (until the host starts the game)
  if r.created_at < now() - interval '30 minutes' then raise exception 'That code has expired (codes last 30 minutes). Ask for a new one.'; end if;
  if (select count(*) from public.challenge_players where room_id = r.id) >= r.max_players then raise exception 'That challenge is full (% players).', r.max_players; end if;
  insert into public.challenge_players (room_id, user_id, name, avatar_url)
  select r.id, me, public.challenge_name(me), (select avatar_url from public.profiles where id = me);
  return r.id;
end $$;
grant execute on function public.join_challenge(text) to authenticated;

create or replace function public.leave_challenge(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.challenge_rooms;
begin
  select * into r from public.challenge_rooms where id = p_room for update;
  if not found then return; end if;
  if r.status = 'lobby' then
    if r.host_id = me then update public.challenge_rooms set status = 'cancelled' where id = p_room;
    else delete from public.challenge_players where room_id = p_room and user_id = me; end if;
  end if;
end $$;
grant execute on function public.leave_challenge(uuid) to authenticated;

create or replace function public.start_challenge(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.challenge_rooms; v_n int;
begin
  select * into r from public.challenge_rooms where id = p_room for update;
  if not found or r.host_id <> me then raise exception 'Only the person who created this challenge can start it'; end if;
  if r.status <> 'lobby' then raise exception 'This challenge has already started'; end if;
  if public.challenge_free_left(r.id) <= 0 then raise exception 'FREE_LIMIT: On the free plan you can play 1 Challenge a Friend game a day. Get Premium for unlimited challenges, or come back tomorrow.'; end if;
  if r.created_at < now() - interval '30 minutes' then raise exception 'This code has expired (codes last 30 minutes). Make a new challenge.'; end if;
  select count(*) into v_n from public.challenge_players where room_id = p_room;
  if v_n < 2 then raise exception 'Wait for at least one friend to join'; end if;
  -- 4+ players: 3 prize places (10, 7.5, 5); 2-3 players: only the first correct answer scores (10)
  update public.challenge_rooms set status = 'live', started_at = now(), cur = 0, phase = 'question',
    places = case when v_n >= 4 then 3 else 1 end, players = v_n,
    q_started_at = now() + interval '4 seconds', reveal = null, reveal_at = null where id = p_room;
  perform public.challenge_push(p_room, 'q', jsonb_build_object('status', 'live', 'cur', 0, 'phase', 'question', 'reveal', null,
    'q_started_at', now() + interval '4 seconds', 'places', case when v_n >= 4 then 3 else 1 end, 'count', v_n,
    'item', (select items -> 0 from public.challenge_keys where room_id = p_room)));
end $$;
grant execute on function public.start_challenge(uuid) to authenticated;

-- one try per question. Points (Dec 19): 4+ players -> 1st/2nd/3rd correct = 10/7.5/5 and the round ends after the
-- 3rd; 2-3 players -> 1st correct = 10 and the round ends. Built for 1,000 players: wrong answers never lock the room;
-- only correct answers take the room lock (briefly), so the prize order is exact.
create or replace function public.answer_challenge(p_room uuid, p_q int, p_choice int) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.challenge_rooms; v_a int; v_ok boolean; v_ms int; v_rank int := 0; v_pts numeric := 0;
  v_closed boolean := false; v_cnt int; v_need int; v_score numeric;
begin
  select * into r from public.challenge_rooms where id = p_room;
  if not found or not exists (select 1 from public.challenge_players where room_id = p_room and user_id = me) then raise exception 'You are not in this challenge'; end if;
  if r.status <> 'live' or r.cur <> p_q or r.phase <> 'question' then return json_build_object('late', true); end if;
  if now() < r.q_started_at or now() > r.q_started_at + make_interval(secs => r.secs + 1.5) then return json_build_object('late', true); end if;
  select (answers -> p_q ->> 'a')::int into v_a from public.challenge_keys where room_id = p_room;
  v_ok := p_choice = v_a;
  v_ms := greatest(0, floor(extract(epoch from (now() - r.q_started_at)) * 1000))::int;
  insert into public.challenge_responses (room_id, user_id, q, choice, ok, ms) values (p_room, me, p_q, p_choice, v_ok, v_ms)
  on conflict do nothing;
  if not found then return json_build_object('late', true); end if;
  if v_ok then
    select * into r from public.challenge_rooms where id = p_room for update;   -- correct answers queue here, in order
    if r.status = 'live' and r.cur = p_q and r.phase = 'question' then
      select count(*) + 1 into v_rank from public.challenge_responses where room_id = p_room and q = p_q and pts > 0;
      if v_rank <= greatest(1, r.places) then
        v_pts := (array[10, 7.5, 5])[v_rank];
        update public.challenge_responses set pts = v_pts where room_id = p_room and user_id = me and q = p_q;
        update public.challenge_players set score = score + v_pts, win_ms = win_ms + v_ms where room_id = p_room and user_id = me;
        if v_rank >= greatest(1, r.places) then perform public.challenge_close_round(p_room, p_q, false); v_closed := true; end if;
      else
        v_rank := 0;
      end if;
    end if;
  else
    update public.challenge_players set wrong = wrong + 1 where room_id = p_room and user_id = me;
  end if;
  if not v_closed then   -- everybody has answered -> end the round now
    v_need := case when r.players > 0 then r.players else (select count(*) from public.challenge_players where room_id = p_room) end;
    select count(*) into v_cnt from public.challenge_responses where room_id = p_room and q = p_q;
    if v_cnt >= v_need then
      select * into r from public.challenge_rooms where id = p_room for update;
      if r.status = 'live' and r.cur = p_q and r.phase = 'question' then perform public.challenge_close_round(p_room, p_q, false); end if;
    end if;
  end if;
  select score into v_score from public.challenge_players where room_id = p_room and user_id = me;
  return json_build_object('ok', v_ok, 'first', v_rank = 1, 'rank', v_rank, 'pts', v_pts, 'score', v_score);
end $$;
grant execute on function public.answer_challenge(uuid, int, int) to authenticated;

-- moves the game on when time is up. The host's phone calls it; other phones only if the host is late. It checks
-- WITHOUT a lock first, so 1,000 phones calling it cost almost nothing; only a due call takes the room lock.
create or replace function public.tick_challenge(p_room uuid, p_q int) returns void
language plpgsql security definer set search_path = public as $$
declare r public.challenge_rooms; v_due boolean; v_start timestamptz;
begin
  if not public.in_challenge(p_room) then return; end if;
  select * into r from public.challenge_rooms where id = p_room;
  if not found or r.status <> 'live' or r.cur <> p_q then return; end if;
  v_due := (r.phase = 'question' and now() > r.q_started_at + make_interval(secs => r.secs + 1))
        or (r.phase = 'reveal' and now() >= r.reveal_at + interval '4 seconds');
  if not v_due then return; end if;
  select * into r from public.challenge_rooms where id = p_room for update;
  if r.status <> 'live' or r.cur <> p_q then return; end if;
  if r.phase = 'question' and now() > r.q_started_at + make_interval(secs => r.secs + 1) then
    perform public.challenge_close_round(p_room, p_q, true);
  elsif r.phase = 'reveal' and now() >= r.reveal_at + interval '4 seconds' then
    if r.cur + 1 >= r.n then
      update public.challenge_rooms set status = 'finished', finished_at = now() where id = p_room;
      perform public.challenge_push(p_room, 'finish', jsonb_build_object('status', 'finished', 'top', public.challenge_top(p_room, 10)));
    else
      v_start := now() + interval '1.5 seconds';   -- sent early so every phone shows it at the same moment
      update public.challenge_rooms set cur = r.cur + 1, phase = 'question', q_started_at = v_start, reveal = null, reveal_at = null where id = p_room;
      perform public.challenge_push(p_room, 'q', jsonb_build_object('status', 'live', 'cur', r.cur + 1, 'phase', 'question', 'reveal', null,
        'q_started_at', v_start, 'answered', 0, 'item', (select items -> (r.cur + 1) from public.challenge_keys where room_id = p_room)));
    end if;
  end if;
end $$;
grant execute on function public.tick_challenge(uuid, int) to authenticated;

-- everything a player's screen needs, in one call (only the CURRENT question, never the answers before the reveal).
-- Light for 1,000 players (Dec 19): 'players' = lobby: host + newest 60; game: top 10 (finished: top 50);
-- 'count' = all players; 'me_row' = my own score and rank.
create or replace function public.challenge_state(p_room uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.challenge_rooms; v_item jsonb; v_mine jsonb; p public.challenge_players; v_rank int; v_list jsonb;
begin
  select * into r from public.challenge_rooms where id = p_room;
  if not found or not public.in_challenge(p_room) then raise exception 'You are not in this challenge'; end if;
  if r.status = 'live' and now() >= r.q_started_at then
    select items -> r.cur into v_item from public.challenge_keys where room_id = p_room;
  end if;
  select json_build_object('choice', choice, 'ok', case when r.phase = 'reveal' or ok then ok end, 'pts', pts)::jsonb into v_mine
  from public.challenge_responses where room_id = p_room and user_id = me and q = r.cur;
  select * into p from public.challenge_players where room_id = p_room and user_id = me;
  select count(*) + 1 into v_rank from public.challenge_players x where x.room_id = p_room
    and (x.score > p.score or (x.score = p.score and (x.win_ms < p.win_ms or (x.win_ms = p.win_ms and (x.wrong < p.wrong or (x.wrong = p.wrong and x.joined_at < p.joined_at))))));
  if r.status in ('lobby', 'cancelled') then
    select coalesce(jsonb_agg(jsonb_build_object('id', x.user_id, 'name', x.name, 'avatar', x.avatar_url, 'score', x.score, 'wrong', x.wrong, 'host', x.user_id = r.host_id)
      order by (x.user_id = r.host_id) desc, x.joined_at desc), '[]'::jsonb) into v_list
    from (select * from public.challenge_players where room_id = p_room order by (user_id = r.host_id) desc, joined_at desc limit 61) x;
  else
    v_list := public.challenge_top(p_room, case when r.status = 'finished' then 50 else 10 end);
  end if;
  return json_build_object(
    'id', r.id, 'code', r.code, 'kind', r.kind, 'title', r.title, 'n', r.n, 'secs', r.secs, 'max', r.max_players, 'places', r.places,
    'status', case when r.status = 'lobby' and r.created_at < now() - interval '30 minutes' then 'expired' else r.status end,
    'expires_at', r.created_at + interval '30 minutes', 'cur', r.cur, 'phase', r.phase, 'q_started_at', r.q_started_at, 'reveal_at', r.reveal_at,
    'reveal', r.reveal, 'host', r.host_id = me, 'host_name', public.challenge_name(r.host_id), 'me', me,
    'now', now(), 'item', v_item, 'mine', v_mine,
    'answered', (select count(*) from public.challenge_responses where room_id = p_room and q = r.cur),
    'count', (select count(*) from public.challenge_players where room_id = p_room),
    'me_row', json_build_object('score', p.score, 'wrong', p.wrong, 'rank', v_rank),
    'players', v_list);
end $$;
grant execute on function public.challenge_state(uuid) to authenticated;

-- my live or waiting challenge (to return to it after closing the page)
create or replace function public.my_open_challenge() returns uuid
language sql stable security definer set search_path = public as $$
  select r.id from public.challenge_rooms r join public.challenge_players p on p.room_id = r.id and p.user_id = auth.uid()
  where ((r.status = 'lobby' and r.created_at > now() - interval '30 minutes') or (r.status = 'live' and r.created_at > now() - interval '3 hours')) order by r.created_at desc limit 1
$$;
grant execute on function public.my_open_challenge() to authenticated;

-- Challenge leaderboard: finished games with 2+ players; a WIN = top score in that game (ties share it).
-- 'rounds' = total POINTS (10 / 7.5 / 5 scoring, Dec 19), so it is numeric now (old return type dropped first).
do $$ begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'challenge_leaderboard'
             and pg_get_function_result(p.oid) like '%rounds bigint%') then
    drop function public.challenge_leaderboard(int);
  end if;
end $$;
create or replace function public.challenge_leaderboard(p_days int default 30) returns table (name text, avatar_url text, wins bigint, games bigint, rounds numeric, me boolean)
language sql stable security definer set search_path = public as $$
  with g as (
    select r.id from public.challenge_rooms r
    where r.status = 'finished' and r.finished_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 3650)))
      and (select count(*) from public.challenge_players p where p.room_id = r.id) >= 2
  ), s as (
    select p.user_id, p.room_id, p.score, max(p.score) over (partition by p.room_id) as top
    from public.challenge_players p join g on g.id = p.room_id
  )
  select public.challenge_name(s.user_id), (select avatar_url from public.profiles where id = s.user_id),
         count(*) filter (where s.score = s.top and s.top > 0), count(*), sum(s.score), s.user_id = auth.uid()
  from s group by s.user_id
  order by 3 desc, 5 desc, 4 asc limit 50
$$;
grant execute on function public.challenge_leaderboard(int) to authenticated;

-- ---------- 30. FREE PLAN GAME LIMITS (user, Dec 17) ----------
-- Free students get 3 plays of EACH game per day (Lagos day); Premium (or staff / active tutorial centre) = unlimited.
-- Games: word (Word Challenge), speed (Speed CBT), maths (Maths Sprint), blitz, climb, match, trivia (one 10-question round).
-- The app calls claim_game_play('<game>') when a game starts; it says ok=false once the day's free plays are used.
create table if not exists public.game_plays (
  user_id uuid not null references auth.users(id) on delete cascade,
  game    text not null,
  day     date not null,
  n       int  not null default 0,
  primary key (user_id, game, day)
);
alter table public.game_plays enable row level security;
drop policy if exists "own game plays" on public.game_plays;
create policy "own game plays" on public.game_plays for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.game_plays from anon, authenticated;

create or replace function public.claim_game_play(p_game text) returns json
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v_prem boolean; v_n int; v_limit constant int := 3;
begin
  if me is null then raise exception 'Please log in first'; end if;
  if p_game not in ('word', 'speed', 'maths', 'blitz', 'climb', 'match', 'trivia') then raise exception 'Unknown game'; end if;
  v_prem := public.i_am_premium();
  insert into public.game_plays as g (user_id, game, day, n) values (me, p_game, public.lagos_today(), 1)
  on conflict (user_id, game, day) do update set n = g.n + 1 where v_prem or g.n < v_limit
  returning n into v_n;
  if v_n is null then
    return json_build_object('ok', false, 'premium', false, 'used', v_limit, 'left', 0, 'limit', v_limit);
  end if;
  return json_build_object('ok', true, 'premium', v_prem, 'used', v_n, 'left', case when v_prem then 99 else greatest(0, v_limit - v_n) end, 'limit', v_limit);
end $$;
grant execute on function public.claim_game_play(text) to authenticated;

-- what is left today (for the "2 of 3 free plays left today" labels)
create or replace function public.my_free_limits() returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'premium', public.i_am_premium(), 'game_limit', 3, 'challenge_limit', 1,
    'plays', coalesce((select json_object_agg(game, n) from public.game_plays where user_id = auth.uid() and day = public.lagos_today()), '{}'::json),
    'challenges_left', public.challenge_free_left())
$$;
grant execute on function public.my_free_limits() to authenticated;
-- keep 60 days of play counts
delete from public.game_plays where day < current_date - 60;

-- ---------- 31. RECORDED CLASSES (user, Dec 17): Learning Portal > "🎬 Class Videos" ----------
-- Tutors add the recording of every class (a YouTube / Google Drive / Vimeo / any https link, or an uploaded video
-- file in the public Storage bucket 'class-videos') so students can watch again. centre_id null = Erudite Elite
-- (every student); a centre id = only that tutorial centre's members. Post: global tutors/staff for everyone,
-- active centre directors/tutors for their own centre. Free plan: newest recording of each subject; Premium: all.
create table if not exists public.class_videos (
  id          uuid primary key default gen_random_uuid(),
  subject     text,                       -- null = general / several subjects
  topic       text,
  title       text not null check (char_length(title) between 3 and 140),
  description text check (char_length(coalesce(description, '')) <= 1500),
  url         text not null check (url ~* '^https://[^[:space:]"<>]+$' and char_length(url) <= 600),
  class_date  date not null default current_date,
  duration_min int check (duration_min is null or duration_min between 1 and 600),
  centre_id   uuid references public.centres(id) on delete cascade,
  posted_by   uuid references auth.users(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists class_videos_subject_idx on public.class_videos (subject, class_date desc);
alter table public.class_videos enable row level security;
drop policy if exists "see class videos" on public.class_videos;
create policy "see class videos" on public.class_videos for select to authenticated
  using (centre_id is null or public.centre_role(centre_id) is not null or public.is_admin());
drop policy if exists "post class videos" on public.class_videos;
create policy "post class videos" on public.class_videos for insert to authenticated
  with check (posted_by = auth.uid() and ((centre_id is null and public.is_tutor())
              or (centre_id is not null and public.is_centre_staff(centre_id) and public.centre_active(centre_id))));
drop policy if exists "edit class videos" on public.class_videos;
create policy "edit class videos" on public.class_videos for update to authenticated
  using (public.is_admin() or (centre_id is null and public.is_tutor()) or (centre_id is not null and public.is_centre_staff(centre_id)))
  with check (public.is_admin() or (centre_id is null and public.is_tutor()) or (centre_id is not null and public.is_centre_staff(centre_id)));
drop policy if exists "delete class videos" on public.class_videos;
create policy "delete class videos" on public.class_videos for delete to authenticated
  using (public.is_admin() or posted_by = auth.uid() or (centre_id is not null and public.centre_role(centre_id) = 'director'));
grant select, insert, update, delete on public.class_videos to authenticated;
revoke all on public.class_videos from anon;

-- video files: public bucket 'class-videos', folder 'all/...' (tutors) or '<centre id>/...' (that centre's staff)
insert into storage.buckets (id, name, public) values ('class-videos', 'class-videos', true) on conflict (id) do update set public = true;
drop policy if exists "tutors upload class videos" on storage.objects;
create policy "tutors upload class videos" on storage.objects for insert to authenticated
  with check (bucket_id = 'class-videos' and (
    ((storage.foldername(name))[1] = 'all' and public.is_tutor())
    or ((storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' and public.is_centre_staff(((storage.foldername(name))[1])::uuid))));
drop policy if exists "tutors delete class videos" on storage.objects;
create policy "tutors delete class videos" on storage.objects for delete to authenticated
  using (bucket_id = 'class-videos' and (owner = auth.uid() or public.is_admin()));

-- =====================================================================
-- 32. DELETE MY ACCOUNT (Google Play rule, Dec 18): a signed-in user deletes their own account.
--     Everything linked to the account is removed by the existing "on delete cascade" links;
--     payment records stay (user_id set to null) because the law requires us to keep them.
--     The Super Admin and directors of a tutorial centre cannot delete themselves here
--     (hand the centre over first, or ask the Super Admin).
-- =====================================================================
create or replace function public.delete_my_account(p_confirm text)
returns text language plpgsql security definer set search_path = public, auth as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'Please log in first.'; end if;
  if coalesce(p_confirm, '') <> 'DELETE' then raise exception 'Type DELETE to confirm.'; end if;
  if exists (select 1 from public.profiles where id = v and role = 'super_admin') then
    raise exception 'The Super Admin account cannot be deleted from the app.';
  end if;
  if exists (select 1 from public.centre_members where user_id = v and role = 'director') then
    raise exception 'You are the director of a tutorial centre. Ask the Super Admin to hand the centre to someone else first.';
  end if;
  delete from auth.users where id = v;
  return 'deleted';
end $$;
revoke all on function public.delete_my_account(text) from public, anon;
grant execute on function public.delete_my_account(text) to authenticated;

-- =====================================================================
-- 33. TUTORIAL CLASSROOM (user, Dec 22): My Tutorial > "Open classroom" (app/tutorial/class/page.tsx).
--   ASSIGNMENTS: the director / tutors post an assignment (instructions, optional file, due date, marks);
--     students submit (text and/or a file); staff mark it (score + feedback); students are told.
--   MOCK TESTS: staff set a test from OUR question banks (shuffled) or their OWN questions, as the 35-minute
--     Exam mode, the 2-hour full CBT, or a custom time; open / close times; one attempt per student. The SERVER
--     keeps the answers and the clock (like the Monthly Assessment) and marks it. Corrections are shown right after
--     submitting, or only when the test closes (staff choice), so early finishers cannot pass answers around.
--   LEADERBOARD + OVERVIEW: rankings inside the tutorial, work to mark, students who have gone quiet.
--   Files: private bucket 'classroom' (<centre id>/staff/... for assignment files, <centre id>/<student id>/...
--     for submissions); members open them with short-lived signed links.
-- =====================================================================
create table if not exists public.centre_assignments (
  id              uuid primary key default gen_random_uuid(),
  centre_id       uuid not null references public.centres(id) on delete cascade,
  title           text not null,
  subject         text not null default '',
  body            text not null default '',
  attachment_path text,
  attachment_name text,
  due_at          timestamptz,
  max_score       int not null default 100 check (max_score between 1 and 1000),
  created_by      uuid references auth.users(id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now()
);
create index if not exists centre_assignments_centre on public.centre_assignments (centre_id, created_at desc);
create table if not exists public.centre_submissions (
  assignment_id uuid not null references public.centre_assignments(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  body          text not null default '',
  file_path     text,
  file_name     text,
  submitted_at  timestamptz not null default now(),
  score         numeric(6,1),
  feedback      text,
  graded_by     uuid references auth.users(id) on delete set null,
  graded_at     timestamptz,
  primary key (assignment_id, user_id)
);
create index if not exists centre_submissions_user on public.centre_submissions (user_id);
create table if not exists public.centre_mocks (
  id          uuid primary key default gen_random_uuid(),
  centre_id   uuid not null references public.centres(id) on delete cascade,
  title       text not null,
  mode        text not null default 'custom' check (mode in ('exam', 'cbt', 'custom')),
  minutes     int  not null check (minutes between 1 and 300),
  n           int  not null,
  subjects    text[] not null default '{}',
  source      text not null default 'bank' check (source in ('bank', 'manual', 'mixed')),
  opens_at    timestamptz not null default now(),
  closes_at   timestamptz,
  reveal      text not null default 'submit' check (reveal in ('submit', 'close')),
  created_by  uuid references auth.users(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists centre_mocks_centre on public.centre_mocks (centre_id, opens_at desc);
create table if not exists public.centre_mock_keys (
  mock_id uuid primary key references public.centre_mocks(id) on delete cascade,
  items   jsonb not null              -- full questions WITH answers (never readable by the app)
);
create table if not exists public.centre_mock_attempts (
  mock_id      uuid not null references public.centre_mocks(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  started_at   timestamptz not null default now(),
  deadline     timestamptz not null,
  ord          int[] not null,        -- this student's question order (shuffled)
  answers      jsonb not null default '{}',
  leaves       int not null default 0,
  submitted_at timestamptz,
  score        int,
  total        int,
  per_subject  jsonb,
  primary key (mock_id, user_id)
);
create index if not exists centre_mock_attempts_user on public.centre_mock_attempts (user_id);
alter table public.centre_assignments enable row level security;
alter table public.centre_submissions enable row level security;
alter table public.centre_mocks enable row level security;
alter table public.centre_mock_keys enable row level security;
alter table public.centre_mock_attempts enable row level security;
revoke insert, update, delete on public.centre_assignments, public.centre_submissions, public.centre_mocks, public.centre_mock_attempts from anon, authenticated;
revoke all on public.centre_mock_keys from anon, authenticated;
revoke all on public.centre_mock_attempts from anon;
grant select on public.centre_assignments, public.centre_submissions, public.centre_mocks, public.centre_mock_attempts to authenticated;
drop policy if exists "members read assignments" on public.centre_assignments;
create policy "members read assignments" on public.centre_assignments for select to authenticated
  using (public.centre_role(centre_id) is not null or public.is_admin());
drop policy if exists "own or staff read submissions" on public.centre_submissions;
create policy "own or staff read submissions" on public.centre_submissions for select to authenticated
  using (user_id = auth.uid() or public.is_admin()
         or exists (select 1 from public.centre_assignments a where a.id = assignment_id and public.is_centre_staff(a.centre_id)));
drop policy if exists "members read mocks" on public.centre_mocks;
create policy "members read mocks" on public.centre_mocks for select to authenticated
  using (public.centre_role(centre_id) is not null or public.is_admin());
drop policy if exists "own or staff read attempts" on public.centre_mock_attempts;
create policy "own or staff read attempts" on public.centre_mock_attempts for select to authenticated
  using (user_id = auth.uid() or public.is_admin()
         or exists (select 1 from public.centre_mocks m where m.id = mock_id and public.is_centre_staff(m.centre_id)));

-- staff of an ACTIVE (paid-up) tutorial, or an admin
create or replace function public.classroom_staff(p_centre uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or (public.is_centre_staff(p_centre) and public.centre_active(p_centre))
$$;
revoke all on function public.classroom_staff(uuid) from public, anon;
grant execute on function public.classroom_staff(uuid) to authenticated;

-- tell every student of a tutorial (the account pop-ups + bell)
create or replace function public.notify_centre_students(p_centre uuid, p_title text, p_body text) returns void
language sql security definer set search_path = public as $$
  insert into public.notices (user_id, kind, title, body)
  select m.user_id, 'centre', p_title, p_body from public.centre_members m where m.centre_id = p_centre and m.role = 'student'
$$;
revoke all on function public.notify_centre_students(uuid, text, text) from public, anon, authenticated;

-- storage: private bucket 'classroom' (20 MB a file)
insert into storage.buckets (id, name, public) values ('classroom', 'classroom', false) on conflict (id) do update set public = false;
do $$ begin
  execute 'update storage.buckets set file_size_limit = 20971520 where id = ''classroom''';
exception when others then null;   -- older storage without size limits
end $$;
create or replace function public.classroom_file_ok(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare c uuid; who text;
begin
  begin c := split_part(p_name, '/', 1)::uuid; exception when others then return false; end;
  who := split_part(p_name, '/', 2);
  if public.is_admin() then return true; end if;
  if who = 'staff' then
    return case when p_write then public.classroom_staff(c) else public.centre_role(c) is not null end;
  end if;
  if who = auth.uid()::text then return public.centre_role(c) is not null; end if;   -- my own submissions
  return not p_write and public.is_centre_staff(c);                                    -- staff open students' work
end $$;
grant execute on function public.classroom_file_ok(text, boolean) to authenticated;
drop policy if exists "classroom read" on storage.objects;
create policy "classroom read" on storage.objects for select to authenticated
  using (bucket_id = 'classroom' and public.classroom_file_ok(name, false));
drop policy if exists "classroom upload" on storage.objects;
create policy "classroom upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'classroom' and public.classroom_file_ok(name, true));
drop policy if exists "classroom delete" on storage.objects;
create policy "classroom delete" on storage.objects for delete to authenticated
  using (bucket_id = 'classroom' and (owner = auth.uid() or public.is_admin()));

-- ---------- assignments ----------
create or replace function public.save_assignment(p_id uuid, p_centre uuid, p_title text, p_subject text, p_body text,
  p_path text, p_file text, p_due timestamptz, p_max int) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := p_id; v_centre uuid := p_centre;
begin
  if p_id is not null then select centre_id into v_centre from public.centre_assignments where id = p_id; end if;
  if v_centre is null or not public.classroom_staff(v_centre) then raise exception 'Only the director and tutors of an active tutorial can post assignments.'; end if;
  if length(trim(coalesce(p_title, ''))) < 3 then raise exception 'Give the assignment a title.'; end if;
  if p_path is not null and split_part(p_path, '/', 1) <> v_centre::text then raise exception 'Bad file.'; end if;
  if p_id is null then
    insert into public.centre_assignments (centre_id, title, subject, body, attachment_path, attachment_name, due_at, max_score)
    values (v_centre, left(trim(p_title), 150), left(coalesce(p_subject, ''), 60), left(coalesce(p_body, ''), 20000), p_path, left(p_file, 150), p_due, greatest(1, least(1000, coalesce(p_max, 100))))
    returning id into v_id;
    perform public.notify_centre_students(v_centre, '📝 New assignment: ' || left(trim(p_title), 80),
      coalesce('Due ' || public.nice_date(p_due) || '. ', '') || 'Open My Tutorial > Classroom > Assignments to see it and send your work.');
  else
    update public.centre_assignments set title = left(trim(p_title), 150), subject = left(coalesce(p_subject, ''), 60), body = left(coalesce(p_body, ''), 20000),
      attachment_path = p_path, attachment_name = left(p_file, 150), due_at = p_due, max_score = greatest(1, least(1000, coalesce(p_max, 100)))
    where id = p_id;
  end if;
  return v_id;
end $$;
grant execute on function public.save_assignment(uuid, uuid, text, text, text, text, text, timestamptz, int) to authenticated;

create or replace function public.delete_assignment(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_centre uuid;
begin
  select centre_id into v_centre from public.centre_assignments where id = p_id;
  if v_centre is null or not (public.is_admin() or public.is_centre_staff(v_centre)) then raise exception 'Only staff of this tutorial can delete it.'; end if;
  delete from public.centre_assignments where id = p_id;
end $$;
grant execute on function public.delete_assignment(uuid) to authenticated;

-- a student sends (or re-sends) their work; once it is marked it is locked
create or replace function public.submit_assignment(p_id uuid, p_body text, p_path text, p_file text) returns void
language plpgsql security definer set search_path = public as $$
declare a public.centre_assignments; me uuid := auth.uid();
begin
  select * into a from public.centre_assignments where id = p_id;
  if not found or public.centre_role(a.centre_id) is null then raise exception 'You are not in this tutorial.'; end if;
  if length(trim(coalesce(p_body, ''))) = 0 and p_path is null then raise exception 'Write your answer or attach a file.'; end if;
  if p_path is not null and p_path not like a.centre_id::text || '/' || me::text || '/%' then raise exception 'Bad file.'; end if;
  if exists (select 1 from public.centre_submissions where assignment_id = p_id and user_id = me and graded_at is not null) then
    raise exception 'This work has already been marked, so it cannot be changed.'; end if;
  insert into public.centre_submissions (assignment_id, user_id, body, file_path, file_name, submitted_at)
  values (p_id, me, left(coalesce(p_body, ''), 20000), p_path, left(p_file, 150), now())
  on conflict (assignment_id, user_id) do update set body = excluded.body, file_path = excluded.file_path, file_name = excluded.file_name, submitted_at = now();
end $$;
grant execute on function public.submit_assignment(uuid, text, text, text) to authenticated;

create or replace function public.grade_submission(p_id uuid, p_user uuid, p_score numeric, p_feedback text) returns void
language plpgsql security definer set search_path = public as $$
declare a public.centre_assignments;
begin
  select * into a from public.centre_assignments where id = p_id;
  if not found or not (public.is_admin() or public.is_centre_staff(a.centre_id)) then raise exception 'Only staff of this tutorial can mark work.'; end if;
  if p_score is null or p_score < 0 or p_score > a.max_score then raise exception 'The score must be between 0 and %.', a.max_score; end if;
  update public.centre_submissions set score = round(p_score, 1), feedback = left(coalesce(p_feedback, ''), 5000), graded_by = auth.uid(), graded_at = now()
  where assignment_id = p_id and user_id = p_user;
  if not found then raise exception 'That student has not submitted this assignment.'; end if;
  perform public.notify(p_user, 'centre', '✅ Your assignment has been marked',
    a.title || ': ' || trim(to_char(round(p_score, 1), 'FM999990.0')) || ' / ' || a.max_score || '. Open My Tutorial > Classroom to read the feedback.');
end $$;
grant execute on function public.grade_submission(uuid, uuid, numeric, text) to authenticated;

-- the assignment list for a member: staff get counts, students get their own status
create or replace function public.centre_assignment_list(p_centre uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare staff boolean := public.is_admin() or public.is_centre_staff(p_centre); me uuid := auth.uid();
begin
  if public.centre_role(p_centre) is null and not public.is_admin() then raise exception 'You are not in this tutorial.'; end if;
  return coalesce((select json_agg(json_build_object(
      'id', a.id, 'title', a.title, 'subject', a.subject, 'body', a.body, 'attachment_path', a.attachment_path, 'attachment_name', a.attachment_name,
      'due_at', a.due_at, 'max_score', a.max_score, 'created_at', a.created_at, 'by', public.challenge_name(a.created_by),
      'submitted', case when staff then (select count(*) from public.centre_submissions s where s.assignment_id = a.id) end,
      'to_mark', case when staff then (select count(*) from public.centre_submissions s where s.assignment_id = a.id and s.graded_at is null) end,
      'students', case when staff then (select count(*) from public.centre_members m where m.centre_id = a.centre_id and m.role = 'student') end,
      'mine', (select json_build_object('body', s.body, 'file_path', s.file_path, 'file_name', s.file_name, 'submitted_at', s.submitted_at,
                 'score', s.score, 'feedback', s.feedback, 'graded_at', s.graded_at)
               from public.centre_submissions s where s.assignment_id = a.id and s.user_id = me))
    order by a.created_at desc) from public.centre_assignments a where a.centre_id = p_centre), '[]'::json);
end $$;
grant execute on function public.centre_assignment_list(uuid) to authenticated;

-- staff: every student of the tutorial with their submission (or none yet) for one assignment
create or replace function public.assignment_submissions(p_id uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare a public.centre_assignments;
begin
  select * into a from public.centre_assignments where id = p_id;
  if not found or not (public.is_admin() or public.is_centre_staff(a.centre_id)) then raise exception 'Only staff of this tutorial can see submissions.'; end if;
  return coalesce((select json_agg(json_build_object(
      'user_id', m.user_id, 'name', coalesce(nullif(p.full_name, ''), p.email, 'Student'), 'avatar', p.avatar_url,
      'body', s.body, 'file_path', s.file_path, 'file_name', s.file_name, 'submitted_at', s.submitted_at,
      'late', s.submitted_at is not null and a.due_at is not null and s.submitted_at > a.due_at,
      'score', s.score, 'feedback', s.feedback, 'graded_at', s.graded_at)
    order by (s.submitted_at is null), (s.graded_at is not null), s.submitted_at, p.full_name)
    from public.centre_members m join public.profiles p on p.id = m.user_id
    left join public.centre_submissions s on s.assignment_id = a.id and s.user_id = m.user_id
    where m.centre_id = a.centre_id and m.role = 'student'), '[]'::json);
end $$;
grant execute on function public.assignment_submissions(uuid) to authenticated;

-- ---------- mock tests ----------
-- staff send the questions (picked from the banks on their phone, or typed in) WITH answers; they are kept here only
create or replace function public.save_centre_mock(p_centre uuid, p_title text, p_mode text, p_minutes int, p_items jsonb,
  p_source text, p_opens timestamptz, p_closes timestamptz, p_reveal text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_n int; v_id uuid; i int; it jsonb; v_min int; v_subj text[];
begin
  if not public.classroom_staff(p_centre) then raise exception 'Only the director and tutors of an active tutorial can set mock tests.'; end if;
  if length(trim(coalesce(p_title, ''))) < 3 then raise exception 'Give the test a title.'; end if;
  if p_mode not in ('exam', 'cbt', 'custom') then raise exception 'Unknown test type.'; end if;
  if jsonb_typeof(p_items) <> 'array' then raise exception 'Bad questions.'; end if;
  v_n := jsonb_array_length(p_items);
  if v_n < 1 or v_n > 250 then raise exception 'A test needs 1 to 250 questions.'; end if;
  if pg_column_size(p_items) > 3000000 then raise exception 'These questions are too large.'; end if;
  for i in 0 .. v_n - 1 loop
    it := p_items -> i;
    if length(trim(coalesce(it ->> 'question', ''))) = 0 then raise exception 'Question % has no text.', i + 1; end if;
    if jsonb_typeof(it -> 'options') <> 'array' or jsonb_array_length(it -> 'options') not between 2 and 5 then raise exception 'Question % needs 2 to 5 options.', i + 1; end if;
    if jsonb_typeof(it -> 'correct') <> 'number' or (it ->> 'correct')::int not between 0 and jsonb_array_length(it -> 'options') - 1 then
      raise exception 'Question % has no correct answer chosen.', i + 1; end if;
  end loop;
  v_min := case p_mode when 'exam' then 35 when 'cbt' then 120 else greatest(1, least(300, coalesce(p_minutes, 30))) end;
  if p_closes is not null and p_closes <= coalesce(p_opens, now()) then raise exception 'The closing time must be after the opening time.'; end if;
  select coalesce(array_agg(distinct coalesce(nullif(e ->> 'subject', ''), 'General')), '{}') into v_subj from jsonb_array_elements(p_items) e;
  insert into public.centre_mocks (centre_id, title, mode, minutes, n, subjects, source, opens_at, closes_at, reveal)
  values (p_centre, left(trim(p_title), 150), p_mode, v_min, v_n, v_subj, case when p_source in ('bank', 'manual', 'mixed') then p_source else 'bank' end,
          coalesce(p_opens, now()), p_closes, case when p_reveal = 'close' and p_closes is not null then 'close' else 'submit' end)
  returning id into v_id;
  insert into public.centre_mock_keys (mock_id, items) values (v_id, p_items);
  perform public.notify_centre_students(p_centre, '🧪 New mock test: ' || left(trim(p_title), 80),
    v_n || ' questions, ' || v_min || ' minutes. Opens ' || public.nice_date(coalesce(p_opens, now())) ||
    coalesce(', closes ' || public.nice_date(p_closes), '') || '. One attempt: open My Tutorial > Classroom > Mock tests.');
  return v_id;
end $$;
grant execute on function public.save_centre_mock(uuid, text, text, int, jsonb, text, timestamptz, timestamptz, text) to authenticated;

create or replace function public.delete_centre_mock(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_centre uuid;
begin
  select centre_id into v_centre from public.centre_mocks where id = p_id;
  if v_centre is null or not (public.is_admin() or public.is_centre_staff(v_centre)) then raise exception 'Only staff of this tutorial can delete it.'; end if;
  delete from public.centre_mocks where id = p_id;
end $$;
grant execute on function public.delete_centre_mock(uuid) to authenticated;

-- staff may close a test early or reopen it
create or replace function public.set_centre_mock_close(p_id uuid, p_closes timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare v_centre uuid;
begin
  select centre_id into v_centre from public.centre_mocks where id = p_id;
  if v_centre is null or not (public.is_admin() or public.is_centre_staff(v_centre)) then raise exception 'Only staff of this tutorial can change it.'; end if;
  update public.centre_mocks set closes_at = p_closes, reveal = case when p_closes is null then 'submit' else reveal end where id = p_id;
end $$;
grant execute on function public.set_centre_mock_close(uuid, timestamptz) to authenticated;

-- marks one attempt (internal): answers are kept by the position the student saw
create or replace function public.centre_mock_mark(p_mock uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t public.centre_mock_attempts; v_items jsonb; v_score int; v_per jsonb;
begin
  select * into t from public.centre_mock_attempts where mock_id = p_mock and user_id = p_user for update;
  if not found or t.submitted_at is not null then return; end if;
  select items into v_items from public.centre_mock_keys where mock_id = p_mock;
  select count(*) filter (where (t.answers ->> (g.i)::text)::int = (v_items -> t.ord[g.i + 1] ->> 'correct')::int) into v_score
  from generate_series(0, array_length(t.ord, 1) - 1) g(i);
  select coalesce(jsonb_object_agg(x.s, jsonb_build_object('score', x.sc, 'total', x.tt)), '{}') into v_per from (
    select coalesce(nullif(v_items -> t.ord[g.i + 1] ->> 'subject', ''), 'General') s, count(*) tt,
           count(*) filter (where (t.answers ->> (g.i)::text)::int = (v_items -> t.ord[g.i + 1] ->> 'correct')::int) sc
    from generate_series(0, array_length(t.ord, 1) - 1) g(i) group by 1) x;
  update public.centre_mock_attempts set submitted_at = least(now(), deadline + interval '2 minutes'), score = v_score,
    total = array_length(t.ord, 1), per_subject = v_per where mock_id = p_mock and user_id = p_user;
end $$;
revoke all on function public.centre_mock_mark(uuid, uuid) from public, anon, authenticated;

-- papers whose time ran out without a submit are marked with the last saved answers
create or replace function public.centre_mock_finalize(p_mock uuid) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  for u in select user_id from public.centre_mock_attempts where mock_id = p_mock and submitted_at is null and deadline + interval '2 minutes' < now() loop
    perform public.centre_mock_mark(p_mock, u);
  end loop;
end $$;
revoke all on function public.centre_mock_finalize(uuid) from public, anon, authenticated;

create or replace function public.centre_mock_paper(p_items jsonb, p_ord int[], p_key boolean) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'questions', coalesce(jsonb_agg(jsonb_build_object('subject', coalesce(nullif(it ->> 'subject', ''), 'General'), 'topic', coalesce(it ->> 'topic', ''),
                   'question', it ->> 'question', 'options', it -> 'options', 'diagram', it -> 'diagram') order by g.i), '[]'::jsonb),
    'key', case when p_key then coalesce(jsonb_agg(jsonb_build_object('correct', (it ->> 'correct')::int, 'explanation', coalesce(it ->> 'explanation', ''))
                   order by g.i), '[]'::jsonb) end)
  from generate_series(0, coalesce(array_length(p_ord, 1), 0) - 1) g(i), lateral (select p_items -> p_ord[g.i + 1] as it) x
$$;
revoke all on function public.centre_mock_paper(jsonb, int[], boolean) from public, anon, authenticated;

-- a student opens the test: the paper WITHOUT answers, in their own order, with the SERVER's time left
create or replace function public.start_centre_mock(p_mock uuid) returns json
language plpgsql security definer set search_path = public as $$
declare m public.centre_mocks; t public.centre_mock_attempts; v_items jsonb; v_paper jsonb; me uuid := auth.uid(); v_dead timestamptz;
begin
  select * into m from public.centre_mocks where id = p_mock;
  if not found or public.centre_role(m.centre_id) is null then raise exception 'You are not in this tutorial.'; end if;
  select * into t from public.centre_mock_attempts where mock_id = p_mock and user_id = me;
  if found and t.submitted_at is null and t.deadline + interval '2 minutes' < now() then
    perform public.centre_mock_mark(p_mock, me);
    select * into t from public.centre_mock_attempts where mock_id = p_mock and user_id = me;
  end if;
  if found and t.submitted_at is not null then return json_build_object('ok', true, 'done', true, 'title', m.title); end if;
  if not found then
    if now() < m.opens_at then raise exception 'This test opens on % (Lagos time).', to_char(m.opens_at at time zone 'Africa/Lagos', 'FMDD Mon YYYY, HH12:MI am'); end if;
    if m.closes_at is not null and now() >= m.closes_at then raise exception 'This test has closed.'; end if;
    v_dead := now() + make_interval(mins => m.minutes);
    if m.closes_at is not null then v_dead := least(v_dead, m.closes_at); end if;
    insert into public.centre_mock_attempts (mock_id, user_id, deadline, ord)
    values (p_mock, me, v_dead, (select array_agg(i order by random()) from generate_series(0, m.n - 1) i))
    returning * into t;
  end if;
  select items into v_items from public.centre_mock_keys where mock_id = p_mock;
  v_paper := public.centre_mock_paper(v_items, t.ord, false);
  return json_build_object('ok', true, 'done', false, 'title', m.title, 'minutes', m.minutes, 'questions', v_paper -> 'questions',
    'answers', t.answers, 'remaining', greatest(0, floor(extract(epoch from (t.deadline - now())))::int));
end $$;
grant execute on function public.start_centre_mock(uuid) to authenticated;

create or replace function public.centre_clean_answers(p_raw jsonb, p_n int) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_object_agg(e.key, (e.value)::int), '{}'::jsonb)
  from jsonb_each_text(case when jsonb_typeof(p_raw) = 'object' then p_raw else '{}'::jsonb end) e
  where e.key ~ '^[0-9]{1,4}$' and e.key::int < p_n and e.value ~ '^[0-9]$'
$$;
revoke all on function public.centre_clean_answers(jsonb, int) from public, anon, authenticated;

create or replace function public.save_centre_mock_answers(p_mock uuid, p_answers jsonb, p_leaves int default null) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update public.centre_mock_attempts set answers = public.centre_clean_answers(p_answers, array_length(ord, 1)),
    leaves = greatest(leaves, coalesce(p_leaves, 0))
  where mock_id = p_mock and user_id = auth.uid() and submitted_at is null and now() <= deadline + interval '2 minutes';
  return found;
end $$;
grant execute on function public.save_centre_mock_answers(uuid, jsonb, int) to authenticated;

-- submit: the server marks it; corrections come back now, or only after the test closes (reveal = 'close')
create or replace function public.submit_centre_mock(p_mock uuid, p_answers jsonb, p_leaves int default null) returns json
language plpgsql security definer set search_path = public as $$
declare m public.centre_mocks; t public.centre_mock_attempts; me uuid := auth.uid(); v_items jsonb; v_show boolean; v_paper jsonb;
begin
  select * into m from public.centre_mocks where id = p_mock;
  if not found then raise exception 'This test no longer exists.'; end if;
  perform public.save_centre_mock_answers(p_mock, p_answers, p_leaves);   -- ignored once time (+2 min) is up
  perform public.centre_mock_mark(p_mock, me);
  select * into t from public.centre_mock_attempts where mock_id = p_mock and user_id = me;
  if not found then raise exception 'You have not started this test.'; end if;
  v_show := m.reveal = 'submit' or (m.closes_at is not null and now() >= m.closes_at);
  select items into v_items from public.centre_mock_keys where mock_id = p_mock;
  v_paper := public.centre_mock_paper(v_items, t.ord, v_show);
  return json_build_object('ok', true, 'done', true, 'title', m.title, 'hidden', not v_show, 'opens_review', m.closes_at,
    'score', t.score, 'total', t.total, 'per_subject', t.per_subject, 'answers', t.answers,
    'questions', v_paper -> 'questions', 'key', v_paper -> 'key');
end $$;
grant execute on function public.submit_centre_mock(uuid, jsonb, int) to authenticated;

-- corrections later (for a test that showed them only after closing)
create or replace function public.centre_mock_review(p_mock uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare m public.centre_mocks; t public.centre_mock_attempts; v_items jsonb; v_paper jsonb;
begin
  select * into m from public.centre_mocks where id = p_mock;
  select * into t from public.centre_mock_attempts where mock_id = p_mock and user_id = auth.uid();
  if not found or t.submitted_at is null then raise exception 'You have not finished this test.'; end if;
  if not (m.reveal = 'submit' or (m.closes_at is not null and now() >= m.closes_at)) then
    raise exception 'Corrections open when the test closes on %.', to_char(m.closes_at at time zone 'Africa/Lagos', 'FMDD Mon, HH12:MI am'); end if;
  select items into v_items from public.centre_mock_keys where mock_id = p_mock;
  v_paper := public.centre_mock_paper(v_items, t.ord, true);
  return json_build_object('title', m.title, 'score', t.score, 'total', t.total, 'per_subject', t.per_subject, 'answers', t.answers,
    'questions', v_paper -> 'questions', 'key', v_paper -> 'key', 'submitted_at', t.submitted_at);
end $$;
grant execute on function public.centre_mock_review(uuid) to authenticated;

-- the test list for a member (staff also get how many sat it and the average)
create or replace function public.centre_mock_list(p_centre uuid) returns json
language plpgsql security definer set search_path = public as $$
declare staff boolean := public.is_admin() or public.is_centre_staff(p_centre); me uuid := auth.uid(); mid uuid;
begin
  if public.centre_role(p_centre) is null and not public.is_admin() then raise exception 'You are not in this tutorial.'; end if;
  for mid in select id from public.centre_mocks where centre_id = p_centre loop perform public.centre_mock_finalize(mid); end loop;
  return coalesce((select json_agg(json_build_object(
      'id', m.id, 'title', m.title, 'mode', m.mode, 'minutes', m.minutes, 'n', m.n, 'subjects', m.subjects, 'source', m.source,
      'opens_at', m.opens_at, 'closes_at', m.closes_at, 'reveal', m.reveal, 'by', public.challenge_name(m.created_by), 'now', now(),
      'state', case when now() < m.opens_at then 'soon' when m.closes_at is not null and now() >= m.closes_at then 'closed' else 'open' end,
      'mine', (select json_build_object('started_at', a.started_at, 'deadline', a.deadline, 'submitted_at', a.submitted_at, 'score', a.score, 'total', a.total)
               from public.centre_mock_attempts a where a.mock_id = m.id and a.user_id = me),
      'sat', case when staff then (select count(*) from public.centre_mock_attempts a where a.mock_id = m.id and a.submitted_at is not null) end,
      'avg', case when staff then (select round(avg(a.score * 100.0 / nullif(a.total, 0))) from public.centre_mock_attempts a where a.mock_id = m.id and a.submitted_at is not null) end,
      'students', case when staff then (select count(*) from public.centre_members x where x.centre_id = m.centre_id and x.role = 'student') end)
    order by m.opens_at desc) from public.centre_mocks m where m.centre_id = p_centre), '[]'::json);
end $$;
grant execute on function public.centre_mock_list(uuid) to authenticated;

-- staff: results of one test, best first, plus who has not sat it
create or replace function public.centre_mock_results(p_mock uuid) returns json
language plpgsql security definer set search_path = public as $$
declare m public.centre_mocks;
begin
  select * into m from public.centre_mocks where id = p_mock;
  if not found or not (public.is_admin() or public.is_centre_staff(m.centre_id)) then raise exception 'Only staff of this tutorial can see results.'; end if;
  perform public.centre_mock_finalize(p_mock);
  return json_build_object('title', m.title, 'n', m.n, 'rows', coalesce((select json_agg(json_build_object(
      'user_id', x.user_id, 'name', coalesce(nullif(p.full_name, ''), p.email, 'Student'), 'role', x.role,
      'score', a.score, 'total', a.total, 'pct', case when a.total > 0 then round(a.score * 100.0 / a.total) end,
      'per_subject', a.per_subject, 'started_at', a.started_at, 'submitted_at', a.submitted_at, 'leaves', a.leaves,
      'status', case when a.user_id is null then 'not started' when a.submitted_at is null then 'writing' else 'done' end)
    order by (a.submitted_at is null), a.score desc nulls last, a.submitted_at, p.full_name)
    from public.centre_members x join public.profiles p on p.id = x.user_id
    left join public.centre_mock_attempts a on a.mock_id = m.id and a.user_id = x.user_id
    where x.centre_id = m.centre_id and (x.role = 'student' or a.user_id is not null)), '[]'::json));
end $$;
grant execute on function public.centre_mock_results(uuid) to authenticated;

-- ---------- leaderboard + overview ----------
-- students ranked inside their tutorial: average % in the tutorial's mock tests, then in marked assignments
create or replace function public.centre_leaderboard(p_centre uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if public.centre_role(p_centre) is null and not public.is_admin() then raise exception 'You are not in this tutorial.'; end if;
  return coalesce((select json_agg(r order by r.rank) from (
    select row_number() over (order by s.points desc, s.mocks desc, s.name) as rank, s.* from (
      select x.user_id, coalesce(nullif(p.nickname, ''), nullif(split_part(trim(coalesce(p.full_name, '')), ' ', 1), ''), 'Student') as name, p.avatar_url as avatar,
        x.user_id = me as me,
        (select count(*) from public.centre_mock_attempts a join public.centre_mocks m on m.id = a.mock_id where m.centre_id = p_centre and a.user_id = x.user_id and a.submitted_at is not null) as mocks,
        (select round(avg(a.score * 100.0 / nullif(a.total, 0))) from public.centre_mock_attempts a join public.centre_mocks m on m.id = a.mock_id where m.centre_id = p_centre and a.user_id = x.user_id and a.submitted_at is not null) as mock_avg,
        (select count(*) from public.centre_submissions s join public.centre_assignments g on g.id = s.assignment_id where g.centre_id = p_centre and s.user_id = x.user_id) as handed_in,
        (select round(avg(s.score * 100.0 / g.max_score)) from public.centre_submissions s join public.centre_assignments g on g.id = s.assignment_id where g.centre_id = p_centre and s.user_id = x.user_id and s.graded_at is not null) as assign_avg,
        -- points: each mock % + each marked assignment % (so doing the work AND doing it well both count)
        coalesce((select sum(round(a.score * 100.0 / nullif(a.total, 0))) from public.centre_mock_attempts a join public.centre_mocks m on m.id = a.mock_id where m.centre_id = p_centre and a.user_id = x.user_id and a.submitted_at is not null), 0)
        + coalesce((select sum(round(s.score * 100.0 / g.max_score)) from public.centre_submissions s join public.centre_assignments g on g.id = s.assignment_id where g.centre_id = p_centre and s.user_id = x.user_id and s.graded_at is not null), 0) as points
      from public.centre_members x join public.profiles p on p.id = x.user_id
      where x.centre_id = p_centre and x.role = 'student') s) r
    where r.rank <= 50 or r.me), '[]'::json);
end $$;
grant execute on function public.centre_leaderboard(uuid) to authenticated;

-- the Overview tab: what needs doing (staff) / what is due (students)
create or replace function public.centre_overview(p_centre uuid) returns json
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); staff boolean := public.is_admin() or public.is_centre_staff(p_centre);
begin
  if public.centre_role(p_centre) is null and not public.is_admin() then raise exception 'You are not in this tutorial.'; end if;
  if staff then
    return json_build_object('staff', true,
      'students', (select count(*) from public.centre_members where centre_id = p_centre and role = 'student'),
      'tutors', (select count(*) from public.centre_members where centre_id = p_centre and role <> 'student'),
      'to_mark', (select count(*) from public.centre_submissions s join public.centre_assignments a on a.id = s.assignment_id where a.centre_id = p_centre and s.graded_at is null),
      'open_tests', (select count(*) from public.centre_mocks where centre_id = p_centre and now() >= opens_at and (closes_at is null or now() < closes_at)),
      'active_week', (select count(distinct d.user_id) from public.user_days d join public.centre_members m on m.user_id = d.user_id and m.centre_id = p_centre and m.role = 'student' where d.day > public.lagos_today() - 7),
      'avg_mock', (select round(avg(a.score * 100.0 / nullif(a.total, 0))) from public.centre_mock_attempts a join public.centre_mocks m on m.id = a.mock_id where m.centre_id = p_centre and a.submitted_at > now() - interval '30 days'),
      'avg_cbt', (select round(avg(r.jamb_score)) from public.exam_results r join public.centre_members m on m.user_id = r.user_id and m.centre_id = p_centre and m.role = 'student'
                  where r.mode in ('mock', 'exam', 'monthly') and r.jamb_score is not null and r.created_at > now() - interval '30 days'),
      -- students who have not studied in the app for 7 days (to check on)
      'quiet', coalesce((select json_agg(q) from (select coalesce(nullif(p.full_name, ''), p.email) as name,
                  (select max(day) from public.user_days d where d.user_id = m.user_id) as last_day
                from public.centre_members m join public.profiles p on p.id = m.user_id
                where m.centre_id = p_centre and m.role = 'student'
                  and not exists (select 1 from public.user_days d where d.user_id = m.user_id and d.day > public.lagos_today() - 7)
                order by 2 nulls first, 1 limit 30) q), '[]'::json));
  end if;
  return json_build_object('staff', false,
    'due', coalesce((select json_agg(json_build_object('id', a.id, 'title', a.title, 'due_at', a.due_at) order by a.due_at nulls last) from public.centre_assignments a
             where a.centre_id = p_centre and not exists (select 1 from public.centre_submissions s where s.assignment_id = a.id and s.user_id = me)
               and (a.due_at is null or a.due_at > now() - interval '14 days')), '[]'::json),
    'tests', coalesce((select json_agg(json_build_object('id', m.id, 'title', m.title, 'closes_at', m.closes_at, 'minutes', m.minutes) order by m.closes_at nulls last) from public.centre_mocks m
             where m.centre_id = p_centre and now() >= m.opens_at and (m.closes_at is null or now() < m.closes_at)
               and not exists (select 1 from public.centre_mock_attempts a where a.mock_id = m.id and a.user_id = me and a.submitted_at is not null)), '[]'::json),
    'marked', coalesce((select json_agg(json_build_object('title', a.title, 'score', s.score, 'max', a.max_score, 'feedback', s.feedback) order by s.graded_at desc)
             from public.centre_submissions s join public.centre_assignments a on a.id = s.assignment_id
             where a.centre_id = p_centre and s.user_id = me and s.graded_at > now() - interval '30 days'), '[]'::json));
end $$;
grant execute on function public.centre_overview(uuid) to authenticated;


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

-- ---------- 35. MONTHLY CASH PRIZES (user, Dec 24) ----------
-- The Monthly Assessment stays open to every student, but only PREMIUM members compete for the cash prizes
-- (default 1st N50,000, 2nd N30,000, 3rd N20,000; change them per month in Admin > Prizes).
-- Who can win: paid Premium (Paystack / Google Play / manual) or a student of an active, paid-up tutorial centre,
-- checked by the server when the paper STARTS. Not eligible: staff, and (unless the setting below is turned on)
-- students who are only on the free trial. Ties: higher JAMB score, then the shorter time, then the earlier finish.
-- Winners are confirmed after the month ends (automatically by the hourly finalize-monthly function, or Admin > Prizes),
-- they get a notice, enter their bank details on /prize, and the admin marks each prize as paid.
alter table public.monthly_mock_results add column if not exists prize_eligible boolean not null default false;

create table if not exists public.monthly_prizes (
  month      text primary key,                         -- 'YYYY-MM'
  amounts    int[] not null default '{50000,30000,20000}',
  active     boolean not null default true,
  note       text,
  settled_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.monthly_prizes enable row level security;
drop policy if exists "anyone reads monthly prizes" on public.monthly_prizes;
create policy "anyone reads monthly prizes" on public.monthly_prizes for select to authenticated using (true);
drop policy if exists "admins manage monthly prizes" on public.monthly_prizes;
create policy "admins manage monthly prizes" on public.monthly_prizes for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.monthly_prizes to authenticated;

-- default amounts + rules (edit in Admin > Prizes; stored in app_meta)
insert into public.app_meta (key, value) values ('prize_rules', '{"amounts":[50000,30000,20000],"active":true,"allow_trial":false,"from":"2027-01"}')
on conflict (key) do nothing;
-- prizes start with this month ("from"), so old test papers from before the launch never win anything

create table if not exists public.prize_payouts (
  id             uuid primary key default gen_random_uuid(),
  kind           text not null default 'monthly',      -- monthly | centre
  month          text,                                 -- monthly prizes
  mock_id        uuid,                                 -- tutorial test prizes (section 36)
  centre_id      uuid,
  rank           int not null,
  user_id        uuid references auth.users(id) on delete set null,
  username       text,
  jamb_score     int,
  amount         int not null,
  status         text not null default 'pending' check (status in ('pending','claimed','paid','forfeited')),
  bank_name      text,
  account_number text,
  account_name   text,
  phone          text,
  claimed_at     timestamptz,
  paid_at        timestamptz,
  paid_ref       text,
  note           text,
  created_at     timestamptz not null default now()
);
create unique index if not exists prize_payouts_month_rank on public.prize_payouts (month, rank) where kind = 'monthly';
create unique index if not exists prize_payouts_mock_rank on public.prize_payouts (mock_id, rank) where kind = 'centre';
alter table public.prize_payouts enable row level security;
drop policy if exists "winners see their prizes" on public.prize_payouts;
create policy "winners see their prizes" on public.prize_payouts for select to authenticated
  using (user_id = auth.uid() or public.is_admin()
         or (kind = 'centre' and coalesce(public.centre_role(centre_id) in ('director','teacher'), false)));
grant select on public.prize_payouts to authenticated;
revoke insert, update, delete on public.prize_payouts from anon, authenticated;

-- who may compete for a monthly prize (called by the trigger below, as the server inserts the row)
create or replace function public.prize_eligible_user(p_user uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare r jsonb; pr record; allow_trial boolean;
begin
  select value::jsonb into r from public.app_meta where key = 'prize_rules';
  allow_trial := coalesce((r ->> 'allow_trial')::boolean, false);
  select role, premium_until, trial_until into pr from public.profiles where id = p_user;
  if pr.role in ('teacher','admin','super_admin') then return false; end if;
  if exists (select 1 from public.centre_members m where m.user_id = p_user and m.role = 'student' and public.centre_active(m.centre_id)) then return true; end if;
  if pr.premium_until is null or pr.premium_until <= now() then return false; end if;
  if not allow_trial and pr.trial_until is not null and pr.trial_until = pr.premium_until then return false; end if;
  return true;
end $$;
revoke all on function public.prize_eligible_user(uuid) from public, anon, authenticated;

create or replace function public.set_prize_eligible() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.prize_eligible := public.prize_eligible_user(new.user_id);
  return new;
end $$;
drop trigger if exists monthly_prize_eligible on public.monthly_mock_results;
create trigger monthly_prize_eligible before insert on public.monthly_mock_results
  for each row execute function public.set_prize_eligible();

-- prize amounts for a month: its own row, else the default rules
create or replace function public.monthly_prize_info(p_month text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select jsonb_build_object('month', mp.month, 'amounts', to_jsonb(mp.amounts), 'active', mp.active, 'note', mp.note, 'settled', mp.settled_at is not null)
       from public.monthly_prizes mp where mp.month = p_month),
    (select jsonb_build_object('month', p_month, 'amounts', coalesce(value::jsonb -> 'amounts', '[50000,30000,20000]'::jsonb),
            'active', coalesce((value::jsonb ->> 'active')::boolean, true) and p_month >= coalesce(value::jsonb ->> 'from', '2027-01'), 'note', null, 'settled', false)
       from public.app_meta where key = 'prize_rules'),
    jsonb_build_object('month', p_month, 'amounts', '[50000,30000,20000]'::jsonb, 'active', true, 'note', null, 'settled', false))
$$;
grant execute on function public.monthly_prize_info(text) to authenticated;

-- prize standings: finished, eligible papers only (top 10), my own position, and whether the month is over
create or replace function public.monthly_prize_board(p_month text) returns jsonb
language sql stable security definer set search_path = public as $$
  with ranked as (
    select r.user_id, r.username, r.jamb_score, r.finished_at,
           extract(epoch from (r.finished_at - r.started_at))::int as secs,
           row_number() over (order by r.jamb_score desc, (r.finished_at - r.started_at) asc, r.finished_at asc) as rank
      from public.monthly_mock_results r
     where r.month = p_month and r.prize_eligible and r.finished_at is not null and r.jamb_score is not null)
  select jsonb_build_object(
    'info', public.monthly_prize_info(p_month),
    'final', p_month < to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM'),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('rank', rank, 'username', username, 'jamb_score', jamb_score, 'secs', secs, 'me', user_id = auth.uid()) order by rank)
                        from ranked where rank <= 10), '[]'::jsonb),
    'me', (select jsonb_build_object('rank', rank, 'jamb_score', jamb_score) from ranked where user_id = auth.uid()),
    'my_eligible', (select prize_eligible from public.monthly_mock_results where month = p_month and user_id = auth.uid()),
    'payouts', coalesce((select jsonb_agg(jsonb_build_object('rank', p.rank, 'username', p.username, 'amount', p.amount, 'status', p.status) order by p.rank)
                           from public.prize_payouts p where p.kind = 'monthly' and p.month = p_month), '[]'::jsonb))
$$;
grant execute on function public.monthly_prize_board(text) to authenticated;

-- confirm the winners of a finished month (admin button, or the hourly server function): once only
create or replace function public.settle_month_prizes(p_month text) returns int
language plpgsql security definer set search_path = public as $$
declare info jsonb; amts jsonb; w record; n int := 0;
begin
  if auth.role() <> 'service_role' and not public.is_admin() then raise exception 'Only an admin can confirm the winners'; end if;
  if p_month >= to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM') then raise exception 'This month is not over yet'; end if;
  info := public.monthly_prize_info(p_month);
  if not coalesce((info ->> 'active')::boolean, true) then return 0; end if;
  if exists (select 1 from public.monthly_prizes where month = p_month and settled_at is not null) then return 0; end if;
  amts := info -> 'amounts';
  for w in
    select r.user_id, r.username, r.jamb_score,
           row_number() over (order by r.jamb_score desc, (r.finished_at - r.started_at) asc, r.finished_at asc) as rank
      from public.monthly_mock_results r
     where r.month = p_month and r.prize_eligible and r.finished_at is not null and r.jamb_score is not null
     order by rank limit jsonb_array_length(amts)
  loop
    if coalesce((amts ->> (w.rank::int - 1))::int, 0) > 0 then
      insert into public.prize_payouts (kind, month, rank, user_id, username, jamb_score, amount)
      values ('monthly', p_month, w.rank, w.user_id, w.username, w.jamb_score, (amts ->> (w.rank::int - 1))::int)
      on conflict do nothing;
      insert into public.notices (user_id, kind, title, body)
      values (w.user_id, 'prize', '🏆 You won ₦' || to_char((amts ->> (w.rank::int - 1))::int, 'FM999,999,999') || '!',
              'Congratulations! You came ' || case w.rank when 1 then '1st' when 2 then '2nd' else '3rd' end || ' among Premium members in the ' || p_month ||
              ' Monthly Assessment. Open Menu > My Profile > Prizes (or go to /prize) to enter your bank details so we can pay you.');
      n := n + 1;
    end if;
  end loop;
  insert into public.monthly_prizes (month, amounts, active, settled_at)
  values (p_month, array(select jsonb_array_elements_text(amts)::int), true, now())
  on conflict (month) do update set settled_at = now(), updated_at = now();
  return n;
end $$;
revoke all on function public.settle_month_prizes(text) from public, anon;
grant execute on function public.settle_month_prizes(text) to authenticated, service_role;

-- the winner's prizes + bank details form (/prize)
create or replace function public.my_prizes() returns setof public.prize_payouts
language sql stable security definer set search_path = public as $$
  select * from public.prize_payouts where user_id = auth.uid() order by created_at desc $$;
grant execute on function public.my_prizes() to authenticated;

create or replace function public.claim_prize(p_id uuid, p_bank text, p_account text, p_name text, p_phone text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(trim(p_bank), '') = '' or coalesce(trim(p_name), '') = '' or coalesce(p_account, '') !~ '^[0-9]{10}$' then
    raise exception 'Enter your bank name, your 10-digit account number and the account name';
  end if;
  update public.prize_payouts
     set bank_name = left(trim(p_bank), 80), account_number = p_account, account_name = left(trim(p_name), 120),
         phone = left(coalesce(trim(p_phone), ''), 20), status = case when status = 'pending' then 'claimed' else status end, claimed_at = now()
   where id = p_id and user_id = auth.uid() and status in ('pending','claimed');
  if not found then raise exception 'This prize cannot be changed any more'; end if;
end $$;
grant execute on function public.claim_prize(uuid, text, text, text, text) to authenticated;

-- admin: list + mark paid (monthly prizes); centre staff mark their own centre's prizes (section 36)
create or replace function public.mark_prize_paid(p_id uuid, p_ref text, p_status text default 'paid') returns void
language plpgsql security definer set search_path = public as $$
declare p record;
begin
  select * into p from public.prize_payouts where id = p_id;
  if not found then raise exception 'Prize not found'; end if;
  if not (public.is_admin() or (p.kind = 'centre' and coalesce(public.centre_role(p.centre_id) in ('director','teacher'), false))) then
    raise exception 'Not allowed'; end if;
  if p_status not in ('paid','forfeited','pending','claimed') then raise exception 'Bad status'; end if;
  update public.prize_payouts set status = p_status, paid_ref = left(coalesce(p_ref, ''), 120),
         paid_at = case when p_status = 'paid' then now() else null end where id = p_id;
  if p_status = 'paid' and p.user_id is not null then
    insert into public.notices (user_id, kind, title, body)
    values (p.user_id, 'prize', '💸 Your prize has been paid', 'We have sent ₦' || to_char(p.amount, 'FM999,999,999') || ' to your bank account' ||
            case when coalesce(p_ref, '') <> '' then ' (reference ' || p_ref || ')' else '' end || '. Well done!');
  end if;
end $$;
grant execute on function public.mark_prize_paid(uuid, text, text) to authenticated;

drop function if exists public.admin_set_prize_rules(int[], boolean, boolean);
create or replace function public.admin_set_prize_rules(p_amounts int[], p_active boolean, p_allow_trial boolean, p_from text default null) returns void
language plpgsql security definer set search_path = public as $$
declare old jsonb;
begin
  if not public.is_admin() then raise exception 'Only an admin can change the prizes'; end if;
  if p_from is not null and p_from !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'Start month must look like 2027-01'; end if;
  select value::jsonb into old from public.app_meta where key = 'prize_rules';
  insert into public.app_meta (key, value) values ('prize_rules', jsonb_build_object('amounts', to_jsonb(array(select x from unnest(p_amounts) x where x > 0)),
         'active', p_active, 'allow_trial', p_allow_trial, 'from', coalesce(p_from, old ->> 'from', '2027-01'))::text)
  on conflict (key) do update set value = excluded.value;
end $$;
grant execute on function public.admin_set_prize_rules(int[], boolean, boolean, text) to authenticated;

-- ---------- 36. PRIZES ON TUTORIAL TESTS (user, Dec 24) ----------
-- A tutorial's director or tutors can attach cash prizes to a mock test (e.g. weekly test: 1st N20,000, 2nd N10,000, 3rd N5,000).
-- The tutorial pays its own winners. After the test closes, staff tap "Confirm winners" (ranking: higher %, then the shorter time,
-- then the earlier submit); winners get a notice, enter bank details on /prize, and staff mark each prize paid.
alter table public.centre_mocks add column if not exists prize_amounts int[] not null default '{}';
alter table public.centre_mocks add column if not exists prize_note text;
alter table public.centre_mocks add column if not exists prizes_settled_at timestamptz;

create or replace function public.set_centre_mock_prizes(p_mock uuid, p_amounts int[], p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.centre_mocks; a int[]; txt text := '';
begin
  select * into m from public.centre_mocks where id = p_mock;
  if not found or not (public.is_admin() or public.classroom_staff(m.centre_id)) then raise exception 'Only the director and tutors of this tutorial can set prizes.'; end if;
  if m.prizes_settled_at is not null then raise exception 'The winners of this test are already confirmed.'; end if;
  a := array(select x from unnest(coalesce(p_amounts, '{}')) x where x > 0 limit 10);
  if exists (select 1 from unnest(a) x where x > 100000000) then raise exception 'That prize is too large.'; end if;
  update public.centre_mocks set prize_amounts = a, prize_note = nullif(left(trim(coalesce(p_note, '')), 200), '') where id = p_mock;
  if array_length(a, 1) > 0 then
    select string_agg(case k when 1 then '1st' when 2 then '2nd' when 3 then '3rd' else k || 'th' end || ' ₦' || to_char(a[k], 'FM999,999,999'), ', ')
      into txt from generate_subscripts(a, 1) k;
    perform public.notify_centre_students(m.centre_id, '💰 Prizes on "' || left(m.title, 60) || '"', 'Top scorers win: ' || txt || '. Open My Tutorial > Classroom > Mock tests.');
  end if;
end $$;
grant execute on function public.set_centre_mock_prizes(uuid, int[], text) to authenticated;

create or replace function public.settle_centre_mock_prizes(p_mock uuid) returns int
language plpgsql security definer set search_path = public as $$
declare m public.centre_mocks; w record; n int := 0;
begin
  select * into m from public.centre_mocks where id = p_mock;
  if not found or not (public.is_admin() or public.classroom_staff(m.centre_id)) then raise exception 'Only the director and tutors of this tutorial can confirm winners.'; end if;
  if m.prizes_settled_at is not null then return 0; end if;
  if coalesce(array_length(m.prize_amounts, 1), 0) = 0 then raise exception 'This test has no prizes.'; end if;
  if m.closes_at is not null and now() < m.closes_at then raise exception 'Wait until the test closes, then confirm the winners.'; end if;
  perform public.centre_mock_finalize(p_mock);
  for w in
    select a.user_id, coalesce(nullif(p.full_name, ''), split_part(p.email, '@', 1), 'Student') as name,
           round(a.score * 100.0 / nullif(a.total, 0)) as pct,
           row_number() over (order by a.score * 1.0 / nullif(a.total, 0) desc nulls last, (a.submitted_at - a.started_at) asc, a.submitted_at asc) as rank
      from public.centre_mock_attempts a
      join public.centre_members x on x.centre_id = m.centre_id and x.user_id = a.user_id and x.role = 'student'
      join public.profiles p on p.id = a.user_id
     where a.mock_id = p_mock and a.submitted_at is not null
     order by rank limit array_length(m.prize_amounts, 1)
  loop
    insert into public.prize_payouts (kind, mock_id, centre_id, rank, user_id, username, jamb_score, amount)
    values ('centre', p_mock, m.centre_id, w.rank, w.user_id, w.name, w.pct, m.prize_amounts[w.rank]) on conflict do nothing;
    insert into public.notices (user_id, kind, title, body)
    values (w.user_id, 'prize', '🏆 You won ₦' || to_char(m.prize_amounts[w.rank], 'FM999,999,999') || ' in "' || left(m.title, 60) || '"',
            'You came ' || case w.rank when 1 then '1st' when 2 then '2nd' when 3 then '3rd' else w.rank || 'th' end ||
            ' in your tutorial''s test. Go to /prize (Menu > My Profile > My prizes) and enter your bank details so your tutorial can pay you.');
    n := n + 1;
  end loop;
  update public.centre_mocks set prizes_settled_at = now() where id = p_mock;
  return n;
end $$;
grant execute on function public.settle_centre_mock_prizes(uuid) to authenticated;

-- staff: the prizes of one test with the winners' bank details
create or replace function public.centre_mock_prizes(p_mock uuid) returns json
language plpgsql security definer set search_path = public as $$
declare m public.centre_mocks;
begin
  select * into m from public.centre_mocks where id = p_mock;
  if not found or not (public.is_admin() or public.is_centre_staff(m.centre_id)) then raise exception 'Only staff of this tutorial can see the winners.'; end if;
  return json_build_object('prizes', to_jsonb(m.prize_amounts), 'note', m.prize_note, 'settled', m.prizes_settled_at is not null, 'closes_at', m.closes_at,
    'rows', coalesce((select json_agg(row_to_json(w) order by w.rank) from public.prize_payouts w where w.kind = 'centre' and w.mock_id = p_mock), '[]'::json));
end $$;
grant execute on function public.centre_mock_prizes(uuid) to authenticated;

-- admin: prize settings + recent monthly winners (with bank details)
create or replace function public.admin_prizes() returns json
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return json_build_object(
    'rules', (select value::jsonb from public.app_meta where key = 'prize_rules'),
    'months', coalesce((select json_agg(row_to_json(mp) order by mp.month desc) from (select * from public.monthly_prizes order by month desc limit 24) mp), '[]'::json),
    'payouts', coalesce((select json_agg(row_to_json(p) order by p.month desc, p.rank) from (select * from public.prize_payouts where kind = 'monthly' order by created_at desc limit 120) p), '[]'::json));
end $$;
grant execute on function public.admin_prizes() to authenticated;

-- admin: change one month's prizes (before it is settled)
create or replace function public.admin_set_month_prizes(p_month text, p_amounts int[], p_active boolean, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Only an admin can change the prizes'; end if;
  if p_month !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'Month must look like 2027-01'; end if;
  if exists (select 1 from public.monthly_prizes where month = p_month and settled_at is not null) then raise exception 'The winners of this month are already confirmed.'; end if;
  insert into public.monthly_prizes (month, amounts, active, note) values (p_month, array(select x from unnest(p_amounts) x where x > 0), p_active, nullif(trim(coalesce(p_note, '')), ''))
  on conflict (month) do update set amounts = excluded.amounts, active = excluded.active, note = excluded.note, updated_at = now();
end $$;
grant execute on function public.admin_set_month_prizes(text, int[], boolean, text) to authenticated;

-- the student list of tests now shows prizes and winners
create or replace function public.centre_mock_list(p_centre uuid) returns json
language plpgsql security definer set search_path = public as $$
declare staff boolean := public.is_admin() or public.is_centre_staff(p_centre); me uuid := auth.uid(); mid uuid;
begin
  if public.centre_role(p_centre) is null and not public.is_admin() then raise exception 'You are not in this tutorial.'; end if;
  for mid in select id from public.centre_mocks where centre_id = p_centre loop perform public.centre_mock_finalize(mid); end loop;
  return coalesce((select json_agg(json_build_object(
      'id', m.id, 'title', m.title, 'mode', m.mode, 'minutes', m.minutes, 'n', m.n, 'subjects', m.subjects, 'source', m.source,
      'opens_at', m.opens_at, 'closes_at', m.closes_at, 'reveal', m.reveal, 'by', public.challenge_name(m.created_by), 'now', now(),
      'state', case when now() < m.opens_at then 'soon' when m.closes_at is not null and now() >= m.closes_at then 'closed' else 'open' end,
      'mine', (select json_build_object('started_at', a.started_at, 'deadline', a.deadline, 'submitted_at', a.submitted_at, 'score', a.score, 'total', a.total)
               from public.centre_mock_attempts a where a.mock_id = m.id and a.user_id = me),
      'sat', case when staff then (select count(*) from public.centre_mock_attempts a where a.mock_id = m.id and a.submitted_at is not null) end,
      'avg', case when staff then (select round(avg(a.score * 100.0 / nullif(a.total, 0))) from public.centre_mock_attempts a where a.mock_id = m.id and a.submitted_at is not null) end,
      'students', case when staff then (select count(*) from public.centre_members x where x.centre_id = m.centre_id and x.role = 'student') end,
      'prizes', to_jsonb(coalesce(m.prize_amounts, '{}')), 'prize_note', m.prize_note, 'prizes_settled', m.prizes_settled_at is not null,
      'winners', (select json_agg(json_build_object('rank', w.rank, 'name', w.username, 'amount', w.amount, 'status', w.status, 'me', w.user_id = me) order by w.rank)
                  from public.prize_payouts w where w.kind = 'centre' and w.mock_id = m.id))
    order by m.opens_at desc) from public.centre_mocks m where m.centre_id = p_centre), '[]'::json);
end $$;
grant execute on function public.centre_mock_list(uuid) to authenticated;

-- ---------- 37. TUTORIAL MANAGEMENT v2 (user, Dec 24) ----------
-- (1) JOIN APPROVAL: each tutorial chooses 'auto' (anyone with the student key joins at once, as before) or 'manual'
--     (the key only sends a request: the student sees "Awaiting approval" until the director or a tutor approves).
-- (2) TUTOR ACCESS KEY: a second, private key. Whoever enters it joins as a TUTOR (within the plan's tutor limit), so the
--     director no longer types tutors' emails. Only the director (and app admins) can see or change it.
-- (3) REMOVE + BLOCK: staff can remove a student; "remove and block" also stops that account joining again with the key
--     (for a leaked key). Directors can unblock.
-- (4) BRAND COLOUR: the tutorial's own colour (picked from its logo, or chosen) themes its space in the app.
-- (5) PLAN UPGRADE mid-year: pay only the difference for the time left, e.g. N1,000,000 -> N1,500,000 with half the year
--     left = N250,000. The end date stays the same; the bigger plan starts at once.
alter table public.centres add column if not exists join_mode text not null default 'auto';
do $$ begin
  alter table public.centres add constraint centres_join_mode_check check (join_mode in ('auto','manual'));
exception when duplicate_object then null; end $$;
alter table public.centres add column if not exists brand_color text;
do $$ begin
  alter table public.centres add constraint centres_brand_color_check check (brand_color is null or brand_color ~ '^#[0-9A-Fa-f]{6}$');
exception when duplicate_object then null; end $$;

create table if not exists public.centre_tutor_keys (
  centre_id uuid primary key references public.centres(id) on delete cascade,
  tutor_key text not null unique
);
alter table public.centre_tutor_keys enable row level security;
revoke all on public.centre_tutor_keys from anon, authenticated;

create table if not exists public.centre_join_requests (
  centre_id  uuid not null references public.centres(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (centre_id, user_id)
);
alter table public.centre_join_requests enable row level security;
drop policy if exists "see own requests, staff see theirs" on public.centre_join_requests;
create policy "see own requests, staff see theirs" on public.centre_join_requests for select to authenticated
  using (user_id = auth.uid() or public.is_admin() or public.is_centre_staff(centre_id));
drop policy if exists "cancel own request" on public.centre_join_requests;
create policy "cancel own request" on public.centre_join_requests for delete to authenticated using (user_id = auth.uid());
grant select, delete on public.centre_join_requests to authenticated;

create table if not exists public.centre_bans (
  centre_id uuid not null references public.centres(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  banned_at timestamptz not null default now(),
  banned_by uuid references auth.users(id) on delete set null,
  primary key (centre_id, user_id)
);
alter table public.centre_bans enable row level security;
drop policy if exists "staff see their blocked list" on public.centre_bans;
create policy "staff see their blocked list" on public.centre_bans for select to authenticated
  using (public.is_admin() or public.is_centre_staff(centre_id));
grant select on public.centre_bans to authenticated;

create or replace function public.is_centre_director(c uuid) returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or coalesce(public.centre_role(c) = 'director', false)
      or exists (select 1 from public.centres where id = c and director_id = auth.uid())
$$;

-- the core of joining, shared by the My Tutorial page and sign-up. Returns 'joined' | 'tutor' | 'pending' | 'member'.
drop function if exists public.centre_join_core(uuid, text);
create or replace function public.centre_join_core(p_user uuid, p_key text) returns table (r_result text, r_centre uuid, r_name text)
language plpgsql security definer set search_path = public as $$
declare c record; k text := upper(replace(trim(coalesce(p_key, '')), ' ', '')); is_tutor boolean := false; lim int; cur text;
begin
  select ce.* into c from public.centre_keys ck join public.centres ce on ce.id = ck.centre_id where upper(replace(ck.access_key, ' ', '')) = k;
  if not found then
    select ce.* into c from public.centre_tutor_keys tk join public.centres ce on ce.id = tk.centre_id where upper(replace(tk.tutor_key, ' ', '')) = k;
    if not found then raise exception 'That access key is not correct. Ask your tutorial for the right key.'; end if;
    is_tutor := true;
  end if;
  if not public.centre_active(c.id) then raise exception '% is not active on the app at the moment. Please tell your tutorial.', c.name; end if;
  if exists (select 1 from public.centre_bans b where b.centre_id = c.id and b.user_id = p_user) then
    raise exception 'You were removed from % and cannot join again with its key. Please speak to the tutorial.', c.name; end if;
  select m.role into cur from public.centre_members m where m.centre_id = c.id and m.user_id = p_user;
  if is_tutor then
    if cur in ('director','teacher') then return query select 'member'::text, c.id, c.name; return; end if;
    select max_staff into lim from public.centre_plans where code = c.plan;
    if lim is not null and (select count(*) from public.centre_members m where m.centre_id = c.id and m.role = 'teacher') >= lim then
      raise exception '% already has % tutors on its plan. The director can upgrade the plan to add more.', c.name, lim; end if;
    insert into public.centre_members (centre_id, user_id, role) values (c.id, p_user, 'teacher')
    on conflict (centre_id, user_id) do update set role = 'teacher';
    delete from public.centre_join_requests r where r.centre_id = c.id and r.user_id = p_user;
    insert into public.notices (user_id, kind, title, body)
    select m.user_id, 'centre', '👩‍🏫 New tutor joined ' || c.name, coalesce((select full_name from public.profiles where id = p_user), 'A new tutor') || ' joined with the tutor key.'
      from public.centre_members m where m.centre_id = c.id and m.role = 'director';
    return query select 'tutor'::text, c.id, c.name; return;
  end if;
  if cur is not null then return query select 'member'::text, c.id, c.name; return; end if;
  if c.join_mode = 'manual' then
    insert into public.centre_join_requests (centre_id, user_id) values (c.id, p_user) on conflict do nothing;
    if found then
      insert into public.notices (user_id, kind, title, body)
      select m.user_id, 'centre', '🙋 New student waiting: ' || c.name,
             coalesce((select full_name from public.profiles where id = p_user), 'A student') || ' asked to join. Open your tutorial > Students to approve.'
        from public.centre_members m where m.centre_id = c.id and m.role in ('director','teacher');
    end if;
    return query select 'pending'::text, c.id, c.name; return;
  end if;
  select max_students into lim from public.centre_plans where code = c.plan;
  if lim is not null and (public.centre_counts(c.id)).students >= lim then
    raise exception '% is full (% students on its plan). Please ask your tutorial to upgrade its plan.', c.name, lim; end if;
  insert into public.centre_members (centre_id, user_id, role) values (c.id, p_user, 'student');
  return query select 'joined'::text, c.id, c.name;
end $$;
revoke all on function public.centre_join_core(uuid, text) from public, anon, authenticated;

-- My Tutorial page (old one-argument form kept for older app versions)
create or replace function public.join_centre(p_key text) returns text
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  select * into r from public.centre_join_core(auth.uid(), p_key);
  return case r.r_result when 'pending' then 'PENDING:' || r.r_name when 'tutor' then 'TUTOR:' || r.r_name else r.r_name end;
end $$;
revoke all on function public.join_centre(text) from public, anon;
grant execute on function public.join_centre(text) to authenticated;

create or replace function public.join_centre(p_key text, p_centre uuid) returns text
language plpgsql security definer set search_path = public as $$
declare nm text; k text := upper(replace(trim(coalesce(p_key, '')), ' ', ''));
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  select name into nm from public.centres where id = p_centre;
  if nm is null then raise exception 'Choose your tutorial from the list'; end if;
  if not exists (select 1 from public.centre_keys where centre_id = p_centre and upper(replace(access_key, ' ', '')) = k)
     and not exists (select 1 from public.centre_tutor_keys where centre_id = p_centre and upper(replace(tutor_key, ' ', '')) = k) then
    raise exception 'That access key is not the key of %. Ask your tutorial for the right key.', nm; end if;
  return public.join_centre(p_key);
end $$;
revoke all on function public.join_centre(text, uuid) from public, anon;
grant execute on function public.join_centre(text, uuid) to authenticated;

-- sign-up: a wrong / full / blocked key never stops the sign-up; the new account gets a notice instead
create or replace function public.join_centre_at_signup(p_user uuid, p_key text) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if coalesce(trim(p_key), '') = '' then return; end if;
  begin
    select * into r from public.centre_join_core(p_user, p_key);
    if r.r_result = 'pending' then
      perform public.notify(p_user, 'centre', '⏳ Waiting for ' || r.r_name, 'Your request to join ' || r.r_name || ' was sent. You get its classes and Premium once the tutorial approves you.');
    elsif r.r_result = 'tutor' then
      perform public.notify(p_user, 'centre', '👩‍🏫 You are a tutor at ' || r.r_name, 'Open My Tutorial to enter its space, host live classes and set tests.');
    end if;
  exception when others then
    perform public.notify(p_user, 'centre', 'Tutorial key not accepted', regexp_replace(SQLERRM, '^.*?ERROR:\s*', '') || ' You can join later from the menu: My Tutorial.');
  end;
end $$;
revoke all on function public.join_centre_at_signup(uuid, text) from public, anon, authenticated;

create or replace function public.join_centre_at_signup(p_user uuid, p_key text, p_centre uuid) returns void
language plpgsql security definer set search_path = public as $$
declare nm text; k text := upper(replace(trim(coalesce(p_key, '')), ' ', ''));
begin
  if k = '' then return; end if;
  if p_centre is not null
     and not exists (select 1 from public.centre_keys where centre_id = p_centre and upper(replace(access_key, ' ', '')) = k)
     and not exists (select 1 from public.centre_tutor_keys where centre_id = p_centre and upper(replace(tutor_key, ' ', '')) = k) then
    select name into nm from public.centres where id = p_centre;
    perform public.notify(p_user, 'centre', 'Tutorial key not accepted',
      'The access key you typed when signing up is not the key of ' || coalesce(nm, 'the tutorial you chose') || '. Ask your tutorial for the right key, then join from the menu: My Tutorial.');
    return;
  end if;
  perform public.join_centre_at_signup(p_user, p_key);
end $$;
revoke all on function public.join_centre_at_signup(uuid, text, uuid) from public, anon, authenticated;

-- my pending requests (student side of "Awaiting approval")
create or replace function public.my_join_requests() returns table (centre_id uuid, name text, city text, logo_url text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.city, c.logo_url, r.created_at from public.centre_join_requests r join public.centres c on c.id = r.centre_id
   where r.user_id = auth.uid() order by r.created_at desc $$;
grant execute on function public.my_join_requests() to authenticated;

-- staff: waiting students, approve / reject (one or all)
create or replace function public.centre_join_list(p_centre uuid) returns table (user_id uuid, name text, email text, phone text, state text, school text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.is_centre_staff(p_centre)) then raise exception 'Only staff of this tutorial can see waiting students.'; end if;
  return query select r.user_id, coalesce(nullif(p.full_name, ''), p.email), p.email, p.phone, p.state, p.school, r.created_at
    from public.centre_join_requests r left join public.profiles p on p.id = r.user_id where r.centre_id = p_centre order by r.created_at;
end $$;
grant execute on function public.centre_join_list(uuid) to authenticated;

create or replace function public.decide_join_request(p_centre uuid, p_user uuid, p_approve boolean) returns text
language plpgsql security definer set search_path = public as $$
declare c record; lim int;
begin
  if not (public.is_admin() or public.is_centre_staff(p_centre)) then raise exception 'Only staff of this tutorial can approve students.'; end if;
  select * into c from public.centres where id = p_centre;
  if not exists (select 1 from public.centre_join_requests where centre_id = p_centre and user_id = p_user) then return 'gone'; end if;
  if p_approve then
    select max_students into lim from public.centre_plans where code = c.plan;
    if lim is not null and (public.centre_counts(p_centre)).students >= lim then
      raise exception '% is full (% students on its plan). Upgrade the plan to approve more students.', c.name, lim; end if;
    insert into public.centre_members (centre_id, user_id, role) values (p_centre, p_user, 'student') on conflict do nothing;   -- the members trigger tells the student
  else
    perform public.notify(p_user, 'centre', 'Request not approved', c.name || ' did not approve your request to join. If this is a mistake, please speak to the tutorial.');
  end if;
  delete from public.centre_join_requests where centre_id = p_centre and user_id = p_user;
  return case when p_approve then 'approved' else 'rejected' end;
end $$;
grant execute on function public.decide_join_request(uuid, uuid, boolean) to authenticated;

create or replace function public.approve_all_requests(p_centre uuid) returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not (public.is_admin() or public.is_centre_staff(p_centre)) then raise exception 'Only staff of this tutorial can approve students.'; end if;
  for r in select user_id from public.centre_join_requests where centre_id = p_centre order by created_at loop
    begin perform public.decide_join_request(p_centre, r.user_id, true); n := n + 1;
    exception when others then exit; end;   -- plan full: stop, the rest keep waiting
  end loop;
  return n;
end $$;
grant execute on function public.approve_all_requests(uuid) to authenticated;

-- director: settings
create or replace function public.set_centre_join_mode(p_centre uuid, p_mode text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_centre_director(p_centre) then raise exception 'Only the director can change how students join.'; end if;
  if p_mode not in ('auto','manual') then raise exception 'Unknown mode'; end if;
  update public.centres set join_mode = p_mode where id = p_centre;
end $$;
grant execute on function public.set_centre_join_mode(uuid, text) to authenticated;

create or replace function public.set_centre_brand(p_centre uuid, p_color text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_centre_director(p_centre) then raise exception 'Only the director can change the brand colour.'; end if;
  if p_color is not null and p_color !~ '^#[0-9A-Fa-f]{6}$' then raise exception 'Choose a colour like #1E4DB5'; end if;
  update public.centres set brand_color = upper(p_color) where id = p_centre;
end $$;
grant execute on function public.set_centre_brand(uuid, text) to authenticated;

create or replace function public.centre_tutor_key(p_centre uuid, p_new boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if not public.is_centre_director(p_centre) then raise exception 'Only the director can see the tutor key.'; end if;
  if p_new then delete from public.centre_tutor_keys where centre_id = p_centre; end if;
  select tutor_key into k from public.centre_tutor_keys where centre_id = p_centre;
  if k is null then
    loop
      k := 'T-' || public.new_centre_key();
      begin insert into public.centre_tutor_keys (centre_id, tutor_key) values (p_centre, k); exit;
      exception when unique_violation then null; end;
    end loop;
  end if;
  return k;
end $$;
grant execute on function public.centre_tutor_key(uuid, boolean) to authenticated;

-- staff: remove a member (tutors may remove students only; the director anyone but themself); optionally block
create or replace function public.remove_centre_member(p_centre uuid, p_user uuid, p_block boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare tr text; nm text;
begin
  select role into tr from public.centre_members where centre_id = p_centre and user_id = p_user;
  select name into nm from public.centres where id = p_centre;
  if tr = 'director' then raise exception 'The director cannot be removed.'; end if;
  if not (public.is_centre_director(p_centre) or (public.is_centre_staff(p_centre) and coalesce(tr, 'student') = 'student')) then
    raise exception 'Only the director can remove tutors; tutors can remove students.'; end if;
  if p_user = auth.uid() then raise exception 'Use Leave to leave a tutorial.'; end if;
  delete from public.centre_members where centre_id = p_centre and user_id = p_user;
  delete from public.centre_join_requests where centre_id = p_centre and user_id = p_user;
  if p_block then
    insert into public.centre_bans (centre_id, user_id, banned_by) values (p_centre, p_user, auth.uid()) on conflict do nothing;
  end if;
  -- the members trigger (section 9) tells them they were removed
end $$;
grant execute on function public.remove_centre_member(uuid, uuid, boolean) to authenticated;

create or replace function public.centre_blocked_list(p_centre uuid) returns table (user_id uuid, name text, email text, banned_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.is_centre_staff(p_centre)) then raise exception 'Staff only.'; end if;
  return query select b.user_id, coalesce(nullif(p.full_name, ''), p.email), p.email, b.banned_at
    from public.centre_bans b left join public.profiles p on p.id = b.user_id where b.centre_id = p_centre order by b.banned_at desc;
end $$;
grant execute on function public.centre_blocked_list(uuid) to authenticated;

create or replace function public.unblock_centre_member(p_centre uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_centre_director(p_centre) then raise exception 'Only the director can unblock.'; end if;
  delete from public.centre_bans where centre_id = p_centre and user_id = p_user;
end $$;
grant execute on function public.unblock_centre_member(uuid, uuid) to authenticated;

-- plan upgrade price: (new yearly price - current yearly price) x share of the paid year still left, rounded UP to N100
create or replace function public.centre_upgrade_quote(p_centre uuid, p_plan text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c record; cur record; nxt record; secs numeric; frac numeric; amt int;
begin
  if auth.role() <> 'service_role' and not public.is_centre_director(p_centre) then raise exception 'Only the director can upgrade the plan.'; end if;
  select * into c from public.centres where id = p_centre;
  if not found then raise exception 'Tutorial not found'; end if;
  select * into cur from public.centre_plans where code = c.plan;
  select * into nxt from public.centre_plans where code = p_plan and active;
  if nxt.code is null then raise exception 'That plan is not available.'; end if;
  if coalesce(nxt.price_naira, 0) <= coalesce(cur.price_naira, 0) then raise exception 'Choose a bigger plan than your current one (% plan).', coalesce(cur.name, c.plan); end if;
  if c.status <> 'active' or c.paid_until is null or c.paid_until <= now() then
    return jsonb_build_object('mode', 'renew', 'amount_naira', nxt.price_naira, 'to', nxt.code, 'to_name', nxt.name,
      'note', 'Your plan is not running now, so the new plan is bought for a full year.');
  end if;
  secs := extract(epoch from (c.paid_until - now()));
  frac := least(1, greatest(0, secs / (365.0 * 86400)));
  amt := greatest(100, (ceil(((nxt.price_naira - coalesce(cur.price_naira, 0)) * frac) / 100.0) * 100)::int);
  return jsonb_build_object('mode', 'upgrade', 'amount_naira', amt, 'days_left', ceil(secs / 86400)::int, 'share', round(frac, 4),
    'from', c.plan, 'from_name', cur.name, 'from_price', cur.price_naira, 'to', nxt.code, 'to_name', nxt.name, 'to_price', nxt.price_naira, 'ends', c.paid_until);
end $$;
grant execute on function public.centre_upgrade_quote(uuid, text) to authenticated, service_role;

-- payments may now be upgrades
alter table public.payments drop constraint if exists payments_purpose_check;
alter table public.payments add constraint payments_purpose_check check (purpose in ('premium','centre','upgrade'));

create or replace function public.apply_payment(p_reference text) returns text
language plpgsql security definer set search_path = public as $$
declare p record; c record; v_until timestamptz; pl text;
begin
  select * into p from public.payments where reference = p_reference for update;
  if not found then raise exception 'Payment % not found', p_reference; end if;
  if p.status = 'success' then return 'already applied'; end if;
  if p.purpose = 'premium' then
    update public.profiles
       set premium_until = greatest(coalesce(premium_until, now()), now()) + interval '1 year'
     where id = p.user_id
     returning premium_until into v_until;
  elsif p.purpose = 'upgrade' then
    -- the bigger plan starts now; the end date does not change
    update public.centres set plan = coalesce(p.plan, plan) where id = p.centre_id returning paid_until, name into v_until, pl;
    if not found then raise exception 'Tutorial not found for payment %', p_reference; end if;
    insert into public.notices (user_id, kind, title, body)
    select m.user_id, 'centre', '⬆️ ' || pl || ' upgraded', 'Your tutorial is now on the ' || coalesce((select name from public.centre_plans where code = p.plan), p.plan) || ' plan until ' || public.nice_date(v_until) || '.'
      from public.centre_members m where m.centre_id = p.centre_id and m.role in ('director','teacher');
  else
    select * into c from public.centres where id = p.centre_id for update;
    if not found then raise exception 'Tutorial not found for payment %', p_reference; end if;
    update public.centres
       set paid_until = greatest(coalesce(paid_until, now()), now()) + interval '1 year',
           plan = coalesce(p.plan, plan),
           status = case when status = 'pending' then 'active' else status end
     where id = p.centre_id
     returning paid_until into v_until;
    insert into public.centre_keys (centre_id, access_key) values (p.centre_id, public.new_centre_key()) on conflict (centre_id) do nothing;
    if c.director_id is not null then
      insert into public.centre_members (centre_id, user_id, role) values (p.centre_id, c.director_id, 'director')
      on conflict (centre_id, user_id) do update set role = 'director';
    end if;
  end if;
  update public.payments set status = 'success', paid_at = coalesce(paid_at, now()), valid_until = v_until where id = p.id;
  return 'applied';
end $$;
revoke all on function public.apply_payment(text) from public, anon, authenticated;
grant execute on function public.apply_payment(text) to service_role;

-- my centres: + brand colour, join mode, waiting students (staff)
drop function if exists public.my_centres();
create function public.my_centres()
returns table (centre_id uuid, name text, city text, role text, status text, paid_until timestamptz, active boolean,
               plan text, plan_name text, max_staff int, max_students int, staff_count int, student_count int, logo_url text,
               brand_color text, join_mode text, waiting int)
language sql stable security definer set search_path = public as $$
  with mine as (
    select c.id, m.role from public.centre_members m join public.centres c on c.id = m.centre_id where m.user_id = auth.uid()
    union
    select c.id, 'director' from public.centres c
    where c.director_id = auth.uid() and not exists (select 1 from public.centre_members m where m.centre_id = c.id and m.user_id = auth.uid())
  )
  select c.id, c.name, c.city, mine.role, c.status, c.paid_until, public.centre_active(c.id),
         c.plan, p.name, p.max_staff, p.max_students, (public.centre_counts(c.id)).staff, (public.centre_counts(c.id)).students, c.logo_url,
         c.brand_color, c.join_mode,
         case when mine.role in ('director','teacher') then (select count(*)::int from public.centre_join_requests r where r.centre_id = c.id) else 0 end
  from mine join public.centres c on c.id = mine.id left join public.centre_plans p on p.code = c.plan
  order by c.name
$$;
grant execute on function public.my_centres() to authenticated;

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

-- ---------- 39. BOOK TEXT READER (user, Dec 28) ----------
-- Set texts as clean typed text, one chapter per row, read on /read (contents) and /read/chapter (one chapter per page).
-- Only signed-in users can read them (no copy in the public website files). Staff (teacher/admin/super_admin) can add or fix text.
-- The text of each book is loaded by its own file, e.g. WOUNDS-TO-WINGS-TEXT.sql.
create table if not exists public.book_chapters (
  slug       text not null,              -- e.g. 'wounds-to-wings' (same slug as the question bank)
  no         int  not null,              -- 0 = front pages, 1.. = chapters, last = back pages
  title      text not null,
  body       text not null,              -- paragraphs separated by a blank line; '* * *' = scene break
  words      int  not null default 0,
  updated_at timestamptz not null default now(),
  primary key (slug, no)
);
alter table public.book_chapters enable row level security;
drop policy if exists "signed-in users read books" on public.book_chapters;
create policy "signed-in users read books" on public.book_chapters for select to authenticated using (true);
drop policy if exists "staff edit books" on public.book_chapters;
create policy "staff edit books" on public.book_chapters for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.book_chapters from anon;
grant select, insert, update, delete on public.book_chapters to authenticated;

-- contents of a book without the chapter text (fast list)
create or replace function public.book_toc(p_slug text) returns table (no int, title text, words int)
language sql stable security invoker set search_path = public as $$
  select no, title, words from public.book_chapters where slug = p_slug order by no $$;
revoke all on function public.book_toc(text) from public, anon;
grant execute on function public.book_toc(text) to authenticated;

-- ---------- 40. WHO IS ONLINE + GAMES ACTIVITY (user, Dec 29) ----------
-- presence: the app says "I am here, doing X" about once a minute while it is open (ping_presence).
-- Community > Online shows how many people are online now, the student first, then up to 100 others.
create table if not exists public.presence (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  activity text not null default '',
  seen_at  timestamptz not null default now()
);
create index if not exists presence_seen_idx on public.presence (seen_at desc);
alter table public.presence enable row level security;
revoke all on public.presence from anon, authenticated;     -- read only through who_is_online()

create or replace function public.ping_presence(p_activity text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  insert into public.presence (user_id, activity, seen_at) values (auth.uid(), left(coalesce(p_activity, ''), 60), now())
  on conflict (user_id) do update set activity = excluded.activity, seen_at = now();
end $$;
revoke all on function public.ping_presence(text) from public, anon;
grant execute on function public.ping_presence(text) to authenticated;

-- online = seen in the last 2 minutes. Others seen in the last 24 hours are listed after them ("3 min ago").
create or replace function public.who_is_online(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = public as $$
  with p as (
    select pr.user_id, pr.activity, pr.seen_at, coalesce(nullif(trim(f.full_name), ''), 'Student') as name,
           f.role, (pr.seen_at > now() - interval '2 minutes') as online
    from public.presence pr join public.profiles f on f.id = pr.user_id
    where pr.seen_at > now() - interval '24 hours'
  )
  select jsonb_build_object(
    'online', (select count(*) from p where online),
    'me', (select to_jsonb(x) from (select user_id = auth.uid() as me, name, activity, seen_at, online, role from p where user_id = auth.uid()) x),
    'people', coalesce((select jsonb_agg(to_jsonb(x) order by x.online desc, x.seen_at desc) from (
        select name, activity, seen_at, online, role from p where user_id <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
        order by online desc, seen_at desc limit greatest(1, least(coalesce(p_limit, 100), 200))) x), '[]'::jsonb)
  ) where auth.uid() is not null $$;
revoke all on function public.who_is_online(int) from public, anon;
grant execute on function public.who_is_online(int) to authenticated;

-- games activity: every visit and every play, Premium students too (game_plays only counts free plays)
create table if not exists public.game_log (
  user_id uuid not null references auth.users(id) on delete cascade,
  game    text not null,
  day     date not null,
  visits  int  not null default 0,
  plays   int  not null default 0,
  primary key (user_id, game, day)
);
create index if not exists game_log_day_idx on public.game_log (day);
alter table public.game_log enable row level security;
revoke all on public.game_log from anon, authenticated;

create or replace function public.log_game(p_game text, p_kind text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or p_kind not in ('visit', 'play') then return; end if;
  if p_game !~ '^[a-z_-]{2,20}$' then return; end if;
  insert into public.game_log as g (user_id, game, day, visits, plays)
  values (auth.uid(), p_game, public.lagos_today(), (p_kind = 'visit')::int, (p_kind = 'play')::int)
  on conflict (user_id, game, day) do update set visits = g.visits + (p_kind = 'visit')::int, plays = g.plays + (p_kind = 'play')::int;
end $$;
revoke all on function public.log_game(text, text) from public, anon;
grant execute on function public.log_game(text, text) to authenticated;

-- staff report: one student (p_user) or everybody (p_user null), last p_days days
create or replace function public.admin_game_report(p_user uuid default null, p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare n int := greatest(1, least(coalesce(p_days, 30), 365)); t date := public.lagos_today();
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  return (
    with g as (select * from public.game_log where (p_user is null or user_id = p_user) and day > t - n)
    select jsonb_build_object(
      'days', n,
      'visits', coalesce((select sum(visits) from g), 0),
      'plays', coalesce((select sum(plays) from g), 0),
      'players', (select count(distinct user_id) from g where plays > 0),
      'daysPlayed', (select count(distinct day) from g where plays > 0),
      'last', (select max(day) from g where plays > 0 or visits > 0),
      'allTimePlays', coalesce((select sum(plays) from public.game_log where p_user is null or user_id = p_user), 0),
      'games', coalesce((select jsonb_agg(x order by x.plays desc, x.visits desc) from (
          select game, sum(visits) as visits, sum(plays) as plays, count(distinct user_id) as players, max(day) as last
          from g group by game) x), '[]'::jsonb),
      'series', (select jsonb_agg(jsonb_build_object('day', d::date, 'plays', coalesce((select sum(plays) from g where g.day = d::date), 0)) order by d)
                 from generate_series(t - (least(n, 30) - 1), t, interval '1 day') d)
    ));
end $$;
revoke all on function public.admin_game_report(uuid, int) from public, anon;
grant execute on function public.admin_game_report(uuid, int) to authenticated;
delete from public.presence where seen_at < now() - interval '30 days';

-- ---------- 41. REFER & EARN: 20% COMMISSION (user, Dec 29) ----------
-- When a student who joined with someone's invite code buys Premium (Paystack or Google Play, both finish in
-- apply_payment, which marks the payment 'success'), the inviter earns 20% of what was paid. Commissions are paid
-- out by the admin to the bank account the inviter saves on /referrals (Admin > Referrals marks them paid).
create table if not exists public.payout_accounts (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  bank_name      text not null,
  account_number text not null check (account_number ~ '^[0-9]{10}$'),
  account_name   text not null,
  updated_at     timestamptz not null default now()
);
alter table public.payout_accounts enable row level security;
revoke all on public.payout_accounts from anon, authenticated;

create table if not exists public.referral_commissions (
  id            uuid primary key default gen_random_uuid(),
  referrer_id   uuid references auth.users(id) on delete set null,
  invitee_id    uuid references auth.users(id) on delete set null,
  payment_id    uuid unique references public.payments(id) on delete set null,
  paid_naira    int  not null,
  rate          numeric not null default 0.20,
  amount_naira  int  not null,
  status        text not null default 'pending' check (status in ('pending','paid','cancelled')),
  paid_at       timestamptz,
  paid_ref      text,
  created_at    timestamptz not null default now()
);
create index if not exists referral_commissions_referrer_idx on public.referral_commissions (referrer_id, created_at desc);
alter table public.referral_commissions enable row level security;
revoke all on public.referral_commissions from anon, authenticated;

create or replace function public.referral_commission_rate() returns numeric language sql immutable as $$ select 0.20::numeric $$;

create or replace function public.pay_referral_commission() returns trigger
language plpgsql security definer set search_path = public as $$
declare ref uuid; who text; paid int; amt int;
begin
  if new.status <> 'success' or old.status = 'success' or new.purpose <> 'premium' or new.user_id is null then return new; end if;
  select referred_by, coalesce(nullif(full_name, ''), 'Your friend') into ref, who from public.profiles where id = new.user_id;
  if ref is null or ref = new.user_id then return new; end if;
  paid := (new.amount_kobo / 100)::int;
  amt := floor(paid * public.referral_commission_rate())::int;
  if amt <= 0 then return new; end if;
  insert into public.referral_commissions (referrer_id, invitee_id, payment_id, paid_naira, rate, amount_naira)
  values (ref, new.user_id, new.id, paid, public.referral_commission_rate(), amt)
  on conflict (payment_id) do nothing;
  if found then
    perform public.notify(ref, 'referral_commission', '💰 You earned ₦' || to_char(amt, 'FM999,999,990') || '!',
      who || ' bought Premium with your invite, so you earned a ' || round(public.referral_commission_rate() * 100) || '% commission. '
      || case when exists(select 1 from public.payout_accounts where user_id = ref) then 'We will pay it to your saved bank account.'
              else 'Open Menu > Refer & Earn and add your bank account so we can pay you.' end);
  end if;
  return new;
end $$;
revoke all on function public.pay_referral_commission() from public, anon, authenticated;
drop trigger if exists payments_referral_commission on public.payments;
create trigger payments_referral_commission after update of status on public.payments
  for each row execute function public.pay_referral_commission();

-- the student's Refer & Earn page
create or replace function public.my_referrals() returns jsonb
language plpgsql security definer set search_path = public as $$
declare base jsonb;
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  base := public.my_referral();            -- makes the invite code if there is none yet
  return base || jsonb_build_object(
    'rate', public.referral_commission_rate(),
    'earned',  coalesce((select sum(amount_naira) from public.referral_commissions where referrer_id = auth.uid() and status <> 'cancelled'), 0),
    'pending', coalesce((select sum(amount_naira) from public.referral_commissions where referrer_id = auth.uid() and status = 'pending'), 0),
    'paidOut', coalesce((select sum(amount_naira) from public.referral_commissions where referrer_id = auth.uid() and status = 'paid'), 0),
    'account', (select jsonb_build_object('bank', bank_name, 'number', account_number, 'name', account_name) from public.payout_accounts where user_id = auth.uid()),
    'invitees', coalesce((select jsonb_agg(x order by x.joined desc) from (
        select coalesce(nullif(p.full_name, ''), 'Student') as name, p.created_at as joined, p.referral_rewarded as tested,
               case when exists(select 1 from public.payments y where y.user_id = p.id and y.purpose = 'premium' and y.status = 'success' and y.valid_until > now()) then 'premium'
                    when p.premium_until > now() then 'bonus' else 'free' end as plan,
               p.premium_until,
               coalesce((select sum(amount_naira) from public.referral_commissions c where c.invitee_id = p.id and c.referrer_id = auth.uid() and c.status <> 'cancelled'), 0) as earned
        from public.profiles p where p.referred_by = auth.uid() limit 500) x), '[]'::jsonb),
    'commissions', coalesce((select jsonb_agg(jsonb_build_object('amount', c.amount_naira, 'paid', c.paid_naira, 'status', c.status, 'at', c.created_at, 'paid_at', c.paid_at,
                    'name', coalesce((select nullif(full_name, '') from public.profiles where id = c.invitee_id), 'Student')) order by c.created_at desc)
                   from public.referral_commissions c where c.referrer_id = auth.uid()), '[]'::jsonb)
  );
end $$;
revoke all on function public.my_referrals() from public, anon;
grant execute on function public.my_referrals() to authenticated;

create or replace function public.save_payout_account(p_bank text, p_account text, p_name text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first'; end if;
  if coalesce(trim(p_bank), '') = '' or coalesce(trim(p_name), '') = '' or coalesce(p_account, '') !~ '^[0-9]{10}$' then
    raise exception 'Enter your bank name, your 10-digit account number and the account name';
  end if;
  insert into public.payout_accounts (user_id, bank_name, account_number, account_name, updated_at)
  values (auth.uid(), left(trim(p_bank), 80), p_account, left(trim(p_name), 120), now())
  on conflict (user_id) do update set bank_name = excluded.bank_name, account_number = excluded.account_number, account_name = excluded.account_name, updated_at = now();
end $$;
revoke all on function public.save_payout_account(text, text, text) from public, anon;
grant execute on function public.save_payout_account(text, text, text) to authenticated;

-- admin: commissions with the referrer's bank details; mark paid / cancel
create or replace function public.admin_referral_commissions(p_status text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return jsonb_build_object(
    'pending', coalesce((select sum(amount_naira) from public.referral_commissions where status = 'pending'), 0),
    'paid',    coalesce((select sum(amount_naira) from public.referral_commissions where status = 'paid'), 0),
    'rows', coalesce((select jsonb_agg(x order by x.created_at desc) from (
      select c.id, c.amount_naira, c.paid_naira, c.status, c.created_at, c.paid_at, c.paid_ref,
             r.full_name as referrer, r.email as referrer_email, i.full_name as invitee,
             a.bank_name, a.account_number, a.account_name
      from public.referral_commissions c
      left join public.profiles r on r.id = c.referrer_id
      left join public.profiles i on i.id = c.invitee_id
      left join public.payout_accounts a on a.user_id = c.referrer_id
      where p_status is null or c.status = p_status
      limit 500) x), '[]'::jsonb));
end $$;
revoke all on function public.admin_referral_commissions(text) from public, anon;
grant execute on function public.admin_referral_commissions(text) to authenticated;

create or replace function public.admin_mark_commission(p_id uuid, p_status text, p_ref text default null) returns void
language plpgsql security definer set search_path = public as $$
declare c record;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if p_status not in ('pending','paid','cancelled') then raise exception 'Unknown status'; end if;
  update public.referral_commissions set status = p_status, paid_ref = case when p_status = 'paid' then left(coalesce(p_ref, ''), 80) else paid_ref end,
         paid_at = case when p_status = 'paid' then now() else null end
   where id = p_id returning * into c;
  if c.id is null then raise exception 'Commission not found'; end if;
  if p_status = 'paid' then
    perform public.notify(c.referrer_id, 'referral_commission', '✅ Commission paid: ₦' || to_char(c.amount_naira, 'FM999,999,990'),
      'Your referral commission has been sent to your bank account' || coalesce(' (ref ' || nullif(p_ref, '') || ')', '') || '. Thank you for sharing Erudite TestHub!');
  end if;
end $$;
revoke all on function public.admin_mark_commission(uuid, text, text) from public, anon;
grant execute on function public.admin_mark_commission(uuid, text, text) to authenticated;

-- ---------- 42. TUTORIAL SELF-ENROLMENT (user, Dec 29) ----------
-- A student who does not attend a tutorial yet can pick it from the list and ENROL themselves: they see the fee the
-- director set, pay online (Paystack, purpose 'enrol'), and are added as a student straight away (no key needed).
-- The money comes to Erudite Elite Tutors' Paystack account; Admin > Payments > Tutorial enrolments shows what is owed
-- to each tutorial, and the admin marks each one paid after sending it to the tutorial.
alter table public.centres add column if not exists enrol_open boolean not null default false;
alter table public.centres add column if not exists enrol_fee_naira int;
alter table public.centres add column if not exists enrol_note text;
alter table public.payments drop constraint if exists payments_purpose_check;
alter table public.payments add constraint payments_purpose_check check (purpose in ('premium','centre','upgrade','enrol'));

create table if not exists public.centre_enrolments (
  id          uuid primary key default gen_random_uuid(),
  centre_id   uuid references public.centres(id) on delete set null,
  user_id     uuid references auth.users(id) on delete set null,
  payment_id  uuid unique references public.payments(id) on delete set null,
  fee_naira   int not null,
  payout      text not null default 'owed' check (payout in ('owed','paid','refunded')),
  payout_at   timestamptz,
  payout_ref  text,
  created_at  timestamptz not null default now()
);
create index if not exists centre_enrolments_centre_idx on public.centre_enrolments (centre_id, created_at desc);
alter table public.centre_enrolments enable row level security;
revoke all on public.centre_enrolments from anon, authenticated;

-- director: switch self-enrolment on/off and set the fee
create or replace function public.set_centre_enrolment(p_centre uuid, p_open boolean, p_fee int, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin() or exists (select 1 from public.centre_members where centre_id = p_centre and user_id = auth.uid() and role = 'director')) then
    raise exception 'Only the director can change self-enrolment'; end if;
  if p_open and coalesce(p_fee, 0) < 100 then raise exception 'Set a fee of at least N100 before opening self-enrolment'; end if;
  if coalesce(p_fee, 0) > 5000000 then raise exception 'That fee is too high'; end if;
  update public.centres set enrol_open = coalesce(p_open, false), enrol_fee_naira = nullif(p_fee, 0), enrol_note = left(nullif(trim(coalesce(p_note, '')), ''), 300)
   where id = p_centre;
end $$;
revoke all on function public.set_centre_enrolment(uuid, boolean, int, text) from public, anon;
grant execute on function public.set_centre_enrolment(uuid, boolean, int, text) to authenticated;

-- anyone signed in: the self-enrolment offer of one tutorial (for the Join screen)
create or replace function public.centre_enrol_info(p_centre uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('open', c.enrol_open and c.enrol_fee_naira > 0 and public.centre_active(c.id), 'enabled', c.enrol_open, 'fee', c.enrol_fee_naira, 'note', c.enrol_note, 'name', c.name,
         'member', exists (select 1 from public.centre_members m where m.centre_id = c.id and m.user_id = auth.uid()),
         'full', coalesce((select max_students from public.centre_plans where code = c.plan) <= (public.centre_counts(c.id)).students, false))
  from public.centres c where c.id = p_centre and auth.uid() is not null $$;
revoke all on function public.centre_enrol_info(uuid) from public, anon;
grant execute on function public.centre_enrol_info(uuid) to authenticated;

-- after a successful 'enrol' payment (called by apply_payment below)
create or replace function public.apply_enrolment(p_payment uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare p record; c record;
begin
  select * into p from public.payments where id = p_payment;
  select * into c from public.centres where id = p.centre_id;
  if c.id is null then raise exception 'Tutorial not found for payment %', p.reference; end if;
  insert into public.centre_members (centre_id, user_id, role) values (c.id, p.user_id, 'student') on conflict (centre_id, user_id) do nothing;
  delete from public.centre_join_requests where centre_id = c.id and user_id = p.user_id;
  delete from public.centre_bans where centre_id = c.id and user_id = p.user_id;
  insert into public.centre_enrolments (centre_id, user_id, payment_id, fee_naira) values (c.id, p.user_id, p.id, (p.amount_kobo / 100)::int)
  on conflict (payment_id) do nothing;
  perform public.notify(p.user_id, 'centre', '🎉 You are enrolled in ' || c.name, 'Your payment was received. Open Menu > My Tutorial to see its live classes, recordings and tests.');
  insert into public.notices (user_id, kind, title, body)
  select m.user_id, 'centre', '💳 New paid enrolment: ' || c.name,
         coalesce((select nullif(full_name, '') from public.profiles where id = p.user_id), 'A student') || ' enrolled themselves and paid N' || to_char((p.amount_kobo / 100)::int, 'FM999,999,990') || '. Erudite Elite Tutors will send you the fee.'
    from public.centre_members m where m.centre_id = c.id and m.role = 'director';
  return c.paid_until;
end $$;
revoke all on function public.apply_enrolment(uuid) from public, anon, authenticated;

-- apply_payment again, with the 'enrol' case added (everything else exactly as in section 37)
create or replace function public.apply_payment(p_reference text) returns text
language plpgsql security definer set search_path = public as $$
declare p record; c record; v_until timestamptz; pl text;
begin
  select * into p from public.payments where reference = p_reference for update;
  if not found then raise exception 'Payment % not found', p_reference; end if;
  if p.status = 'success' then return 'already applied'; end if;
  if p.purpose = 'premium' then
    update public.profiles
       set premium_until = greatest(coalesce(premium_until, now()), now()) + interval '1 year'
     where id = p.user_id
     returning premium_until into v_until;
  elsif p.purpose = 'enrol' then
    v_until := public.apply_enrolment(p.id);
  elsif p.purpose = 'upgrade' then
    -- the bigger plan starts now; the end date does not change
    update public.centres set plan = coalesce(p.plan, plan) where id = p.centre_id returning paid_until, name into v_until, pl;
    if not found then raise exception 'Tutorial not found for payment %', p_reference; end if;
    insert into public.notices (user_id, kind, title, body)
    select m.user_id, 'centre', '⬆️ ' || pl || ' upgraded', 'Your tutorial is now on the ' || coalesce((select name from public.centre_plans where code = p.plan), p.plan) || ' plan until ' || public.nice_date(v_until) || '.'
      from public.centre_members m where m.centre_id = p.centre_id and m.role in ('director','teacher');
  else
    select * into c from public.centres where id = p.centre_id for update;
    if not found then raise exception 'Tutorial not found for payment %', p_reference; end if;
    update public.centres
       set paid_until = greatest(coalesce(paid_until, now()), now()) + interval '1 year',
           plan = coalesce(p.plan, plan),
           status = case when status = 'pending' then 'active' else status end
     where id = p.centre_id
     returning paid_until into v_until;
    insert into public.centre_keys (centre_id, access_key) values (p.centre_id, public.new_centre_key()) on conflict (centre_id) do nothing;
    if c.director_id is not null then
      insert into public.centre_members (centre_id, user_id, role) values (p.centre_id, c.director_id, 'director')
      on conflict (centre_id, user_id) do update set role = 'director';
    end if;
  end if;
  update public.payments set status = 'success', paid_at = coalesce(paid_at, now()), valid_until = v_until where id = p.id;
  return 'applied';
end $$;
revoke all on function public.apply_payment(text) from public, anon, authenticated;
grant execute on function public.apply_payment(text) to service_role;

-- director: the students who enrolled themselves (and whether Erudite has sent the fee)
create or replace function public.centre_enrolment_list(p_centre uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_admin() or exists (select 1 from public.centre_members where centre_id = p_centre and user_id = auth.uid() and role in ('director','teacher'))) then
    raise exception 'Staff of this tutorial only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(nullif(p.full_name, ''), 'Student'), 'fee', e.fee_naira, 'at', e.created_at, 'payout', e.payout, 'payout_at', e.payout_at) order by e.created_at desc)
    from public.centre_enrolments e left join public.profiles p on p.id = e.user_id where e.centre_id = p_centre), '[]'::jsonb);
end $$;
revoke all on function public.centre_enrolment_list(uuid) from public, anon;
grant execute on function public.centre_enrolment_list(uuid) to authenticated;

-- admin: every self-enrolment, grouped view data, mark sent to the tutorial
create or replace function public.admin_enrolments(p_payout text default 'owed') returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return jsonb_build_object(
    'owed', coalesce((select sum(fee_naira) from public.centre_enrolments where payout = 'owed'), 0),
    'paid', coalesce((select sum(fee_naira) from public.centre_enrolments where payout = 'paid'), 0),
    'rows', coalesce((select jsonb_agg(x order by x.created_at desc) from (
      select e.id, e.fee_naira, e.payout, e.payout_at, e.payout_ref, e.created_at, c.name as centre, c.phone as centre_phone,
             coalesce(nullif(s.full_name, ''), s.email) as student,
             (select coalesce(nullif(d.full_name, ''), d.email) from public.profiles d where d.id = c.director_id) as director
      from public.centre_enrolments e left join public.centres c on c.id = e.centre_id left join public.profiles s on s.id = e.user_id
      where p_payout is null or e.payout = p_payout limit 500) x), '[]'::jsonb));
end $$;
revoke all on function public.admin_enrolments(text) from public, anon;
grant execute on function public.admin_enrolments(text) to authenticated;

create or replace function public.admin_mark_enrolment(p_id uuid, p_payout text, p_ref text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if p_payout not in ('owed','paid','refunded') then raise exception 'Unknown status'; end if;
  update public.centre_enrolments set payout = p_payout, payout_at = case when p_payout = 'owed' then null else now() end,
         payout_ref = case when p_payout = 'owed' then null else left(coalesce(p_ref, ''), 80) end where id = p_id;
  if not found then raise exception 'Enrolment not found'; end if;
end $$;
revoke all on function public.admin_mark_enrolment(uuid, text, text) from public, anon;
grant execute on function public.admin_mark_enrolment(uuid, text, text) to authenticated;


notify pgrst, 'reload schema';
