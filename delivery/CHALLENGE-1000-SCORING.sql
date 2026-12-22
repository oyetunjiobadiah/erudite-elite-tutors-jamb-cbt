-- =====================================================================
-- Erudite TestHub: CHALLENGE A FRIEND for 1,000 players + new scoring (Dec 19)
-- Run ONCE in Supabase -> SQL Editor -> New query -> paste all -> Run. Safe to run again.
-- * Up to 1,000 players per code; questions are broadcast so every phone shows them at the same moment.
-- * 4+ players: 1st / 2nd / 3rd correct = 10 / 7.5 / 5 points. 2-3 players: 1st correct = 10.
-- * Old challenge scores are multiplied by 10 (1 round = 10 points) so the leaderboard stays fair.
-- (This is section 29 of supabase-setup.sql; the full file already contains it.)
-- =====================================================================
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


notify pgrst, 'reload schema';
