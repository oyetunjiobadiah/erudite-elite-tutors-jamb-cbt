-- Erudite TestHub: book text reader table (section 39 of supabase-setup.sql). Run once in Supabase > SQL Editor.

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

notify pgrst, 'reload schema';
