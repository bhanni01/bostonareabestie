# Boston Area Bestie

Landing page and signup funnel for a friend-matching service in Boston. A visitor enters a work or
school email on `/`, lands on `/signup` with the email prefilled, fills in a short profile, and ends
on `/welcome`. Consumer inboxes (gmail, yahoo, outlook and friends) are turned away.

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
`.data/signups.jsonl` (gitignored).

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server on :3000 |
| `npm run build` | Production build. Does not lint in Next 16. |
| `npm run start` | Serve the build. `PORT=3100 npm run start` to pick a port. |
| `npm run lint` | ESLint 9 flat config |
| `npm run typecheck` | `next typegen && tsc --noEmit` (route types, then strict type check) |
| `npm test` | Vitest unit tests in `tests/` (validators, rate limiter, store adapters, API routes) |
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
| `NEXT_PUBLIC_INSTAGRAM_URL` | public | `https://instagram.com` | Social link |
| `NEXT_PUBLIC_TIKTOK_URL` | public | `https://tiktok.com` | Social link |
| `NEXT_PUBLIC_X_URL` | public | `https://x.com` | Social link |
| `SUPABASE_URL` | server | none | Supabase project URL (storage option 1) |
| `SUPABASE_SERVICE_ROLE_KEY` | server, secret | none | Service role key. Bypasses RLS: server only. |
| `SIGNUP_WEBHOOK_URL` | server | none | Webhook endpoint (storage option 2) |
| `SIGNUP_WEBHOOK_SECRET` | server, secret | none | Signs webhook bodies with HMAC-SHA256 |

## Storage

`src/lib/server/store.ts` picks one adapter per request, first match wins:

1. **Supabase**: `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` set. Upserts into `leads` and
   `signups` over the REST API (plain `fetch`, no SDK), keyed on `email`.
2. **Webhook**: `SIGNUP_WEBHOOK_URL` set. POSTs `{"type":"lead"|"signup","data":{...}}`. With
   `SIGNUP_WEBHOOK_SECRET`, adds `X-Bestie-Timestamp` and
   `X-Bestie-Signature: sha256=HMAC_SHA256(secret, "<timestamp>.<raw body>")`.
3. **Local file**: nothing set and not production. Appends JSON lines under `.data/`.

Table schema and how to verify webhook signatures: [docs/DATABASE.md](docs/DATABASE.md).

### Production without a store

If `NODE_ENV=production` (that includes `npm run start`) and neither Supabase nor the webhook is
configured, `/api/enroll` and `/api/signup` return **503** `{"ok":false,"reason":"unavailable"}` and
log `store_unconfigured`. Nothing is written to disk. The pages still render, and the signup form
shows "signups are paused for a moment". This is on purpose: a serverless filesystem would lose the data.

## API

Both routes take JSON only and answer with JSON and `Cache-Control: no-store`.

| Status | Meaning |
| --- | --- |
| 200 | Saved (also returned when the hidden `company` honeypot is filled, with nothing saved) |
| 400 | Bad JSON, or validation failed (`reason` on enroll, per-field `errors` on signup) |
| 413 | Body over 4KB (enroll) or 8KB (signup) |
| 415 | Content type is not `application/json` |
| 429 | Rate limited, with `Retry-After`. Enroll: 5 per minute per IP. Signup: 3 valid submissions per minute per IP. |
| 503 | No store configured in production |
| 500 | The store write failed |

Logs are one JSON line per event and carry the email domain, never the full email, phone or IP.

## Deploy on Vercel

1. Import the repo. Framework preset: Next.js. No build settings to change.
2. Set `NEXT_PUBLIC_SITE_URL` to the production origin, plus one storage option
   (`SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`, or `SIGNUP_WEBHOOK_URL` + `SIGNUP_WEBHOOK_SECRET`).
   Without one, the API returns 503.
3. `NEXT_PUBLIC_*` changes need a redeploy, since they are baked in at build time. Server vars are
   read per request.

**Rate limiting is per instance.** The limiter in `src/lib/server/rate-limit.ts` keeps counters in
memory, so each serverless instance has its own and a cold start resets them. That is fine for one
box or light traffic. For real multi-instance traffic, implement the same `RateLimiter` interface on
Upstash Redis (or any shared store) and export it as `enrollLimiter` / `signupLimiter`; the routes
don't change. The client IP comes from the first `x-forwarded-for` hop, which Vercel sets. On a host
that passes client headers through untouched, put a proxy in front that overwrites it.

## Project structure

```
src/
  app/
    page.tsx               landing page (Server Component)
    signup/                profile form (client leaf: signup-form.tsx)
    welcome/               done page, noindex
    api/enroll/route.ts    step 1: save the email as a lead
    api/signup/route.ts    step 2: save the full profile
    careers/, legal/[doc]/ footer pages
    icon.tsx, apple-icon.tsx, opengraph-image.tsx, manifest.ts, robots.ts, sitemap.ts
    globals.css            Tailwind import, --bestie-* tokens, @theme inline, @utility glass-card
  components/landing/      landing sections; email-form.tsx and site-header.tsx are the client leaves
  config/site.ts           brand, URLs, UTM defaults, public env flags (rebrand here)
  content/landing.ts       all user-facing copy, neighborhoods, bestie types
  lib/
    email.ts               checkWorkEmail, detectSchool (shared by forms and routes)
    signup-schema.ts       validateSignup, phone normalization (shared)
    analytics.ts, attribution.ts
    server/                server-only: client-ip, read-json, rate-limit, store
tests/                     Vitest unit tests
docs/                      DATABASE.md, REA-FINDINGS.md
```

## Reference site

The layout and funnel mirror bayareabestie.com, studied with REA (a reverse-engineering toolkit).
Brand, copy and backend are ours. What we copied, what we changed and what we left out:
[docs/REA-FINDINGS.md](docs/REA-FINDINGS.md).
