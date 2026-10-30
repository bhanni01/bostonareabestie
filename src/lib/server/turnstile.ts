import "server-only";

import { randomUUID } from "node:crypto";
import { site } from "@/config/site";
import { logServer } from "@/lib/server/store";
import { TURNSTILE_TOKEN_MAX, type TurnstileAction } from "@/lib/turnstile";

// Server side of the Turnstile bot check on the routes that send email.
//
// The rule: the bot check must never take the site down. verifyTurnstile never throws, and it
// refuses a request only when Cloudflare positively says the token is bad, or the token is
// missing while Turnstile is configured. When Cloudflare is slow, down or answers oddly, or our
// own config is wrong, it fails open (the request goes on) and logs an error, because blocking
// every signup is worse than letting a few bots through for a while. The per-IP rate limits and
// the per-email cap in SQL still apply either way.
//
// Facts from probing the real siteverify (docs not explicit): test secrets answer without an
// `action`, with hostname "example.com" and metadata.result_with_testing_key = true; a bad secret
// comes back as HTTP 400 with "invalid-input-secret".

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
/** Cloudflare gives no number (its examples use 10 s). Real calls take about 1 s. */
const TIMEOUT_MS = 5000;

export type TurnstileResult =
  | { ok: true; skipped?: "unconfigured" | "unavailable" | "misconfigured" }
  | { ok: false; reason: "missing" | "rejected" };

/** Our secret is missing or wrong. Our problem, not the visitor's: fail open. */
const SECRET_CODES = new Set(["missing-input-secret", "invalid-input-secret"]);
/** Cloudflare's side or our request shape. Retryable or our bug: fail open. */
const UNAVAILABLE_CODES = new Set(["internal-error", "bad-request"]);

type Siteverify = {
  success: boolean;
  codes: string[];
  hostname: string | null;
  action: string | null;
  testKey: boolean;
};

/**
 * Checks a Turnstile token for `action`. Never throws. `{ ok: false }` means refuse the request
 * (answer 403); `{ ok: true }` means go on, with `skipped` saying why the check didn't count.
 */
export async function verifyTurnstile(token: unknown, action: TurnstileAction): Promise<TurnstileResult> {
  try {
    return await check(token, action);
  } catch {
    // check() handles every failure it knows about; this is the last guard against a crash.
    logServer("error", "turnstile_unavailable", { action, kind: "unexpected" });
    return { ok: true, skipped: "unavailable" };
  }
}

async function check(token: unknown, action: TurnstileAction): Promise<TurnstileResult> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  // A secret without a site key in this build means the forms can't get tokens at all: refusing
  // would block everyone over a forgotten env var. The literal is inlined at build, like the client's.
  if (!secret || !process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim()) {
    logServer("warn", "turnstile_unconfigured", { action, secret: Boolean(secret) });
    return { ok: true, skipped: "unconfigured" };
  }
  if (typeof token !== "string" || token.length === 0 || token.length > TURNSTILE_TOKEN_MAX) {
    logServer("info", "turnstile_missing", { action });
    return { ok: false, reason: "missing" };
  }

  let res: Response;
  try {
    res = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      // No remoteip: we never keep raw IP addresses.
      body: new URLSearchParams({ secret, response: token, idempotency_key: randomUUID() }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    return unavailable(action, name === "TimeoutError" || name === "AbortError" ? "timeout" : "network");
  }

  // Read the body whatever the status: a bad secret is a 400 with an error code in it.
  const body: unknown = await res.json().catch(() => null);
  const result = parseSiteverify(body);
  if (!result) return unavailable(action, `status_${res.status}`);

  if (result.codes.some((c) => SECRET_CODES.has(c))) {
    logServer("error", "turnstile_misconfigured", { action, codes: result.codes });
    return { ok: true, skipped: "misconfigured" };
  }
  if (!res.ok || result.codes.some((c) => UNAVAILABLE_CODES.has(c))) {
    return unavailable(action, `status_${res.status}`, result.codes);
  }
  if (!result.success) return rejected(action, "token", result.codes);

  if (result.testKey) {
    // Test secrets pass any token. Fine locally; in production it means the wrong secret shipped.
    if (isProduction()) {
      logServer("error", "turnstile_misconfigured", { action, why: "test_key_in_production" });
      return { ok: true, skipped: "misconfigured" };
    }
    return { ok: true };
  }
  if (result.action !== action) return rejected(action, "action", []);
  if (isProduction() && !allowedHostname(result.hostname)) {
    // The widget itself refuses domains not added in Cloudflare (client error 110200), so a
    // mismatch here means our config (NEXT_PUBLIC_SITE_URL, a new domain), not a bot.
    logServer("error", "turnstile_misconfigured", { action, why: "hostname" });
    return { ok: true, skipped: "misconfigured" };
  }
  return { ok: true };
}

function unavailable(action: TurnstileAction, kind: string, codes: string[] = []): TurnstileResult {
  logServer("error", "turnstile_unavailable", { action, kind, codes });
  return { ok: true, skipped: "unavailable" };
}

function rejected(action: TurnstileAction, why: "token" | "action", codes: string[]): TurnstileResult {
  logServer("info", "turnstile_rejected", { action, why, codes });
  return { ok: false, reason: "rejected" };
}

/** null for anything that isn't a siteverify answer. Error codes are kept only if they look like codes. */
function parseSiteverify(body: unknown): Siteverify | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const o = body as Record<string, unknown>;
  if (typeof o.success !== "boolean") return null;
  const rawCodes = Array.isArray(o["error-codes"]) ? o["error-codes"] : [];
  const codes = rawCodes.filter((c): c is string => typeof c === "string" && /^[a-z-]{1,40}$/.test(c)).slice(0, 5);
  const metadata = o.metadata && typeof o.metadata === "object" ? (o.metadata as Record<string, unknown>) : {};
  return {
    success: o.success,
    codes,
    hostname: typeof o.hostname === "string" ? o.hostname : null,
    action: typeof o.action === "string" ? o.action : null,
    testKey: metadata.result_with_testing_key === true,
  };
}

function isProduction(): boolean {
  return process.env.VERCEL_ENV === "production";
}

/** The site's own host and its www. twin, from site.url. */
function allowedHostname(hostname: string | null): boolean {
  if (!hostname) return false;
  let host: string;
  try {
    host = new URL(site.url).hostname.toLowerCase();
  } catch {
    return false;
  }
  const bare = host.startsWith("www.") ? host.slice(4) : host;
  const h = hostname.toLowerCase();
  return h === bare || h === `www.${bare}`;
}
