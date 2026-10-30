import "server-only";

import { createHmac } from "node:crypto";
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { signupPage } from "@/content/landing";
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
    // docs/migrations/006_life_stage.sql
    email_kind: s.emailKind,
    life_stage: s.lifeStage,
    open_to_other_stages: s.openToOtherStages,
    travel: s.travel,
    tenure: s.tenure,
    life_now: s.lifeNow,
    age_min: s.ageMin,
    age_max: s.ageMax,
    interests: s.interests,
    hang_size: s.hangSize,
    social_battery: s.socialBattery,
    availability: s.availability,
    icebreaker: s.icebreaker,
    age_confirmed: s.ageConfirmed,
    sms_consent: s.smsConsent,
    attribution: s.attribution ?? {},
    user_agent: s.userAgent,
    created_at: s.createdAt,
  };
}

/**
 * The answers a verify link carries until it is clicked (docs/migrations/007_security_fixes.sql).
 * Same snake_case keys as the signups row. No email or created_at: the SQL takes those from the
 * link row and keeps the first created_at.
 */
export function signupSubmission(s: Signup): Record<string, unknown> {
  const { email: _email, created_at: _created, ...row } = signupRow(s);
  void _email;
  void _created;
  return { ...row, sms_consent_version: signupPage.form.smsConsentVersion };
}

/**
 * True when Supabase says a function or column doesn't exist: the owner hasn't run a migration
 * yet. PGRST202 unknown function, PGRST204 unknown column, 42883 undefined function.
 */
export function isMissingSchema(err: unknown): boolean {
  return (
    err instanceof StoreWriteError &&
    (err.providerCode === "PGRST202" || err.providerCode === "PGRST204" || err.providerCode === "42883")
  );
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
export const CREATE_VERIFICATION_STATUSES = [
  "created",
  "rate_limited",
  "global_limited",
  "already_verified",
  "no_signup",
] as const;
export type CreateVerificationStatus = (typeof CREATE_VERIFICATION_STATUSES)[number];

function isCreateVerificationStatus(v: unknown): v is CreateVerificationStatus {
  return typeof v === "string" && (CREATE_VERIFICATION_STATUSES as readonly string[]).includes(v);
}

/** What public.create_signup_verification reports. It never reads signups. */
export const CREATE_SIGNUP_STATUSES = ["created", "rate_limited", "global_limited"] as const;
export type CreateSignupStatus = (typeof CREATE_SIGNUP_STATUSES)[number];

function isCreateSignupStatus(v: unknown): v is CreateSignupStatus {
  return typeof v === "string" && (CREATE_SIGNUP_STATUSES as readonly string[]).includes(v);
}

/** What public.reissue_signup_verification reports. `email` is set only when created. */
export type ReissueResult =
  | { status: "created"; email: string }
  | { status: "rate_limited" | "global_limited" | "not_found"; email: null };

function parseReissue(v: unknown): ReissueResult | null {
  const row: unknown = Array.isArray(v) ? v[0] : v;
  if (!row || typeof row !== "object") return null;
  const { status, email } = row as Record<string, unknown>;
  if (status === "created" && typeof email === "string" && email) return { status, email };
  if (status === "rate_limited" || status === "global_limited" || status === "not_found") {
    return { status, email: null };
  }
  return null;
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

    /** Calls public.purge_sms_consent_log (migration 007): consent records older than 4 years. */
    purgeSmsConsentLog: (dryRun: boolean) => purge("purge_sms_consent_log", dryRun),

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
     * Calls public.create_signup_verification (migration 007): stores the link with the answers
     * it will confirm, under the per-email and global caps. Not retried (it inserts).
     */
    async createSignupVerification(
      email: string,
      tokenHash: string,
      handleHash: string,
      submission: Record<string, unknown>,
    ): Promise<CreateSignupStatus> {
      const body = await rpc(
        "create_signup_verification",
        { p_email: email, p_token_hash: tokenHash, p_handle_hash: handleHash, p_submission: submission },
        false,
      );
      if (isCreateSignupStatus(body)) return body;
      throw new StoreWriteError("supabase", 200, "unexpected_result");
    },

    /**
     * Calls public.reissue_signup_verification (migration 007): a new link for the submission
     * behind a handle hash or an earlier link's token hash. Never by email. Not retried.
     */
    async reissueSignupVerification(oldHash: string, newTokenHash: string): Promise<ReissueResult> {
      const body = await rpc(
        "reissue_signup_verification",
        { p_old_hash: oldHash, p_new_token_hash: newTokenHash },
        false,
      );
      const result = parseReissue(body);
      if (result) return result;
      throw new StoreWriteError("supabase", 200, "unexpected_result");
    },

    /**
     * Calls public.consume_email_verification: one UPDATE marks the link used only if it is
     * unused and unexpired. A link that carries answers (007) writes them into signups; an
     * older link stamps the existing row. Never retried, since a second call would answer "used".
     */
    async consumeEmailVerification(tokenHash: string): Promise<VerifyStatus> {
      const body = await rpc("consume_email_verification", { p_token_hash: tokenHash }, false);
      if (isVerifyStatus(body)) return body;
      throw new StoreWriteError("supabase", 200, "unexpected_result");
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
