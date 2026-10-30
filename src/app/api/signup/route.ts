import { after } from "next/server";
import { isHoneypotHit } from "@/lib/honeypot";
import { getClientIp } from "@/lib/server/client-ip";
import { methodNotAllowed, reply as jsonReply } from "@/lib/server/http";
import { isJsonContentType, readJsonBody } from "@/lib/server/read-json";
import { rateLimitKey, signupLimiter } from "@/lib/server/rate-limit";
import { logServer, saveSignup, storeErrorFields, storeFailureStatus } from "@/lib/server/store";
import { verifyTurnstile } from "@/lib/server/turnstile";
import { issueVerification } from "@/lib/server/verification";
import { validateSignup, type SignupErrors } from "@/lib/signup-schema";
import { cleanText, truncate } from "@/lib/text";

// POST /api/signup  (see SignupData in src/lib/signup-schema.ts)
// Step 2 of the funnel: the full profile from /signup.
//
// Insert-only. A returning user who submits again gets the same 200 and lands on
// /welcome, but the first profile stays as it was: emails aren't verified, so letting
// a resubmit overwrite would let anyone rewrite someone else's name and phone.
// Changes go through the privacy contact and the manual SQL in docs/DATABASE.md.
//
// After a save (new or duplicate) we email a verification link from after(), so the
// response is the same, and takes the same time, whether the address is new, already
// signed up but unverified (fresh link, max 3/hour), or already verified (nothing sent).
//
// Bots: a Cloudflare Turnstile token (`turnstileToken`) is checked after every cheap check,
// so honeypot, invalid and rate-limited requests never cost a call to Cloudflare. 403
// bot_check only when Cloudflare rejects the token or it's missing; Cloudflare trouble and
// config mistakes let the signup through (src/lib/server/turnstile.ts).

// Larger than /api/enroll: 280-char answer, 140-char question, up to 20 interests,
// emoji chips and up to 20 attribution values of 200 chars each.
const MAX_BYTES = 12 * 1024;

type Reason =
  | "invalid_json"
  | "too_large"
  | "unsupported_media_type"
  | "rate_limited"
  | "bot_check"
  | "unavailable"
  | "server_error";

type Body = { ok: true } | { ok: false; reason: Reason } | { ok: false; errors: SignupErrors };

function reply(status: number, body: Body, headers?: HeadersInit) {
  return jsonReply(status, body, headers);
}

export async function POST(request: Request) {
  if (!isJsonContentType(request.headers.get("content-type"))) {
    return reply(415, { ok: false, reason: "unsupported_media_type" });
  }

  const parsed = await readJsonBody(request, MAX_BYTES);
  if (!parsed.ok) {
    return parsed.status === 413
      ? reply(413, { ok: false, reason: "too_large" })
      : reply(400, { ok: false, reason: "invalid_json" });
  }

  const raw = parsed.value;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return reply(400, { ok: false, reason: "invalid_json" });
  }

  // Honeypot, same as /api/enroll.
  if (isHoneypotHit(raw as Record<string, unknown>)) {
    logServer("info", "signup_honeypot");
    return reply(200, { ok: true });
  }

  // Validation errors don't count against the limit, so people can fix typos.
  const result = validateSignup(raw);
  if (!result.ok) return reply(400, { ok: false, errors: result.errors });

  const ip = getClientIp(request.headers);
  const limit = await signupLimiter.check(rateLimitKey("signup", ip));
  if (!limit.ok) {
    logServer("warn", "signup_rate_limited");
    return reply(429, { ok: false, reason: "rate_limited" }, {
      "Retry-After": String(limit.retryAfterSeconds),
    });
  }

  const bot = await verifyTurnstile((raw as Record<string, unknown>).turnstileToken, "signup");
  if (!bot.ok) return reply(403, { ok: false, reason: "bot_check" });

  const { data } = result;
  const domain = data.email.slice(data.email.indexOf("@") + 1);

  let created: boolean | null;
  try {
    ({ created } = await saveSignup({
      ...data,
      domain,
      userAgent: truncate(cleanText(request.headers.get("user-agent") ?? ""), 300) || null,
      createdAt: new Date().toISOString(),
    }));
  } catch (err) {
    const status = storeFailureStatus(err);
    logServer("error", "signup_save_failed", {
      domain,
      ...storeErrorFields(err),
    });
    return status === 503
      ? reply(503, { ok: false, reason: "unavailable" }, { "Retry-After": "30" })
      : reply(500, { ok: false, reason: "server_error" });
  }

  // Same response for new and existing emails: no enumeration.
  if (created === false) logServer("info", "signup_duplicate", { domain });
  else logServer("info", "signup_saved", { domain, neighborhood: data.neighborhood });
  after(async () => {
    await issueVerification(data.email);
  });
  return reply(200, { ok: true });
}

const notAllowed = methodNotAllowed("POST");
export const GET = notAllowed;
export const HEAD = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
