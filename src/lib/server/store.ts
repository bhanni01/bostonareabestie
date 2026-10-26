import "server-only";

import { createHmac } from "node:crypto";
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { SignupData } from "@/lib/signup-schema";

// Storage adapter, picked from env in this order:
//   1. SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY -> Supabase REST upsert
//   2. SIGNUP_WEBHOOK_URL (+ SIGNUP_WEBHOOK_SECRET) -> signed JSON POST
//   3. development only -> JSON lines in .data/*.jsonl
// In production with none configured, saves throw StoreUnavailableError (503).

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

export interface Store {
  readonly kind: "supabase" | "webhook" | "file";
  saveLead(lead: Lead): Promise<void>;
  saveSignup(signup: Signup): Promise<void>;
}

/** No adapter is configured (production without env). Routes map this to 503. */
export class StoreUnavailableError extends Error {
  constructor() {
    super("No storage adapter configured");
    this.name = "StoreUnavailableError";
  }
}

/** The adapter is configured but the write failed. Routes map this to 500/502. */
export class StoreWriteError extends Error {
  constructor(
    readonly adapter: Store["kind"],
    readonly status?: number,
    /** Provider error code and message, safe to log (never row values). */
    readonly providerCode?: string,
    readonly providerMessage?: string,
  ) {
    super(`Store write failed (${adapter}${status ? ` ${status}` : ""})`);
    this.name = "StoreWriteError";
  }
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

function supabaseStore(baseUrl: string, serviceKey: string): Store {
  const root = supabaseRoot(baseUrl);
  async function upsert(table: "leads" | "signups", row: Record<string, unknown>) {
    const res = await fetch(`${root}/rest/v1/${table}?on_conflict=email`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify(row),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      // PostgREST errors look like {code, message, details, hint}. `details` can echo row
      // values (e.g. the email on a unique violation), so only code and message are kept.
      let code: string | undefined;
      let message: string | undefined;
      try {
        const body: unknown = await res.json();
        if (body && typeof body === "object") {
          const b = body as Record<string, unknown>;
          if (typeof b.code === "string") code = b.code.slice(0, 40);
          if (typeof b.message === "string") message = b.message.slice(0, 200);
        }
      } catch {
        // Non-JSON error body: status alone is enough.
      }
      throw new StoreWriteError("supabase", res.status, code, message);
    }
  }
  return {
    kind: "supabase",
    saveLead: (lead) => upsert("leads", leadRow(lead)),
    saveSignup: (signup) => upsert("signups", signupRow(signup)),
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
    const res = await fetch(url, {
      method: "POST",
      headers,
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new StoreWriteError("webhook", res.status);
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
  async function append(file: string, record: Lead | Signup) {
    try {
      await mkdir(dir, { recursive: true });
      await appendFile(path.join(dir, file), `${JSON.stringify(record)}\n`, "utf8");
    } catch {
      throw new StoreWriteError("file");
    }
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
  const supabaseUrl = env("SUPABASE_URL");
  const supabaseKey = env("SUPABASE_SERVICE_ROLE_KEY");
  if (supabaseUrl && supabaseKey) return supabaseStore(supabaseUrl, supabaseKey);

  const webhookUrl = env("SIGNUP_WEBHOOK_URL");
  if (webhookUrl) return webhookStore(webhookUrl, env("SIGNUP_WEBHOOK_SECRET"));

  if (process.env.NODE_ENV !== "production") return fileStore();

  logServer("warn", "store_unconfigured", {
    hint: "set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY or SIGNUP_WEBHOOK_URL",
  });
  throw new StoreUnavailableError();
}

export async function saveLead(lead: Lead): Promise<void> {
  await getStore().saveLead(lead);
}

export async function saveSignup(signup: Signup): Promise<void> {
  await getStore().saveSignup(signup);
}
