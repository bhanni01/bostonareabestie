# Build plan: matcher, /admin review, one-button intro emails, legal update

Owner decision (2026-11-03): matched members see each other's email address and phone number.
Algorithm: `docs/matching/ALGORITHM.md`.

## Owner flow

1. Open `/admin` (Basic auth, `ADMIN_PASSWORD`).
2. Click "make this week's matches". The server runs the matcher on verified, unpaused members and saves
   a draft round. Nothing is emailed.
3. The page lists each intro: first names, ages, neighborhoods, life stage, percent, reasons, which
   filters passed, and a preview of the exact email. Each intro has "remove". People left unmatched are
   listed with why (no one passed the filters, sat out for odd count, manual review "elsewhere").
4. Click "send N intros". One Resend batch call, from `bestie@bostonareabestie.com`. One email per intro,
   all members of that intro in `To`, so a reply-all reaches everyone. Body: each person's first name,
   age, pronouns, neighborhood, email, phone, icebreaker; the percent and reasons; a short safety line
   (meet in public). Intros flip to sent, pairs go into history, so they never repeat.
5. A second click (or refresh) can't send twice: intros already sent are skipped, and each email has a
   Resend idempotency key `intro-<intro id>`.

## Pieces (one agent each)

### A. Matcher, `src/lib/matching/` (pure, no I/O, Vitest)
- `types.ts` Member (subset of signup columns plus id and age).
- `neighborhoods.ts` adjacency table and T lines (from research-filters-and-scoring.md).
- `interests.ts` match key normalizing, alias table, IDF weights.
- `filters.ts` F1 to F5, returns pass or the first failing filter.
- `score.ts` weighted score 0..1 with per-field parts.
- `percent.ts` the clamp formula; constants passed in, frozen per round.
- `reasons.ts` 2 or 3 reasons from the parts; copy in `src/content/matching.ts`.
- `pair.ts` groups for small_group, greedy pairs plus swap pass, odd person out, history exclusion.
- `index.ts` `runMatching(members, history, constants?) -> { intros, unmatched, constants }`.
- Tests: filters both ways, score bounds, Ochiai fairness example, determinism (same input same output),
  never repeats a pair, nobody in two intros, groups all pass filters, brute force check on 10 people
  that greedy+swap reaches at least 90% of the best total.

### B. Database, `docs/migrations/008_matching.sql` (style of 006/007)
- `signups.matching_paused boolean not null default false`.
- `match_rounds` (id, created_at, status draft|sent, floor, p95, sent_at).
- `match_intros` (id, round_id, kind pair|group, signup_ids bigint[], score, percent, reasons jsonb,
  status draft|removed|sent|failed, resend_id, sent_at, error).
- `match_pairs` (signup_a < signup_b, round_id, intro_id), unique (signup_a, signup_b).
- RLS on, all revoked from anon and authenticated, service_role only.
- Deleting a signup cascades out of intros and pairs (privacy policy deletion promise).

### C. Admin and sending
- Restore `src/lib/server/admin-auth.ts` from commit e9d3c72 (Basic auth, constant-time compare,
  same-origin check on POST, off when the env var is unset).
- `src/app/admin/route.ts` plain-HTML route handler (no client JS), `Cache-Control: no-store`,
  `X-Robots-Tag: noindex`, CSP-safe (no inline script).
- `src/app/admin/round/route.ts` POST: make a draft round (refuses if a draft already exists).
- `src/app/admin/intro/route.ts` POST: remove or restore one intro in the draft.
- `src/app/admin/send/route.ts` POST: send the draft's kept intros through Resend's batch endpoint,
  record results per intro. 303 back to /admin.
- `src/lib/server/intro-email.ts` text and HTML builders (escape everything), copy in
  `src/content/email.ts`. From `MATCH_FROM_EMAIL` env, default `bestie@bostonareabestie.com`.
- Store methods in `src/lib/server/store.ts` for members, history, rounds, intros.
- Tests with mocked fetch: auth required, cross-origin refused, no double send, partial failure marks
  only the failed intro, nothing personal in logs.

### D. Legal, `src/content/legal.ts` and `src/config/site.ts` effective date
- Terms 4: intros by email (text later), matched members get each other's first name, age, pronouns,
  neighborhood, email and phone; pause by emailing hello@.
- Terms 9: drop photos, selfie, face check. Disclaimers: drop "OR FACE CHECK".
- Privacy: "who we share it with" and the email and phone bullets say matches see them; IP paragraph no
  longer says page addresses hold the email or link code.
- Existing members signed up under the old promise. Before the first round: an admin button "email the
  policy update" (one email to every verified member, from bestie@, says what changes and how to pause),
  and the round button warns until that notice went out at least 7 days earlier.

## Owner steps after the build
- Run 008 in Supabase.
- Set `ADMIN_PASSWORD` (long random) in Vercel Production. Optional `MATCH_FROM_EMAIL`.
- The Resend domain is already verified, so bestie@ sends with no DNS change. Replies to bestie@ need an
  inbox: set up free forwarding (Cloudflare Email Routing or the registrar's) to your Gmail.
- Send the policy update, wait 7 days, then make and send the first round.

## Changes from the security and privacy review (2026-11-03)

1. Existing members opt in, not opt out. `signups.contact_share_ok_at timestamptz`. The policy-update
   email carries a single-use link to `/share-ok#token=…`, a static page with a POST button (same
   pattern as /verify). The matcher only takes members with the stamp. This replaces "notice plus 7 days".
2. New signups see "your matches will see your first name, age, email and phone" before submit
   (`src/content/signup.ts`); `consume_email_verification` stamps `contact_share_ok_at`.
3. No `signup_ids bigint[]`. Use `match_intro_members(intro_id, signup_id references signups on delete
   cascade)`; `match_pairs` gets FKs with on delete cascade on both columns.
4. Idempotency in the database: an RPC flips the round `draft -> sending` and claims intros with
   `update ... where status = 'draft' returning id`. Only claimed intros go out. Stuck `sending` intros
   show on /admin and never retry on their own. The send form posts `round_id` and the expected count;
   the server refuses on mismatch.
5. Send time recheck: every member still verified, unpaused, consented, present. Otherwise drop the intro.
6. Email safety: `to` is bare stored addresses, fixed subject, every field escaped, `mailto:`/`tel:` values
   encoded, icebreaker through cleanText and capped.
7. Logs carry intro ids, counts and Resend status codes only; Resend error bodies are redacted.
8. Admin auth: password at least 24 characters, failed attempts rate limited per IP, no inline scripts,
   `no-store` and `Vary: Authorization` on every admin response, `ADMIN_PASSWORD` in Production only.
9. Legal: terms 4 says intros follow both members' stated preferences; terms 5 no longer says stopping
   texts ends intros; Resend bullet covers intro emails; retention says a sent intro stays in inboxes and
   covers match records.
10. Intro and policy emails end with "pause or stop intros: reply or email hello@" and the company address.

## Changes from the algorithm and data review (2026-11-03)

1. Store reads `signups_with_age` columns by snake_case name and maps them to `Member`.
2. F1: `meet` is one value; map women -> woman, men -> man, nonbinary -> nonbinary, everyone -> all.
3. Rows missing birth_date, gender, life_stage, open_to_other_stages, travel or hang_size are left out
   and listed on /admin as "incomplete profile". Null is unknown, never a preference.
4. F2: `age_max = 60` means no upper bound.
5. 008 recreates `signups_with_age` (it froze `s.*`), like 006 did.
6. Tables: `match_intro_members (intro_id, round_id, signup_id)` unique on (round_id, signup_id);
   `match_pairs` with FKs on delete cascade, `check (signup_a < signup_b)`, rows written only on send,
   n(n-1)/2 rows per group; partial unique index allows one open round. Name is `match_pairs` everywhere.
7. Draft rows hold no email or phone; send reloads members.
8. Percent: p95 over pairs that pass the filters; fewer than 20 passing pairs or p95 < floor + 0.15
   uses p95 = 0.70. Constants are stored once (first sent round) and reused.
9. Determinism: today is an input; ties break by signup id; fixed swap order; S(A) = 0 gives 0;
   `varies` is left out of overlap and list length, 0.75 only when the real overlap is empty; IDF capped 3.0.
10. Edge cases: 0 or 1 member no intros; a small_group person who can't close a group pairs with a
    small_group or either person, never one_on_one; groups of 3 or 4 when everyone wants groups.
11. F5 (shared time) is a requirement for groups only; for pairs it is just the availability score.
12. Floor starts at 0.30. /admin shows each person's count of compatible people and a score histogram.
13. Landing copy: intros come by email, not text, and the day matches what /admin sends.

## Changes from the Next.js, Resend and ops review (2026-11-03)

1. No batch endpoint. One `POST /emails` per intro, `Idempotency-Key: intro-<id>`, 3 at a time,
   `export const maxDuration = 60` on `/admin/send`.
2. RPCs: `claim_match_intro(id)` (draft or failed -> sending, returns only if it won),
   `finish_match_intro(id, resend_id)` (sent, inserts match_pairs, closes the round when none left),
   `fail_match_intro(id, code)`. Status CHECK includes `sending`. A `sending` row under 24h old may be
   retried with the same key; older ones are shown for a hand check.
3. Quota guard: count recipients, refuse past `RESEND_DAILY_CAP` (default 100), banner says how many
   fit today. Policy-update emails go one per member, chunked by the same cap across days.
4. Intros have no `reply_to`, so reply-all reaches the match (and bestie@, which the owner forwards).
5. CSRF: `/admin` sends `Referrer-Policy: same-origin`; POSTs pass on `Sec-Fetch-Site: same-origin`,
   else the Origin check.
6. Emails are built at send time from fresh rows; preview is escaped text in a `<pre>`.
7. Send confirm is a required checkbox ("i checked N intros"), no inline script. `MATCH_FROM_EMAIL`
   must end in `@bostonareabestie.com`. POST bodies capped at 4 KB. Dev memory store so /admin runs
   locally without Supabase.
