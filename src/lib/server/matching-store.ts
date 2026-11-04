import "server-only";

import type { Intro, MatchRun, Member, PercentConstants, Reason } from "@/lib/matching/types";
import { isMissingSchema, logServer, redactProviderMessage, StoreWriteError, supabaseRoot } from "@/lib/server/store";

// Storage for weekly matching (docs/migrations/008_matching.sql).
//   1. SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY -> PostgREST reads and the 008 RPCs
//   2. development only -> an in-memory store with a few made-up members, so /admin runs locally
//   3. otherwise null (production without Supabase)
//
// The pool and the send-time reload read signups_with_age by column name. Draft rounds hold
// member ids only, never an email or phone. The claim, finish and fail steps are RPCs that each
// change one row atomically, so a second click or a second tab can't send an intro twice.

export type IncompleteMember = { id: number; firstName: string; missing: string[] };
export type IntroStatus = "draft" | "removed" | "sending" | "sent" | "failed";
export type RoundIntroRow = {
  id: number;
  kind: "pair" | "group";
  /** Members still in the intro. A deleted member drops out (on delete cascade). */
  memberIds: number[];
  /** How many members the intro had when it was made. Fewer in memberIds: never send it. */
  size: number;
  score: number;
  percent: number;
  reasons: Reason[];
  status: IntroStatus;
  sentAt: string | null;
  error: string | null;
  /** First time a send claimed it. Resend keeps the idempotency key about 24 hours from then. */
  claimedAt: string | null;
  /** Latest claim. claim_match_intro only takes back a `sending` row 5 minutes after this. */
  lastTryAt?: string | null;
};
export type Round = {
  id: number;
  createdAt: string;
  status: "draft" | "sent";
  constants: PercentConstants;
  intros: RoundIntroRow[];
};
export type Contact = Member & { email: string; phone: string; icebreaker: string | null };
export type ShareTokenStatus = "ok" | "invalid" | "used" | "expired";

export interface MatchingStore {
  kind: "supabase" | "memory";
  /** Verified and unpaused members, split into the pool, incomplete profiles and a count of
   * those who haven't agreed to share contact details yet. The three don't overlap. */
  loadPool(): Promise<{ members: Member[]; incomplete: IncompleteMember[]; notConsented: number }>;
  /** For the owner's read-only preview: every verified, unpaused member with a complete profile,
      opted in or not, plus which of them have opted in. Never used to make or send a round. */
  loadPreviewPool(): Promise<{ members: Member[]; incomplete: IncompleteMember[]; consentedIds: number[] }>;
  loadPastPairs(): Promise<Array<[number, number]>>;
  /** floor and p95 of the first round that sent anything, or null before the first send. */
  loadFrozenConstants(): Promise<PercentConstants | null>;
  /** Who got no intro in the last closed round (left out, or their intro removed or unsent). */
  loadPriorityIds(): Promise<number[]>;
  /** The draft round, or null. */
  openRound(): Promise<Round | null>;
  /** The newest round that finished sending, or null. /admin shows it when no draft is open. */
  lastSentRound(): Promise<Round | null>;
  /** Throws MatchingStateError("round_exists") if a draft exists. */
  createRound(run: MatchRun): Promise<Round>;
  /** Throws MatchingStateError("intro_locked") if the intro is sending, sent or not in the open round. */
  setIntroRemoved(introId: number, removed: boolean): Promise<void>;
  /** Throws MatchingStateError("round_locked") once any intro is sending or sent. */
  discardRound(roundId: number): Promise<void>;
  /** Fresh rows at send time, same eligibility as the pool. Ids that no longer qualify are left out. */
  loadContacts(ids: number[]): Promise<Contact[]>;
  /** True only for the caller that won the intro. */
  claimIntro(introId: number): Promise<boolean>;
  finishIntro(introId: number, resendId: string | null): Promise<void>;
  /** `code` is cut to [a-z0-9_], 60 chars. Never pass anything personal. */
  failIntro(introId: number, code: string): Promise<void>;
  /** Verified, unpaused, not yet agreed, and never sent a policy link. Lowest id first. */
  listNeedingShareConsent(limit: number): Promise<Array<{ id: number; email: string; firstName: string }>>;
  createShareToken(signupId: number, tokenHash: string): Promise<void>;
  /** Deletes an unused link whose email surely never went out, so the member is asked again. */
  dropShareToken(tokenHash: string): Promise<void>;
  consumeShareToken(tokenHash: string): Promise<ShareTokenStatus>;
  /** Intro recipients plus policy emails today (America/New_York). */
  countSentToday(): Promise<number>;
  // "finish your profile" (migration 009): early signups who never confirmed their email or are
  // missing answers matching needs, and haven't been sent this email yet. Paused people are left out.
  listFinishProfile(): Promise<FinishProfileMember[]>;
  /** Marks the email as sent; true only for the call that set it (so it never goes out twice). */
  claimFinishProfile(signupId: number): Promise<boolean>;
  /** Undoes a claim whose email surely never went out, so the next click tries again. */
  releaseFinishProfile(signupId: number): Promise<void>;
  // "finish signing up" (migration 009): leads whose email never became a signup or a pending
  // submission, and who haven't been sent this email yet.
  listFinishSignup(): Promise<Array<{ id: number; email: string }>>;
  claimFinishSignup(leadId: number): Promise<boolean>;
  releaseFinishSignup(leadId: number): Promise<void>;
}

export type FinishProfileMember = {
  id: number;
  email: string;
  firstName: string;
  age: number | null;
  gender: string | null;
  meet: string | null;
};

/** 008 hasn't been run. The message is safe to show on /admin. */
export class MatchingSchemaMissingError extends Error {
  constructor() {
    super("The matching tables are missing. Run docs/migrations/008_matching.sql in Supabase.");
    this.name = "MatchingSchemaMissingError";
  }
}

export type MatchingStateCode = "round_exists" | "intro_locked" | "round_locked";

/** The request was refused because of the round's state. `message` is the code. */
export class MatchingStateError extends Error {
  constructor(readonly code: MatchingStateCode) {
    super(code);
    this.name = "MatchingStateError";
  }
}

// PGRST205 unknown table, 42P01 undefined table, 42703 undefined column, plus store.ts's
// PGRST202 / PGRST204 / 42883.
const MISSING_CODES = new Set(["PGRST205", "42P01", "42703"]);

export function isMatchingSchemaMissing(err: unknown): boolean {
  if (err instanceof MatchingSchemaMissingError) return true;
  if (isMissingSchema(err)) return true;
  return err instanceof StoreWriteError && err.providerCode !== undefined && MISSING_CODES.has(err.providerCode);
}

// ---- Rows -> Member -----------------------------------------------------------

const GENDERS = ["woman", "man", "nonbinary"] as const;
const MEETS = ["women", "men", "nonbinary", "everyone"] as const;
const LIFE_STAGES = ["student", "professional", "other"] as const;
const TRAVELS = ["neighborhood", "transit", "anywhere"] as const;
const HANG_SIZES = ["one_on_one", "small_group", "either"] as const;
const BATTERIES = ["low", "middle", "high"] as const;
const REASON_KINDS = ["life_now", "interest", "bestie_type", "nearby", "time", "battery"] as const;
const INTRO_STATUSES = ["draft", "removed", "sending", "sent", "failed"] as const;

/** Columns of signups_with_age that make a Member. Never email or phone. */
export const MEMBER_COLUMNS = [
  "id",
  "first_name",
  "age",
  "birth_date",
  "gender",
  "pronouns",
  "meet",
  "age_min",
  "age_max",
  "life_stage",
  "open_to_other_stages",
  "neighborhood",
  "travel",
  "tenure",
  "life_now",
  "bestie_types",
  "interests",
  "hang_size",
  "social_battery",
  "availability",
] as const;

type Row = Record<string, unknown>;

function oneOf<T extends string>(list: readonly T[], v: unknown): T | null {
  return typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : null;
}

function int(v: unknown): number | null {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) ? n : null;
}

function num(v: unknown): number | null {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function text(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

export type ParsedMember =
  | { ok: true; member: Member }
  | { ok: false; incomplete: IncompleteMember };

/**
 * One signups_with_age row to a Member. Null is unknown, never a preference: a row missing any
 * field the filters need is returned as incomplete with the column names that are missing.
 */
export function parseMemberRow(row: Row): ParsedMember | null {
  const id = int(row.id);
  if (id === null) return null;
  const firstName = text(row.first_name) ?? "";

  const age = row.birth_date === null || row.birth_date === undefined ? null : int(row.age);
  const gender = oneOf(GENDERS, row.gender);
  const meet = oneOf(MEETS, row.meet);
  const ageMin = int(row.age_min);
  const ageMax = int(row.age_max);
  const lifeStage = oneOf(LIFE_STAGES, row.life_stage);
  const open = typeof row.open_to_other_stages === "boolean" ? row.open_to_other_stages : null;
  const neighborhood = text(row.neighborhood);
  const travel = oneOf(TRAVELS, row.travel);
  const hangSize = oneOf(HANG_SIZES, row.hang_size);

  const missing: string[] = [];
  if (age === null) missing.push("birth_date");
  if (!gender) missing.push("gender");
  if (!meet) missing.push("meet");
  if (ageMin === null) missing.push("age_min");
  if (ageMax === null) missing.push("age_max");
  if (!lifeStage) missing.push("life_stage");
  if (open === null) missing.push("open_to_other_stages");
  if (!neighborhood) missing.push("neighborhood");
  if (!travel) missing.push("travel");
  if (!hangSize) missing.push("hang_size");

  if (
    missing.length > 0 ||
    age === null ||
    !gender ||
    !meet ||
    ageMin === null ||
    ageMax === null ||
    !lifeStage ||
    open === null ||
    !neighborhood ||
    !travel ||
    !hangSize
  ) {
    return { ok: false, incomplete: { id, firstName, missing } };
  }

  return {
    ok: true,
    member: {
      id,
      firstName,
      age,
      gender,
      pronouns: text(row.pronouns) ?? "",
      meet,
      ageMin,
      ageMax,
      lifeStage,
      openToOtherStages: open,
      neighborhood,
      travel,
      tenure: text(row.tenure),
      lifeNow: strings(row.life_now),
      bestieTypes: strings(row.bestie_types),
      interests: strings(row.interests),
      hangSize,
      socialBattery: oneOf(BATTERIES, row.social_battery),
      availability: strings(row.availability),
    },
  };
}

function parseContactRow(row: Row): Contact | null {
  const parsed = parseMemberRow(row);
  const email = text(row.email);
  const phone = text(row.phone);
  if (!parsed?.ok || !email || !phone) return null;
  const icebreaker = text(row.icebreaker);
  return { ...parsed.member, email, phone, icebreaker: icebreaker ? icebreaker : null };
}

function parseReasons(v: unknown): Reason[] {
  if (!Array.isArray(v)) return [];
  const out: Reason[] = [];
  for (const item of v) {
    if (!item || typeof item !== "object") continue;
    const r = item as Row;
    const kind = oneOf(REASON_KINDS, r.kind);
    if (kind && typeof r.text === "string") out.push({ kind, text: r.text });
  }
  return out;
}

/** The preview pool: like splitPool, but keeps members who haven't opted in yet. */
function splitPreviewPool(rows: Row[]): { members: Member[]; incomplete: IncompleteMember[]; consentedIds: number[] } {
  const members: Member[] = [];
  const incomplete: IncompleteMember[] = [];
  const consentedIds: number[] = [];
  for (const row of rows) {
    const parsed = parseMemberRow(row);
    if (!parsed) continue;
    if (!parsed.ok) {
      incomplete.push(parsed.incomplete);
      continue;
    }
    members.push(parsed.member);
    if (row.contact_share_ok_at !== null && row.contact_share_ok_at !== undefined) consentedIds.push(parsed.member.id);
  }
  return { members, incomplete, consentedIds };
}

/** Splits rows from the pool query (verified, unpaused) the way the contract says. */
function splitPool(rows: Row[]): { members: Member[]; incomplete: IncompleteMember[]; notConsented: number } {
  const members: Member[] = [];
  const incomplete: IncompleteMember[] = [];
  let notConsented = 0;
  for (const row of rows) {
    if (row.contact_share_ok_at === null || row.contact_share_ok_at === undefined) {
      notConsented++;
      continue;
    }
    const parsed = parseMemberRow(row);
    if (!parsed) continue;
    if (parsed.ok) members.push(parsed.member);
    else incomplete.push(parsed.incomplete);
  }
  return { members, incomplete, notConsented };
}

/** The round payload create_match_round takes. */
export function roundPayload(run: MatchRun): Record<string, unknown> {
  return {
    floor: run.constants.floor,
    p95: run.constants.p95,
    sat_out: run.unmatched.map((u) => u.memberId),
    intros: run.intros.map((i: Intro) => ({
      kind: i.kind,
      member_ids: i.memberIds,
      score: i.score,
      percent: i.percent,
      reasons: i.reasons,
    })),
  };
}

/** Resend error codes and the like, cut to a safe short shape. */
export function safeCode(code: string): string {
  return code.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 60) || "unknown";
}

function isShareTokenStatus(v: unknown): v is ShareTokenStatus {
  return v === "ok" || v === "invalid" || v === "used" || v === "expired";
}

// ---- Supabase ---------------------------------------------------------------

const TIMEOUT_MS = 8000;
const PAGE = 1000;

async function providerError(res: Response): Promise<{ code?: string; message?: string }> {
  try {
    const body: unknown = await res.json();
    if (body && typeof body === "object") {
      const b = body as Row;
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

export function createSupabaseMatchingStore(baseUrl: string, serviceKey: string): MatchingStore {
  const root = `${supabaseRoot(baseUrl)}/rest/v1`;
  const auth = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };

  /** One PostgREST call. Reads retry once on a network error; writes never do. */
  async function call(path: string, init: RequestInit, retryNetwork: boolean): Promise<unknown> {
    let res: Response;
    for (let attempt = 0; ; attempt++) {
      try {
        res = await fetch(`${root}/${path}`, {
          ...init,
          headers: { ...auth, ...(init.headers as Record<string, string> | undefined) },
          cache: "no-store",
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        break;
      } catch (err) {
        const name = err instanceof Error ? err.name : "";
        const kind = name === "TimeoutError" || name === "AbortError" ? "timeout" : "network";
        if (kind === "network" && retryNetwork && attempt === 0) {
          logServer("warn", "matching_store_retry");
          continue;
        }
        throw new StoreWriteError("supabase", undefined, kind);
      }
    }
    if (!res.ok) {
      const { code, message } = await providerError(res);
      const err = new StoreWriteError("supabase", res.status, code, message);
      if (isMatchingSchemaMissing(err)) {
        logServer("error", "migration_008_missing", { status: res.status, providerCode: code });
        throw new MatchingSchemaMissingError();
      }
      throw err;
    }
    if (res.status === 204) return null;
    return res.json().catch(() => null);
  }

  const get = (path: string) => call(path, { method: "GET" }, true);

  async function getAll(path: string): Promise<Row[]> {
    const out: Row[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const body = await get(`${path}&limit=${PAGE}&offset=${offset}`);
      if (!Array.isArray(body)) throw new StoreWriteError("supabase", 200, "unexpected_result");
      out.push(...(body as Row[]));
      if (body.length < PAGE) return out;
    }
  }

  function rpc(fn: string, args: Record<string, unknown>, retryNetwork: boolean): Promise<unknown> {
    return call(
      `rpc/${fn}`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(args) },
      retryNetwork,
    );
  }

  async function rpcBool(fn: string, args: Record<string, unknown>, retryNetwork: boolean): Promise<boolean> {
    const body = await rpc(fn, args, retryNetwork);
    if (typeof body !== "boolean") throw new StoreWriteError("supabase", 200, "unexpected_result");
    return body;
  }

  const eligible = "email_verified_at=not.is.null&matching_paused=is.false";

  const openRound = () => loadRound("status=eq.draft&limit=1");
  const lastSentRound = () => loadRound("status=eq.sent&order=id.desc&limit=1");

  async function loadRound(filter: string): Promise<Round | null> {
    const rounds = await get(`match_rounds?select=id,created_at,status,floor,p95&${filter}`);
    if (!Array.isArray(rounds)) throw new StoreWriteError("supabase", 200, "unexpected_result");
    const r = rounds[0] as Row | undefined;
    if (!r) return null;
    const id = int(r.id);
    if (id === null) throw new StoreWriteError("supabase", 200, "unexpected_result");

    const [intros, members] = await Promise.all([
      getAll(
        `match_intros?select=id,kind,size,score,percent,reasons,status,sent_at,error,claimed_at,last_try_at` +
          `&round_id=eq.${id}&order=id.asc`,
      ),
      getAll(`match_intro_members?select=intro_id,signup_id&round_id=eq.${id}&order=intro_id.asc,signup_id.asc`),
    ]);
    const byIntro = new Map<number, number[]>();
    for (const m of members) {
      const introId = int(m.intro_id);
      const signupId = int(m.signup_id);
      if (introId === null || signupId === null) continue;
      byIntro.set(introId, [...(byIntro.get(introId) ?? []), signupId]);
    }

    return {
      id,
      createdAt: text(r.created_at) ?? "",
      status: r.status === "sent" ? "sent" : "draft",
      constants: { floor: num(r.floor) ?? 0, p95: num(r.p95) ?? 0 },
      intros: intros.flatMap((i): RoundIntroRow[] => {
        const introId = int(i.id);
        const status = oneOf(INTRO_STATUSES, i.status);
        if (introId === null || !status) return [];
        return [
          {
            id: introId,
            kind: i.kind === "group" ? "group" : "pair",
            memberIds: byIntro.get(introId) ?? [],
            size: int(i.size) ?? 0,
            score: num(i.score) ?? 0,
            percent: int(i.percent) ?? 0,
            reasons: parseReasons(i.reasons),
            status,
            sentAt: text(i.sent_at),
            error: text(i.error),
            claimedAt: text(i.claimed_at),
            lastTryAt: text(i.last_try_at),
          },
        ];
      }),
    };
  }

  return {
    kind: "supabase",

    async loadPool() {
      const rows = await getAll(
        `signups_with_age?select=${MEMBER_COLUMNS.join(",")},contact_share_ok_at&${eligible}&order=id.asc`,
      );
      return splitPool(rows);
    },

    async loadPreviewPool() {
      const rows = await getAll(
        `signups_with_age?select=${MEMBER_COLUMNS.join(",")},contact_share_ok_at&${eligible}&order=id.asc`,
      );
      return splitPreviewPool(rows);
    },

    async loadPastPairs() {
      const rows = await getAll("match_pairs?select=signup_a,signup_b&order=signup_a.asc,signup_b.asc");
      return rows.flatMap((r): Array<[number, number]> => {
        const a = int(r.signup_a);
        const b = int(r.signup_b);
        return a === null || b === null ? [] : [[a, b]];
      });
    },

    async loadFrozenConstants() {
      const body = await get("match_rounds?select=floor,p95&sent_at=not.is.null&order=sent_at.asc,id.asc&limit=1");
      const r = Array.isArray(body) ? (body[0] as Row | undefined) : undefined;
      if (!r) return null;
      const floor = num(r.floor);
      const p95 = num(r.p95);
      return floor === null || p95 === null ? null : { floor, p95 };
    },

    async loadPriorityIds() {
      const body = await rpc("match_priority_ids", {}, true);
      if (!Array.isArray(body)) throw new StoreWriteError("supabase", 200, "unexpected_result");
      return body.flatMap((v) => {
        const id = int(v);
        return id === null ? [] : [id];
      });
    },

    openRound,
    lastSentRound,

    async createRound(run) {
      try {
        // Not retried: a lost response may have saved the round.
        await rpc("create_match_round", { p_run: roundPayload(run) }, false);
      } catch (err) {
        if (
          err instanceof StoreWriteError &&
          (err.providerMessage === "round_exists" || err.providerCode === "23505")
        ) {
          throw new MatchingStateError("round_exists");
        }
        throw err;
      }
      const round = await openRound();
      if (!round) throw new StoreWriteError("supabase", 200, "unexpected_result");
      return round;
    },

    async setIntroRemoved(introId, removed) {
      const ok = await rpcBool("set_match_intro_removed", { p_intro_id: introId, p_removed: removed }, true);
      if (!ok) throw new MatchingStateError("intro_locked");
    },

    async discardRound(roundId) {
      const ok = await rpcBool("discard_match_round", { p_round_id: roundId }, true);
      if (!ok) throw new MatchingStateError("round_locked");
    },

    async loadContacts(ids) {
      const clean = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))];
      if (clean.length === 0) return [];
      const rows = await getAll(
        `signups_with_age?select=${MEMBER_COLUMNS.join(",")},email,phone,icebreaker` +
          `&id=in.(${clean.join(",")})&${eligible}&contact_share_ok_at=not.is.null&order=id.asc`,
      );
      return rows.flatMap((r) => parseContactRow(r) ?? []);
    },

    // Not retried: a lost response may have claimed it, and a retry would then say "lost".
    claimIntro: (introId) => rpcBool("claim_match_intro", { p_intro_id: introId }, false),

    async finishIntro(introId, resendId) {
      const ok = await rpcBool("finish_match_intro", { p_intro_id: introId, p_resend_id: resendId }, true);
      if (!ok) logServer("warn", "match_finish_noop", { introId });
    },

    async failIntro(introId, code) {
      const ok = await rpcBool("fail_match_intro", { p_intro_id: introId, p_code: safeCode(code) }, true);
      if (!ok) logServer("warn", "match_fail_noop", { introId });
    },

    async listNeedingShareConsent(limit) {
      const body = await rpc("list_share_consent_needed", { p_limit: Math.max(0, Math.floor(limit)) }, true);
      if (!Array.isArray(body)) throw new StoreWriteError("supabase", 200, "unexpected_result");
      return (body as Row[]).flatMap((r) => {
        const id = int(r.id);
        const email = text(r.email);
        return id === null || !email ? [] : [{ id, email, firstName: text(r.first_name) ?? "" }];
      });
    },

    async createShareToken(signupId, tokenHash) {
      await call(
        "share_consent_tokens",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
          body: JSON.stringify({ signup_id: signupId, token_hash: tokenHash }),
        },
        false,
      );
    },

    async dropShareToken(tokenHash) {
      if (!/^[0-9a-f]{64}$/.test(tokenHash)) return;
      await call(
        `share_consent_tokens?token_hash=eq.${tokenHash}&used_at=is.null`,
        { method: "DELETE", headers: { Prefer: "return=minimal" } },
        true,
      );
    },

    async consumeShareToken(tokenHash) {
      // Not retried: a second call would answer "used".
      const body = await rpc("consume_share_token", { p_token_hash: tokenHash }, false);
      if (isShareTokenStatus(body)) return body;
      throw new StoreWriteError("supabase", 200, "unexpected_result");
    },

    async countSentToday() {
      const body = await rpc("count_match_emails_today", {}, true);
      const n = num(body);
      if (n === null) throw new StoreWriteError("supabase", 200, "unexpected_result");
      return n;
    },

    async listFinishProfile() {
      const rows = await getAll(
        "signups_with_age?select=id,email,first_name,age,gender,meet" +
          "&matching_paused=is.false&finish_profile_sent_at=is.null" +
          "&or=(email_verified_at.is.null,gender.is.null,birth_date.is.null,life_stage.is.null)&order=id.asc",
      );
      return rows.flatMap(finishProfileRow);
    },

    async claimFinishProfile(signupId) {
      // Not retried: a lost response would look like "someone else claimed it", which is safe.
      const body = await call(
        `signups?id=eq.${Math.floor(signupId)}&finish_profile_sent_at=is.null`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Prefer: "return=representation" },
          body: JSON.stringify({ finish_profile_sent_at: new Date().toISOString() }),
        },
        false,
      );
      return Array.isArray(body) && body.length === 1;
    },

    async listFinishSignup() {
      const [leads, signups, pending] = await Promise.all([
        getAll("leads?select=id,email&finish_signup_sent_at=is.null&order=id.asc"),
        getAll("signups?select=email&order=id.asc"),
        getAll("email_verifications?select=email&submission=not.is.null&order=id.asc"),
      ]);
      const taken = new Set([...signups, ...pending].map((r) => (text(r.email) ?? "").toLowerCase()));
      return leads.flatMap((r) => {
        const id = int(r.id);
        const email = text(r.email);
        return id === null || !email || taken.has(email.toLowerCase()) ? [] : [{ id, email }];
      });
    },

    async claimFinishSignup(leadId) {
      const body = await call(
        `leads?id=eq.${Math.floor(leadId)}&finish_signup_sent_at=is.null`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Prefer: "return=representation" },
          body: JSON.stringify({ finish_signup_sent_at: new Date().toISOString() }),
        },
        false,
      );
      return Array.isArray(body) && body.length === 1;
    },

    async releaseFinishSignup(leadId) {
      await call(
        `leads?id=eq.${Math.floor(leadId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
          body: JSON.stringify({ finish_signup_sent_at: null }),
        },
        true,
      );
    },

    async releaseFinishProfile(signupId) {
      await call(
        `signups?id=eq.${Math.floor(signupId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
          body: JSON.stringify({ finish_profile_sent_at: null }),
        },
        true,
      );
    },
  };
}

function finishProfileRow(r: Row): FinishProfileMember[] {
  const id = int(r.id);
  const email = text(r.email);
  if (id === null || !email) return [];
  return [{ id, email, firstName: text(r.first_name) ?? "", age: int(r.age), gender: text(r.gender), meet: text(r.meet) }];
}

// ---- Development store ------------------------------------------------------
// Same rules as the SQL in 008, in memory, so `next dev` can run /admin with no Supabase.
// Seeded with made-up people (example.com addresses, 555-01xx numbers).

type MemorySignup = Row & {
  id: number;
  email: string;
  phone: string;
  icebreaker: string;
  email_verified_at: string | null;
  matching_paused: boolean;
  contact_share_ok_at: string | null;
};

type MemoryIntro = Omit<RoundIntroRow, "memberIds" | "lastTryAt"> & {
  roundId: number;
  memberIds: number[];
  lastTryAt: number | null;
};
type MemoryRound = {
  id: number;
  createdAt: string;
  status: "draft" | "sent";
  constants: PercentConstants;
  satOut: number[];
  sentAt: string | null;
};
type MemoryToken = { signupId: number; tokenHash: string; createdAt: number; expiresAt: number; usedAt: number | null };

function seedPerson(
  id: number,
  firstName: string,
  over: Partial<MemorySignup> = {},
): MemorySignup {
  return {
    id,
    first_name: firstName,
    email: `${firstName.toLowerCase()}@example.com`,
    phone: `+1617555${String(100 + id).padStart(4, "0")}`,
    icebreaker: "",
    birth_date: "1996-04-12",
    age: 30,
    gender: "woman",
    pronouns: "she_her",
    meet: "everyone",
    age_min: 24,
    age_max: 38,
    life_stage: "professional",
    open_to_other_stages: true,
    neighborhood: "back bay",
    travel: "transit",
    tenure: "2_to_5",
    life_now: [],
    bestie_types: ["coffee & brunch ☕"],
    interests: [],
    hang_size: "either",
    social_battery: "middle",
    availability: ["weekday_evenings"],
    email_verified_at: "2026-10-01T12:00:00.000Z",
    matching_paused: false,
    contact_share_ok_at: "2026-10-01T12:00:00.000Z",
    ...over,
  };
}

export function seedMembers(): MemorySignup[] {
  return [
    seedPerson(1, "Maya", { interests: ["pottery", "trivia nights", "dogs"], life_now: ["new_job"],
      neighborhood: "south end", icebreaker: "ask me about my sourdough" }),
    seedPerson(2, "Priya", { age: 28, birth_date: "1998-02-03", interests: ["pottery", "running", "dogs"],
      life_now: ["new_job"], neighborhood: "back bay", availability: ["weekday_evenings", "weekend_mornings"] }),
    seedPerson(3, "Jordan", { gender: "nonbinary", pronouns: "they_them", age: 31, birth_date: "1995-06-20",
      interests: ["climbing", "board games"], neighborhood: "cambridge", hang_size: "small_group",
      availability: ["weekend_afternoons"] }),
    seedPerson(4, "Lena", { age: 27, birth_date: "1999-01-15", interests: ["board games", "climbing", "jazz"],
      neighborhood: "somerville", hang_size: "small_group", availability: ["weekend_afternoons"] }),
    seedPerson(5, "Sofia", { age: 33, birth_date: "1993-03-09", interests: ["board games", "hiking"],
      neighborhood: "cambridge", hang_size: "either", availability: ["weekend_afternoons", "weekday_evenings"] }),
    seedPerson(6, "Dev", { gender: "man", pronouns: "he_him", meet: "men", age: 29, birth_date: "1997-07-07",
      interests: ["red sox", "running"], neighborhood: "fenway / kenmore", hang_size: "one_on_one",
      social_battery: "high" }),
    seedPerson(7, "Marcus", { gender: "man", pronouns: "he_him", meet: "men", age: 32, birth_date: "1994-11-30",
      interests: ["red sox", "craft beer"], neighborhood: "back bay", hang_size: "one_on_one" }),
    seedPerson(8, "Hana", { age: 22, birth_date: "2004-05-05", life_stage: "student", open_to_other_stages: false,
      age_min: 18, age_max: 26, interests: ["k-pop", "pottery"], neighborhood: "allston / brighton",
      tenure: "new" }),
    seedPerson(9, "Rosa", { age: 21, birth_date: "2005-01-20", life_stage: "student", open_to_other_stages: false,
      age_min: 18, age_max: 25, interests: ["k-pop", "thrifting"], neighborhood: "fenway / kenmore" }),
    // Signed up before the chat asked these: listed as incomplete.
    seedPerson(10, "Old", { birth_date: null, age: null, travel: null, hang_size: null, life_stage: null,
      open_to_other_stages: null }),
    // Hasn't clicked the policy-update link yet.
    seedPerson(11, "Tess", { contact_share_ok_at: null }),
    // Paused: not in any list.
    seedPerson(12, "Paula", { matching_paused: true }),
  ];
}

function bostonDay(t: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(t));
}

export type MemoryMatchingStore = MatchingStore & {
  readonly signups: Map<number, MemorySignup>;
  readonly pairs: Array<[number, number]>;
  readonly tokens: MemoryToken[];
};

export function createMemoryMatchingStore(
  opts: { seed?: MemorySignup[]; now?: () => number } = {},
): MemoryMatchingStore {
  const now = opts.now ?? Date.now;
  const iso = () => new Date(now()).toISOString();
  const signups = new Map((opts.seed ?? seedMembers()).map((s) => [s.id, s]));
  const rounds: MemoryRound[] = [];
  const intros: MemoryIntro[] = [];
  const pairs: Array<[number, number]> = [];
  const tokens: MemoryToken[] = [];
  let nextRound = 1;
  let nextIntro = 1;

  const eligible = (s: MemorySignup) => s.email_verified_at !== null && !s.matching_paused;
  const draft = () => rounds.find((r) => r.status === "draft") ?? null;
  // Deleted signups drop out of intros, like the cascade.
  const present = (ids: number[]) => ids.filter((id) => signups.has(id));

  function view(round: MemoryRound): Round {
    return {
      id: round.id,
      createdAt: round.createdAt,
      status: round.status,
      constants: { ...round.constants },
      intros: intros
        .filter((i) => i.roundId === round.id)
        .map((i) => ({
          id: i.id,
          kind: i.kind,
          memberIds: present(i.memberIds),
          size: i.size,
          score: i.score,
          percent: i.percent,
          reasons: i.reasons.map((r) => ({ ...r })),
          status: i.status,
          sentAt: i.sentAt,
          error: i.error,
          claimedAt: i.claimedAt,
          lastTryAt: i.lastTryAt === null ? null : new Date(i.lastTryAt).toISOString(),
        })),
    };
  }

  function closeIfDone(roundId: number) {
    const round = rounds.find((r) => r.id === roundId);
    if (!round || round.status !== "draft") return;
    const mine = intros.filter((i) => i.roundId === roundId);
    if (mine.some((i) => i.status === "sent") && !mine.some((i) => ["draft", "sending", "failed"].includes(i.status))) {
      round.status = "sent";
    }
  }

  function introInDraft(introId: number): MemoryIntro | null {
    const intro = intros.find((i) => i.id === introId);
    const round = intro && rounds.find((r) => r.id === intro.roundId);
    return intro && round?.status === "draft" ? intro : null;
  }

  return {
    kind: "memory",
    signups,
    pairs,
    tokens,

    async loadPool() {
      return splitPool([...signups.values()].filter(eligible).sort((a, b) => a.id - b.id));
    },

    async loadPreviewPool() {
      return splitPreviewPool([...signups.values()].filter(eligible).sort((a, b) => a.id - b.id));
    },

    async loadPastPairs() {
      return pairs.map(([a, b]) => [a, b]);
    },

    async loadFrozenConstants() {
      const first = rounds
        .filter((r) => r.sentAt !== null)
        .sort((a, b) => (a.sentAt ?? "").localeCompare(b.sentAt ?? "") || a.id - b.id)[0];
      return first ? { ...first.constants } : null;
    },

    async loadPriorityIds() {
      const last = rounds.filter((r) => r.status === "sent").sort((a, b) => b.id - a.id)[0];
      if (!last) return [];
      const ids = new Set(last.satOut);
      for (const i of intros) {
        if (i.roundId === last.id && i.status !== "sent") for (const id of present(i.memberIds)) ids.add(id);
      }
      return [...ids].sort((a, b) => a - b);
    },

    async openRound() {
      const r = draft();
      return r ? view(r) : null;
    },

    async lastSentRound() {
      const r = rounds.filter((x) => x.status === "sent").sort((a, b) => b.id - a.id)[0];
      return r ? view(r) : null;
    },

    async createRound(run) {
      if (draft()) throw new MatchingStateError("round_exists");
      const seen = new Set<number>();
      for (const i of run.intros) {
        const ids = new Set(i.memberIds);
        const sizeOk = i.kind === "pair" ? ids.size === 2 : ids.size >= 3 && ids.size <= 5;
        if (!sizeOk) throw new Error("bad_intro");
        for (const id of ids) {
          if (seen.has(id) || !signups.has(id)) throw new Error("bad_intro");
          seen.add(id);
        }
      }
      const round: MemoryRound = {
        id: nextRound++,
        createdAt: iso(),
        status: "draft",
        constants: { ...run.constants },
        satOut: [...new Set(run.unmatched.map((u) => u.memberId))],
        sentAt: null,
      };
      rounds.push(round);
      for (const i of run.intros) {
        intros.push({
          id: nextIntro++,
          roundId: round.id,
          kind: i.kind,
          memberIds: [...new Set(i.memberIds)].sort((a, b) => a - b),
          size: new Set(i.memberIds).size,
          score: i.score,
          percent: i.percent,
          reasons: i.reasons.map((r) => ({ ...r })),
          status: "draft",
          sentAt: null,
          error: null,
          claimedAt: null,
          lastTryAt: null,
        });
      }
      return view(round);
    },

    async setIntroRemoved(introId, removed) {
      const intro = introInDraft(introId);
      const ok = intro && (removed ? ["draft", "failed", "removed"].includes(intro.status) : intro.status === "removed");
      if (!intro || !ok) throw new MatchingStateError("intro_locked");
      intro.status = removed ? "removed" : "draft";
      closeIfDone(intro.roundId);
    },

    async discardRound(roundId) {
      const round = rounds.find((r) => r.id === roundId);
      const busy = intros.some((i) => i.roundId === roundId && (i.status === "sending" || i.status === "sent"));
      if (!round || round.status !== "draft" || busy) throw new MatchingStateError("round_locked");
      rounds.splice(rounds.indexOf(round), 1);
      for (let k = intros.length - 1; k >= 0; k--) if (intros[k]?.roundId === roundId) intros.splice(k, 1);
    },

    async loadContacts(ids) {
      const wanted = new Set(ids);
      return [...signups.values()]
        .filter((s) => wanted.has(s.id) && eligible(s) && s.contact_share_ok_at !== null)
        .sort((a, b) => a.id - b.id)
        .flatMap((s) => parseContactRow(s) ?? []);
    },

    async claimIntro(introId) {
      const intro = introInDraft(introId);
      if (!intro) return false;
      const t = now();
      const stale =
        intro.status === "sending" &&
        intro.lastTryAt !== null &&
        intro.lastTryAt < t - 5 * 60_000 &&
        intro.claimedAt !== null &&
        Date.parse(intro.claimedAt) > t - 24 * 3_600_000;
      if (!(intro.status === "draft" || intro.status === "failed" || stale)) return false;
      intro.status = "sending";
      intro.claimedAt ??= iso();
      intro.lastTryAt = t;
      intro.error = null;
      return true;
    },

    async finishIntro(introId, resendId) {
      const intro = intros.find((i) => i.id === introId);
      if (!intro || intro.status !== "sending") {
        logServer("warn", "match_finish_noop", { introId });
        return;
      }
      intro.status = "sent";
      intro.sentAt = iso();
      intro.error = null;
      void resendId;
      const ids = present(intro.memberIds);
      for (let x = 0; x < ids.length; x++) {
        for (let y = x + 1; y < ids.length; y++) {
          const a = Math.min(ids[x] ?? 0, ids[y] ?? 0);
          const b = Math.max(ids[x] ?? 0, ids[y] ?? 0);
          if (!pairs.some(([p, q]) => p === a && q === b)) pairs.push([a, b]);
        }
      }
      const round = rounds.find((r) => r.id === intro.roundId);
      if (round) round.sentAt ??= iso();
      closeIfDone(intro.roundId);
    },

    async failIntro(introId, code) {
      const intro = intros.find((i) => i.id === introId);
      if (!intro || intro.status !== "sending") {
        logServer("warn", "match_fail_noop", { introId });
        return;
      }
      intro.status = "failed";
      intro.error = safeCode(code);
    },

    async listNeedingShareConsent(limit) {
      return [...signups.values()]
        .filter((s) => eligible(s) && s.contact_share_ok_at === null && !tokens.some((t) => t.signupId === s.id))
        .sort((a, b) => a.id - b.id)
        .slice(0, Math.max(0, Math.min(Math.floor(limit), 1000)))
        .map((s) => ({ id: s.id, email: s.email, firstName: text(s.first_name) ?? "" }));
    },

    async createShareToken(signupId, tokenHash) {
      if (!signups.has(signupId) || tokens.some((t) => t.tokenHash === tokenHash)) throw new Error("bad_token");
      const t = now();
      tokens.push({ signupId, tokenHash, createdAt: t, expiresAt: t + 7 * 86_400_000, usedAt: null });
    },

    async dropShareToken(tokenHash) {
      const at = tokens.findIndex((t) => t.tokenHash === tokenHash && t.usedAt === null);
      if (at !== -1) tokens.splice(at, 1);
    },

    async consumeShareToken(tokenHash) {
      const token = tokens.find((t) => t.tokenHash === tokenHash);
      if (!token || !signups.has(token.signupId)) return "invalid";
      if (token.usedAt !== null) return "used";
      if (token.expiresAt <= now()) return "expired";
      token.usedAt = now();
      const s = signups.get(token.signupId);
      if (s) s.contact_share_ok_at ??= iso();
      return "ok";
    },

    async countSentToday() {
      const today = bostonDay(now());
      let n = 0;
      for (const i of intros) {
        if (!["sending", "sent", "failed"].includes(i.status)) continue;
        const last = Math.max(i.lastTryAt ?? 0, i.sentAt ? Date.parse(i.sentAt) : 0);
        if (last && bostonDay(last) === today) n += present(i.memberIds).length;
      }
      return n + tokens.filter((t) => bostonDay(t.createdAt) === today).length;
    },

    async listFinishProfile() {
      return [...signups.values()]
        .filter(
          (s) =>
            !s.matching_paused &&
            !s.finish_profile_sent_at &&
            (s.email_verified_at === null || !s.gender || !s.birth_date || !s.life_stage),
        )
        .sort((a, b) => a.id - b.id)
        .flatMap((s) => finishProfileRow(s));
    },

    async claimFinishProfile(signupId) {
      const s = signups.get(signupId);
      if (!s || s.finish_profile_sent_at) return false;
      s.finish_profile_sent_at = iso();
      return true;
    },

    async releaseFinishProfile(signupId) {
      const s = signups.get(signupId);
      if (s) s.finish_profile_sent_at = null;
    },

    // The dev store has no leads table.
    async listFinishSignup() {
      return [];
    },
    async claimFinishSignup() {
      return false;
    },
    async releaseFinishSignup() {},
  };
}

// ---- Selection --------------------------------------------------------------

let devStore: MemoryMatchingStore | null = null;

function env(name: string): string | undefined {
  const v = process.env[name]?.trim();
  return v ? v : undefined;
}

/** Supabase when configured, the in-memory store in development, otherwise null. */
export function getMatchingStore(): MatchingStore | null {
  const url = env("SUPABASE_URL");
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (url && key) return createSupabaseMatchingStore(url, key);
  if (process.env.NODE_ENV === "production") return null;
  devStore ??= createMemoryMatchingStore();
  return devStore;
}
