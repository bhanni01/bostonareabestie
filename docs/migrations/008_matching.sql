-- Migration 008: weekly matching, intro emails and the contact-sharing opt-in.
-- Paste the whole file into Supabase > SQL Editor and click Run.
-- Safe to run twice. Every line is under 90 characters.
-- Needs 002, 003, 005, 006 and 007.
--
-- Run this AFTER deploying the code that shows new signups "your matches will
-- see your first name, age, email and phone" (src/content/signup.ts), because
-- from now on a confirmed signup is stamped as having agreed to that. /admin
-- says "run migration 008" until it runs; nothing else needs it.
--
-- What it adds:
--   A. signups.matching_paused: true keeps someone out of every round.
--   B. signups.contact_share_ok_at: when the person agreed that matches see
--      their email and phone. Only stamped people are matched. New signups get
--      it when they confirm their email; existing members get it by clicking
--      the single-use link in the policy-update email (share_consent_tokens).
--   C. match_rounds, match_intros, match_intro_members, match_pairs. A round is
--      a draft until every kept intro is sent. Only one draft at a time.
--      match_pairs holds every pair that was introduced, so no pair repeats.
--      Deleting a signup deletes its intro memberships and pairs (cascade).
--   D. RPCs the server calls: create_match_round, set_match_intro_removed,
--      discard_match_round, claim_match_intro, finish_match_intro,
--      fail_match_intro, list_share_consent_needed, consume_share_token,
--      count_match_emails_today, match_priority_ids.
--   E. consume_email_verification (from 007) also stamps contact_share_ok_at.
--
-- Draft rows hold no email or phone. The server reloads members at send time.

begin;

-- 1. A and B.
alter table public.signups
  add column if not exists matching_paused boolean not null default false,
  add column if not exists contact_share_ok_at timestamptz;

-- 2. The view froze the signups columns when it was made, like in 006. Same
-- definition again; the new columns are appended, which create or replace allows.
create or replace view public.signups_with_age
with (security_invoker = true) as
select
  date_part('year', age((now() at time zone 'America/New_York')::date,
    s.birth_date))::int as age,
  s.*
from public.signups s;

revoke all on public.signups_with_age from anon, authenticated;

-- 3. Rounds. floor and p95 are the percent constants the round was made with.
-- sent_at is when its first intro went out. The first round with a sent_at
-- holds the frozen constants every later round reuses. sat_out: pool members
-- the matcher left without an intro; they go first next round.
create table if not exists public.match_rounds (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  status     text not null default 'draft' check (status in ('draft', 'sent')),
  floor      real not null check (floor between 0 and 1),
  p95        real not null check (p95 between 0 and 1),
  sat_out    bigint[] not null default '{}',
  sent_at    timestamptz
);

-- At most one open (draft) round.
create unique index if not exists match_rounds_one_draft_idx
  on public.match_rounds ((true)) where status = 'draft';

-- 4. Intros. size: how many people the intro had when it was made; a
-- deleted member drops out of match_intro_members, and the server refuses
-- to send an intro with fewer. claimed_at: first time a send claimed it
-- (Resend keeps the idempotency key 24 hours from about then). last_try_at:
-- the latest claim, so two sends can't both claim a stuck row at once.
create table if not exists public.match_intros (
  id          bigint generated always as identity primary key,
  round_id    bigint not null
    references public.match_rounds (id) on delete cascade,
  kind        text not null check (kind in ('pair', 'group')),
  size        smallint not null check (size between 2 and 5),
  score       real not null check (score between 0 and 1),
  percent     smallint not null check (percent between 0 and 100),
  reasons     jsonb not null default '[]'::jsonb
    check (jsonb_typeof(reasons) = 'array'),
  status      text not null default 'draft'
    check (status in ('draft', 'removed', 'sending', 'sent', 'failed')),
  claimed_at  timestamptz,
  last_try_at timestamptz,
  sent_at     timestamptz,
  resend_id   text check (char_length(resend_id) <= 100),
  error       text check (char_length(error) <= 60),
  created_at  timestamptz not null default now(),
  unique (id, round_id)
);

create index if not exists match_intros_round_idx
  on public.match_intros (round_id);

-- 5. Who is in each intro. Nobody is in two intros of one round. The composite
-- key keeps round_id equal to the intro's round.
create table if not exists public.match_intro_members (
  intro_id  bigint not null,
  round_id  bigint not null,
  signup_id bigint not null
    references public.signups (id) on delete cascade,
  primary key (intro_id, signup_id),
  unique (round_id, signup_id),
  foreign key (intro_id, round_id)
    references public.match_intros (id, round_id) on delete cascade
);

create index if not exists match_intro_members_signup_idx
  on public.match_intro_members (signup_id);

-- 6. Every pair ever introduced, smaller id first. Written only on send; a
-- group of n writes n(n-1)/2 rows.
create table if not exists public.match_pairs (
  signup_a   bigint not null
    references public.signups (id) on delete cascade,
  signup_b   bigint not null
    references public.signups (id) on delete cascade,
  round_id   bigint not null
    references public.match_rounds (id) on delete cascade,
  intro_id   bigint not null
    references public.match_intros (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (signup_a, signup_b),
  check (signup_a < signup_b)
);

create index if not exists match_pairs_b_idx on public.match_pairs (signup_b);

-- 7. Policy-update opt-in links. Only SHA-256(token) is stored, as hex.
create table if not exists public.share_consent_tokens (
  id         bigint generated always as identity primary key,
  signup_id  bigint not null
    references public.signups (id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_at    timestamptz
);

create index if not exists share_consent_tokens_signup_idx
  on public.share_consent_tokens (signup_id);
create index if not exists share_consent_tokens_created_idx
  on public.share_consent_tokens (created_at);

-- RLS on, no policies: only the service role (the server) can touch them.
alter table public.match_rounds enable row level security;
alter table public.match_intros enable row level security;
alter table public.match_intro_members enable row level security;
alter table public.match_pairs enable row level security;
alter table public.share_consent_tokens enable row level security;
revoke all on table public.match_rounds, public.match_intros,
  public.match_intro_members, public.match_pairs,
  public.share_consent_tokens
  from public, anon, authenticated;
grant all on table public.match_rounds, public.match_intros,
  public.match_intro_members, public.match_pairs,
  public.share_consent_tokens
  to service_role;

-- 8. Save a draft round in one go. p_run is
--   {"floor": 0.3, "p95": 0.7, "sat_out": [3], "intros": [{"kind": "pair",
--     "member_ids": [1, 2], "score": 0.61, "percent": 82, "reasons": [...]}]}
-- Returns the new round's id. Raises 'round_exists' if a draft is open and
-- 'bad_intro' for an intro with the wrong number of members.
create or replace function public.create_match_round(p_run jsonb)
returns bigint
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_round bigint;
  v_intro bigint;
  v_item  jsonb;
  v_kind  text;
  v_ids   bigint[];
begin
  -- One caller at a time, so two clicks can't both pass the check.
  perform pg_advisory_xact_lock(hashtextextended('match_round', 0));
  if exists (select 1 from public.match_rounds where status = 'draft') then
    raise exception 'round_exists';
  end if;

  insert into public.match_rounds (floor, p95, sat_out)
  values ((p_run ->> 'floor')::real, (p_run ->> 'p95')::real,
    array(select distinct x::bigint
          from jsonb_array_elements_text(coalesce(p_run -> 'sat_out', '[]')) x))
  returning id into v_round;

  for v_item in
    select value from jsonb_array_elements(coalesce(p_run -> 'intros', '[]'))
  loop
    v_kind := v_item ->> 'kind';
    select array_agg(distinct x::bigint) into v_ids
    from jsonb_array_elements_text(v_item -> 'member_ids') x;
    if v_ids is null
      or (v_kind = 'pair' and cardinality(v_ids) <> 2)
      or (v_kind = 'group' and cardinality(v_ids) not between 3 and 5) then
      raise exception 'bad_intro';
    end if;

    insert into public.match_intros
      (round_id, kind, size, score, percent, reasons)
    values (v_round, v_kind, cardinality(v_ids), (v_item ->> 'score')::real,
      (v_item ->> 'percent')::smallint,
      coalesce(v_item -> 'reasons', '[]'::jsonb))
    returning id into v_intro;

    insert into public.match_intro_members (intro_id, round_id, signup_id)
    select v_intro, v_round, unnest(v_ids);
  end loop;

  return v_round;
end;
$$;

-- 9. Closes a round once nothing is left to send: no draft, sending or failed
-- intro, and at least one sent. Returns true if it closed it.
create or replace function public.close_match_round_if_done(p_round_id bigint)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
begin
  update public.match_rounds r
     set status = 'sent'
   where r.id = p_round_id
     and r.status = 'draft'
     and exists (select 1 from public.match_intros i
                 where i.round_id = r.id and i.status = 'sent')
     and not exists (select 1 from public.match_intros i
                     where i.round_id = r.id
                       and i.status in ('draft', 'sending', 'failed'));
  return found;
end;
$$;

-- 10. Remove or restore one intro in the open round. Remove works on draft,
-- failed or already removed; restore only on removed. Returns false when the
-- intro is sending, sent, or not in the open round.
create or replace function public.set_match_intro_removed(
  p_intro_id bigint,
  p_removed boolean
)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_round bigint;
begin
  update public.match_intros i
     set status = case when p_removed then 'removed' else 'draft' end
    from public.match_rounds r
   where i.id = p_intro_id
     and r.id = i.round_id
     and r.status = 'draft'
     and ((p_removed and i.status in ('draft', 'failed', 'removed'))
       or (not p_removed and i.status = 'removed'))
  returning i.round_id into v_round;
  if v_round is null then
    return false;
  end if;
  perform public.close_match_round_if_done(v_round);
  return true;
end;
$$;

-- 11. Throw away the open round. Refused (false) once any intro is sending
-- or sent. A failed intro went nowhere, so it doesn't block this.
create or replace function public.discard_match_round(p_round_id bigint)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
begin
  delete from public.match_rounds r
   where r.id = p_round_id
     and r.status = 'draft'
     and not exists (select 1 from public.match_intros i
                     where i.round_id = r.id
                       and i.status in ('sending', 'sent'));
  return found;
end;
$$;

-- 12. Claim one intro for sending. True only for the one caller that won.
-- Wins on a draft or failed intro in the open round, or on a sending intro
-- whose last try is over 5 minutes old (the send died) and whose first claim
-- is under 24 hours old (Resend still knows the idempotency key). Older
-- sending rows wait for a hand check on /admin.
create or replace function public.claim_match_intro(p_intro_id bigint)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
begin
  update public.match_intros i
     set status = 'sending',
         claimed_at = coalesce(i.claimed_at, now()),
         last_try_at = now(),
         error = null
    from public.match_rounds r
   where i.id = p_intro_id
     and r.id = i.round_id
     and r.status = 'draft'
     and (i.status in ('draft', 'failed')
       or (i.status = 'sending'
         and i.last_try_at < now() - interval '5 minutes'
         and i.claimed_at > now() - interval '24 hours'));
  return found;
end;
$$;

-- 13. Mark a claimed intro sent, record every pair in it, stamp the round's
-- first send and close the round when nothing is left. False if the intro
-- was not sending.
create or replace function public.finish_match_intro(
  p_intro_id bigint,
  p_resend_id text
)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_round bigint;
begin
  update public.match_intros i
     set status = 'sent',
         sent_at = now(),
         resend_id = left(p_resend_id, 100),
         error = null
   where i.id = p_intro_id
     and i.status = 'sending'
  returning i.round_id into v_round;
  if v_round is null then
    return false;
  end if;

  insert into public.match_pairs (signup_a, signup_b, round_id, intro_id)
  select a.signup_id, b.signup_id, v_round, p_intro_id
  from public.match_intro_members a
  join public.match_intro_members b
    on b.intro_id = a.intro_id and a.signup_id < b.signup_id
  where a.intro_id = p_intro_id
  on conflict (signup_a, signup_b) do nothing;

  update public.match_rounds
     set sent_at = coalesce(sent_at, now())
   where id = v_round;
  perform public.close_match_round_if_done(v_round);
  return true;
end;
$$;

-- 14. Mark a claimed intro failed with a short code (no personal data).
create or replace function public.fail_match_intro(
  p_intro_id bigint,
  p_code text
)
returns boolean
language plpgsql
security invoker
set search_path = public
as $$
begin
  update public.match_intros
     set status = 'failed',
         error = left(coalesce(p_code, ''), 60)
   where id = p_intro_id
     and status = 'sending';
  return found;
end;
$$;

-- 15. Members who still need the policy-update email: verified, not paused,
-- no contact_share_ok_at, and never sent a link before. Lowest id first.
create or replace function public.list_share_consent_needed(p_limit integer)
returns table (id bigint, email text, first_name text)
language sql
security invoker
set search_path = public
as $$
  select s.id, s.email, s.first_name
  from public.signups s
  where s.email_verified_at is not null
    and not s.matching_paused
    and s.contact_share_ok_at is null
    and not exists (select 1 from public.share_consent_tokens t
                    where t.signup_id = s.id)
  order by s.id
  limit greatest(least(p_limit, 1000), 0);
$$;

-- 16. Use an opt-in link. Returns 'ok' | 'invalid' | 'used' | 'expired'.
create or replace function public.consume_share_token(p_token_hash text)
returns text
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_signup  bigint;
  v_used    timestamptz;
  v_expires timestamptz;
begin
  update public.share_consent_tokens
     set used_at = now()
   where token_hash = p_token_hash
     and used_at is null
     and expires_at > now()
  returning signup_id into v_signup;

  if v_signup is null then
    select t.used_at, t.expires_at into v_used, v_expires
    from public.share_consent_tokens t
    where t.token_hash = p_token_hash;
    if not found then
      return 'invalid';
    end if;
    if v_used is not null then
      return 'used';
    end if;
    return 'expired';
  end if;

  update public.signups
     set contact_share_ok_at = coalesce(contact_share_ok_at, now())
   where id = v_signup;
  return 'ok';
end;
$$;

-- 17. Emails sent today in Boston's date, for the daily Resend cap: one per
-- member of each intro claimed or sent today, plus policy-update links made
-- today.
create or replace function public.count_match_emails_today()
returns integer
language sql
security invoker
set search_path = public
as $$
  with day as (
    select (date_trunc('day', now() at time zone 'America/New_York')
      at time zone 'America/New_York') as start
  )
  select (
    (select count(*) from public.match_intro_members m
     join public.match_intros i on i.id = m.intro_id
     where i.status in ('sending', 'sent', 'failed')
       and greatest(i.last_try_at, i.sent_at) >= (select start from day))
    +
    (select count(*) from public.share_consent_tokens t
     where t.created_at >= (select start from day))
  )::int;
$$;

-- 17b. Who goes first this round: everyone in the last closed round who got
-- no intro, either because the matcher left them out (sat_out) or because
-- their intro was removed or never sent. Lowest id first.
create or replace function public.match_priority_ids()
returns bigint[]
language sql
stable
security invoker
set search_path = public
as $$
  with last as (
    select r.id, r.sat_out from public.match_rounds r
    where r.status = 'sent'
    order by r.id desc
    limit 1
  ),
  waited as (
    select unnest(l.sat_out) as id from last l
    union
    select m.signup_id from public.match_intro_members m
    join public.match_intros i on i.id = m.intro_id
    join last l on l.id = i.round_id
    where i.status <> 'sent'
  )
  select coalesce(array(select w.id from waited w order by w.id), '{}');
$$;

-- 18. E: 007's consume_email_verification with one change: a link that
-- carries a submission (a signup made after the "matches see your email and
-- phone" notice) also stamps contact_share_ok_at. Legacy links don't.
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
    email_kind, life_stage, open_to_other_stages, email_verified_at,
    contact_share_ok_at
  ) values (
    v_email, r.domain, r.first_name, r.phone, r.meet, r.neighborhood,
    r.bestie_types, coalesce(r.saturday, ''), r.age_confirmed, r.sms_consent,
    coalesce(r.attribution, '{}'::jsonb), r.user_agent,
    r.birth_date, r.travel, r.tenure, coalesce(r.life_now, '{}'),
    r.age_min, r.age_max, coalesce(r.interests, '{}'), r.hang_size,
    r.social_battery, coalesce(r.availability, '{}'),
    coalesce(r.icebreaker, ''), r.gender, r.pronouns,
    r.email_kind, r.life_stage, r.open_to_other_stages, now(),
    now()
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
    email_verified_at = coalesce(s.email_verified_at, now()),
    contact_share_ok_at = coalesce(s.contact_share_ok_at, now());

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

-- 19. Only the server may call these.
revoke all on function public.create_match_round(jsonb)
  from public, anon, authenticated;
grant execute on function public.create_match_round(jsonb)
  to service_role;

revoke all on function public.close_match_round_if_done(bigint)
  from public, anon, authenticated;
grant execute on function public.close_match_round_if_done(bigint)
  to service_role;

revoke all on function public.set_match_intro_removed(bigint, boolean)
  from public, anon, authenticated;
grant execute on function public.set_match_intro_removed(bigint, boolean)
  to service_role;

revoke all on function public.discard_match_round(bigint)
  from public, anon, authenticated;
grant execute on function public.discard_match_round(bigint)
  to service_role;

revoke all on function public.claim_match_intro(bigint)
  from public, anon, authenticated;
grant execute on function public.claim_match_intro(bigint)
  to service_role;

revoke all on function public.finish_match_intro(bigint, text)
  from public, anon, authenticated;
grant execute on function public.finish_match_intro(bigint, text)
  to service_role;

revoke all on function public.fail_match_intro(bigint, text)
  from public, anon, authenticated;
grant execute on function public.fail_match_intro(bigint, text)
  to service_role;

revoke all on function public.list_share_consent_needed(integer)
  from public, anon, authenticated;
grant execute on function public.list_share_consent_needed(integer)
  to service_role;

revoke all on function public.consume_share_token(text)
  from public, anon, authenticated;
grant execute on function public.consume_share_token(text)
  to service_role;

revoke all on function public.count_match_emails_today()
  from public, anon, authenticated;
grant execute on function public.count_match_emails_today()
  to service_role;

revoke all on function public.match_priority_ids()
  from public, anon, authenticated;
grant execute on function public.match_priority_ids()
  to service_role;

revoke all on function public.consume_email_verification(text)
  from public, anon, authenticated;
grant execute on function public.consume_email_verification(text)
  to service_role;

commit;

notify pgrst, 'reload schema';
