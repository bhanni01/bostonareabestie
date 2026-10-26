import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

// Vercel Cron sends `Authorization: Bearer <CRON_SECRET>` when the CRON_SECRET env var
// exists in the project. Without it, anyone could call the cron route.

export type CronAuth = { ok: true } | { ok: false; reason: "unconfigured" | "weak_secret" | "unauthorized" };

/** Shortest secret we accept. `openssl rand -hex 32` gives 64 chars. */
export const MIN_CRON_SECRET = 16;

export function checkCronAuth(headers: Headers): CronAuth {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return { ok: false, reason: "unconfigured" };
  if (secret.length < MIN_CRON_SECRET) return { ok: false, reason: "weak_secret" };

  const given = (headers.get("authorization") ?? "").trim();
  // Hash both sides so the compare is constant time and lengths always match.
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(`Bearer ${secret}`).digest();
  return timingSafeEqual(a, b) ? { ok: true } : { ok: false, reason: "unauthorized" };
}
