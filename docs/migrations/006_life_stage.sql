-- Migration 006: email kind, life stage, and openness to other life stages.
-- Paste the whole file into Supabase > SQL Editor and click Run.
-- Safe to run twice. Every line is under 90 characters.
--
-- Run this BEFORE deploying the signup that accepts any email and asks about
-- life stage. Until it runs, PostgREST rejects the new columns (PGRST204) and
-- signups fail.
--
-- email_kind comes from the email's domain (src/lib/email.ts): .edu is school,
-- a known personal inbox (gmail and friends) is personal, anything else is work.
-- life_stage is set to 'professional' for a work email. School emails pick
-- student or professional (staff and faculty). Personal emails pick any of the
-- three. Keep the values in sync with lifeStageOptions in src/content/signup.ts.
-- Rows from before this migration stay null.

begin;

-- 1. The new columns. Nullable so older rows stay valid.
alter table public.signups
  add column if not exists email_kind text
    check (email_kind in ('school', 'work', 'personal')),
  add column if not exists life_stage text
    check (life_stage in ('student', 'professional', 'other')),
  add column if not exists open_to_other_stages boolean;

-- 2. The view from 005 lists the signups columns as they were when it was made,
-- so it would not show the new ones. Same definition again: age stays first and
-- the new columns are appended, which create or replace allows.
create or replace view public.signups_with_age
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
