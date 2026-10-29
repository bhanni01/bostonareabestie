import { after } from "next/server";
import { checkWorkEmail } from "@/lib/email";
import { isHoneypotHit } from "@/lib/honeypot";
import { getClientIp } from "@/lib/server/client-ip";
import { methodNotAllowed, reply as jsonReply } from "@/lib/server/http";
import { isJsonContentType, readJsonBody } from "@/lib/server/read-json";
import { rateLimitKey, resendLimiter } from "@/lib/server/rate-limit";
import { logServer } from "@/lib/server/store";
import { issueVerification } from "@/lib/server/verification";

// POST /api/verify/resend  {email, bestie_hp}
// "send me a new link" on /welcome and /verify.
//
// Always 200 {ok:true} once the request is well formed and under the IP limit: for a new
// link, an unknown address, a verified address, an address over its 3-per-hour cap, an
// invalid address and a honeypot hit alike. The work runs in after(), so the response
// time doesn't give the answer away either.

const MAX_BYTES = 1024;

type Reason = "invalid_json" | "too_large" | "unsupported_media_type" | "rate_limited";
type Body = { ok: true } | { ok: false; reason: Reason };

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
  const body = raw as Record<string, unknown>;

  if (isHoneypotHit(body)) {
    logServer("info", "resend_honeypot");
    return reply(200, { ok: true });
  }

  // Before validation, like /api/enroll: probing costs a request either way.
  const limit = await resendLimiter.check(rateLimitKey("resend", getClientIp(request.headers)));
  if (!limit.ok) {
    logServer("warn", "resend_rate_limited");
    return reply(429, { ok: false, reason: "rate_limited" }, {
      "Retry-After": String(limit.retryAfterSeconds),
    });
  }

  const check = checkWorkEmail(typeof body.email === "string" ? body.email : "");
  if (!check.ok) {
    logServer("info", "resend_invalid_email", { reason: check.reason });
    return reply(200, { ok: true });
  }

  const { email, domain } = check;
  logServer("info", "resend_requested", { domain });
  after(async () => {
    await issueVerification(email);
  });
  return reply(200, { ok: true });
}

const notAllowed = methodNotAllowed("POST");
export const GET = notAllowed;
export const HEAD = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
