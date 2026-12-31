# Boston Area Bestie

A friend-matching service for people in Boston. You sign up once, and every Thursday you get an email introducing you to someone nearby who's likely to click with you.

Live: https://bostonareabestie.com

## The problem

Making friends as an adult in a new city is hard, and Boston is a city of people who just moved here: students, new grads, transplants on their first job. The usual answers don't fit. Meetup groups are hit or miss, and friend modes on dating apps keep the swiping, the endless chat and the ghosting. What people actually want is one good intro a week, to someone who lives close enough to grab coffee and has overlapping free time and interests. Then the intro should get out of the way.

## How it works

1. A visitor enters an email on `/`. That's saved as a lead.
2. `/signup` collects a short profile: neighborhood, how far they'll travel, when they're free, interests, what kind of friend they want, age range, social battery.
3. They confirm the email from a link. Only verified people go into the matching pool.
4. Each week I run a matching round from a local admin console. It filters out pairs that can't work, scores the rest and picks pairs. I review the drafts, and the intro emails go out through Resend, scheduled for 8am Boston time.

Matching has two stages. Hard filters drop a pair if either person's gender preference, age range, life stage, travel distance or availability rules out the other. The pairs that pass get a 0-to-1 score from weighted similarities: interests (IDF-weighted, so a shared "pottery" counts more than a shared "brunch"), overlapping time slots, how close their neighborhoods are on the T, the kind of friendship they want, and a few smaller factors. The full rules and weights are in [docs/matching/ALGORITHM.md](docs/matching/ALGORITHM.md).

## Stack

Next.js 16 (App Router, Turbopack), React 19, TypeScript in strict mode, Tailwind CSS 4. Supabase Postgres over its REST API, Resend for email, Vercel for hosting and the daily cron. The only runtime dependencies are Next and React. Validation, rate limiting, storage adapters and the matching code are written by hand. 48 Vitest test files cover them.

## Run it locally

```bash
npm install
cp .env.example .env.local   # optional in dev: every variable has a default
npm run dev                  # http://localhost:3000
```

With no database configured, dev mode appends leads and signups to `.data/*.jsonl` (gitignored). Without `RESEND_API_KEY`, the verification link is printed to the server console, so you can open it by hand.

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 3000 |
| `npm run admin` | Admin console on 127.0.0.1:3001 (needs `ADMIN_PASSWORD`, 24+ characters) |
| `npm test` | Vitest |
| `npm run typecheck` | Route types, then `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm run build` / `npm start` | Production build and server |

`bash scripts/api-matrix.sh` runs a status-code check of every API route against a running server (default `http://localhost:3100`, override with `BASE=`).

Every variable is described in `.env.example`. Anything prefixed `NEXT_PUBLIC_` ends up in the browser bundle, so secrets never get that prefix.

## Design decisions worth knowing

**Writes are insert-only.** Emails aren't verified at the moment someone types one in, so an upsert would let anyone overwrite another person's profile by entering their address. Supabase inserts use `on_conflict=email` with `ignore-duplicates`, and the API returns the same `200 {"ok":true}` for new and repeat emails. That also means the API never reveals whether an email is already signed up.

**Verification links survive mail scanners.** Outlook Safe Links and similar tools open every link in an email before the person does. So `GET /verify` only shows a confirm button, and the token is consumed by a `POST` through a SQL function that does it atomically. Tokens are 32 random bytes, stored only as a SHA-256 hash, valid for 30 minutes and usable once.

**The admin console never ships.** Admin routes are named `*.local.ts`, and on Vercel that extension is left out of `pageExtensions`, so those routes don't exist in production builds. Locally they sit behind HTTP Basic auth.

**Rate limits and privacy.** Signup is capped at 3 valid submissions per minute per IP, and IPv6 addresses are keyed by their /64. The IP is only an in-memory key: logs carry the email domain and never the full email, phone or IP. There's also a honeypot field, Cloudflare Turnstile, and a strict CSP plus HSTS in `next.config.ts`.

**Data retention.** A daily Vercel cron keeps the free Supabase project from pausing and purges stale leads, used verification links and signups that were never verified. Each purge runs as a dry run until its retention mode is set to `delete`.

Schema, SQL functions and the deploy checklist are in [docs/DATABASE.md](docs/DATABASE.md).

## Project layout

```
src/app/            pages, API routes, and the local-only admin routes (*.local.ts)
src/lib/matching/   filters, scoring, pairing, match percent, intro reasons
src/lib/server/     storage adapters, email, rate limiting, verification, admin auth
src/content/        all user-facing copy, kept out of the components
docs/               database, matching algorithm, migrations, SEO
tests/              Vitest
```
