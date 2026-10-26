import { checkWorkEmail } from "@/lib/email";
import { getClientIp } from "@/lib/server/client-ip";
import { readJsonBody } from "@/lib/server/read-json";
import { enrollLimiter, rateLimitKey } from "@/lib/server/rate-limit";
import { logServer, saveLead, StoreUnavailableError } from "@/lib/server/store";
import { parseAttribution } from "@/lib/signup-schema";

// POST /api/enroll  {email, referrer?, attribution?, company?}
// Step 1 of the funnel: records the email as a lead before the /signup hop.

const MAX_BYTES = 4 * 1024;

type Reason =
  | "empty"
  | "malformed"
  | "consumer_domain"
  | "invalid_json"
  | "too_large"
  | "unsupported_media_type"
  | "rate_limited"
  | "unavailable"
  | "server_error";

function reply(status: number, body: { ok: true } | { ok: false; reason: Reason }, headers?: HeadersInit) {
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
  if (!parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
    return reply(400, { ok: false, reason: "invalid_json" });
  }
  const body = parsed.value as Record<string, unknown>;

  // Honeypot: bots fill the hidden "company" field. Pretend it worked.
  if (typeof body.company === "string" && body.company.trim() !== "") {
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

  const email = checkWorkEmail(typeof body.email === "string" ? body.email : "");
  if (!email.ok) return reply(400, { ok: false, reason: email.reason });

  const referrer =
    typeof body.referrer === "string" && body.referrer.trim()
      ? body.referrer.trim().slice(0, 500)
      : null;
  // Bad attribution never blocks a lead; it is just dropped.
  const attribution = parseAttribution(body.attribution) ?? {};
  const userAgent = request.headers.get("user-agent")?.slice(0, 300) ?? null;

  try {
    await saveLead({
      email: email.email,
      domain: email.domain,
      referrer,
      attribution,
      userAgent,
      createdAt: new Date().toISOString(),
    });
  } catch (err) {
    if (err instanceof StoreUnavailableError) {
      return reply(503, { ok: false, reason: "unavailable" });
    }
    logServer("error", "enroll_save_failed", {
      domain: email.domain,
      error: err instanceof Error ? err.name : "unknown",
    });
    return reply(500, { ok: false, reason: "server_error" });
  }

  logServer("info", "enroll_saved", { domain: email.domain });
  return reply(200, { ok: true });
}
