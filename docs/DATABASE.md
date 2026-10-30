# Database

`src/lib/server/store.ts` picks a storage adapter from env:

1. `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`: Supabase REST insert (plain `fetch`, no SDK).
2. `SIGNUP_WEBHOOK_URL` (+ optional `SIGNUP_WEBHOOK_SECRET`): signed JSON POST.
3. Development with neither: JSON lines in `.data/leads.jsonl` and `.data/signups.jsonl`.

In production with nothing configured, both API routes return `503`.

## Supabase schema

Run in the Supabase SQL editor. Both tables are **insert-only** on `email`:
`POST /rest/v1/<table>?on_conflict=email&select=id` with
`Prefer: resolution=ignore-duplicates,return=representation`, which is
`INSERT ... ON CONFLICT (email) DO NOTHING`. The first row for an email wins.

Why: an email is only verified after the row exists (see "Migration: email verification"), so the old upsert (`merge-duplicates`) let anyone overwrite
another person's name, phone and preferences, or a lead's attribution, by typing their
email. Now a repeat submission changes nothing, and the API answers the same
`200 {"ok":true}` for new and existing emails so it never reveals who has signed up.
A 409 / `23505` from PostgREST is also treated as "already there", never as an error.

**Returning user re-submits /signup:** they get the normal success and land on
`/welcome`, but their first profile stays. To change a profile, they email the privacy
contact and the owner runs the manual SQL under "Account deletion and edits" below.
The server logs `signup_duplicate` (email domain only) so you can see how often this happens.

```sql
create table if not exists public.leads (
  id          bigint generated always as identity primary key,
  email       text not null unique,
  domain      text not null,
  referrer    text,
  attribution jsonb not null default '{}'::jsonb,
  user_agent  text,
  created_at  timestamptz not null default now()
);

create table if not exists public.signups (
  id            bigint generated always as identity primary key,
  email         text not null unique,
  domain        text not null,
  first_name    text not null check (char_length(first_name) between 1 and 40),
  phone         text not null check (phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'),
  meet          text not null check (meet in ('women', 'men', 'nonbinary', 'everyone')),
  neighborhood  text not null,
  bestie_types  text[] not null check (cardinality(bestie_types) between 1 and 5),
  saturday      text not null default '' check (char_length(saturday) <= 280),
  age_confirmed boolean not null check (age_confirmed),
  sms_consent   boolean not null check (sms_consent),
  attribution   jsonb not null default '{}'::jsonb,
  user_agent    text,
  created_at    timestamptz not null default now()
);

create index if not exists signups_neighborhood_idx on public.signups (neighborhood);
create index if not exists leads_domain_idx on public.leads (domain);

-- Only the service role (server) writes. No anon/public access.
alter table public.leads   enable row level security;
alter table public.signups enable row level security;
```

`neighborhood` and `bestie_types` are validated in the app against
`src/content/landing.ts`, not in SQL, so copy edits don't need a migration.

This is the original table. A new project runs it, then the two migrations in order:
[`002_email_verification.sql`](migrations/002_email_verification.sql) and
[`003_chat_signup.sql`](migrations/003_chat_signup.sql) (see "Migration: chat signup answers").

### App validation vs. the CHECKs

The API must never accept a row that a CHECK rejects (that would surface as a 500).
`src/lib/signup-schema.ts` and `src/lib/text.ts` enforce each one at least as strictly:

| Column | DB CHECK | App rule |
| --- | --- | --- |
| `first_name` | `char_length` 1..40 | cleaned (NFC, no control chars, spaces collapsed), needs a letter or digit, 1..40 **code points** |
| `phone` | `^\+1[2-9][0-9]{2}[2-9][0-9]{6}$` | `normalizeUsPhone` builds exactly that E.164 shape |
| `meet` | one of 4 values | same 4 values (`MEET_OPTIONS`) |
| `bestie_types` | cardinality 1..5 | deduped, 1..5, each from `bestieTypes.items` |
| `saturday` | `char_length <= 280` | cleaned, newlines kept, <= 280 **code points** (the chat sends one of `saturdayOptions` or `''`) |
| `age_confirmed` | must be true | set by the server from `birth_date` (18+), never taken from the client |
| `sms_consent` | must be true | must be `true` |
| `birth_date` | `>= 1900-01-01` | `YYYY-MM-DD`, a real calendar date, age 18..120 on the day (UTC) |
| `travel`, `tenure`, `hang_size`, `social_battery`, `frequency`, `planner` | one of the stored keys | the same keys (`src/content/signup.ts`) |
| `life_now`, `availability` | `<@` the stored keys | deduped subset of the same keys; `availability` needs at least 1, `life_now` may be empty |
| `age_min`, `age_max` | each 18..60, `age_min < age_max` | integers 18..60, min < max (60 means "60+") |
| `interests` | `cardinality <= 20` | 3..20 after dedupe; each cleaned, lowercased, needs a letter or digit, <= 32 **code points** |
| `icebreaker` | `char_length <= 140` | cleaned, single line, <= 140 **code points**, may be empty |
| all `text` / `jsonb` | no NUL, valid UTF-8 | `cleanText` strips control chars and repairs lone surrogates in every stored string, including attribution, referrer and user agent |

`char_length` counts Unicode code points. JS `.length` counts UTF-16 units ("😀" is 2),
so the app counts with `charLength()` (code points) to match. The `<textarea maxLength>`
in the browser counts UTF-16 units, which is stricter, so the client never sends more
than the server allows.

## Webhook payload

```http
POST $SIGNUP_WEBHOOK_URL
Content-Type: application/json
X-Bestie-Timestamp: 1761350400
X-Bestie-Signature: sha256=<hex>   # only when SIGNUP_WEBHOOK_SECRET is set

{"type":"lead","data":{"email":"…","domain":"…","referrer":null,"attribution":{},"userAgent":"…","createdAt":"…"}}
{"type":"signup","data":{"firstName":"…","email":"…","phone":"+16175550123","birthDate":"1996-04-12","meet":"everyone","neighborhood":"cambridge","travel":"transit","tenure":"2_to_5","lifeNow":["new_job"],"ageMin":24,"ageMax":34,"bestieTypes":["coffee & brunch ☕"],"interests":["red sox","pickleball","dogs"],"saturday":"…","hangSize":"small_group","socialBattery":"middle","availability":["weekday_evenings"],"frequency":"biweekly","planner":"both","icebreaker":"","ageConfirmed":true,"smsConsent":true,"attribution":{},"domain":"…","userAgent":"…","createdAt":"…"}}
```

Verify with `HMAC_SHA256(secret, "<X-Bestie-Timestamp>.<raw body>")`, compare in
constant time, and reject timestamps older than about 5 minutes. A non-2xx
response makes the API route return `500` (`503` for a 5xx, timeout or network error).
Receivers should be insert-only on `email` too: ignore a repeat, never overwrite.
The webhook is not retried, since we can't assume the receiver dedupes.

## Timeouts and retries

Every Supabase/webhook request has an 8s timeout. Supabase calls are retried once,
after 250ms, on a network error only (connection refused, DNS, reset). That is safe
because insert-ignore is idempotent. Timeouts are not retried. Failures map to:

| Failure | Log `providerCode` | API status |
| --- | --- | --- |
| timeout | `timeout` | `503 unavailable` + `Retry-After: 30` |
| network error after retry | `network` | `503 unavailable` |
| Supabase 5xx (paused, overloaded) | PostgREST code | `503 unavailable` |
| Supabase 4xx (bad key, schema drift) | PostgREST code | `500 server_error` |

Error logs carry `adapter`, `status`, `providerCode` and a redacted `providerMessage`
(text after `: ` and any quoted value removed, emails and digit runs masked). PostgREST
`details` is never read, because it holds the failing row.

## Rate limiting and client IP

Limits: `/api/enroll` 5/min per IP (counted before validation), `/api/signup` 3 valid
submissions/min per IP. IPv6 clients are keyed by their /64. The IP is used only as an
in-memory key; it is never stored or logged.

- **Vercel:** the edge overwrites `x-forwarded-for`, `x-real-ip` and
  `x-vercel-forwarded-for`. Verified on production 2026-10-25: 8 requests with
  different spoofed values in all three headers still got 429 on the 6th.
  The app reads `x-vercel-forwarded-for`, then `x-real-ip`, then the first XFF hop.
- **Self-hosted:** put `next start` behind a proxy that sets `X-Real-IP $remote_addr`
  (nginx) or appends to XFF. The app reads `x-real-ip`, then the **last** XFF hop.
  Exposed directly, every header is client-controlled and the limiter is advisory.

The limiter is per serverless instance. Vercel Fluid compute reuses warm instances, so
a burst from one IP usually hits the same counters (the production test above did),
but a spread-out attack across cold instances gets more than 5/min. That is the
accepted trade-off for a free setup: the honeypot (`bestie_hp`), insert-only writes
(spam can't overwrite anyone) and the work-email filter carry the rest. If abuse shows
up in the logs (`enroll_rate_limited`, `enroll_saved` spikes), swap in a shared limiter
(Upstash Redis) behind the same `RateLimiter` interface.

## Keepalive cron and lead retention

Supabase pauses free projects after about 7 days without activity. `vercel.json`
schedules `GET /api/cron/keepalive` once a day at 09:00 UTC (Hobby allows one run a
day; Vercel may fire it any time within that hour). The route:

1. Checks `Authorization: Bearer <CRON_SECRET>` in constant time. Wrong or missing
   header: `401`. `CRON_SECRET` unset or shorter than 16 chars: `503` and an error log
   line `cron_secret_missing` / `cron_secret_weak`.
2. Reads one id: `GET /rest/v1/leads?select=id&limit=1`. Failure: `503`, log `keepalive_failed`.
3. Calls `public.purge_stale_leads` to enforce the privacy policy's promise that waitlist
   emails that never became signups are deleted after 12 months. Dry run (count only)
   unless `LEADS_RETENTION_MODE=delete`. Logs `lead_retention` with `mode` and `count`,
   never emails. If the function doesn't exist yet it logs `lead_retention_failed`
   (`PGRST202`) and the keepalive still returns 200.

4. Calls `purge_email_verifications` and `purge_unverified_signups` (see "Migration: email
   verification" below). Dry run unless `VERIFY_RETENTION_MODE=delete`. Logs
   `verify_token_retention` / `unverified_signup_retention` with `mode` and `count`. A missing
   function logs `<event>_failed` and doesn't fail the keepalive.

5. Deletes face-check files that are due (see "Migration: face check" below): selfie frames once
   a human decides the check or 30 days pass, and every file of a failed check or one left
   unfinished 7 days past its expiry. **No dry run**: the privacy policy promises selfies are gone
   within 30 days. It deletes through the Storage API first and marks the checks after, so a failed
   delete is retried the next day. Logs `face_file_retention` with `checks` and `paths` (paths
   asked to be deleted, missing ones included), or `face_file_retention_failed`.

Check runs in Vercel > Project > Cron Jobs (or Logs, filter `/api/cron/keepalive`).

## Deploy checklist (owner)

1. **Add `CRON_SECRET` in Vercel.** Project > Settings > Environment Variables >
   Add: name `CRON_SECRET`, value from `openssl rand -hex 32`, environment
   **Production** only. Save, then redeploy (Deployments > ... > Redeploy) so the
   cron starts sending it. Don't prefix it with `NEXT_PUBLIC_`.
2. **Run the SQL below** in Supabase > SQL Editor. It creates the retention function.
   No table change is needed for insert-only writes: the existing `unique` on `email`
   is what `on_conflict=email` uses.
3. Wait for the next daily run (or trigger it from Vercel > Cron Jobs > Run) and look
   for `lead_retention` with `"mode":"dry_run"` in the logs. When the count looks
   right, add `LEADS_RETENTION_MODE` = `delete` (Production) and redeploy.

### SQL migration: retention function

```sql
-- Counts (dry run) or deletes leads older than 12 months whose email never signed up.
-- Returns the number of rows. Called by /api/cron/keepalive via /rest/v1/rpc.
create or replace function public.purge_stale_leads(dry_run boolean default true)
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
    from public.leads l
    where l.created_at < now() - interval '12 months'
      and not exists (select 1 from public.signups s where s.email = l.email);
  else
    delete from public.leads l
    where l.created_at < now() - interval '12 months'
      and not exists (select 1 from public.signups s where s.email = l.email);
    get diagnostics n = row_count;
  end if;
  return n;
end;
$$;

-- Supabase grants EXECUTE on new public functions to anon/authenticated by default.
-- Only the server (service_role) may call this one.
revoke all on function public.purge_stale_leads(boolean) from public, anon, authenticated;
grant execute on function public.purge_stale_leads(boolean) to service_role;
```

Optional check that the unique constraints exist (both rows should print):

```sql
select conrelid::regclass as table_name, conname
from pg_constraint
where contype = 'u' and conrelid in ('public.leads'::regclass, 'public.signups'::regclass);
```

### Account deletion and edits (manual)

Requests come to the privacy contact. Run in the SQL editor, replacing the address:

```sql
-- Delete everything we hold for one person.
delete from public.signups where email = lower(trim('person@example.com'));
delete from public.leads   where email = lower(trim('person@example.com'));
delete from public.email_verifications
where email = lower(trim('person@example.com'));

-- Face check (migration 004): list their checks first, to delete the files.
select id, status from public.face_checks
where email = lower(trim('person@example.com'));
-- Then Storage > face-checks > delete each folder named after an id above
-- (photos and any selfie frames live under <id>/). Then the rows:
delete from public.face_checks where email = lower(trim('person@example.com'));

-- Or fix one field after confirming it's really them (reply from that inbox).
update public.signups set first_name = 'New Name' where email = lower(trim('person@example.com'));
```

## Migration: email verification

Adds double opt-in: after `/api/signup`, the person gets an email with a link that proves they
own the address. The same SQL is in
[`docs/migrations/002_email_verification.sql`](migrations/002_email_verification.sql); paste
either one. Every line is under 90 characters, and every statement is safe to run twice.

What it adds:

| Object | Job |
| --- | --- |
| `signups.email_verified_at` | `null` until the person confirms. **Only verified signups may be matched.** Matching isn't built yet; whoever builds it must filter `where email_verified_at is not null`. |
| `email_verifications` | One row per link sent: `email`, `token_hash` (hex SHA-256 of the token, never the token), `expires_at` (created + 30 min), `used_at`, `created_at`. RLS on, no policies, no anon/authenticated grants. |
| `create_email_verification(p_email, p_token_hash)` | Under a per-email lock: `'no_signup'` if there is no signup row, `'already_verified'`, `'rate_limited'` if 3 links were made for the email in the last hour, else inserts and returns `'created'`. Only `'created'` sends mail. |
| `consume_email_verification(p_token_hash)` | One `UPDATE ... where used_at is null and expires_at > now()` marks the link used, then stamps `signups.email_verified_at`. Returns `'verified'`, `'expired'`, `'used'` or `'invalid'`, never the email. Two racing clicks get one `'verified'` and one `'used'`. |
| `purge_email_verifications(dry_run)` | Counts or deletes used/expired links older than 1 day. |
| `purge_unverified_signups(dry_run)` | Counts or deletes signups still unverified 7 days after `created_at`. |

All four functions are `security invoker`, `set search_path = public`, revoked from
`public, anon, authenticated` and granted to `service_role` only. The app calls them through
`POST /rest/v1/rpc/<name>` with the service role key (`src/lib/server/store.ts`).

How the app uses them:

- `/api/signup` saves the row (insert-only, as before), then in `after()` creates a link and
  emails it. The response is the same `200 {"ok":true}` and takes the same time whether the
  address is new, already signed up but unverified (fresh link, max 3/hour) or verified (nothing).
- `GET /verify?token=...` only shows a "confirm my email" button. Mail scanners such as Outlook
  Safe Links open links before people do, so a GET must never consume. The button POSTs to
  `/api/verify`, which hashes the token and calls `consume_email_verification`.
- `/api/verify/resend` runs the same create-and-send path and always answers `200`.
- The webhook adapter has nowhere to keep tokens: with only `SIGNUP_WEBHOOK_URL`, no
  verification email goes out (log `verify_store_unsupported`).
- Logs: `verify_email_sent` / `verify_email_failed` (domain + Resend status),
  `verify_skipped_<status>` (domain), `verify_result` (status only),
  `verify_email_unconfigured` (production without `RESEND_API_KEY`). Never the address or token.
  The token does show up in Vercel's request log as part of the `/verify` URL; it is single use
  and dies after 30 minutes.

```sql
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
```

### Owner checklist: email verification

1. **Resend.** In resend.com > Domains, add `bostonareabestie.com` and add the DNS records it
   shows (SPF, DKIM, and the return-path MX) at your DNS host. Wait until the domain says
   *Verified*. Then API Keys > Create, permission **Sending access**, domain
   `bostonareabestie.com`. Copy the key (starts with `re_`).
2. **Supabase.** SQL Editor > New query > paste `docs/migrations/002_email_verification.sql` >
   Run. It should end with "Success. No rows returned". Check it took:
   ```sql
   select proname from pg_proc
   where proname in ('create_email_verification','consume_email_verification',
     'purge_email_verifications','purge_unverified_signups');
   ```
   Four rows. Run the SQL **before** deploying the code: until then `/api/verify` answers 500
   and the signup log shows `verify_create_failed` with `PGRST202` (signups still save).
3. **Vercel env.** Project > Settings > Environment Variables > Add `RESEND_API_KEY` = the key,
   environment **Production** (add Preview too only if you want previews to send real mail).
   Don't prefix it with `NEXT_PUBLIC_`. Leave `VERIFY_RETENTION_MODE` unset for now.
4. **Deploy** (push to `main`, or Deployments > Redeploy so the new env var is picked up).
5. **Check after deploy:**
   - Sign up with your own work email. `/welcome` says "check your inbox". The email arrives
     from `Boston Area Bestie <verify@bostonareabestie.com>`; replying goes to hello@.
   - Open the link: you see a "confirm my email" button, not "you're verified". Tap it:
     "you're verified", and the address bar shows `/verify` with no token.
   - Open the same link again and tap: "this link was already used".
   - In Supabase: `select email_verified_at from signups where email = '<you>';` is set.
   - Vercel > Logs: `verify_email_sent` with `"status":200`. If you see
     `verify_email_unconfigured`, the key isn't in Production; if `verify_email_failed` with
     403/422, the domain isn't verified in Resend yet.
6. **Retention.** After the next daily cron, Vercel > Logs shows `verify_token_retention` and
   `unverified_signup_retention` with `"mode":"dry_run"` and a count.
   **Signups from before this launch never got a link**, so they are unverified and older than
   7 days: the first `delete` run would remove them. Count them first:
   ```sql
   select count(*) from public.signups
   where email_verified_at is null and created_at < now() - interval '7 days';
   ```
   Either ask those people to confirm (each can use "send me a new link" on `/welcome`, or you
   can POST their address to `/api/verify/resend`), or accept that the privacy policy now says
   unverified signups are deleted after 7 days. Then set `VERIFY_RETENTION_MODE` = `delete`
   (Production) and redeploy.

## Migration: gender, pronouns and age

The chat asks "how do you identify?" (`woman`, `man`, `nonbinary`, matching the `meet` values so
intros can be mutual) and "what pronouns should i use?" right after the birthday. SQL:
[`docs/migrations/005_gender_age.sql`](migrations/005_gender_age.sql). Run it **before** the
deploy that asks these questions, or signups fail with `PGRST204`.

Age isn't stored, because a stored number goes stale on every birthday. The view
`signups_with_age` (Table Editor, next to the tables) adds an `age` column worked out from
`birth_date` in Boston's date each time you open it. Rows from before migration 003 have no
birthday, so their age is empty.

## Migration: chat signup answers

`/signup` is a text-thread chat (`src/app/signup/chat-signup.tsx`) that asks more than the old
form did. The answers go to the same `signups` row, so the table needs 13 more columns. The SQL is
[`docs/migrations/003_chat_signup.sql`](migrations/003_chat_signup.sql). Every line is under 90
characters, and it is safe to run twice.

| Column | Type | Holds |
| --- | --- | --- |
| `birth_date` | `date` | Birthday. The server derives `age_confirmed` from it. Members only ever see the age. |
| `travel` | `text` | `neighborhood` \| `transit` \| `anywhere` |
| `tenure` | `text` | Time in Boston: `new` \| `under_2` \| `2_to_5` \| `over_5` \| `local` |
| `life_now` | `text[]`, default `{}` | Optional: `new_job`, `new_grad`, `remote`, `new_parent`, `recently_single`, `career_change` |
| `age_min`, `age_max` | `smallint` | Age range they want to meet, 18..60 (60 = "60+") |
| `interests` | `text[]`, default `{}` | 3..20 lowercase interests, starter list or typed in |
| `hang_size` | `text` | `one_on_one` \| `small_group` \| `either` |
| `social_battery` | `text` | `low` \| `middle` \| `high` |
| `availability` | `text[]`, default `{}` | `weekday_mornings`, `weekday_evenings`, `weekend_mornings`, `weekend_afternoons`, `weekend_nights`, `varies` |
| `frequency` | `text` | `weekly` \| `biweekly` \| `monthly` \| `flexible` |
| `planner` | `text` | `planner` \| `plus_one` \| `both` |
| `icebreaker` | `text`, default `''` | Optional question for their intros, <= 140 characters. Shown to matches. |

The stored values are keys, not the words people see. The labels live in
`src/content/signup.ts` (`travelOptions`, `tenureOptions`, ...) and can change freely; a new or
renamed **key** needs the CHECK in the SQL changed too. `saturday` keeps its old free-text column:
the chat stores the chosen sentence, or `''` when skipped.

Rows from before this migration have `null` (or `{}` / `''`) in the new columns, and every
CHECK allows that. Only new signups are required to have them.

Matching isn't built yet. When it is, filter `where email_verified_at is not null` (migration
002) and treat `null` chat columns as "unknown", not as a preference.

### Owner checklist: chat signup

1. **Supabase first.** SQL Editor > New query > paste `docs/migrations/003_chat_signup.sql` > Run.
   It should end with "Success. No rows returned". Check it took (13 rows):
   ```sql
   select column_name from information_schema.columns
   where table_schema = 'public' and table_name = 'signups'
     and column_name in ('birth_date','travel','tenure','life_now','age_min','age_max',
       'interests','hang_size','social_battery','availability','frequency','planner',
       'icebreaker');
   ```
   Deploying the code before this makes every signup fail: PostgREST answers `PGRST204`
   ("could not find the column"), the log shows `signup_save_failed` with that code, and people
   see "something broke on our end".
2. **Deploy** (push to `main`).
3. **Check after deploy:** sign up through the whole chat with your own work email, then
   ```sql
   select birth_date, travel, interests, availability, age_min, age_max, icebreaker
   from public.signups where email = lower(trim('you@yourwork.com'));
   ```
   One row with your answers. Vercel > Logs shows `signup_saved`.
4. **Webhook receivers** (only if you use `SIGNUP_WEBHOOK_URL`): signup events now carry the new
   camelCase fields shown under "Webhook payload". Ignore unknown fields or add columns for them.

## Migration: face check

After someone confirms their email, `/photos` takes 1 to 3 photos and `/selfie` takes a live selfie
with a head-turn challenge. The server compares the selfie with every photo using open models
(`models/face/`, run by `src/lib/server/face/`): a clear match passes, a close call goes to a human,
a poor match gets one retake and then a human. Nothing is auto-rejected. Face embeddings are never
stored, only the lowest match score. The SQL is
[`docs/migrations/004_face_check.sql`](migrations/004_face_check.sql). Every line is under 90
characters, and it is safe to run twice. Needs 002.

What it adds:

| Object | Job |
| --- | --- |
| `signups.face_checked_at` | `null` until a check passes (automatically or by a human). |
| `face_checks` | One row per face-check token. `email`, `verification_id` (the email link that started it, one check per link), `token_hash` (hex SHA-256, never the token), `expires_at` (24 hours), `consent_at`, `photo_slots` (1..3), `selfie_attempts`, the live challenge (`challenge_hash`, `challenge_steps`, `challenge_expires_at`, 2 minutes), `status` (`open` \| `passed` \| `needs_review` \| `failed`), `score`, `review_reason` (`grey_zone` \| `retakes_used` \| `no_camera`), `decided_at`, `decided_by` (`auto` \| `human`), `selfies_deleted_at`, `photos_deleted_at`. RLS on, no policies. |
| Storage bucket `face-checks` | Private, JPEG only, 5 MB per file. `<id>/photo-<slot>.jpg` (re-encoded, max 1600 px, no EXIF) and, only for checks waiting on a human, `<id>/selfie-<attempt>-<step>.jpg`. |
| `create_face_check`, `get_face_check`, `consent_face_check`, `set_face_check_photo`, `start_face_challenge`, `consume_face_challenge`, `save_face_result` | Called by the app with the service role. `get_face_check` never returns the email. |
| `decide_face_check(id, passed)` | For you, in the SQL Editor. Not callable by the app. |
| `face_files_due`, `mark_face_files_deleted` | Retention, called by the keepalive cron (step 5 above). |

**Matching rule:** introduce only signups with `email_verified_at is not null` **and**
`face_checked_at is not null`. Matching isn't built yet; whoever builds it must filter on both.

The score bands, head-turn thresholds and minimum face size live in
`src/lib/server/face/bands.ts`. They come from celebrity photos, which score higher than real
selfies. Recalibrate on about 20 real selfie pairs (`npm run face:eval` shows the method).

### Reviewing checks that need a human

**Easy way: `/admin`.** Set `ADMIN_PASSWORD` (16+ characters, Production) in Vercel and redeploy.
Open `https://bostonareabestie.com/admin`; the browser asks for a login (any username, that
password). Each waiting person shows their name, email, phone, why they're waiting, their photos
and selfie frames, and **approve** / **reject** buttons. Approve does what `decide_face_check(id,
true)` does: the check becomes `passed` and `signups.face_checked_at` is stamped. The SQL steps
below still work if you prefer them.


1. List what's waiting, oldest first:
   ```sql
   select id, review_reason, score, selfie_attempts, photo_slots, created_at
   from public.face_checks
   where status = 'needs_review'
   order by created_at;
   ```
   `grey_zone`: the selfie looked somewhat like the photos (score 0.30 to 0.50). `retakes_used`:
   two attempts failed a head turn or scored low. `no_camera`: they had no camera, so there is no
   selfie; judge the photos alone (one person, plausible, not a celebrity or stock photo).
2. Supabase > Storage > `face-checks` > open the folder named after the `id`. Compare
   `photo-*.jpg` with `selfie-<attempt>-straight.jpg` (and the `-left`/`-right` frames: the head
   should really turn, and it should be the same person in all three).
3. Decide in the SQL Editor:
   ```sql
   select public.decide_face_check(42, true);   -- passed: stamps signups.face_checked_at
   select public.decide_face_check(42, false);  -- failed
   ```
   It answers `passed`, `failed` or `not_waiting` (already decided or wrong id).
4. The next daily cron deletes the selfie frames of every decided check, and all files of a
   failed one. Undecided selfies are deleted 30 days after the check started, decision or not, so
   review within a few days. The member is told "we'll text you within 2 days" (`src/content/face-check.ts`):
   texting them the outcome is manual for now.

### Owner checklist: face check

1. **Supabase first.** SQL Editor > New query > paste `docs/migrations/004_face_check.sql` > Run.
   It should end with "Success. No rows returned". Check it took:
   ```sql
   select proname from pg_proc
   where proname in ('create_face_check','get_face_check','consent_face_check',
     'set_face_check_photo','start_face_challenge','consume_face_challenge',
     'save_face_result','decide_face_check','face_files_due','mark_face_files_deleted');
   select id, public, file_size_limit, allowed_mime_types
   from storage.buckets where id = 'face-checks';
   ```
   Ten rows, then one row with `public = false`. If the bucket row is missing (some projects
   restrict SQL on `storage`), create it in Storage > New bucket: name `face-checks`, **not**
   public, file size limit 5 MB, allowed MIME type `image/jpeg`.
   Deploying before this: `/api/verify` still verifies emails but logs
   `face_check_create_failed` (`PGRST202`) and shows the "email us" fallback instead of
   "add my photos".
2. **Vercel env.** Project > Settings > Environment Variables > Add
   `ONNXRUNTIME_NODE_INSTALL` = `skip`, all environments. It stops `onnxruntime-node`'s install
   script from downloading GPU libraries on Vercel's Linux build machines. `next.config.ts` already
   keeps them out of the bundle; this saves the download.
3. **Deploy** (push to `main`).
4. **Check the bundle.** Vercel > Deployments > the new one > Functions (or the build log):
   `/api/face-check/photos` and `/api/face-check/selfie` should be roughly 80 to 90 MB, under the
   250 MB limit. If a face route fails with `Library not loaded: libonnxruntime` or
   `libonnxruntime.so.1: cannot open shared object file`, the tracing includes in
   `next.config.ts` didn't match: check the platform folder name.
5. **Check on real phones** (iPhone Safari and Android Chrome): sign up with your own work email,
   confirm, add a photo, take the selfie. The camera prompt should appear only after tapping
   "turn on my camera". Turn your head the way each step says: if every turn comes back
   "we couldn't see the head turn", flip `LEFT_TURN_SIGN` in `src/lib/server/face/bands.ts`.
   Then check Supabase: your `face_checks` row is `passed` and `signups.face_checked_at` is set.
   Vercel > Logs: `face_check_started`, `face_photo_stored`, `face_challenge_started`,
   `face_selfie_result`. None of them should contain a token, score or email.
6. **Retention.** After the next daily cron, Vercel > Logs shows `face_file_retention`.
7. **Existing members.** People who confirmed their email before this launch never got a
   face-check token, and there is no way yet to start a check later (the token only comes from
   `POST /api/verify`, and it lives in one browser tab for 24 hours). Decide how to invite them
   before relying on `face_checked_at` for matching.
