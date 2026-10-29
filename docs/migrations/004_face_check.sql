-- Migration 004: photo upload + live selfie face check.
-- Paste the whole file into Supabase > SQL Editor and click Run.
-- Safe to run twice: every statement is "if not exists", "create or replace" or
-- "on conflict do nothing".
-- Every line is under 90 characters so a terminal can't cut one in half.
--
-- Run this BEFORE deploying the face check. Needs 002 (email_verifications).
-- Face files are deleted by /api/cron/keepalive every day (section 12), with no dry
-- run: the privacy policy promises selfie frames are gone within 30 days.
--
-- Keep in sync with src/lib/face-check.ts:
--   token lifetime      24 hours   (FACE_CHECK_TTL_HOURS)
--   photo slots         1 to 3     (MAX_PHOTOS)
--   challenge lifetime  2 minutes  (CHALLENGE_TTL_SECONDS)
--
-- The app never stores face embeddings, only scores. Photos and selfie frames
-- live in the private "face-checks" Storage bucket, under <face_checks.id>/.

begin;

-- 1. Signups get a face-checked timestamp. null = not checked yet.
alter table public.signups
  add column if not exists face_checked_at timestamptz;

-- 2. One row per face-check token. Only SHA-256(token) is stored, as hex.
create table if not exists public.face_checks (
  id                   bigint generated always as identity primary key,
  email                text not null,
  -- The email link that unlocked this check. One check per link.
  verification_id      bigint unique
    references public.email_verifications (id) on delete set null,
  token_hash           text not null unique,
  expires_at           timestamptz not null,
  consent_at           timestamptz,
  photo_slots          smallint[] not null default '{}'
    check (photo_slots <@ array[1, 2, 3]::smallint[]),
  selfie_attempts      smallint not null default 0
    check (selfie_attempts between 0 and 10),
  -- At most one live challenge. Only SHA-256(challenge id) is stored.
  challenge_hash       text,
  challenge_steps      text[]
    check (challenge_steps <@ array['straight', 'left', 'right']::text[]),
  challenge_expires_at timestamptz,
  status               text not null default 'open'
    check (status in ('open', 'passed', 'needs_review', 'failed')),
  -- Lowest selfie-to-photo cosine score of the last attempt. Not a face template.
  score                real,
  review_reason        text
    check (review_reason in ('grey_zone', 'retakes_used', 'no_camera')),
  decided_at           timestamptz,
  decided_by           text check (decided_by in ('auto', 'human')),
  -- Retention: when the cron deleted this check's files from Storage.
  selfies_deleted_at   timestamptz,
  photos_deleted_at    timestamptz,
  created_at           timestamptz not null default now()
);

create index if not exists face_checks_email_idx
  on public.face_checks (email);
create index if not exists face_checks_review_idx
  on public.face_checks (created_at) where status = 'needs_review';

-- RLS on, no policies: only the service role (the server) can touch it.
alter table public.face_checks enable row level security;
revoke all on table public.face_checks from anon, authenticated;

-- 3. Private bucket for photos and selfie frames. JPEG only, 5 MB per file.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('face-checks', 'face-checks', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

-- 4. Start a check right after an email link is used. Returns one of:
--   'created'       row inserted, the app hands the token to the browser
--   'not_verified'  that link was not used in the last 10 minutes, or the
--                   signup is not verified
--   'exists'        this link already started a check
create or replace function public.create_face_check(
  p_verify_token_hash text,
  p_face_token_hash text
)
returns text
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id    bigint;
  v_email text;
begin
  select v.id, v.email into v_id, v_email
  from public.email_verifications v
  where v.token_hash = p_verify_token_hash
    and v.used_at is not null
    and v.used_at > now() - interval '10 minutes';
  if not found then
    return 'not_verified';
  end if;

  perform 1
  from public.signups s
  where s.email = v_email
    and s.email_verified_at is not null;
  if not found then
    return 'not_verified';
  end if;

  insert into public.face_checks (email, verification_id, token_hash, expires_at)
  values (v_email, v_id, p_face_token_hash, now() + interval '24 hours')
  on conflict (verification_id) do nothing;
  if found then
    return 'created';
  end if;
  return 'exists';
end;
$$;

-- 5. Read a check by token. Returns null for an unknown token. Never the email.
create or replace function public.get_face_check(
  p_token_hash text
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'id', c.id,
    'status', c.status,
    'expired', c.expires_at <= now(),
    'consented', c.consent_at is not null,
    'photo_slots', to_jsonb(c.photo_slots),
    'selfie_attempts', c.selfie_attempts
  )
  from public.face_checks c
  where c.token_hash = p_token_hash;
$$;

-- 6. Record consent once. A repeat keeps the first time.
create or replace function public.consent_face_check(
  p_id bigint
)
returns void
language sql
security invoker
set search_path = public
as $$
  update public.face_checks
     set consent_at = coalesce(consent_at, now())
   where id = p_id;
$$;

-- 7. Mark a photo slot as stored. Slot 1 starts the set over, so uploading
-- photos 1..n always leaves exactly those n. Returns the slots, or null when
-- the check is no longer open.
create or replace function public.set_face_check_photo(
  p_id bigint,
  p_slot smallint
)
returns smallint[]
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_slots smallint[];
begin
  update public.face_checks c
     set photo_slots = case
           when p_slot = 1 then array[1]::smallint[]
           when p_slot = any (c.photo_slots) then c.photo_slots
           else c.photo_slots || p_slot
         end
   where c.id = p_id
     and c.status = 'open'
  returning c.photo_slots into v_slots;
  return v_slots;
end;
$$;

-- 8. Issue a selfie challenge, replacing any earlier one. false when the check
-- is not open.
create or replace function public.start_face_challenge(
  p_id bigint,
  p_challenge_hash text,
  p_steps text[]
)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
begin
  update public.face_checks
     set challenge_hash = p_challenge_hash,
         challenge_steps = p_steps,
         challenge_expires_at = now() + interval '2 minutes'
   where id = p_id
     and status = 'open';
  return found;
end;
$$;

-- 9. Use a challenge: returns its steps once, then null. The row lock makes two
-- racing uploads get one set of steps and one null.
create or replace function public.consume_face_challenge(
  p_id bigint,
  p_challenge_hash text
)
returns text[]
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_steps text[];
begin
  select c.challenge_steps into v_steps
  from public.face_checks c
  where c.id = p_id
    and c.status = 'open'
    and c.challenge_hash = p_challenge_hash
    and c.challenge_expires_at > now()
  for update;
  if not found then
    return null;
  end if;

  update public.face_checks
     set challenge_hash = null,
         challenge_steps = null,
         challenge_expires_at = null
   where id = p_id;
  return v_steps;
end;
$$;

-- 10. Save a selfie attempt's outcome. Writes only while the check is open and
-- still has p_expected_attempts, so a double submit can't count twice.
-- 'passed' also stamps signups.face_checked_at. Returns true when it wrote.
create or replace function public.save_face_result(
  p_id bigint,
  p_expected_attempts smallint,
  p_attempts smallint,
  p_status text,
  p_score real,
  p_review_reason text
)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_email text;
begin
  if p_status not in ('open', 'passed', 'needs_review') then
    raise exception 'save_face_result: bad status %', p_status;
  end if;

  update public.face_checks c
     set selfie_attempts = p_attempts,
         status = p_status,
         score = p_score,
         review_reason = p_review_reason,
         decided_at = case when p_status = 'passed' then now() end,
         decided_by = case when p_status = 'passed' then 'auto' end
   where c.id = p_id
     and c.status = 'open'
     and c.selfie_attempts = p_expected_attempts
  returning c.email into v_email;
  if not found then
    return false;
  end if;

  if p_status = 'passed' then
    update public.signups
       set face_checked_at = coalesce(face_checked_at, now())
     where email = v_email;
  end if;
  return true;
end;
$$;

-- 11. A human's decision on a check waiting for review, from the SQL Editor:
--   select public.decide_face_check(42, true);   -- passed
--   select public.decide_face_check(42, false);  -- failed
-- Returns 'passed' | 'failed' | 'not_waiting'.
create or replace function public.decide_face_check(
  p_id bigint,
  p_passed boolean
)
returns text
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_email text;
begin
  update public.face_checks c
     set status = case when p_passed then 'passed' else 'failed' end,
         decided_at = now(),
         decided_by = 'human'
   where c.id = p_id
     and c.status = 'needs_review'
  returning c.email into v_email;
  if not found then
    return 'not_waiting';
  end if;

  if p_passed then
    update public.signups
       set face_checked_at = coalesce(face_checked_at, now())
     where email = v_email;
    return 'passed';
  end if;
  return 'failed';
end;
$$;

-- 12. Retention for /api/cron/keepalive. SQL can't delete Storage files, so the cron
-- asks which checks have files due, deletes them through the Storage API, then marks
-- them. Checks due, oldest first, with what to delete:
--   'all'      every file: the check failed, or was left open 7 days past expiry
--   'selfies'  selfie frames kept for a reviewer: a human decided, or 30 days passed
create or replace function public.face_files_due(
  p_limit integer default 100
)
returns table (id bigint, scope text)
language sql
stable
security invoker
set search_path = public
as $$
  select c.id,
         case
           when c.status = 'failed'
             or (c.status = 'open' and c.expires_at < now() - interval '7 days')
           then 'all'
           else 'selfies'
         end
  from public.face_checks c
  where (c.photos_deleted_at is null
         and (c.status = 'failed'
              or (c.status = 'open'
                  and c.expires_at < now() - interval '7 days')))
     or (c.selfies_deleted_at is null
         and c.review_reason in ('grey_zone', 'retakes_used')
         and (c.decided_by = 'human'
              or c.created_at < now() - interval '30 days'))
  order by c.created_at
  limit greatest(p_limit, 0);
$$;

-- Record that the cron deleted the files. 'all' covers the selfie frames too.
-- Returns how many checks it marked.
create or replace function public.mark_face_files_deleted(
  p_ids bigint[],
  p_scope text
)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  n integer;
begin
  if p_scope not in ('all', 'selfies') then
    raise exception 'mark_face_files_deleted: bad scope %', p_scope;
  end if;
  update public.face_checks
     set selfies_deleted_at = coalesce(selfies_deleted_at, now()),
         photos_deleted_at = case
           when p_scope = 'all' then coalesce(photos_deleted_at, now())
           else photos_deleted_at
         end
   where id = any (p_ids);
  get diagnostics n = row_count;
  return n;
end;
$$;

-- 13. Supabase grants EXECUTE on new functions to anon/authenticated by default.
-- Only the server (service_role) may call these. decide_face_check is for the
-- SQL Editor, which runs as postgres.
revoke all on function public.create_face_check(text, text)
  from public, anon, authenticated;
grant execute on function public.create_face_check(text, text)
  to service_role;

revoke all on function public.get_face_check(text)
  from public, anon, authenticated;
grant execute on function public.get_face_check(text)
  to service_role;

revoke all on function public.consent_face_check(bigint)
  from public, anon, authenticated;
grant execute on function public.consent_face_check(bigint)
  to service_role;

revoke all on function public.set_face_check_photo(bigint, smallint)
  from public, anon, authenticated;
grant execute on function public.set_face_check_photo(bigint, smallint)
  to service_role;

revoke all on function public.start_face_challenge(bigint, text, text[])
  from public, anon, authenticated;
grant execute on function public.start_face_challenge(bigint, text, text[])
  to service_role;

revoke all on function public.consume_face_challenge(bigint, text)
  from public, anon, authenticated;
grant execute on function public.consume_face_challenge(bigint, text)
  to service_role;

revoke all on function
  public.save_face_result(bigint, smallint, smallint, text, real, text)
  from public, anon, authenticated;
grant execute on function
  public.save_face_result(bigint, smallint, smallint, text, real, text)
  to service_role;

revoke all on function public.face_files_due(integer)
  from public, anon, authenticated;
grant execute on function public.face_files_due(integer)
  to service_role;

revoke all on function public.mark_face_files_deleted(bigint[], text)
  from public, anon, authenticated;
grant execute on function public.mark_face_files_deleted(bigint[], text)
  to service_role;

revoke all on function public.decide_face_check(bigint, boolean)
  from public, anon, authenticated, service_role;

commit;

-- Ask PostgREST to pick up the new functions now instead of in a few seconds.
notify pgrst, 'reload schema';
