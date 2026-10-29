import { getClientIp } from "@/lib/server/client-ip";
import { methodNotAllowed, reply as jsonReply } from "@/lib/server/http";
import { isJsonContentType, readJsonBody } from "@/lib/server/read-json";
import { rateLimitKey, verifyLimiter } from "@/lib/server/rate-limit";
import { startFaceCheck } from "@/lib/server/face-check";
import { logServer, storeErrorFields, storeFailureStatus } from "@/lib/server/store";
import { getVerificationStore, hashToken } from "@/lib/server/verification";
import { isTokenShape, type VerifyStatus } from "@/lib/verify";

// POST /api/verify  {token}
// The only place a verification token is consumed. GET /verify renders a button that calls
// this, so mail scanners that prefetch the link don't burn it.
//
// 200 {ok:true, status} for every token outcome: verified | expired | used | invalid.
// The status never says whose link it was. The token is hashed before it reaches the
// store and is never logged.
//
// "verified" also carries faceToken when a face check could start (src/lib/server/face-check.ts).
// It is the only credential for /photos and /selfie. The page keeps it in sessionStorage.

const MAX_BYTES = 1024;

type Reason = "invalid_json" | "too_large" | "unsupported_media_type" | "rate_limited" | "unavailable" | "server_error";
type Body = { ok: true; status: VerifyStatus; faceToken?: string } | { ok: false; reason: Reason };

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
  const limit = await verifyLimiter.check(rateLimitKey("verify", getClientIp(request.headers)));
  if (!limit.ok) {
    logServer("warn", "verify_rate_limited");
    return reply(429, { ok: false, reason: "rate_limited" }, {
      "Retry-After": String(limit.retryAfterSeconds),
    });
  }

  const token = (raw as Record<string, unknown>).token;
  if (!isTokenShape(token)) {
    logServer("info", "verify_result", { status: "invalid", shape: false });
    return reply(200, { ok: true, status: "invalid" });
  }

  const store = getVerificationStore();
  if (!store) {
    logServer("error", "verify_store_unsupported");
    return reply(503, { ok: false, reason: "unavailable" }, { "Retry-After": "30" });
  }

  const tokenHash = hashToken(token);
  let status: VerifyStatus;
  try {
    status = await store.consumeEmailVerification(tokenHash);
  } catch (err) {
    const code = storeFailureStatus(err);
    logServer("error", "verify_consume_failed", storeErrorFields(err));
    return code === 503
      ? reply(503, { ok: false, reason: "unavailable" }, { "Retry-After": "30" })
      : reply(500, { ok: false, reason: "server_error" });
  }

  logServer("info", "verify_result", { status });
  if (status !== "verified") return reply(200, { ok: true, status });
  const faceToken = await startFaceCheck(tokenHash);
  return reply(200, faceToken ? { ok: true, status, faceToken } : { ok: true, status });
}

const notAllowed = methodNotAllowed("POST");
export const GET = notAllowed;
export const HEAD = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
