import { checkEmail } from "@/lib/email";
import { isHoneypotHit } from "@/lib/honeypot";
import { getClientIp } from "@/lib/server/client-ip";
import { methodNotAllowed, reply as jsonReply } from "@/lib/server/http";
import { isJsonContentType, readJsonBody } from "@/lib/server/read-json";
import { enrollLimiter, rateLimitKey } from "@/lib/server/rate-limit";
import {
  logServer,
  saveLead,
  storeErrorFields,
  storeFailureStatus,
} from "@/lib/server/store";
import { parseAttribution } from "@/lib/signup-schema";
import { cleanText, truncate } from "@/lib/text";

// POST /api/enroll  {email, referrer?, attribution?, bestie_hp?}
// Step 1 of the funnel: records the email as a lead before the /signup hop.
// Insert-only: a repeat email keeps its first referrer and attribution.

const MAX_BYTES = 4 * 1024;

type Reason =
  | "empty"
  | "malformed"
  | "invalid_json"
  | "too_large"
  | "unsupported_media_type"
  | "rate_limited"
  | "unavailable"
  | "server_error";

function reply(status: number, body: { ok: true } | { ok: false; reason: Reason }, headers?: HeadersInit) {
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
  if (!parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
    return reply(400, { ok: false, reason: "invalid_json" });
  }
  const body = parsed.value as Record<string, unknown>;

  // Honeypot: bots fill the hidden field. Pretend it worked.
  if (isHoneypotHit(body)) {
    logServer("info", "enroll_honeypot");
    return reply(200, { ok: true });
  }

  // After size + honeypot checks (so a 413 is always a 413), before validation (so bots
  // can't probe the validator for free). The landing form validates before it calls us.
  const ip = getClientIp(request.headers);
  const limit = await enrollLimiter.check(rateLimitKey("enroll", ip));
  if (!limit.ok) {
    logServer("warn", "enroll_rate_limited");
    return reply(429, { ok: false, reason: "rate_limited" }, {
      "Retry-After": String(limit.retryAfterSeconds),
    });
  }

  const email = checkEmail(typeof body.email === "string" ? body.email : "");
  if (!email.ok) return reply(400, { ok: false, reason: email.reason });

  const referrerText = typeof body.referrer === "string" ? truncate(cleanText(body.referrer), 500) : "";
  const referrer = referrerText || null;
  // Bad attribution never blocks a lead; it is just dropped.
  const attribution = parseAttribution(body.attribution) ?? {};
  const userAgent = truncate(cleanText(request.headers.get("user-agent") ?? ""), 300) || null;

  let created: boolean | null;
  try {
    ({ created } = await saveLead({
      email: email.email,
      domain: email.domain,
      referrer,
      attribution,
      userAgent,
      createdAt: new Date().toISOString(),
    }));
  } catch (err) {
    const status = storeFailureStatus(err);
    logServer("error", "enroll_save_failed", {
      kind: email.kind,
      ...storeErrorFields(err),
    });
    return status === 503
      ? reply(503, { ok: false, reason: "unavailable" }, { "Retry-After": "30" })
      : reply(500, { ok: false, reason: "server_error" });
  }

  // Same response for new and existing emails: no enumeration.
  // The kind, not the domain: a one-person domain would identify someone.
  logServer("info", created === false ? "lead_duplicate" : "enroll_saved", { kind: email.kind });
  return reply(200, { ok: true });
}

const notAllowed = methodNotAllowed("POST");
export const GET = notAllowed;
export const HEAD = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
