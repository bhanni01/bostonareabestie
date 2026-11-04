import { isShareOkStatus, type ShareOkStatus } from "@/lib/share-ok";
import { getClientIp } from "@/lib/server/client-ip";
import { methodNotAllowed, reply as jsonReply } from "@/lib/server/http";
import { getMatchingStore } from "@/lib/server/matching-store";
import { isJsonContentType, readJsonBody } from "@/lib/server/read-json";
import { rateLimitKey, verifyLimiter } from "@/lib/server/rate-limit";
import { logServer, storeErrorFields, storeFailureStatus } from "@/lib/server/store";
import { hashToken } from "@/lib/server/verification";
import { isTokenShape } from "@/lib/verify";

// POST /api/share-ok  {token}
// The only place a share-consent token (from the policy update email) is consumed: it stamps
// signups.contact_share_ok_at, so the member can be matched and their contact details shared
// with matches. GET /share-ok renders a button that calls this, so mail scanners that prefetch
// the link don't say yes for anyone.
//
// 200 {ok:true, status} for every token outcome: ok | expired | used | invalid. The token is
// hashed before it reaches the store and is never logged.

const MAX_BYTES = 1024;

type Reason = "invalid_json" | "too_large" | "unsupported_media_type" | "rate_limited" | "unavailable" | "server_error";
type Body = { ok: true; status: ShareOkStatus } | { ok: false; reason: Reason };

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

  // Before the shape check, so junk tokens count too.
  const limit = await verifyLimiter.check(rateLimitKey("share_ok", getClientIp(request.headers)));
  if (!limit.ok) {
    logServer("warn", "share_ok_rate_limited");
    return reply(429, { ok: false, reason: "rate_limited" }, { "Retry-After": String(limit.retryAfterSeconds) });
  }

  const token = (raw as Record<string, unknown>).token;
  if (!isTokenShape(token)) {
    logServer("info", "share_ok_result", { status: "invalid", shape: false });
    return reply(200, { ok: true, status: "invalid" });
  }

  const store = getMatchingStore();
  if (!store) {
    logServer("error", "share_ok_store_unsupported");
    return reply(503, { ok: false, reason: "unavailable" }, { "Retry-After": "30" });
  }

  let status: ShareOkStatus;
  try {
    const result = await store.consumeShareToken(hashToken(token));
    status = isShareOkStatus(result) ? result : "invalid";
  } catch (err) {
    const code = storeFailureStatus(err);
    logServer("error", "share_ok_consume_failed", storeErrorFields(err));
    return code === 503
      ? reply(503, { ok: false, reason: "unavailable" }, { "Retry-After": "30" })
      : reply(500, { ok: false, reason: "server_error" });
  }

  logServer("info", "share_ok_result", { status });
  return reply(200, { ok: true, status });
}

const notAllowed = methodNotAllowed("POST");
export const GET = notAllowed;
export const HEAD = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
