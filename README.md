# Boston Area Bestie

Landing page and signup funnel for a friend-matching service in Boston. A visitor enters a work or
school email on `/`, lands on `/signup` with the email prefilled, fills in a short profile, and ends
on `/welcome`, which asks them to confirm the email from a link we send. Consumer inboxes (gmail,
yahoo, outlook and friends) are turned away.

Built with Next.js 16.4 (App Router, Turbopack, Cache Components), React 19.3, TypeScript 5.9 strict
and Tailwind CSS 4.3. No runtime dependencies beyond Next and React: validation, rate limiting and
storage are hand-written.

## Quickstart

```bash
npm install
cp .env.example .env.local   # optional in dev, every var has a default
npm run dev                  # http://localhost:3000
```

In dev with no storage configured, leads and signups are appended to `.data/leads.jsonl` and
`.data/signups.jsonl` (gitignored). Verification links live in memory, and without
`RESEND_API_KEY` the link is printed to the dev server console: open it to test `/verify`.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server on :3000 |
| `npm run build` | Production build. Does not lint in Next 16. |
| `npm run start` | Serve the build. `PORT=3100 npm run start` to pick a port. |
| `npm run lint` | ESLint 9 flat config |
| `npm run typecheck` | `next typegen && tsc --noEmit` (route types, then strict type check) |
| `npm test` | Vitest unit tests in `tests/` (validators, text cleanup, attribution, client IP, rate limiter, store adapters, API routes, email verification, keepalive cron) |
| `npm run test:watch` | Vitest in watch mode |

API smoke test against a running server: `bash .claude/skills/landing-page-qa/api-matrix.sh`
(defaults to `http://localhost:3100`, override with `BASE=`).

## Environment variables

All optional in dev. `NEXT_PUBLIC_*` values are inlined into the browser bundle at build time, so
never put a secret behind that prefix. The full annotated list is in `.env.example`.

| Name | Side | Default | Purpose |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | public | `https://bostonareabestie.com` | Canonical origin for metadata, sitemap, robots |
| `NEXT_PUBLIC_SIGNUP_URL` | public | `/signup` | Where the landing email form sends people |
| `NEXT_PUBLIC_DISABLE_TRACKING` | public | `false` | `true` turns off analytics calls |
| `NEXT_PUBLIC_CAREERS_URL` | public | `/careers` | Footer link |
| `NEXT_PUBLIC_TERMS_URL` | public | `/legal/terms` | Footer link |
| `NEXT_PUBLIC_PRIVACY_URL` | public | `/legal/privacy` | Footer link |
| `NEXT_PUBLIC_COOKIES_URL` | public | `/legal/cookies` | Footer link |
| `SUPABASE_URL` | server | none | Supabase project URL (storage option 1). A pasted `/rest/v1` path is stripped. |
| `SUPABASE_SERVICE_ROLE_KEY` | server, secret | none | Service role key. Bypasses RLS: server only. |
| `SIGNUP_WEBHOOK_URL` | server | none | Webhook endpoint (storage option 2) |
| `SIGNUP_WEBHOOK_SECRET` | server, secret | none | Signs webhook bodies with HMAC-SHA256 |
| `CRON_SECRET` | server, secret | none | Bearer token Vercel Cron sends to `/api/cron/keepalive`. 16+ chars, or the route answers 503. |
| `LEADS_RETENTION_MODE` | server | dry run | `delete` lets the cron delete stale leads. Anything else only counts them. |
| `RESEND_API_KEY` | server, secret | none | Sends the verification email through Resend. Unset in dev: the link is printed to the server console. Unset in production: no email, log `verify_email_unconfigured`. |
| `VERIFY_RETENTION_MODE` | server | dry run | `delete` lets the cron delete used/expired verify links (1 day+) and signups unverified after 7 days. Anything else only counts them. |
| `VERCEL` | set by Vercel | none | Don't set it yourself. `1` makes the app trust `x-vercel-forwarded-for` and send `upgrade-insecure-requests`. |

Public env vars fall back to their default when unset **or empty** (`src/config/site.ts` uses `||`).

## Storage

`src/lib/server/store.ts` picks one adapter per request, first match wins:

1. **Supabase**: `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` set. Inserts into `leads` and
   `signups` over the REST API (plain `fetch`, no SDK).
2. **Webhook**: `SIGNUP_WEBHOOK_URL` set. POSTs `{"type":"lead"|"signup","data":{...}}`. With
   `SIGNUP_WEBHOOK_SECRET`, adds `X-Bestie-Timestamp` and
   `X-Bestie-Signature: sha256=HMAC_SHA256(secret, "<timestamp>.<raw body>")`.
3. **Local file**: nothing set and not production. Appends JSON lines under `.data/`.

**Writes are insert-only.** Supabase calls use `?on_conflict=email` with
`Prefer: resolution=ignore-duplicates,return=representation`, so the first row for an email wins and a
repeat is a no-op (a 409 / `23505` counts as a duplicate too). Emails aren't verified, so an upsert
would let anyone overwrite another person's profile by typing their address. The API answers the same
`200 {"ok":true}` for new and repeat emails and logs `lead_duplicate` / `signup_duplicate` (domain
only). A person who wants to change their profile emails the contact address, and the owner runs the
manual SQL in [docs/DATABASE.md](docs/DATABASE.md#account-deletion-and-edits-manual).

Every stored string goes through `cleanText` in `src/lib/text.ts` (NFC, no control characters, no lone
surrogates). Lengths are counted in code points, the same unit as Postgres `char_length()`.

Each request has an 8s timeout. Supabase calls retry once after 250ms on a network error only (the
insert is idempotent). Timeouts, network failures and upstream 5xx (a paused project looks like this)
return **503** with `Retry-After: 30`. Other provider errors (bad key, schema drift) return **500**.
The webhook is never retried.

Table schema, retention function and webhook verification: [docs/DATABASE.md](docs/DATABASE.md).

### Production without a store

If `NODE_ENV=production` (that includes `npm run start`) and neither Supabase nor the webhook is
configured, `/api/enroll` and `/api/signup` return **503** `{"ok":false,"reason":"unavailable"}` and
log `store_unconfigured`. Nothing is written to disk. The pages still render, and the signup form
shows "signups are paused for a moment". This is on purpose: a serverless filesystem would lose the data.

## API

`POST /api/enroll` and `POST /api/signup` take JSON only (`Content-Type: application/json`, exactly,
with an optional UTF-8 charset; `text/plain; x=application/json` is refused). Every response is JSON
with `Cache-Control: no-store`.

| Status | Meaning |
| --- | --- |
| 200 | Saved, **or** the email was already there (nothing changed), **or** the hidden `bestie_hp` honeypot was filled (nothing saved). Same body for all three. |
| 400 | Bad JSON, or validation failed (`reason` on enroll, per-field `errors` on signup) |
| 405 | Any other method. JSON `{"ok":false,"reason":"method_not_allowed"}` with `Allow: POST`. |
| 413 | Body over 4KB (enroll) or 8KB (signup) |
| 415 | Content type is not `application/json` |
| 429 | Rate limited, with `Retry-After`. Enroll: 5 per minute per IP. Signup: 3 valid submissions per minute per IP. |
| 503 | No store configured, or the store timed out / was unreachable / returned 5xx. `Retry-After: 30`. |
| 500 | The store rejected the write for another reason |

`GET /api/cron/keepalive` (Vercel Cron only): 401 without `Authorization: Bearer $CRON_SECRET`,
503 if `CRON_SECRET` is unset or under 16 chars, 405 with `Allow: GET` for other methods.

Logs are one JSON line per event and carry the email domain, never the full email, phone or IP.

## Email verification

After a successful `POST /api/signup`, the server emails a link from
`Boston Area Bestie <verify@bostonareabestie.com>` (reply-to `hello@bostonareabestie.com`, both in
`src/config/site.ts`) through Resend's REST API. The link is `/verify?token=<43 chars>`: 32 random
bytes, base64url. Only `SHA-256(token)` is stored. It expires after 30 minutes and works once.

- `GET /verify` only renders a "confirm my email" button. It never consumes the token, because
  corporate mail scanners (Outlook Safe Links and friends) open every link in an email first.
  The page is `noindex`, sends `Referrer-Policy: no-referrer`, and drops the token from the
  address bar after a result.
- `POST /api/verify {token}` consumes it atomically in `public.consume_email_verification` and
  answers `200 {"ok":true,"status":"verified"|"expired"|"used"|"invalid"}`. 10/min per IP.
- `POST /api/verify/resend {email, bestie_hp}` answers `200 {"ok":true}` for every well-formed
  request (unknown, verified, over the cap or invalid address alike). 3/min per IP, plus 3 links
  per email per hour in SQL.
- New and repeat signups get the same response. An unverified repeat gets a fresh link (under
  the cap), a verified one gets nothing. The mail goes out in `after()`, so timing doesn't tell.
- Only verified signups (`email_verified_at is not null`) should be matched. Matching isn't built
  yet; whoever builds it must filter on that column.

Schema, SQL functions and the owner checklist: [docs/DATABASE.md](docs/DATABASE.md#migration-email-verification).

## Rate limiting

The limiter in `src/lib/server/rate-limit.ts` keeps counters in memory, per serverless instance, so
a cold start resets them. The key comes from `src/lib/server/client-ip.ts`:

- **On Vercel** (`VERCEL=1`): `x-vercel-forwarded-for`, then `x-real-ip`, then the first
  `x-forwarded-for` hop. Vercel's edge overwrites all three, so clients can't spoof them.
- **Self-hosted**: `x-real-ip`, then the **last** `x-forwarded-for` hop (the one your proxy appended).
  Put `next start` behind a proxy that sets `X-Real-IP $remote_addr`. Exposed directly, every header
  is client-controlled and the limiter is advisory.
- IPv6 addresses are keyed by their /64, so one machine can't rotate addresses to dodge the limit.

The IP is only an in-memory key. It is never stored or logged. If abuse shows up, implement the same
`RateLimiter` interface on Upstash Redis and export it as `enrollLimiter` / `signupLimiter`; the
routes don't change.

## Keepalive cron and lead retention

`vercel.json` schedules `GET /api/cron/keepalive` daily at 09:00 UTC. It does one cheap Supabase read
so the free project doesn't pause after about 7 idle days, then calls the `purge_stale_leads` RPC:
leads older than 12 months that never became signups are counted (dry run, the default) or deleted
(`LEADS_RETENTION_MODE=delete`). It logs `lead_retention` with the mode and count, never emails. If
the function doesn't exist yet, it logs `lead_retention_failed` and the keepalive still returns 200.
It then runs `purge_email_verifications` (used or expired links older than 1 day) and
`purge_unverified_signups` (signups still unverified 7 days after `created_at`), both dry runs
unless `VERIFY_RETENTION_MODE=delete`. Logs `verify_token_retention` and
`unverified_signup_retention` with mode and count.

## Deploy on Vercel

1. Import the repo. Framework preset: Next.js. No build settings to change.
2. Set `NEXT_PUBLIC_SITE_URL` to the production origin, plus one storage option
   (`SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`, or `SIGNUP_WEBHOOK_URL` + `SIGNUP_WEBHOOK_SECRET`).
   Without one, the API returns 503.
3. Follow the **owner deploy checklist** in
   [docs/DATABASE.md](docs/DATABASE.md#deploy-checklist-owner): add `CRON_SECRET` (Production),
   run the retention SQL, check a dry run in the logs, then set `LEADS_RETENTION_MODE=delete`.
4. `NEXT_PUBLIC_*` changes need a redeploy, since they are baked in at build time. Server vars are
   read per request, but Vercel only hands new values to new deployments, so redeploy after any change.

Security headers live in `next.config.ts`: CSP (plus `upgrade-insecure-requests` on Vercel), HSTS,
`X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `nosniff`, a strict
`Referrer-Policy` and a locked-down `Permissions-Policy`.

## Project structure

```
src/
  app/
    page.tsx               landing page (Server Component)
    signup/                profile form (client leaf: signup-form.tsx)
    welcome/               "check your inbox" page with the resend form, noindex
    verify/                confirm button for the emailed link (never consumes on GET), noindex
    api/enroll/route.ts    step 1: save the email as a lead
    api/signup/route.ts    step 2: save the full profile, then email a verification link
    api/verify/            POST: consume a link; resend/: send a new one
    api/cron/keepalive/    daily Supabase ping + lead and verification retention (vercel.json)
    careers/, legal/[doc]/ footer pages
    icon.tsx, apple-icon.tsx, opengraph-image.tsx, manifest.ts, robots.ts, sitemap.ts
    globals.css            Tailwind import, --bestie-* tokens, @theme inline, @utility glass-card
  components/landing/      landing sections; email-form.tsx and site-header.tsx are the client leaves
  components/verify/       verify-panel.tsx (confirm button) and resend-form.tsx, client leaves
  config/site.ts           brand, URLs, UTM defaults, public env flags (rebrand here)
  content/landing.ts       all user-facing copy, neighborhoods, bestie types
  content/legal.ts         terms, privacy and cookie policies rendered by legal/[doc]
  content/email.ts         verification email copy
  lib/
    email.ts               checkWorkEmail, detectSchool (shared by forms and routes)
    signup-schema.ts       validateSignup, phone normalization (shared)
    text.ts                cleanText, charLength, truncate (code points, shared)
    honeypot.ts            HONEYPOT_FIELD ("bestie_hp"), isHoneypotHit (shared)
    verify.ts              token shape, TTL, statuses, sessionStorage helpers (shared)
    analytics.ts, attribution.ts
    server/                server-only: client-ip, cron-auth, email (Resend), http (reply, JSON 405),
                           read-json, rate-limit, store, verification (tokens, issue, dev store)
tests/                     Vitest unit tests
docs/                      DATABASE.md (schema, retention SQL, deploy checklist), REA-FINDINGS.md,
                           migrations/002_email_verification.sql
vercel.json                cron schedule for /api/cron/keepalive
```

## Reference site

The layout and funnel mirror bayareabestie.com, studied with REA (a reverse-engineering toolkit).
Brand, copy and backend are ours. What we copied, what we changed and what we left out:
[docs/REA-FINDINGS.md](docs/REA-FINDINGS.md).
