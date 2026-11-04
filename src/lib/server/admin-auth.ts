import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";
import { getClientIp } from "@/lib/server/client-ip";
import { logServer } from "@/lib/server/store";

// /admin only runs on the owner's machine, and only under `npm run admin` (ADMIN_LOCAL=1, bound to
// 127.0.0.1). Plain `npm run dev`, any other device on the network, and every Vercel deployment get
// a 404, so the matching tools are never online. (Vercel builds also leave the route files out:
// they end in .local.ts, see next.config.ts.)
//
// It uses HTTP Basic auth against the ADMIN_PASSWORD env var. The browser shows its own
// login box and remembers the password for the tab, so the pages need no login form, session
// or cookie. Any username works; only the password is checked.
//
// Every admin response (pages, redirects, errors) goes out with adminHeaders(): no-store,
// Vary: Authorization, noindex and Referrer-Policy: same-origin.

export type AdminAuthFailure = "unconfigured" | "weak_password" | "not_local" | "unauthorized";
export type AdminAuth = { ok: true } | { ok: false; reason: AdminAuthFailure };

/** Shortest password we accept. `openssl rand -base64 32` gives 44 chars. */
export const MIN_ADMIN_PASSWORD = 24;

/** Wrong passwords per IP before /admin answers 429 for a while (correct ones too). */
export const ADMIN_MAX_FAILURES = 10;
export const ADMIN_FAILURE_WINDOW_MS = 15 * 60_000;
const MAX_TRACKED_IPS = 10_000;

/** POST bodies on /admin are tiny forms. */
export const ADMIN_MAX_BODY_BYTES = 4096;

/** The password from an `Authorization: Basic base64(user:password)` header, or null. */
export function basicPassword(header: string | null): string | null {
  const match = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec((header ?? "").trim());
  if (!match?.[1]) return null;
  const decoded = Buffer.from(match[1], "base64").toString("utf8");
  const colon = decoded.indexOf(":");
  return colon === -1 ? null : decoded.slice(colon + 1);
}

/** localhost, 127.0.0.1 or [::1], any port. A missing Host header (tests) counts as local. */
export function isLoopbackHost(host: string | null): boolean {
  if (host === null) return true;
  const name = host.startsWith("[") ? host.slice(0, host.indexOf("]") + 1) : host.split(":")[0];
  return name === "localhost" || name === "127.0.0.1" || name === "[::1]";
}

export function checkAdminAuth(headers: Headers): AdminAuth {
  // Local only: never on Vercel, only when started with `npm run admin`, only from this machine.
  if (process.env.VERCEL || process.env.VERCEL_ENV) return { ok: false, reason: "not_local" };
  if (process.env.ADMIN_LOCAL !== "1") return { ok: false, reason: "not_local" };
  if (!isLoopbackHost(headers.get("host"))) return { ok: false, reason: "not_local" };

  const secret = process.env.ADMIN_PASSWORD?.trim();
  if (!secret) return { ok: false, reason: "unconfigured" };
  if (secret.length < MIN_ADMIN_PASSWORD) return { ok: false, reason: "weak_password" };

  const given = basicPassword(headers.get("authorization")) ?? "";
  // Hash both sides so the compare is constant time and lengths always match.
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b) ? { ok: true } : { ok: false, reason: "unauthorized" };
}

/** Headers on every admin response. */
export function adminHeaders(contentType = "text/html; charset=utf-8"): Headers {
  return new Headers({
    "Content-Type": contentType,
    "Cache-Control": "no-store",
    Vary: "Authorization",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "same-origin",
  });
}

export function adminText(status: number, text: string, extra?: Record<string, string>): Response {
  const headers = adminHeaders("text/plain; charset=utf-8");
  for (const [k, v] of Object.entries(extra ?? {})) headers.set(k, v);
  return new Response(text, { status, headers });
}

/** The 401 that makes the browser show its login box. */
export function adminChallenge(reason: AdminAuthFailure): Response {
  // On Vercel the admin doesn't exist: a plain 404, no login box.
  if (reason === "not_local") return adminText(404, "Not found.");
  const text =
    reason === "unauthorized"
      ? "Wrong password."
      : `Admin is off. Set ADMIN_PASSWORD (${MIN_ADMIN_PASSWORD}+ characters) in .env.local and restart npm run admin.`;
  return adminText(401, text, { "WWW-Authenticate": 'Basic realm="bestie admin", charset="UTF-8"' });
}

// Failed attempts per IP, in memory (per server instance, like the other limiters).
const failures = new Map<string, number[]>();

function recentFailures(key: string, now: number): number[] {
  const list = (failures.get(key) ?? []).filter((t) => t > now - ADMIN_FAILURE_WINDOW_MS);
  failures.delete(key);
  if (list.length) failures.set(key, list);
  return list;
}

function recordFailure(key: string, now: number) {
  const list = recentFailures(key, now);
  list.push(now);
  failures.set(key, list);
  while (failures.size > MAX_TRACKED_IPS) {
    const lru = failures.keys().next().value;
    if (lru === undefined) break;
    failures.delete(lru);
  }
}

/** Test hook. */
export function resetAdminFailures() {
  failures.clear();
}

/**
 * Browsers resend Basic credentials on cross-site requests too, so a form on another site could
 * POST to /admin as you. Fetch metadata first (every current browser sends it), then Origin.
 */
export function isSameOrigin(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "same-origin") return true;
  if (fetchSite) return false;
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Auth for every admin handler. Returns the response to send when the request is refused, or
 * null when it may go on. POSTs also need a same-origin request.
 */
export function guardAdmin(request: Request, opts: { post: boolean }): Response | null {
  const key = getClientIp(request.headers);
  const now = Date.now();
  if (recentFailures(key, now).length >= ADMIN_MAX_FAILURES) {
    logServer("warn", "admin_auth_locked");
    return adminText(429, "Too many wrong passwords. Try again in 15 minutes.", {
      "Retry-After": String(Math.ceil(ADMIN_FAILURE_WINDOW_MS / 1000)),
    });
  }

  const auth = checkAdminAuth(request.headers);
  if (!auth.ok) {
    // A first visit has no Authorization header yet: that's the browser asking for the login
    // box, not a wrong guess.
    if (auth.reason === "unauthorized" && request.headers.get("authorization")) {
      recordFailure(key, now);
      logServer("warn", "admin_auth_failed", { reason: auth.reason });
    } else if (auth.reason !== "unauthorized") {
      logServer("warn", "admin_auth_failed", { reason: auth.reason });
    }
    return adminChallenge(auth.reason);
  }

  if (opts.post && !isSameOrigin(request)) {
    logServer("warn", "admin_cross_origin");
    return adminText(403, "Forbidden");
  }
  return null;
}

export type AdminForm = { ok: true; form: URLSearchParams } | { ok: false; response: Response };

/** Reads a urlencoded form body, capped at ADMIN_MAX_BODY_BYTES. */
export async function readAdminForm(request: Request): Promise<AdminForm> {
  const type = (request.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
  if (type !== "application/x-www-form-urlencoded") {
    return { ok: false, response: adminText(415, "Unsupported media type") };
  }
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > ADMIN_MAX_BODY_BYTES) {
    return { ok: false, response: adminText(413, "Too large") };
  }
  if (!request.body) return { ok: true, form: new URLSearchParams() };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > ADMIN_MAX_BODY_BYTES) {
      await reader.cancel();
      return { ok: false, response: adminText(413, "Too large") };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return { ok: true, form: new URLSearchParams(new TextDecoder().decode(bytes)) };
}

/** A positive safe integer from a form field, or null. */
export function formId(form: URLSearchParams, name: string): number | null {
  const raw = form.get(name);
  if (!raw || !/^\d{1,15}$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** 303 back to /admin with a result code (and an optional count), so a refresh doesn't resubmit. */
export function backToAdmin(result: string, counts: Record<string, number> = {}): Response {
  const params = new URLSearchParams({ result });
  for (const [k, v] of Object.entries(counts)) params.set(k, String(Math.max(0, Math.floor(v))));
  const headers = adminHeaders("text/plain; charset=utf-8");
  headers.set("Location", `/admin?${params.toString()}`);
  return new Response(null, { status: 303, headers });
}

/** 405 for the methods an admin route doesn't support, with the admin headers. */
export function adminNotAllowed(allow: string) {
  return function handler(request: Request): Response {
    // Reading the request keeps Next from prerendering a GET export at build time.
    void request.headers.get("accept");
    return adminText(405, "Method not allowed", { Allow: allow });
  };
}
