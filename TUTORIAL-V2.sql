-- Erudite TestHub: TUTORIAL MANAGEMENT v2 (section 37 of supabase-setup.sql). Run once in Supabase > SQL Editor. Safe to run again.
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



notify pgrst, 'reload schema';
