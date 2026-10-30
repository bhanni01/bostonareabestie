import "server-only";

import { createHmac } from "node:crypto";
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import {
  isChallengeStep,
  isFaceCheckStatus,
  isReviewReason,
  type ChallengeStep,
  type FaceCheckStatus,
  type ReviewReason,
} from "@/lib/face-check";
import type { SignupData } from "@/lib/signup-schema";
import { isVerifyStatus, type VerifyStatus } from "@/lib/verify";

// Storage adapter, picked from env in this order:
//   1. SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY -> Supabase REST insert-only
//   2. SIGNUP_WEBHOOK_URL (+ SIGNUP_WEBHOOK_SECRET) -> signed JSON POST
//   3. development only -> JSON lines in .data/*.jsonl
// In production with none configured, saves throw StoreUnavailableError (503).
//
// Writes are insert-only: the first row for an email wins and a repeat is a
// silent no-op. Emails aren't verified, so an upsert would let anyone overwrite
// someone else's profile by typing their address. Routes answer 200 either way,
// so the API never reveals who has signed up.

export type Lead = {
  email: string;
  domain: string;
  referrer: string | null;
  attribution: Record<string, string>;
  userAgent: string | null;
  createdAt: string;
};

export type Signup = SignupData & {
  domain: string;
  userAgent: string | null;
  createdAt: string;
};

/**
 * created: true for a new row, false when the email already existed (ignored),
 * null when the adapter can't tell (webhook, file).
 */
export type SaveResult = { created: boolean | null };

export interface Store {
  readonly kind: "supabase" | "webhook" | "file";
  saveLead(lead: Lead): Promise<SaveResult>;
  saveSignup(signup: Signup): Promise<SaveResult>;
}

/** No adapter is configured (production without env). Routes map this to 503. */
export class StoreUnavailableError extends Error {
  constructor() {
    super("No storage adapter configured");
    this.name = "StoreUnavailableError";
  }
}

/**
 * The adapter is configured but the request failed. `providerCode` is the
 * PostgREST/Postgres code, or "timeout" / "network" when no response came back.
 */
export class StoreWriteError extends Error {
  constructor(
    readonly adapter: Store["kind"],
    readonly status?: number,
    /** Provider error code, or "timeout" / "network". Safe to log. */
    readonly providerCode?: string,
    /** Provider message with quoted values and anything after ": " removed. Safe to log. */
    readonly providerMessage?: string,
  ) {
    super(`Store write failed (${adapter}${status ? ` ${status}` : ""}${providerCode ? ` ${providerCode}` : ""})`);
    this.name = "StoreWriteError";
  }
}

/**
 * Status a route should answer for a failed save. 503 when the store is missing or
 * unreachable (timeout, network, upstream 5xx: a paused Supabase project looks like
 * this), so the form shows "try again soon". 500 for everything else (bad key,
 * schema mismatch), which is our bug.
 */
export function storeFailureStatus(err: unknown): 500 | 503 {
  if (err instanceof StoreUnavailableError) return 503;
  if (err instanceof StoreWriteError) {
    if (err.providerCode === "timeout" || err.providerCode === "network") return 503;
    if (err.status !== undefined && err.status >= 500) return 503;
  }
  return 500;
}

/** Log-safe fields describing a failed write, for the routes' error logs. */
export function storeErrorFields(err: unknown): Record<string, unknown> {
  if (err instanceof StoreWriteError) {
    return {
      error: err.name,
      adapter: err.adapter,
      status: err.status,
      providerCode: err.providerCode,
      providerMessage: err.providerMessage,
    };
  }
  return { error: err instanceof Error ? err.name : "unknown" };
}

type LogLevel = "info" | "warn" | "error";

/** Structured one-line JSON logs. Never pass raw emails, phones or IPs. */
export function logServer(level: LogLevel, event: string, fields: Record<string, unknown> = {}) {
  const line = JSON.stringify({ level, event, ts: new Date().toISOString(), ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}

const TIMEOUT_MS = 8000;
const RETRY_DELAY_MS = 250;

/**
 * Postgres messages are mostly safe ('duplicate key value violates unique constraint
 * "leads_email_key"') but some quote the bad value ('malformed array literal: "..."',
 * 'invalid input syntax for type json: ...'). Keep the part before ": ", keep quoted
 * identifiers, and redact any other quoted text, emails and long digit runs.
 */
export function redactProviderMessage(message: string): string {
  const head = message.split(": ")[0] ?? "";
  return head
    .replace(/"([^"]*)"/g, (all, inner: string) => (/^[a-z_][a-z0-9_]*$/.test(inner) ? all : '"[redacted]"'))
    .replace(/'([^']*)'/g, (all, inner: string) => (/^[a-z_][a-z0-9_.]*$/.test(inner) ? all : "'[redacted]'"))
    .replace(/\S+@\S+/g, "[redacted]")
    .replace(/\d{5,}/g, "[redacted]")
    .slice(0, 200);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * fetch with a per-attempt timeout. A network error (fetch rejects with TypeError:
 * DNS, reset, refused) is retried once when `retryNetwork` is set, which is only
 * safe for idempotent calls (insert-ignore, reads). Timeouts are not retried: the
 * request may still land, and a second 8s wait would outlast the user's patience.
 */
async function send(
  adapter: Store["kind"],
  url: string,
  init: RequestInit,
  retryNetwork: boolean,
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      const kind = name === "TimeoutError" || name === "AbortError" ? "timeout" : "network";
      if (kind === "network" && retryNetwork && attempt === 0) {
        logServer("warn", "store_retry", { adapter });
        await sleep(RETRY_DELAY_MS);
        continue;
      }
      throw new StoreWriteError(adapter, undefined, kind);
    }
  }
}

// ---- Supabase ---------------------------------------------------------------

function leadRow(lead: Lead) {
  return {
    email: lead.email,
    domain: lead.domain,
    referrer: lead.referrer,
    attribution: lead.attribution,
    user_agent: lead.userAgent,
    created_at: lead.createdAt,
  };
}

function signupRow(s: Signup) {
  return {
    email: s.email,
    domain: s.domain,
    first_name: s.firstName,
    phone: s.phone,
    meet: s.meet,
    neighborhood: s.neighborhood,
    bestie_types: s.bestieTypes,
    saturday: s.saturday,
    // Chat answers (docs/migrations/003_chat_signup.sql).
    birth_date: s.birthDate,
    // docs/migrations/005_gender_age.sql
    gender: s.gender,
    pronouns: s.pronouns,
    travel: s.travel,
    tenure: s.tenure,
    life_now: s.lifeNow,
    age_min: s.ageMin,
    age_max: s.ageMax,
    interests: s.interests,
    hang_size: s.hangSize,
    social_battery: s.socialBattery,
    availability: s.availability,
    frequency: s.frequency,
    planner: s.planner,
    icebreaker: s.icebreaker,
    age_confirmed: s.ageConfirmed,
    sms_consent: s.smsConsent,
    attribution: s.attribution ?? {},
    user_agent: s.userAgent,
    created_at: s.createdAt,
  };
}

/**
 * The project URL is often pasted from the dashboard with a path, e.g.
 * "https://abc.supabase.co/rest/v1/". Keep only the origin so we never request
 * /rest/v1/rest/v1/... (PostgREST answers that with 404 PGRST125).
 */
export function supabaseRoot(raw: string): string {
  const trimmed = raw.trim();
  try {
    return new URL(trimmed).origin;
  } catch {
    return trimmed.replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  }
}

/** PostgREST errors look like {code, message, details, hint}. `details` can echo row values, so it is dropped. */
async function providerError(res: Response): Promise<{ code?: string; message?: string }> {
  try {
    const body: unknown = await res.json();
    if (body && typeof body === "object") {
      const b = body as Record<string, unknown>;
      return {
        code: typeof b.code === "string" ? b.code.slice(0, 40) : undefined,
        message: typeof b.message === "string" ? redactProviderMessage(b.message) : undefined,
      };
    }
  } catch {
    // Non-JSON error body: status alone is enough.
  }
  return {};
}

export type RetentionResult = { mode: "dry_run" | "delete"; count: number };

/**
 * What public.create_email_verification reports. Only "created" means a link should be
 * sent; the others are silent no-ops so the API never reveals who signed up.
 */
export const CREATE_VERIFICATION_STATUSES = ["created", "rate_limited", "already_verified", "no_signup"] as const;
export type CreateVerificationStatus = (typeof CREATE_VERIFICATION_STATUSES)[number];

function isCreateVerificationStatus(v: unknown): v is CreateVerificationStatus {
  return typeof v === "string" && (CREATE_VERIFICATION_STATUSES as readonly string[]).includes(v);
}

// ---- Face check types (docs/migrations/004_face_check.sql) ------------------

/** One face check as the server sees it. Never carries the email. */
export type FaceCheck = {
  id: number;
  status: FaceCheckStatus;
  expired: boolean;
  consented: boolean;
  /** Stored photo slots, 1 to 3. */
  photoSlots: number[];
  selfieAttempts: number;
};

/** What public.create_face_check reports. Only "created" hands a token to the browser. */
export const CREATE_FACE_CHECK_STATUSES = ["created", "not_verified", "exists"] as const;
export type CreateFaceCheckStatus = (typeof CREATE_FACE_CHECK_STATUSES)[number];

function isCreateFaceCheckStatus(v: unknown): v is CreateFaceCheckStatus {
  return typeof v === "string" && (CREATE_FACE_CHECK_STATUSES as readonly string[]).includes(v);
}

/** A selfie attempt's outcome. Written only if the check still has `expectedAttempts`. */
export type FaceResult = {
  expectedAttempts: number;
  attempts: number;
  status: "open" | "passed" | "needs_review";
  score: number | null;
  reviewReason: ReviewReason | null;
};

/** Private Storage bucket for photos and selfie frames, created by migration 004. */
export const FACE_BUCKET = "face-checks";

/** A check with files due for deletion (public.face_files_due). "all" includes the photos. */
export type FaceFilesDue = { id: number; scope: "all" | "selfies" };

function isFaceFilesDue(v: unknown): v is FaceFilesDue {
  if (!v || typeof v !== "object") return false;
  const { id, scope } = v as Record<string, unknown>;
  return typeof id === "number" && Number.isSafeInteger(id) && (scope === "all" || scope === "selfies");
}

function isSlotList(v: unknown): v is number[] {
  return Array.isArray(v) && v.every((n) => Number.isInteger(n) && n >= 1 && n <= 3);
}

function parseFaceCheck(v: unknown): FaceCheck | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const { id, status, expired, consented, photo_slots: slots, selfie_attempts: attempts } = o;
  if (typeof id !== "number" || !Number.isSafeInteger(id)) return null;
  if (!isFaceCheckStatus(status) || typeof expired !== "boolean" || typeof consented !== "boolean") return null;
  if (!isSlotList(slots) || typeof attempts !== "number" || !Number.isInteger(attempts)) return null;
  return { id, status, expired, consented, photoSlots: slots, selfieAttempts: attempts };
}

/** A check waiting on a human, for /admin. Carries the email: only the admin page reads it. */
export type FaceReview = {
  id: number;
  email: string;
  firstName: string | null;
  phone: string | null;
  birthDate: string | null;
  gender: string | null;
  pronouns: string | null;
  reviewReason: ReviewReason | null;
  score: number | null;
  selfieAttempts: number;
  photoSlots: number[];
  createdAt: string;
};

/** What a human decision did. "not_waiting": already decided, or no such check. */
export type FaceDecision = "passed" | "failed" | "not_waiting";

type SignupContact = Pick<FaceReview, "firstName" | "phone" | "birthDate" | "gender" | "pronouns">;

function parseFaceReview(v: unknown): Omit<FaceReview, keyof SignupContact> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const { id, email, review_reason: reason, score, selfie_attempts: attempts, photo_slots: slots } = o;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || typeof email !== "string") return null;
  if (typeof attempts !== "number" || !isSlotList(slots) || typeof o.created_at !== "string") return null;
  return {
    id,
    email,
    reviewReason: isReviewReason(reason) ? reason : null,
    score: typeof score === "number" ? score : null,
    selfieAttempts: attempts,
    photoSlots: slots,
    createdAt: o.created_at,
  };
}

/** A bucket path like "42/photo-1.jpg" with each segment URL-encoded for the Storage API. */
function objectPath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

function supabaseStore(baseUrl: string, serviceKey: string) {
  const root = supabaseRoot(baseUrl);
  const auth = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };

  // INSERT ... ON CONFLICT (email) DO NOTHING. With return=representation and
  // select=id, PostgREST answers 201 [{"id":..}] for a new row and 201 [] for an
  // ignored duplicate. A 409 / 23505 (e.g. a unique index on another column, or a
  // race) is treated as a duplicate too, never as an error.
  async function insertIgnore(table: "leads" | "signups", row: Record<string, unknown>): Promise<SaveResult> {
    const res = await send(
      "supabase",
      `${root}/rest/v1/${table}?on_conflict=email&select=id`,
      {
        method: "POST",
        headers: {
          ...auth,
          "Content-Type": "application/json",
          Prefer: "resolution=ignore-duplicates,return=representation",
        },
        body: JSON.stringify(row),
      },
      true,
    );
    if (res.ok) {
      const body: unknown = await res.json().catch(() => null);
      return { created: Array.isArray(body) ? body.length > 0 : null };
    }
    const { code, message } = await providerError(res);
    if (res.status === 409 && (code === "23505" || code === undefined)) return { created: false };
    throw new StoreWriteError("supabase", res.status, code, message);
  }

  /** POST /rest/v1/rpc/<fn>. Returns the parsed JSON body (a scalar for our functions). */
  async function rpc(fn: string, args: Record<string, unknown>, retryNetwork: boolean): Promise<unknown> {
    const res = await send(
      "supabase",
      `${root}/rest/v1/rpc/${fn}`,
      {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify(args),
      },
      retryNetwork,
    );
    if (!res.ok) {
      const { code, message } = await providerError(res);
      throw new StoreWriteError("supabase", res.status, code, message);
    }
    return res.json().catch(() => null);
  }

  async function getJson(pathAndQuery: string): Promise<unknown> {
    const res = await send("supabase", `${root}/rest/v1/${pathAndQuery}`, { method: "GET", headers: auth }, true);
    if (!res.ok) {
      const { code, message } = await providerError(res);
      throw new StoreWriteError("supabase", res.status, code, message);
    }
    return res.json().catch(() => null);
  }

  /** PATCH with return=representation: the body is the array of rows it changed. */
  async function patchJson(pathAndQuery: string, row: Record<string, unknown>, retryNetwork: boolean) {
    const res = await send(
      "supabase",
      `${root}/rest/v1/${pathAndQuery}`,
      {
        method: "PATCH",
        headers: { ...auth, "Content-Type": "application/json", Prefer: "return=representation" },
        body: JSON.stringify(row),
      },
      retryNetwork,
    );
    if (!res.ok) {
      const { code, message } = await providerError(res);
      throw new StoreWriteError("supabase", res.status, code, message);
    }
    return res.json().catch(() => null) as Promise<unknown>;
  }

  // A dry run is a read, safe to retry. The functions return a row count, never emails.
  async function purge(fn: string, dryRun: boolean): Promise<RetentionResult> {
    const body = await rpc(fn, { dry_run: dryRun }, dryRun);
    const count = typeof body === "number" ? body : Number(body);
    return { mode: dryRun ? "dry_run" : "delete", count: Number.isFinite(count) ? count : 0 };
  }

  return {
    kind: "supabase" as const,
    saveLead: (lead: Lead) => insertIgnore("leads", leadRow(lead)),
    saveSignup: (signup: Signup) => insertIgnore("signups", signupRow(signup)),

    /** Cheapest authenticated read: one id from leads. Counts as project activity. */
    async ping(): Promise<void> {
      const res = await send(
        "supabase",
        `${root}/rest/v1/leads?select=id&limit=1`,
        { method: "GET", headers: auth },
        true,
      );
      if (!res.ok) {
        const { code, message } = await providerError(res);
        throw new StoreWriteError("supabase", res.status, code, message);
      }
    },

    /** Calls public.purge_stale_leads (docs/DATABASE.md). Returns a row count, never emails. */
    purgeStaleLeads: (dryRun: boolean) => purge("purge_stale_leads", dryRun),

    /** Calls public.purge_email_verifications: used or expired links older than 1 day. */
    purgeEmailVerifications: (dryRun: boolean) => purge("purge_email_verifications", dryRun),

    /** Calls public.purge_unverified_signups: signups still unverified 7 days after created_at. */
    purgeUnverifiedSignups: (dryRun: boolean) => purge("purge_unverified_signups", dryRun),

    /**
     * Calls public.create_email_verification, which checks the signup exists and is not
     * verified, enforces the per-email hourly cap and inserts the token hash, all under one
     * per-email lock. Not retried: a lost response may still have inserted a row.
     */
    async createEmailVerification(email: string, tokenHash: string): Promise<CreateVerificationStatus> {
      const body = await rpc("create_email_verification", { p_email: email, p_token_hash: tokenHash }, false);
      if (isCreateVerificationStatus(body)) return body;
      throw new StoreWriteError("supabase", 200, "unexpected_result");
    },

    /**
     * Calls public.consume_email_verification: one UPDATE marks the link used only if it is
     * unused and unexpired, then stamps signups.email_verified_at. Never retried, since a
     * second call would answer "used".
     */
    async consumeEmailVerification(tokenHash: string): Promise<VerifyStatus> {
      const body = await rpc("consume_email_verification", { p_token_hash: tokenHash }, false);
      if (isVerifyStatus(body)) return body;
      throw new StoreWriteError("supabase", 200, "unexpected_result");
    },

    // ---- Face check (docs/migrations/004_face_check.sql) ----

    /**
     * Calls public.create_face_check: starts a check for the email behind a link that was
     * just used. The email never leaves the database. Not retried (it inserts).
     */
    async createFaceCheck(verifyTokenHash: string, faceTokenHash: string): Promise<CreateFaceCheckStatus> {
      const body = await rpc(
        "create_face_check",
        { p_verify_token_hash: verifyTokenHash, p_face_token_hash: faceTokenHash },
        false,
      );
      if (isCreateFaceCheckStatus(body)) return body;
      throw new StoreWriteError("supabase", 200, "unexpected_result");
    },

    /** Calls public.get_face_check. null for an unknown token. A read, so retried. */
    async getFaceCheck(tokenHash: string): Promise<FaceCheck | null> {
      const body = await rpc("get_face_check", { p_token_hash: tokenHash }, true);
      if (body === null) return null;
      const check = parseFaceCheck(body);
      if (check) return check;
      throw new StoreWriteError("supabase", 200, "unexpected_result");
    },

    /** Calls public.consent_face_check, which keeps the first consent time. Idempotent. */
    async recordFaceConsent(id: number): Promise<void> {
      await rpc("consent_face_check", { p_id: id }, true);
    },

    /** Calls public.set_face_check_photo. Slot 1 starts over. null when the check is closed. */
    async setFacePhoto(id: number, slot: number): Promise<number[] | null> {
      const body = await rpc("set_face_check_photo", { p_id: id, p_slot: slot }, true);
      if (body === null) return null;
      if (isSlotList(body)) return body;
      throw new StoreWriteError("supabase", 200, "unexpected_result");
    },

    /** Calls public.start_face_challenge. false when the check is not open. */
    async startFaceChallenge(id: number, challengeHash: string, steps: readonly ChallengeStep[]): Promise<boolean> {
      const body = await rpc(
        "start_face_challenge",
        { p_id: id, p_challenge_hash: challengeHash, p_steps: steps },
        false,
      );
      return body === true;
    },

    /** Calls public.consume_face_challenge: the steps once, then null. Never retried. */
    async consumeFaceChallenge(id: number, challengeHash: string): Promise<ChallengeStep[] | null> {
      const body = await rpc("consume_face_challenge", { p_id: id, p_challenge_hash: challengeHash }, false);
      if (body === null) return null;
      if (Array.isArray(body) && body.every(isChallengeStep)) return body;
      throw new StoreWriteError("supabase", 200, "unexpected_result");
    },

    /** Calls public.save_face_result. false when another attempt wrote first. Never retried. */
    async saveFaceResult(id: number, result: FaceResult): Promise<boolean> {
      const body = await rpc(
        "save_face_result",
        {
          p_id: id,
          p_expected_attempts: result.expectedAttempts,
          p_attempts: result.attempts,
          p_status: result.status,
          p_score: result.score,
          p_review_reason: result.reviewReason,
        },
        false,
      );
      return body === true;
    },

    /** Calls public.face_files_due: checks whose Storage files are due for deletion. A read. */
    async faceFilesDue(limit: number): Promise<FaceFilesDue[]> {
      const body = await rpc("face_files_due", { p_limit: limit }, true);
      if (Array.isArray(body) && body.every(isFaceFilesDue)) return body;
      throw new StoreWriteError("supabase", 200, "unexpected_result");
    },

    /** Calls public.mark_face_files_deleted. Idempotent (keeps the first time), so retried. */
    async markFaceFilesDeleted(ids: readonly number[], scope: FaceFilesDue["scope"]): Promise<number> {
      const body = await rpc("mark_face_files_deleted", { p_ids: ids, p_scope: scope }, true);
      return typeof body === "number" ? body : 0;
    },

    /** Uploads a JPEG to the private bucket, replacing any file at that path. Idempotent. */
    async putFaceFile(path: string, bytes: Uint8Array): Promise<void> {
      const res = await send(
        "supabase",
        `${root}/storage/v1/object/${FACE_BUCKET}/${objectPath(path)}`,
        {
          method: "POST",
          headers: { ...auth, "Content-Type": "image/jpeg", "x-upsert": "true" },
          body: new Uint8Array(bytes),
        },
        true,
      );
      if (!res.ok) {
        const { code, message } = await providerError(res);
        throw new StoreWriteError("supabase", res.status, code, message);
      }
    },

    // ---- Admin review (/admin). Table reads and writes; the service role bypasses RLS. ----

    /** Checks waiting on a human, oldest first, with the signup's first name and phone. */
    async listFaceReviews(limit = 50): Promise<FaceReview[]> {
      const select = "id,email,review_reason,score,selfie_attempts,photo_slots,created_at";
      const checks = await getJson(
        `face_checks?status=eq.needs_review&select=${select}&order=created_at.asc&limit=${limit}`,
      );
      const reviews = (Array.isArray(checks) ? checks : []).map(parseFaceReview);
      if (reviews.some((r) => r === null)) throw new StoreWriteError("supabase", 200, "unexpected_result");
      const rows = reviews as Omit<FaceReview, keyof SignupContact>[];
      if (rows.length === 0) return [];

      // Emails never contain double quotes or commas (EMAIL_PATTERN), so quoting is enough.
      const list = [...new Set(rows.map((r) => r.email))].map((e) => `"${e}"`).join(",");
      // select=* so the page keeps working before migration 005 adds gender and pronouns.
      const signups = await getJson(`signups?select=*&email=in.(${encodeURIComponent(list)})`);
      const text = (v: unknown) => (typeof v === "string" && v ? v : null);
      const byEmail = new Map<string, SignupContact>();
      for (const s of Array.isArray(signups) ? signups : []) {
        if (!s || typeof s !== "object") continue;
        const o = s as Record<string, unknown>;
        if (typeof o.email !== "string") continue;
        byEmail.set(o.email, {
          firstName: text(o.first_name),
          phone: text(o.phone),
          birthDate: text(o.birth_date),
          gender: text(o.gender),
          pronouns: text(o.pronouns),
        });
      }
      const none: SignupContact = { firstName: null, phone: null, birthDate: null, gender: null, pronouns: null };
      return rows.map((r) => ({ ...r, ...none, ...byEmail.get(r.email) }));
    },

    /**
     * What public.decide_face_check does in SQL, as two table writes. The first only changes a
     * check still in needs_review, so a double click or a second admin gets "not_waiting". If
     * stamping the signup fails, the check goes back to needs_review so it can be retried.
     */
    async decideFaceCheck(id: number, passed: boolean): Promise<FaceDecision> {
      const now = new Date().toISOString();
      const decided = await patchJson(
        `face_checks?id=eq.${id}&status=eq.needs_review&select=email`,
        { status: passed ? "passed" : "failed", decided_at: now, decided_by: "human" },
        false,
      );
      const row = Array.isArray(decided) ? decided[0] : undefined;
      const email = row && typeof row === "object" ? (row as Record<string, unknown>).email : undefined;
      if (typeof email !== "string") return "not_waiting";
      if (!passed) return "failed";

      try {
        await patchJson(
          `signups?email=eq.${encodeURIComponent(email)}&face_checked_at=is.null&select=id`,
          { face_checked_at: now },
          true,
        );
      } catch (err) {
        await patchJson(
          `face_checks?id=eq.${id}&status=eq.passed&select=id`,
          { status: "needs_review", decided_at: null, decided_by: null },
          true,
        ).catch(() => undefined);
        throw err;
      }
      return "passed";
    },

    /** Downloads a file from the private bucket. null when it is not there. */
    async getFaceFile(path: string): Promise<Uint8Array | null> {
      const res = await send(
        "supabase",
        `${root}/storage/v1/object/${FACE_BUCKET}/${objectPath(path)}`,
        { method: "GET", headers: auth },
        true,
      );
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
      // Storage answers a missing object with 404, or with 400 and {"statusCode":"404"}.
      const body: unknown = await res.json().catch(() => null);
      const inner = body && typeof body === "object" ? (body as Record<string, unknown>).statusCode : undefined;
      if (res.status === 404 || String(inner) === "404") return null;
      throw new StoreWriteError("supabase", res.status);
    },

    /** Deletes files from the private bucket. Missing files are not an error. */
    async deleteFaceFiles(paths: readonly string[]): Promise<void> {
      if (paths.length === 0) return;
      const res = await send(
        "supabase",
        `${root}/storage/v1/object/${FACE_BUCKET}`,
        {
          method: "DELETE",
          headers: { ...auth, "Content-Type": "application/json" },
          body: JSON.stringify({ prefixes: paths }),
        },
        true,
      );
      if (!res.ok) {
        const { code, message } = await providerError(res);
        throw new StoreWriteError("supabase", res.status, code, message);
      }
    },
  };
}

// ---- Webhook ----------------------------------------------------------------

function webhookStore(url: string, secret: string | undefined): Store {
  async function post(type: "lead" | "signup", data: Lead | Signup) {
    const body = JSON.stringify({ type, data });
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-Bestie-Timestamp": timestamp,
    };
    if (secret) {
      // Receiver: recompute HMAC-SHA256(secret, `${timestamp}.${rawBody}`) and
      // compare in constant time; reject timestamps older than ~5 minutes.
      const sig = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
      headers["X-Bestie-Signature"] = `sha256=${sig}`;
    }
    // No retry: we can't assume the receiver dedupes. It should treat a repeat email
    // as a no-op, like the Supabase adapter does.
    const res = await send("webhook", url, { method: "POST", headers, body }, false);
    if (!res.ok) throw new StoreWriteError("webhook", res.status);
    return { created: null };
  }
  return {
    kind: "webhook",
    saveLead: (lead) => post("lead", lead),
    saveSignup: (signup) => post("signup", signup),
  };
}

// ---- Local JSONL (development only) ----------------------------------------

function fileStore(): Store {
  const dir = path.join(process.cwd(), ".data");
  async function append(file: string, record: Lead | Signup): Promise<SaveResult> {
    try {
      await mkdir(dir, { recursive: true });
      await appendFile(path.join(dir, file), `${JSON.stringify(record)}\n`, "utf8");
    } catch {
      throw new StoreWriteError("file");
    }
    return { created: null };
  }
  return {
    kind: "file",
    saveLead: (lead) => append("leads.jsonl", lead),
    saveSignup: (signup) => append("signups.jsonl", signup),
  };
}

// ---- Selection --------------------------------------------------------------

function env(name: string): string | undefined {
  const v = process.env[name]?.trim();
  return v ? v : undefined;
}

/** Returns the configured store, or throws StoreUnavailableError. */
export function getStore(): Store {
  const supabase = getSupabaseStore();
  if (supabase) return supabase;

  const webhookUrl = env("SIGNUP_WEBHOOK_URL");
  if (webhookUrl) return webhookStore(webhookUrl, env("SIGNUP_WEBHOOK_SECRET"));

  if (process.env.NODE_ENV !== "production") return fileStore();

  logServer("warn", "store_unconfigured", {
    hint: "set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY or SIGNUP_WEBHOOK_URL",
  });
  throw new StoreUnavailableError();
}

type SupabaseStore = ReturnType<typeof supabaseStore>;

export async function saveLead(lead: Lead): Promise<SaveResult> {
  return getStore().saveLead(lead);
}

export async function saveSignup(signup: Signup): Promise<SaveResult> {
  return getStore().saveSignup(signup);
}

/** The Supabase adapter if configured, else null. Used by the keepalive cron. */
export function getSupabaseStore(): SupabaseStore | null {
  const url = env("SUPABASE_URL");
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  return url && key ? supabaseStore(url, key) : null;
}
