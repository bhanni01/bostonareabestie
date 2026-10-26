import { getClientIp } from "@/lib/server/client-ip";
import { readJsonBody } from "@/lib/server/read-json";
import { rateLimitKey, signupLimiter } from "@/lib/server/rate-limit";
import { logServer, saveSignup, StoreUnavailableError } from "@/lib/server/store";
import { validateSignup, type SignupErrors } from "@/lib/signup-schema";

// POST /api/signup  (see SignupData in src/lib/signup-schema.ts)
// Step 2 of the funnel: the full profile from /signup.

// Larger than /api/enroll: 280-char answer, emoji chips and up to 20
// attribution values of 200 chars each.
const MAX_BYTES = 8 * 1024;

type Reason =
  | "invalid_json"
  | "too_large"
  | "unsupported_media_type"
  | "rate_limited"
  | "unavailable"
  | "server_error";

type Body = { ok: true } | { ok: false; reason: Reason } | { ok: false; errors: SignupErrors };

function reply(status: number, body: Body, headers?: HeadersInit) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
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
  if ("company" in raw && typeof raw.company === "string" && raw.company.trim() !== "") {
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

  const { data } = result;
  const domain = data.email.slice(data.email.indexOf("@") + 1);

  try {
    await saveSignup({
      ...data,
      domain,
      userAgent: request.headers.get("user-agent")?.slice(0, 300) ?? null,
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    if (err instanceof StoreUnavailableError) {
      return reply(503, { ok: false, reason: "unavailable" });
    }
    logServer("error", "signup_save_failed", {
      domain,
      error: err instanceof Error ? err.name : "unknown",
    });
    return reply(500, { ok: false, reason: "server_error" });
  }

  logServer("info", "signup_saved", { domain, neighborhood: data.neighborhood });
  return reply(200, { ok: true });
}
