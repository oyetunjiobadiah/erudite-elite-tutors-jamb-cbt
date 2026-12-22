-- =====================================================================
-- Erudite TestHub update (Dec 22): 1-MONTH FREE TRIAL + TUTORIAL CLASSROOM
-- Run ONCE in Supabase -> SQL Editor -> New query -> paste ALL of this -> Run. Safe to run again.
--  * New accounts get 30 days of free Premium (was 7). Students who joined in the last 30 days and never paid
--    get their trial stretched to 30 days from their sign-up date (once).
--  * My Tutorial > Open classroom: assignments (hand-in + marking), mock tests set by tutors, leaderboard, overview.
--  (Same as sections 17, the sign-up function and 33 of supabase-setup.sql; the full file already has them.)
-- =====================================================================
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


-- sign-up: 30-day trial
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


notify pgrst, 'reload schema';
