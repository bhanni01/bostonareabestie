import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

// /admin uses HTTP Basic auth against the ADMIN_PASSWORD env var. The browser shows its own
// login box and remembers the password for the tab, so the page needs no login form, session
// or cookie. Any username works; only the password is checked.

export type AdminAuth = { ok: true } | { ok: false; reason: "unconfigured" | "weak_password" | "unauthorized" };

/** Shortest password we accept. `openssl rand -base64 24` gives 32 chars. */
export const MIN_ADMIN_PASSWORD = 16;

/** The password from an `Authorization: Basic base64(user:password)` header, or null. */
export function basicPassword(header: string | null): string | null {
  const match = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec((header ?? "").trim());
  if (!match) return null;
  const decoded = Buffer.from(match[1], "base64").toString("utf8");
  const colon = decoded.indexOf(":");
  return colon === -1 ? null : decoded.slice(colon + 1);
}

export function checkAdminAuth(headers: Headers): AdminAuth {
  const secret = process.env.ADMIN_PASSWORD?.trim();
  if (!secret) return { ok: false, reason: "unconfigured" };
  if (secret.length < MIN_ADMIN_PASSWORD) return { ok: false, reason: "weak_password" };

  const given = basicPassword(headers.get("authorization")) ?? "";
  // Hash both sides so the compare is constant time and lengths always match.
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b) ? { ok: true } : { ok: false, reason: "unauthorized" };
}

/** The 401 that makes the browser show its login box. */
export function adminChallenge(reason: Exclude<AdminAuth, { ok: true }>["reason"]): Response {
  const text =
    reason === "unauthorized"
      ? "Wrong password."
      : `Admin is off. Set ADMIN_PASSWORD (${MIN_ADMIN_PASSWORD}+ characters) in Vercel and redeploy.`;
  return new Response(text, {
    status: 401,
    headers: {
      "WWW-Authenticate": 'Basic realm="bestie admin", charset="UTF-8"',
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

/**
 * Browsers resend Basic credentials on cross-site requests too, so a form on another site could
 * POST to /admin/decide as you. Only accept POSTs whose Origin is this site.
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
