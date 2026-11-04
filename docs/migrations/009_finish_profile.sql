-- Migration 009: who got the "finish your profile" and "finish signing up" emails.
-- Paste the whole file into Supabase > SQL Editor and click Run.
-- Safe to run twice. Every line is under 90 characters. Needs 008.
--
-- Early signups (before email confirmation and the birthday, gender and "who do
-- you want to meet" questions existed) get one email from local /admin asking
-- them to finish their profile. This column records when it went out, so the
-- button never sends it to the same person twice. The server claims a row by
-- setting it only where it is still null, so two clicks can't both send.
-- When the person finishes the chat and confirms, their new answers replace the
-- old row (consume_email_verification from 007), and this column stays as is.

begin;

alter table public.signups
  add column if not exists finish_profile_sent_at timestamptz;

-- Same idea for leads (an email typed on the home page, never finished): when
-- they got the one "finish signing up" email.
alter table public.leads
  add column if not exists finish_signup_sent_at timestamptz;

-- The view froze the signups columns when it was made (see 006 and 008). Same
-- definition again so the new column shows up in it.
create or replace view public.signups_with_age
with (security_invoker = true) as
select
  date_part('year', age((now() at time zone 'America/New_York')::date,
    s.birth_date))::int as age,
  s.*
from public.signups s;

revoke all on public.signups_with_age from anon, authenticated;

commit;

notify pgrst, 'reload schema';

-- Check: should return one row, finish_profile_sent_at.
-- select column_name from information_schema.columns
-- where table_name = 'signups' and column_name = 'finish_profile_sent_at';
