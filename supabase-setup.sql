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
-- ---------- 17. 7-DAY FREE PREMIUM TRIAL for every student (Dec 13) ----------
-- New accounts get Premium for 7 days (premium_until = trial_until = sign-up + 7 days). After that it ends and they pay.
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
      perform public.notify(new.id, 'premium', '🎁 You have 7 days of FREE Premium!',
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

-- existing students: one 7-day trial each, given once (flag in app_meta)
do $$ begin
  if not exists (select 1 from public.app_meta where key = 'trial_backfill_v1') then
    update public.profiles p set trial_until = now() + interval '7 days', premium_until = now() + interval '7 days'
     where p.role = 'student' and p.premium_until is null and p.trial_until is null
       and not exists (select 1 from public.payments pay where pay.user_id = p.id and pay.status = 'success');
    insert into public.app_meta (key, value) values ('trial_backfill_v1', now()::text);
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

-- sign-up: the new account gets the 7-day trial; the chosen tutorial (centre_id) + key are checked together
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
          now() + interval '7 days', now() + interval '7 days')
  on conflict (id) do nothing;
  if found then
    begin
      perform public.notify(new.id, 'premium', '🎁 Welcome! You have 7 days of FREE Premium',
        'Enjoy everything in the app until ' || public.nice_date(now() + interval '7 days') || ': all lesson notes, flashcards, Teach Mode and Premium practice. After that, get Premium for a year (menu: Get Premium) to keep it.');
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
