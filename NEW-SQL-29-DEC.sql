-- Erudite TestHub: NEW SQL, 29 December (sections 40, 41, 42 of supabase-setup.sql).
-- Run ONCE in Supabase > SQL Editor > New query > paste all > Run. Safe to run again.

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
