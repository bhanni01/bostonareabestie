-- Migration 005: gender, pronouns, and an always-current age.
-- Paste the whole file into Supabase > SQL Editor and click Run.
-- Safe to run twice. Every line is under 90 characters.
--
-- Run this BEFORE deploying the signup chat that asks for gender and pronouns.
-- Until it runs, PostgREST rejects the new columns (PGRST204) and signups fail.
--
-- Keep the values in sync with genderOptions and pronounOptions in
-- src/content/signup.ts. Rows from before this migration stay null.

begin;

alter table public.signups
  add column if not exists gender text
    check (gender in ('woman', 'man', 'nonbinary')),
  add column if not exists pronouns text
    check (pronouns in ('she_her', 'he_him', 'they_them', 'she_they',
      'he_they', 'name_only'));

-- Age is not stored: a stored number goes stale on every birthday. This view
-- works it out from birth_date each time you look, in Boston's date.
-- Supabase > Table Editor lists it next to the tables as "signups_with_age".
-- age comes first so later columns added to signups can be appended here.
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
