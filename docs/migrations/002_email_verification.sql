-- Migration 002: email verification (double opt-in).
-- Paste the whole file into Supabase > SQL Editor and click Run.
-- Safe to run twice: every statement is "if not exists" or "create or replace".
-- Every line is under 90 characters so a terminal can't cut one in half.
--
-- Keep in sync with src/lib/verify.ts:
--   link lifetime  30 minutes  (VERIFY_TTL_MINUTES)
--   send cap        3 per email per hour  (VERIFY_MAX_PER_HOUR)

begin;

-- 1. Signups get a verified timestamp. null = not verified yet.
alter table public.signups
  add column if not exists email_verified_at timestamptz;

-- 2. One row per link sent. Only SHA-256(token) is stored, as hex.
create table if not exists public.email_verifications (
  id         bigint generated always as identity primary key,
  email      text not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);

-- Serves the "3 per hour" count and the cleanup.
create index if not exists email_verifications_email_created_idx
  on public.email_verifications (email, created_at);

-- RLS on, no policies: only the service role (the server) can touch it.
alter table public.email_verifications enable row level security;
revoke all on table public.email_verifications from anon, authenticated;

-- 3. Create a link. Returns one of:
--   'created'           row inserted, the app sends the email
--   'rate_limited'      3 links already made for this email in the last hour
--   'already_verified'  nothing to do
--   'no_signup'         no signup row for this email
-- The app answers the same 200 in every case.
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
  v_recent   integer;
begin
  -- One caller per email at a time, so two requests can't both pass the count.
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

  select count(*) into v_recent
  from public.email_verifications v
  where v.email = v_email
    and v.created_at > now() - interval '1 hour';
  if v_recent >= 3 then
    return 'rate_limited';
  end if;

  insert into public.email_verifications (email, token_hash, expires_at)
  values (v_email, p_token_hash, now() + interval '30 minutes');
  return 'created';
end;
$$;

-- 4. Use a link. Returns 'verified' | 'expired' | 'used' | 'invalid'.
-- The UPDATE marks the row used only while it is unused and unexpired, so two
-- clicks racing each other get one 'verified' and one 'used'. Never returns the email.
create or replace function public.consume_email_verification(
  p_token_hash text
)
returns text
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_email   text;
  v_used    timestamptz;
  v_expires timestamptz;
begin
  update public.email_verifications
     set used_at = now()
   where token_hash = p_token_hash
     and used_at is null
     and expires_at > now()
  returning email into v_email;

  if v_email is not null then
    update public.signups
       set email_verified_at = coalesce(email_verified_at, now())
     where email = v_email;
    if found then
      return 'verified';
    end if;
    -- The signup was deleted after the link went out.
    return 'invalid';
  end if;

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
end;
$$;

-- 5. Cleanup for /api/cron/keepalive. Dry run (count only) unless dry_run = false.
-- Links that were used or expired, and are more than 1 day old.
create or replace function public.purge_email_verifications(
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
    from public.email_verifications v
    where (v.used_at is not null or v.expires_at < now())
      and v.created_at < now() - interval '1 day';
  else
    delete from public.email_verifications v
    where (v.used_at is not null or v.expires_at < now())
      and v.created_at < now() - interval '1 day';
    get diagnostics n = row_count;
  end if;
  return n;
end;
$$;

-- Signups still unverified 7 days after they were created.
create or replace function public.purge_unverified_signups(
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
    from public.signups s
    where s.email_verified_at is null
      and s.created_at < now() - interval '7 days';
  else
    delete from public.signups s
    where s.email_verified_at is null
      and s.created_at < now() - interval '7 days';
    get diagnostics n = row_count;
  end if;
  return n;
end;
$$;

-- 6. Supabase grants EXECUTE on new functions to anon/authenticated by default.
-- Only the server (service_role) may call these.
revoke all on function public.create_email_verification(text, text)
  from public, anon, authenticated;
grant execute on function public.create_email_verification(text, text)
  to service_role;

revoke all on function public.consume_email_verification(text)
  from public, anon, authenticated;
grant execute on function public.consume_email_verification(text)
  to service_role;

revoke all on function public.purge_email_verifications(boolean)
  from public, anon, authenticated;
grant execute on function public.purge_email_verifications(boolean)
  to service_role;

revoke all on function public.purge_unverified_signups(boolean)
  from public, anon, authenticated;
grant execute on function public.purge_unverified_signups(boolean)
  to service_role;

commit;

-- Ask PostgREST to pick up the new functions now instead of in a few seconds.
notify pgrst, 'reload schema';
