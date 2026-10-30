import { after } from "next/server";
import { isHoneypotHit } from "@/lib/honeypot";
import { getClientIp } from "@/lib/server/client-ip";
import { methodNotAllowed, reply as jsonReply } from "@/lib/server/http";
import { isJsonContentType, readJsonBody } from "@/lib/server/read-json";
import { rateLimitKey, signupLimiter } from "@/lib/server/rate-limit";
import { logServer, saveSignup, storeErrorFields, storeFailureStatus, type Signup } from "@/lib/server/store";
import { verifyTurnstile } from "@/lib/server/turnstile";
import {
  generateToken,
  issueVerification,
  sendSignupLink,
  startSignupVerification,
  type SignupStart,
} from "@/lib/server/verification";
import { validateSignup, type SignupErrors } from "@/lib/signup-schema";
import { cleanText, truncate } from "@/lib/text";

// POST /api/signup  (see SignupData in src/lib/signup-schema.ts)
// Step 2 of the funnel: the full profile from /signup.
//
// Nothing is written to `signups` here (migration 007). The answers ride on a verify link
// (`startSignupVerification`) and only reach `signups` when that link is clicked, so a click
// confirms exactly the answers that link was made with. Someone who types another person's
// email can't get their own profile verified by that person, and a real owner who submits
// again replaces an earlier, unconfirmed or confirmed, profile only by clicking.
// The create call never reads `signups`, so the response is the same, and takes the same time,
// whether the address is new, pending or verified. The email goes out from after().
//
// 200 {ok:true, handle}: a random secret for every 200 (honeypot included), which the browser
// keeps for "send me a new link" (/api/verify/resend). It reveals nothing about the address.
//
// Before the owner runs migration 007 this falls back to the old flow: insert-only save, then a
// link for the saved row (logged as migration_007_missing).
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

type Body = { ok: true; handle: string } | { ok: false; reason: Reason } | { ok: false; errors: SignupErrors };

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
    return reply(200, { ok: true, handle: generateToken().token });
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
  const signup: Signup = {
    ...data,
    domain: data.email.slice(data.email.indexOf("@") + 1),
    userAgent: truncate(cleanText(request.headers.get("user-agent") ?? ""), 300) || null,
    createdAt: new Date().toISOString(),
  };
  const handle = generateToken();
  const kind = data.emailKind;

  let start: SignupStart;
  try {
    start = await startSignupVerification(signup, handle.tokenHash);
  } catch (err) {
    return failed(err, kind);
  }

  if (start.kind === "created") {
    logServer("info", "signup_pending", { kind });
    const token = start.token;
    after(async () => {
      await sendSignupLink(data.email, token);
    });
  } else if (start.kind === "legacy") {
    // Migration 007 not run (or no Supabase): the old insert-only save, then a link for that row.
    let created: boolean | null;
    try {
      ({ created } = await saveSignup(signup));
    } catch (err) {
      return failed(err, kind);
    }
    logServer("info", created === false ? "signup_duplicate" : "signup_saved", { kind });
    after(async () => {
      await issueVerification(data.email);
    });
  }
  // "skipped" (over a cap) was logged by startSignupVerification. Same 200 either way.
  return reply(200, { ok: true, handle: handle.token });
}

function failed(err: unknown, kind: string) {
  logServer("error", "signup_save_failed", { kind, ...storeErrorFields(err) });
  return storeFailureStatus(err) === 503
    ? reply(503, { ok: false, reason: "unavailable" }, { "Retry-After": "30" })
    : reply(500, { ok: false, reason: "server_error" });
}

const notAllowed = methodNotAllowed("POST");
export const GET = notAllowed;
export const HEAD = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
