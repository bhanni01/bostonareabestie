-- Migration 005: gender, pronouns, an always-current age, and removal of the
-- photo + selfie face check (migration 004).
-- Paste the whole file into Supabase > SQL Editor and click Run.
-- Safe to run twice, and safe if 004 never ran. Every line is under 90 characters.
--
-- Run this BEFORE deploying the signup chat that asks for gender and pronouns.
-- Until it runs, PostgREST rejects the new columns (PGRST204) and signups fail.
--
-- Keep the values in sync with genderOptions and pronounOptions in
-- src/content/signup.ts. Rows from before this migration stay null.
--
-- SQL can't delete Storage files. Empty and delete the "face-checks" bucket in
-- Supabase > Storage by hand (docs/DATABASE.md).

begin;

-- 1. Gender and pronouns.
alter table public.signups
  add column if not exists gender text
    check (gender in ('woman', 'man', 'nonbinary')),
  add column if not exists pronouns text
    check (pronouns in ('she_her', 'he_him', 'they_them', 'she_they',
      'he_they', 'name_only'));

-- 2. Remove the face check. The view goes first because it lists every
-- signups column, face_checked_at included.
drop view if exists public.signups_with_age;

drop function if exists public.create_face_check(text, text);
drop function if exists public.get_face_check(text);
drop function if exists public.consent_face_check(bigint);
drop function if exists public.set_face_check_photo(bigint, smallint);
drop function if exists public.start_face_challenge(bigint, text, text[]);
drop function if exists public.consume_face_challenge(bigint, text);
drop function if exists
  public.save_face_result(bigint, smallint, smallint, text, real, text);
drop function if exists public.face_files_due(integer);
drop function if exists public.mark_face_files_deleted(bigint[], text);
drop function if exists public.decide_face_check(bigint, boolean);
drop table if exists public.face_checks;

alter table public.signups drop column if exists face_checked_at;

-- 3. Age is not stored: a stored number goes stale on every birthday. This view
-- works it out from birth_date each time you look, in Boston's date.
-- Supabase > Table Editor lists it next to the tables as "signups_with_age".
-- age comes first so columns added to signups later can be appended here.
create view public.signups_with_age
with (security_invoker = true) as
select
  date_part('year', age((now() at time zone 'America/New_York')::date,
    s.birth_date))::int as age,
  s.*
from public.signups s;

-- Same rule as the table: only the server and the dashboard can read it.
revoke all on public.signups_with_age from anon, authenticated;

commit;

notify pgrst, 'reload schema';
