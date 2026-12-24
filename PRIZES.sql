-- Erudite TestHub: MONTHLY CASH PRIZES + PRIZES ON TUTORIAL TESTS (sections 35 and 36 of supabase-setup.sql)
-- Run this once in Supabase > SQL Editor > New query > Run. Safe to run again.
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


notify pgrst, 'reload schema';
