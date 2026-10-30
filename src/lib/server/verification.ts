import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { site } from "@/config/site";
import { emailKind } from "@/lib/email";
import { sendVerificationEmail } from "@/lib/server/email";
import {
  getStore,
  getSupabaseStore,
  isMissingSchema,
  logServer,
  signupSubmission,
  storeErrorFields,
  type CreateSignupStatus,
  type CreateVerificationStatus,
  type ReissueResult,
  type Signup,
} from "@/lib/server/store";
import { VERIFY_GLOBAL_MAX_PER_HOUR, VERIFY_MAX_PER_HOUR, VERIFY_TTL_MINUTES, type VerifyStatus } from "@/lib/verify";

// Email ownership check (double opt-in).
//
// The token is 32 random bytes in base64url. Only SHA-256(token) is stored, so a database
// leak doesn't hand out working links. The link opens /verify, which shows a button; only
// the button's POST to /api/verify consumes the token, because corporate mail scanners
// (Outlook Safe Links and friends) fetch every link in an email before the person does.
// Schema and SQL functions: docs/migrations/002_email_verification.sql and, since the security
// fixes, 007_security_fixes.sql: a new signup is not written to `signups` until its link is
// clicked. Each link carries the answers it was made with, so clicking can only confirm those.
// Resends find a submission by its handle (kept by the browser that submitted) or by an earlier
// link's token, never by email, so nobody can get a link for someone else's answers.

export type VerificationStore = {
  kind: "supabase" | "memory";
  createEmailVerification(email: string, tokenHash: string): Promise<CreateVerificationStatus>;
  createSignupVerification(
    email: string,
    tokenHash: string,
    handleHash: string,
    submission: Record<string, unknown>,
  ): Promise<CreateSignupStatus>;
  reissueSignupVerification(oldHash: string, newTokenHash: string): Promise<ReissueResult>;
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

/**
 * `/verify#token=…`. The fragment is never sent to a server, so the token stays out of request
 * logs (ours, Vercel's, a mail scanner's) and out of the page HTML. /verify reads it in the
 * browser (src/lib/link-handoff.ts), which still accepts the older `?token=` links.
 */
export function verifyUrl(token: string): string {
  const url = new URL("/verify", site.url);
  url.hash = new URLSearchParams({ token }).toString();
  return url.toString();
}

// ---- Development store ------------------------------------------------------
// In-memory stand-in for the SQL functions so `next dev` can run the whole flow with no
// Supabase. The legacy path treats every address as signed up (the file adapter can't be
// queried). `profiles` holds what a click confirmed, for tests.

type MemoryRow = {
  email: string;
  expiresAt: number;
  usedAt: number | null;
  createdAt: number;
  submission: Record<string, unknown> | null;
  handleHash: string | null;
};

export type MemoryVerificationStore = VerificationStore & {
  profiles: Map<string, Record<string, unknown>>;
};

export function createMemoryVerificationStore(now: () => number = Date.now): MemoryVerificationStore {
  const rows = new Map<string, MemoryRow>();
  const verified = new Set<string>();
  const profiles = new Map<string, Record<string, unknown>>();

  function cap(email: string): "rate_limited" | "global_limited" | null {
    const since = now() - 3_600_000;
    const recent = [...rows.values()].filter((r) => r.createdAt > since);
    if (recent.filter((r) => r.email === email).length >= VERIFY_MAX_PER_HOUR) return "rate_limited";
    if (recent.length >= VERIFY_GLOBAL_MAX_PER_HOUR) return "global_limited";
    return null;
  }
  function expireOthers(email: string) {
    const t = now();
    for (const r of rows.values()) if (r.email === email && r.usedAt === null) r.expiresAt = Math.min(r.expiresAt, t);
  }
  function insert(tokenHash: string, email: string, submission: MemoryRow["submission"], handleHash: string | null) {
    expireOthers(email);
    const t = now();
    rows.set(tokenHash, { email, createdAt: t, expiresAt: expiresAt(new Date(t)).getTime(), usedAt: null, submission, handleHash });
  }

  return {
    kind: "memory",
    profiles,
    async createEmailVerification(email, tokenHash) {
      if (verified.has(email)) return "already_verified";
      const limited = cap(email);
      if (limited) return limited;
      insert(tokenHash, email, null, null);
      return "created";
    },
    async createSignupVerification(email, tokenHash, handleHash, submission) {
      const limited = cap(email);
      if (limited) return limited;
      insert(tokenHash, email, submission, handleHash);
      return "created";
    },
    async reissueSignupVerification(oldHash, newTokenHash) {
      const found = [...rows.entries()]
        .filter(([hash, r]) => (hash === oldHash || r.handleHash === oldHash) && r.submission && r.usedAt === null)
        .sort((a, b) => b[1].createdAt - a[1].createdAt)[0]?.[1];
      if (!found) return { status: "not_found", email: null };
      const limited = cap(found.email);
      if (limited) return { status: limited, email: null };
      insert(newTokenHash, found.email, found.submission, found.handleHash);
      return { status: "created", email: found.email };
    },
    async consumeEmailVerification(tokenHash) {
      const row = rows.get(tokenHash);
      if (!row) return "invalid";
      if (row.usedAt !== null) return "used";
      if (row.expiresAt <= now()) return "expired";
      row.usedAt = now();
      verified.add(row.email);
      if (row.submission) {
        profiles.set(row.email, row.submission);
        for (const r of rows.values()) {
          if (r.email === row.email && r.usedAt === null) {
            r.submission = null;
            r.expiresAt = Math.min(r.expiresAt, now());
          }
        }
        row.submission = null;
      }
      return "verified";
    },
  };
}

let devStore: MemoryVerificationStore | null = null;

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
  // The kind (school, work, personal), never the domain: a one-person domain identifies someone.
  const kind = emailKind(email.slice(email.indexOf("@") + 1));
  const store = getVerificationStore();
  if (!store) {
    logServer("warn", "verify_store_unsupported", { kind });
    return "unsupported";
  }

  const { token, tokenHash } = generateToken();
  let status: CreateVerificationStatus;
  try {
    status = await store.createEmailVerification(email, tokenHash);
  } catch (err) {
    logServer("error", "verify_create_failed", { kind, ...storeErrorFields(err) });
    return "store_error";
  }

  if (status !== "created") {
    logServer(status === "global_limited" ? "error" : "info", `verify_skipped_${status}`, { kind });
    return status;
  }

  const result = await sendVerificationEmail({ to: email, url: verifyUrl(token) });
  return result.sent || result.reason === "dev_logged" ? "sent" : "send_failed";
}

// ---- Signup links (migration 007) -------------------------------------------

export type SignupStart =
  | { kind: "created"; token: string }
  | { kind: "skipped"; status: Exclude<CreateSignupStatus, "created"> }
  /** 007 isn't run, or there is no verification store: save the old way, then issueVerification. */
  | { kind: "legacy" };

/**
 * Stores a link that carries this signup's answers. Nothing is written to `signups` until the
 * link is clicked. Throws store errors (the route answers 503/500), except a missing 007, which
 * returns "legacy" so signups keep working before the owner runs the migration.
 * The function never reads `signups`, so its timing says nothing about who signed up.
 */
export async function startSignupVerification(signup: Signup, handleHash: string): Promise<SignupStart> {
  const store = getVerificationStore();
  if (!store) return { kind: "legacy" };
  const { token, tokenHash } = generateToken();
  try {
    const status = await store.createSignupVerification(signup.email, tokenHash, handleHash, signupSubmission(signup));
    if (status === "created") return { kind: "created", token };
    logServer(status === "global_limited" ? "error" : "info", `verify_skipped_${status}`, { kind: signup.emailKind });
    return { kind: "skipped", status };
  } catch (err) {
    if (isMissingSchema(err)) {
      logServer("error", "migration_007_missing", { step: "create_signup_verification", ...storeErrorFields(err) });
      return { kind: "legacy" };
    }
    throw err;
  }
}

/** Emails a link made by startSignupVerification. Never throws. */
export async function sendSignupLink(email: string, token: string): Promise<"sent" | "send_failed"> {
  const result = await sendVerificationEmail({ to: email, url: verifyUrl(token) });
  return result.sent || result.reason === "dev_logged" ? "sent" : "send_failed";
}

export type ReissueOutcome = ReissueResult["status"] | "unsupported" | "store_error" | "migration_missing" | "sent" | "send_failed";

/**
 * "send me a new link" for a submission, found by its handle or an earlier link's token (the raw
 * secret, hashed here). Never throws and returns nothing a route should show. Call from after().
 */
export async function reissueSignupVerification(secret: string): Promise<ReissueOutcome> {
  const store = getVerificationStore();
  if (!store) {
    logServer("warn", "verify_store_unsupported");
    return "unsupported";
  }
  const { token, tokenHash } = generateToken();
  let result: ReissueResult;
  try {
    result = await store.reissueSignupVerification(hashToken(secret), tokenHash);
  } catch (err) {
    if (isMissingSchema(err)) {
      logServer("error", "migration_007_missing", { step: "reissue_signup_verification", ...storeErrorFields(err) });
      return "migration_missing";
    }
    logServer("error", "verify_reissue_failed", storeErrorFields(err));
    return "store_error";
  }
  if (result.status !== "created") {
    logServer(result.status === "global_limited" ? "error" : "info", `verify_reissue_${result.status}`);
    return result.status;
  }
  return sendSignupLink(result.email, token);
}
