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

Why: emails aren't verified, so the old upsert (`merge-duplicates`) let anyone overwrite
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

### App validation vs. the CHECKs

The API must never accept a row that a CHECK rejects (that would surface as a 500).
`src/lib/signup-schema.ts` and `src/lib/text.ts` enforce each one at least as strictly:

| Column | DB CHECK | App rule |
| --- | --- | --- |
| `first_name` | `char_length` 1..40 | cleaned (NFC, no control chars, spaces collapsed), needs a letter or digit, 1..40 **code points** |
| `phone` | `^\+1[2-9][0-9]{2}[2-9][0-9]{6}$` | `normalizeUsPhone` builds exactly that E.164 shape |
| `meet` | one of 4 values | same 4 values (`MEET_OPTIONS`) |
| `bestie_types` | cardinality 1..5 | deduped, 1..5, each from `bestieTypes.items` |
| `saturday` | `char_length <= 280` | cleaned, newlines kept, <= 280 **code points** |
| `age_confirmed`, `sms_consent` | must be true | must be `true` |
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
{"type":"signup","data":{"firstName":"…","email":"…","phone":"+16175550123","meet":"everyone","neighborhood":"cambridge","bestieTypes":["coffee & brunch ☕"],"saturday":"…","ageConfirmed":true,"smsConsent":true,"attribution":{},"domain":"…","userAgent":"…","createdAt":"…"}}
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

-- Or fix one field after confirming it's really them (reply from that inbox).
update public.signups set first_name = 'New Name' where email = lower(trim('person@example.com'));
```
