import "server-only";

import type { Round, RoundIntroRow } from "@/lib/server/matching-store";

// Rules shared by GET /admin and POST /admin/send: which intros a send click may touch, and how
// many emails that costs.

/** A `sending` row older than this is shown for a hand check and never retried (claim_match_intro refuses it). */
export const STUCK_MS = 24 * 60 * 60_000;
/**
 * A `sending` row younger than this may still belong to a live request (maxDuration is 60s), so
 * it is left alone. Between this and STUCK_MS it is retried with the same Resend key.
 */
export const IN_FLIGHT_MS = 5 * 60_000;

export type SendPlan = {
  /** draft or failed. */
  claim: RoundIntroRow[];
  /** sending, 5 min to 24h old: a send that died. Claimed again and sent with the same idempotency key. */
  retry: RoundIntroRow[];
  /** sending under 5 min old: another request may be on it. */
  inFlight: RoundIntroRow[];
  /** sending over 24h old: hand check. */
  stuck: RoundIntroRow[];
};

function ageMs(iso: string | null | undefined, now: number): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? now - t : null;
}

/**
 * Same windows as claim_match_intro: stuck by the first claim (Resend's key lasts 24 hours from
 * it), in flight by the latest try (a retry restarts the 5 minutes).
 */
export function sendPlan(round: Round, now = Date.now()): SendPlan {
  const plan: SendPlan = { claim: [], retry: [], inFlight: [], stuck: [] };
  for (const row of round.intros) {
    if (row.status === "draft" || row.status === "failed") plan.claim.push(row);
    else if (row.status === "sending") {
      const age = ageMs(row.claimedAt, now);
      const sinceTry = ageMs(row.lastTryAt ?? row.claimedAt, now) ?? age;
      if (age === null || age >= STUCK_MS) plan.stuck.push(row);
      else if (sinceTry === null || sinceTry < IN_FLIGHT_MS) plan.inFlight.push(row);
      else plan.retry.push(row);
    }
  }
  return plan;
}

/** A member left (deleted) since the draft was made: the intro must not go out short. */
export function lostMember(row: Pick<RoundIntroRow, "memberIds" | "size">): boolean {
  return row.memberIds.length < Math.max(2, row.size);
}

/** Intros the next send click sends: the number the form posts as `expected`. */
export function sendable(plan: SendPlan): RoundIntroRow[] {
  return [...plan.claim, ...plan.retry];
}

/** Emails a set of intros costs against the daily cap: one per recipient. */
export function recipientCount(rows: Array<{ memberIds: number[] }>): number {
  return rows.reduce((sum, r) => sum + r.memberIds.length, 0);
}

/** Runs `fn` over `items`, at most `limit` at a time, in order. Stops starting new ones once `stop()` is true. */
export async function runLimited<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
  stop: () => boolean = () => false,
): Promise<number> {
  let next = 0;
  let started = 0;
  async function worker() {
    for (;;) {
      if (stop()) return;
      const i = next++;
      if (i >= items.length) return;
      started++;
      await fn(items[i] as T);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return started;
}
