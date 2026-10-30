-- Migration 007: security review fixes.
-- Paste the whole file into Supabase > SQL Editor and click Run.
-- Safe to run twice. Every line is under 90 characters.
-- Needs 002, 003, 005 and 006.
--
-- Run this BEFORE deploying the code that calls create_signup_verification.
-- The app also works before it runs: it logs migration_007_missing and keeps the
-- old insert-then-verify flow.
--
-- What it fixes:
--   A. A signup is no longer written to public.signups until its email link is
--      clicked. Each link row carries the answers it was created with
--      (email_verifications.submission), and the click copies exactly those
--      answers into signups. Someone who signs up first with another person's
--      email can no longer get their own profile verified by that person.
--   B. A new link expires the same email's earlier unused links.
--   C. At most 300 links per hour across all emails (email bombing cap).
--   E. leads and signups lose the default anon/authenticated grants, and every
--      email column must be lowercase.
--   F. sms_consent_log keeps the record of text consent for 4 years, apart
--      from the profile, as the privacy policy says.
--
-- Keep in sync with src/lib/verify.ts:
--   link lifetime   30 minutes           (VERIFY_TTL_MINUTES)
--   per email       3 links per hour     (VERIFY_MAX_PER_HOUR)
--   global          300 links per hour   (VERIFY_GLOBAL_MAX_PER_HOUR)

begin;

-- 1. Each link row can carry one submission (snake_case signup columns) and the
-- hash of the "submission handle" the browser that submitted keeps for resends.
alter table public.email_verifications
  add column if not exists submission jsonb,
  add column if not exists handle_hash text;

create index if not exists email_verifications_handle_idx
  on public.email_verifications (handle_hash);
-- Serves the global hourly count.
create index if not exists email_verifications_created_idx
  on public.email_verifications (created_at);

-- 2. Text consent log (F). Kept 4 years; no other profile data.
create table if not exists public.sms_consent_log (
  id              bigint generated always as identity primary key,
  phone           text not null,
  consent_version text not null default '',
  consented_at    timestamptz not null default now()
);

create index if not exists sms_consent_log_consented_idx
  on public.sms_consent_log (consented_at);

alter table public.sms_consent_log enable row level security;
revoke all on table public.sms_consent_log from anon, authenticated;

-- 3. E: only the server (service_role) and the dashboard reach these tables.
revoke all on table public.leads from anon, authenticated;
revoke all on table public.signups from anon, authenticated;

-- 4. Shared caps. Returns null when a new link may be made, else the reason.
-- Callers hold the per-email advisory lock.
create or replace function public.verification_cap(p_email text)
returns text
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_recent integer;
  v_global integer;
begin
  select count(*) into v_recent
  from public.email_verifications v
  where v.email = p_email
    and v.created_at > now() - interval '1 hour';
  if v_recent >= 3 then
    return 'rate_limited';
  end if;

  select count(*) into v_global
  from public.email_verifications v
  where v.created_at > now() - interval '1 hour';
  if v_global >= 300 then
    return 'global_limited';
  end if;
  return null;
end;
$$;

-- 5. A new signup's link. Returns 'created', 'rate_limited' or 'global_limited'.
-- It never reads signups, so it says nothing about who has signed up.
create or replace function public.create_signup_verification(
  p_email text,
  p_token_hash text,
  p_handle_hash text,
  p_submission jsonb
)
returns text
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_email text := lower(trim(p_email));
  v_cap   text;
begin
  perform pg_advisory_xact_lock(hashtextextended(v_email, 0));

  v_cap := public.verification_cap(v_email);
  if v_cap is not null then
    return v_cap;
  end if;

  -- B: only the newest link for an email works.
  update public.email_verifications
     set expires_at = least(expires_at, now())
   where email = v_email
     and used_at is null
     and expires_at > now();

  insert into public.email_verifications
    (email, token_hash, expires_at, submission, handle_hash)
  values (v_email, p_token_hash, now() + interval '30 minutes',
    p_submission, p_handle_hash);
  return 'created';
end;
$$;

-- 6. Resend for a submission, found by its handle hash or an earlier link's
-- token hash (never by email). Returns one row: status 'created',
-- 'rate_limited', 'global_limited' or 'not_found', and the email to send to
-- (null unless created).
create or replace function public.reissue_signup_verification(
  p_old_hash text,
  p_new_token_hash text
)
returns table (status text, email text)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_row public.email_verifications%rowtype;
  v_cap text;
begin
  select * into v_row
  from public.email_verifications v
  where (v.token_hash = p_old_hash or v.handle_hash = p_old_hash)
    and v.submission is not null
    and v.used_at is null
  order by v.created_at desc
  limit 1;
  if not found then
    return query select 'not_found'::text, null::text;
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_row.email, 0));

  v_cap := public.verification_cap(v_row.email);
  if v_cap is not null then
    return query select v_cap, null::text;
    return;
  end if;

  -- Aliased: "email" alone would clash with this function's output column.
  update public.email_verifications ev
     set expires_at = least(ev.expires_at, now())
   where ev.email = v_row.email
     and ev.used_at is null
     and ev.expires_at > now();

  insert into public.email_verifications
    (email, token_hash, expires_at, submission, handle_hash)
  values (v_row.email, p_new_token_hash, now() + interval '30 minutes',
    v_row.submission, v_row.handle_hash);
  return query select 'created'::text, v_row.email;
end;
$$;

-- 7. Legacy link for a signup already in signups (rows from before this
-- migration). Same answers as before plus 'global_limited', and B.
create or replace function public.create_email_verification(
  p_email text,
  p_token_hash text
)
returns text
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_email    text := lower(trim(p_email));
  v_verified timestamptz;
  v_cap      text;
begin
  perform pg_advisory_xact_lock(hashtextextended(v_email, 0));

  select s.email_verified_at into v_verified
  from public.signups s
  where s.email = v_email;
  if not found then
    return 'no_signup';
  end if;
  if v_verified is not null then
    return 'already_verified';
  end if;

  v_cap := public.verification_cap(v_email);
  if v_cap is not null then
    return v_cap;
  end if;

  update public.email_verifications
     set expires_at = least(expires_at, now())
   where email = v_email
     and used_at is null
     and expires_at > now();

  insert into public.email_verifications (email, token_hash, expires_at)
  values (v_email, p_token_hash, now() + interval '30 minutes');
  return 'created';
end;
$$;

-- 8. Use a link. Returns 'verified' | 'expired' | 'used' | 'invalid', as before.
-- A link with a submission writes exactly that submission into signups: a new
-- row, or a full replace of the profile (clicking proves the email is theirs).
-- created_at and an earlier email_verified_at are kept. The submission is then
-- cleared, and the text consent is logged.
create or replace function public.consume_email_verification(
  p_token_hash text
)
returns text
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_email      text;
  v_submission jsonb;
  v_used       timestamptz;
  v_expires    timestamptz;
  r            public.signups%rowtype;
begin
  update public.email_verifications
     set used_at = now()
   where token_hash = p_token_hash
     and used_at is null
     and expires_at > now()
  returning email, submission into v_email, v_submission;

  if v_email is null then
    select v.used_at, v.expires_at into v_used, v_expires
    from public.email_verifications v
    where v.token_hash = p_token_hash;
    if not found then
      return 'invalid';
    end if;
    if v_used is not null then
      return 'used';
    end if;
    return 'expired';
  end if;

  if v_submission is null then
    -- Legacy link: the profile is already in signups.
    update public.signups
       set email_verified_at = coalesce(email_verified_at, now())
     where email = v_email;
    if found then
      return 'verified';
    end if;
    return 'invalid';
  end if;

  -- Typed copy of the submission. Columns are named one by one below, so keys
  -- the app did not mean to send (id, email, timestamps) are never used.
  r := jsonb_populate_record(null::public.signups, v_submission);

  insert into public.signups as s (
    email, domain, first_name, phone, meet, neighborhood, bestie_types,
    saturday, age_confirmed, sms_consent, attribution, user_agent,
    birth_date, travel, tenure, life_now, age_min, age_max, interests,
    hang_size, social_battery, availability, icebreaker, gender, pronouns,
    email_kind, life_stage, open_to_other_stages, email_verified_at
  ) values (
    v_email, r.domain, r.first_name, r.phone, r.meet, r.neighborhood,
    r.bestie_types, coalesce(r.saturday, ''), r.age_confirmed, r.sms_consent,
    coalesce(r.attribution, '{}'::jsonb), r.user_agent,
    r.birth_date, r.travel, r.tenure, coalesce(r.life_now, '{}'),
    r.age_min, r.age_max, coalesce(r.interests, '{}'), r.hang_size,
    r.social_battery, coalesce(r.availability, '{}'),
    coalesce(r.icebreaker, ''), r.gender, r.pronouns,
    r.email_kind, r.life_stage, r.open_to_other_stages, now()
  )
  on conflict (email) do update set
    domain = excluded.domain,
    first_name = excluded.first_name,
    phone = excluded.phone,
    meet = excluded.meet,
    neighborhood = excluded.neighborhood,
    bestie_types = excluded.bestie_types,
    saturday = excluded.saturday,
    age_confirmed = excluded.age_confirmed,
    sms_consent = excluded.sms_consent,
    attribution = excluded.attribution,
    user_agent = excluded.user_agent,
    birth_date = excluded.birth_date,
    travel = excluded.travel,
    tenure = excluded.tenure,
    life_now = excluded.life_now,
    age_min = excluded.age_min,
    age_max = excluded.age_max,
    interests = excluded.interests,
    hang_size = excluded.hang_size,
    social_battery = excluded.social_battery,
    availability = excluded.availability,
    icebreaker = excluded.icebreaker,
    gender = excluded.gender,
    pronouns = excluded.pronouns,
    email_kind = excluded.email_kind,
    life_stage = excluded.life_stage,
    open_to_other_stages = excluded.open_to_other_stages,
    email_verified_at = coalesce(s.email_verified_at, now());

  if r.sms_consent and r.phone is not null then
    insert into public.sms_consent_log (phone, consent_version)
    values (r.phone,
      coalesce(left(v_submission ->> 'sms_consent_version', 40), ''));
  end if;

  -- The answers now live in signups; don't keep a second copy. Other unused
  -- links for this email (older or rival submissions) die too, so a stale
  -- handle can't bring old answers back.
  update public.email_verifications
     set submission = null
   where token_hash = p_token_hash;
  update public.email_verifications
     set submission = null,
         expires_at = least(expires_at, now())
   where email = v_email
     and used_at is null;

  return 'verified';
end;
$$;

-- 9. F retention: consent records older than 4 years. Dry run unless false.
create or replace function public.purge_sms_consent_log(
  dry_run boolean default true
)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  n integer;
begin
  if dry_run then
    select count(*) into n
    from public.sms_consent_log c
    where c.consented_at < now() - interval '4 years';
  else
    delete from public.sms_consent_log c
    where c.consented_at < now() - interval '4 years';
    get diagnostics n = row_count;
  end if;
  return n;
end;
$$;

-- 10. Only the server may call these.
revoke all on function public.verification_cap(text)
  from public, anon, authenticated;
grant execute on function public.verification_cap(text)
  to service_role;

revoke all on function
  public.create_signup_verification(text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function
  public.create_signup_verification(text, text, text, jsonb)
  to service_role;

revoke all on function public.reissue_signup_verification(text, text)
  from public, anon, authenticated;
grant execute on function public.reissue_signup_verification(text, text)
  to service_role;

revoke all on function public.create_email_verification(text, text)
  from public, anon, authenticated;
grant execute on function public.create_email_verification(text, text)
  to service_role;

revoke all on function public.consume_email_verification(text)
  from public, anon, authenticated;
grant execute on function public.consume_email_verification(text)
  to service_role;

revoke all on function public.purge_sms_consent_log(boolean)
  from public, anon, authenticated;
grant execute on function public.purge_sms_consent_log(boolean)
  to service_role;

-- 11. E: lowercase emails. Added "not valid" so old rows can't block the
-- migration; checked in step 12.
alter table public.leads
  drop constraint if exists leads_email_lowercase;
alter table public.leads
  add constraint leads_email_lowercase
  check (email = lower(email)) not valid;
alter table public.signups
  drop constraint if exists signups_email_lowercase;
alter table public.signups
  add constraint signups_email_lowercase
  check (email = lower(email)) not valid;
alter table public.email_verifications
  drop constraint if exists email_verifications_email_lowercase;
alter table public.email_verifications
  add constraint email_verifications_email_lowercase
  check (email = lower(email)) not valid;

commit;

notify pgrst, 'reload schema';

-- 12. Check old rows. Each line stands alone: if one fails, a row has a
-- mixed-case email. Find it with
--   select email from public.signups where email <> lower(email);
-- fix it, and run that line again. New rows are checked either way.
alter table public.leads validate constraint leads_email_lowercase;
alter table public.signups validate constraint signups_email_lowercase;
alter table public.email_verifications
  validate constraint email_verifications_email_lowercase;
