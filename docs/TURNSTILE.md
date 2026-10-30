# Bot check: Cloudflare Turnstile

Signup accepts any email address, so bots could fill the database with fake signups, or make us email
verify links to strangers. Cloudflare Turnstile (free, usually invisible) stops them before any email
goes out. It guards `POST /api/signup` and `POST /api/verify/resend`. A login route that emails a link
must call the same helper, `verifyTurnstile` in `src/lib/server/turnstile.ts`.

Until both keys below are set, the check is off and the site works as it did before.

## Owner checklist

Do these in order. **Step 1 matters most:** a domain missing from the widget is the one setup mistake
that can stop real people signing up (see "If signups break").

1. **Create the widget.** Cloudflare dashboard > Turnstile > Add widget.
   - Widget mode: **Managed**.
   - Hostnames: `bostonareabestie.com` and `www.bostonareabestie.com`.
   - Copy the **site key** (public) and the **secret key** (private).
2. **Set the keys in Vercel.** Project > Settings > Environment Variables:

   | Name | Production | Preview |
   | --- | --- | --- |
   | `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | your site key | `1x00000000000000000000BB` |
   | `TURNSTILE_SECRET_KEY` | your secret key | `1x0000000000000000000000000000000AA` |

   Preview uses Cloudflare's public test keys (they always pass) because preview URLs keep changing and
   each one would otherwise need adding to the widget. Never put the secret in a `NEXT_PUBLIC_` variable.
3. **Redeploy** (Deployments > ... > Redeploy). The site key is baked in at build time, so a new value
   does nothing until the next build.
4. **Check it works**, right after the deploy:
   - In a private window, go through signup with your own email. It should finish with no visible
     challenge, or at most one click.
   - This should answer `403 {"ok":false,"reason":"bot_check"}`. It has no token, and it sends no email:
     ```bash
     curl -i -X POST https://bostonareabestie.com/api/verify/resend \
       -H 'content-type: application/json' -d '{"email":"nope@"}'
     ```
   - Vercel > Logs: no `turnstile_unconfigured`, `turnstile_misconfigured` or `turnstile_unavailable`.
5. **Recheck the cookie policy.** Open the site with the real key, then DevTools > Application. The policy
   (`src/content/legal.ts`) says no cookies, and one local storage entry, `cf.turnstile.u`, inside
   Cloudflare's frame. That was observed with test keys. Update the text if the real key differs.

## How it behaves

The check runs after the cheap checks (honeypot, validation, rate limit), so those bots never cost a call
to Cloudflare. The browser fetches a fresh token right before posting, because tokens last 300 seconds and
work once.

The rule: **it must never take the site down.** Trouble on Cloudflare's side or ours lets the request
through and logs it. Only a bad or missing token is refused.

| Situation | Result | Log event |
| --- | --- | --- |
| Token accepted | goes through | none |
| Token rejected, reused, expired or for the wrong form | 403 `bot_check` | `turnstile_rejected` (info) |
| No usable token (a bot, or a blocker stopped the widget) | 403 `bot_check` | `turnstile_missing` (info) |
| Either key missing | goes through, no check | `turnstile_unconfigured` (warn) |
| Wrong secret, test secret in production, or a hostname that isn't `NEXT_PUBLIC_SITE_URL`'s | goes through | `turnstile_misconfigured` (error) |
| Cloudflare down, slow (5 s timeout) or answering oddly | goes through | `turnstile_unavailable` (error) |

While a request goes through unchecked, the per-IP rate limits and the 3-per-hour email cap in SQL still
apply. Logs never contain the token, the secret, the email or an IP.

Tested on a real server with Cloudflare hanging: 300 requests, 100 at a time, all answered within 5.07 s,
and the server stayed up (scripts in `.claude/ralph/turnstile/`).

## What to watch

- **`turnstile_missing` or `turnstile_rejected` climbing while signups fall:** real people may be getting
  refused. See below.
- **`turnstile_unavailable` or `turnstile_misconfigured` at all:** signups aren't being checked right now.
  Fix the config, or wait out Cloudflare.
- **Blockers:** someone whose blocker stops `challenges.cloudflare.com` can't sign up, and sees "we couldn't
  confirm you're human". Refusing is deliberate: otherwise a bot would just leave out the token.

## If signups break

A 403 for everyone almost always means the widget doesn't allow the domain, or the site key is wrong. The
browser console shows Turnstile error `110200` (domain not authorized), or `110100` / `110110` / `400020`
(bad site key). The server can't tell this apart from a bot that sends no token, so it refuses.

- **Fix:** add the domain in Cloudflare > Turnstile > your widget > Hostname Management, or correct the key
  and redeploy.
- **Turn it off right now:** delete `TURNSTILE_SECRET_KEY` in Vercel and redeploy. The server then skips
  the check and logs `turnstile_unconfigured`.

## Testing locally

Cloudflare's public test keys need no account and work on localhost:

```bash
NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000BB npm run build
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA PORT=3100 npx next start
```

| Key | Value | Does |
| --- | --- | --- |
| Site key | `1x00000000000000000000BB` | always passes, invisible |
| Site key | `2x00000000000000000000BB` | always fails, invisible |
| Site key | `3x00000000000000000000FF` | forces a visible challenge |
| Secret | `1x0000000000000000000000000000000AA` | always passes |
| Secret | `2x0000000000000000000000000000000AA` | always fails |
| Secret | `3x0000000000000000000000000000000AA` | "token already used" |

With no store configured, a passing signup on `next start` answers 503 `unavailable`: it got past the bot
check and then found nowhere to save.
