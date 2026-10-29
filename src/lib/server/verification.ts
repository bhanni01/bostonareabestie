import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { site } from "@/config/site";
import { sendVerificationEmail } from "@/lib/server/email";
import {
  getStore,
  getSupabaseStore,
  logServer,
  storeErrorFields,
  type CreateVerificationStatus,
} from "@/lib/server/store";
import { VERIFY_MAX_PER_HOUR, VERIFY_TTL_MINUTES, type VerifyStatus } from "@/lib/verify";

// Email ownership check (double opt-in).
//
// The token is 32 random bytes in base64url. Only SHA-256(token) is stored, so a database
// leak doesn't hand out working links. The link opens /verify, which shows a button; only
// the button's POST to /api/verify consumes the token, because corporate mail scanners
// (Outlook Safe Links and friends) fetch every link in an email before the person does.
// Schema and SQL functions: docs/migrations/002_email_verification.sql.

export type VerificationStore = {
  kind: "supabase" | "memory";
  createEmailVerification(email: string, tokenHash: string): Promise<CreateVerificationStatus>;
  consumeEmailVerification(tokenHash: string): Promise<VerifyStatus>;
};

export function generateToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}

/** Hex SHA-256. Tokens carry 256 bits of entropy, so a plain hash (no salt, no KDF) is enough. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function expiresAt(createdAt: Date): Date {
  return new Date(createdAt.getTime() + VERIFY_TTL_MINUTES * 60_000);
}

export function verifyUrl(token: string): string {
  const url = new URL("/verify", site.url);
  url.searchParams.set("token", token);
  return url.toString();
}

// ---- Development store ------------------------------------------------------
// In-memory stand-in for the two SQL functions so `next dev` can run the whole flow with no
// Supabase. It treats every address as signed up (the file adapter can't be queried).

type MemoryRow = { email: string; expiresAt: number; usedAt: number | null; createdAt: number };

export function createMemoryVerificationStore(now: () => number = Date.now): VerificationStore {
  const rows = new Map<string, MemoryRow>();
  const verified = new Set<string>();
  return {
    kind: "memory",
    async createEmailVerification(email, tokenHash) {
      if (verified.has(email)) return "already_verified";
      const t = now();
      const recent = [...rows.values()].filter((r) => r.email === email && r.createdAt > t - 3_600_000);
      if (recent.length >= VERIFY_MAX_PER_HOUR) return "rate_limited";
      rows.set(tokenHash, { email, createdAt: t, expiresAt: expiresAt(new Date(t)).getTime(), usedAt: null });
      return "created";
    },
    async consumeEmailVerification(tokenHash) {
      const row = rows.get(tokenHash);
      if (!row) return "invalid";
      if (row.usedAt !== null) return "used";
      if (row.expiresAt <= now()) return "expired";
      row.usedAt = now();
      verified.add(row.email);
      return "verified";
    },
  };
}

let devStore: VerificationStore | null = null;

/**
 * Supabase when configured, the in-memory store in development, otherwise null (production
 * without Supabase, or the webhook adapter, which has nowhere to keep tokens).
 */
export function getVerificationStore(): VerificationStore | null {
  const supabase = getSupabaseStore();
  if (supabase) return supabase;
  if (process.env.NODE_ENV === "production") return null;
  try {
    if (getStore().kind === "webhook") return null;
  } catch {
    return null;
  }
  devStore ??= createMemoryVerificationStore();
  return devStore;
}

export type IssueOutcome = CreateVerificationStatus | "unsupported" | "store_error" | "sent" | "send_failed";

/**
 * Creates a link and emails it, unless the address is unknown, already verified or over
 * the hourly cap. Never throws and returns nothing the caller should show: routes answer
 * the same 200 whatever happens here. Call it from `after()` so timing doesn't leak either.
 */
export async function issueVerification(email: string): Promise<IssueOutcome> {
  const domain = email.slice(email.indexOf("@") + 1);
  const store = getVerificationStore();
  if (!store) {
    logServer("warn", "verify_store_unsupported", { domain });
    return "unsupported";
  }

  const { token, tokenHash } = generateToken();
  let status: CreateVerificationStatus;
  try {
    status = await store.createEmailVerification(email, tokenHash);
  } catch (err) {
    logServer("error", "verify_create_failed", { domain, ...storeErrorFields(err) });
    return "store_error";
  }

  if (status !== "created") {
    logServer("info", `verify_skipped_${status}`, { domain });
    return status;
  }

  const result = await sendVerificationEmail({ to: email, url: verifyUrl(token) });
  return result.sent || result.reason === "dev_logged" ? "sent" : "send_failed";
}
