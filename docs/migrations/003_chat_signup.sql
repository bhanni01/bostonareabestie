-- Migration 003: answers from the chat-style /signup.
-- Paste the whole file into Supabase > SQL Editor and click Run.
-- Safe to run twice: every column is "add column if not exists" and the one
-- table-level check is dropped before it is added again.
-- Every line is under 90 characters so a terminal can't cut one in half.
--
-- Run this BEFORE deploying the chat signup. Until it runs, PostgREST rejects the
-- new columns (PGRST204) and /api/signup answers 500.
--
-- New columns are nullable, or default to empty, so rows from before this migration
-- stay valid. The app sends every required answer for new rows.
-- The allowed values are the stored keys from src/content/signup.ts. Keep them in
-- sync there; the labels people see can change without a migration.

begin;

alter table public.signups
  add column if not exists birth_date date
    check (birth_date >= date '1900-01-01'),
  add column if not exists travel text
    check (travel in ('neighborhood', 'transit', 'anywhere')),
  add column if not exists tenure text
    check (tenure in ('new', 'under_2', '2_to_5', 'over_5', 'local')),
  add column if not exists life_now text[] not null default '{}'
    check (life_now <@ array['new_job', 'new_grad', 'remote', 'new_parent',
      'recently_single', 'career_change']::text[]),
  add column if not exists age_min smallint
    check (age_min between 18 and 60),
  add column if not exists age_max smallint
    check (age_max between 18 and 60),
  add column if not exists interests text[] not null default '{}'
    check (cardinality(interests) <= 20),
  add column if not exists hang_size text
    check (hang_size in ('one_on_one', 'small_group', 'either')),
  add column if not exists social_battery text
    check (social_battery in ('low', 'middle', 'high')),
  add column if not exists availability text[] not null default '{}'
    check (availability <@ array['weekday_mornings', 'weekday_evenings',
      'weekend_mornings', 'weekend_afternoons', 'weekend_nights',
      'varies']::text[]),
  add column if not exists frequency text
    check (frequency in ('weekly', 'biweekly', 'monthly', 'flexible')),
  add column if not exists planner text
    check (planner in ('planner', 'plus_one', 'both')),
  add column if not exists icebreaker text not null default ''
    check (char_length(icebreaker) <= 140);

-- Youngest must be below oldest. null on rows from before this migration.
alter table public.signups drop constraint if exists signups_age_range_check;
alter table public.signups
  add constraint signups_age_range_check check (age_min < age_max);

commit;

-- Ask PostgREST to pick up the new columns now instead of in a few seconds.
notify pgrst, 'reload schema';
