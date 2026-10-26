# Database

`src/lib/server/store.ts` picks a storage adapter from env:

1. `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`: Supabase REST upsert (plain `fetch`, no SDK).
2. `SIGNUP_WEBHOOK_URL` (+ optional `SIGNUP_WEBHOOK_SECRET`): signed JSON POST.
3. Development with neither: JSON lines in `.data/leads.jsonl` and `.data/signups.jsonl`.

In production with nothing configured, both API routes return `503`.

## Supabase schema

Run in the Supabase SQL editor. Both tables upsert on `email`
(`POST /rest/v1/<table>?on_conflict=email` with `Prefer: resolution=merge-duplicates`),
so a repeat signup overwrites the earlier row.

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
response makes the API route return `500`.
