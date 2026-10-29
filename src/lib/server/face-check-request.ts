import "server-only";

import { MAX_UPLOAD_BYTES, type FaceCheckStatus } from "@/lib/face-check";
import { getClientIp } from "@/lib/server/client-ip";
import { getFaceCheckStore, type FaceCheckStore } from "@/lib/server/face-check";
import { reply } from "@/lib/server/http";
import { isJsonContentType, readJsonBody } from "@/lib/server/read-json";
import { faceIpLimiter, faceTokenLimiter, rateLimitKey } from "@/lib/server/rate-limit";
import { logServer, storeErrorFields, storeFailureStatus, type FaceCheck } from "@/lib/server/store";
import { hashToken } from "@/lib/server/verification";
import { isTokenShape } from "@/lib/verify";

// The checks every /api/face-check/* POST runs before its own work, in this order:
//   415 not JSON, 413 over MAX_UPLOAD_BYTES, 400 bad JSON, 429 per IP (before the token check,
//   so junk tokens count), 401 badly shaped or unknown token, 429 per token, 503 no store,
//   401 expired, 409 check no longer open (body carries its status).
// The token travels in the JSON body, never a URL or header we might log. Only its hash is
// used as a key or sent to the store.

export type FaceGateReason =
  | "unsupported_media_type"
  | "too_large"
  | "invalid_json"
  | "rate_limited"
  | "invalid_token"
  | "expired"
  | "closed"
  | "unavailable"
  | "server_error";

export type FaceGate =
  | { ok: true; body: Record<string, unknown>; store: FaceCheckStore; check: FaceCheck }
  | { ok: false; response: Response };

type Failure = { ok: false; reason: FaceGateReason; status?: FaceCheckStatus };

function fail(status: number, body: Failure, headers?: HeadersInit): FaceGate {
  return { ok: false, response: reply(status, body, headers) };
}

/** `event` prefixes the log lines, e.g. "face_photo" -> "face_photo_rate_limited". */
export async function openFaceRequest(request: Request, event: string): Promise<FaceGate> {
  if (!isJsonContentType(request.headers.get("content-type"))) {
    return fail(415, { ok: false, reason: "unsupported_media_type" });
  }
  const parsed = await readJsonBody(request, MAX_UPLOAD_BYTES);
  if (!parsed.ok) {
    return parsed.status === 413
      ? fail(413, { ok: false, reason: "too_large" })
      : fail(400, { ok: false, reason: "invalid_json" });
  }
  const raw = parsed.value;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail(400, { ok: false, reason: "invalid_json" });
  const body = raw as Record<string, unknown>;

  const byIp = await faceIpLimiter.check(rateLimitKey("face", getClientIp(request.headers)));
  if (!byIp.ok) {
    logServer("warn", `${event}_rate_limited`);
    return fail(429, { ok: false, reason: "rate_limited" }, { "Retry-After": String(byIp.retryAfterSeconds) });
  }

  const token = body.token;
  if (!isTokenShape(token)) return fail(401, { ok: false, reason: "invalid_token" });
  const tokenHash = hashToken(token);

  const byToken = await faceTokenLimiter.check(rateLimitKey(event, tokenHash));
  if (!byToken.ok) {
    logServer("warn", `${event}_rate_limited`, { per: "token" });
    return fail(429, { ok: false, reason: "rate_limited" }, { "Retry-After": String(byToken.retryAfterSeconds) });
  }

  const store = getFaceCheckStore();
  if (!store) {
    logServer("error", "face_check_store_unsupported");
    return fail(503, { ok: false, reason: "unavailable" }, { "Retry-After": "30" });
  }

  let check: FaceCheck | null;
  try {
    check = await store.getFaceCheck(tokenHash);
  } catch (err) {
    logServer("error", `${event}_lookup_failed`, storeErrorFields(err));
    return storeFailureStatus(err) === 503
      ? fail(503, { ok: false, reason: "unavailable" }, { "Retry-After": "30" })
      : fail(500, { ok: false, reason: "server_error" });
  }
  if (!check) return fail(401, { ok: false, reason: "invalid_token" });
  if (check.expired) return fail(401, { ok: false, reason: "expired" });
  if (check.status !== "open") return fail(409, { ok: false, reason: "closed", status: check.status });

  return { ok: true, body, store, check };
}

/** Plain base64 (no data: prefix, no whitespace) to bytes. null for anything else or empty. */
export function readBase64(value: unknown): Uint8Array | null {
  if (typeof value !== "string" || value.length === 0 || value.length % 4 !== 0) return null;
  if (value.length > MAX_UPLOAD_BYTES * 2) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const buf = Buffer.from(value, "base64");
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}
