// The percent people see (docs/matching/ALGORITHM.md section 4, BUILD-PLAN algorithm review 8 and 12).
// pct = round(60 + 37 * (s - floor) / (p95 - floor)), clamped to 60..97. The constants are frozen
// after the first sent round so a pair keeps its number week after week.

import type { PercentConstants } from "./types";

/** Pairs below this score are never introduced. */
export const DEFAULT_FLOOR = 0.3;
/** Used when there are too few pairs to measure p95, or the measured p95 sits too close to the floor. */
export const FALLBACK_P95 = 0.7;
export const MIN_PAIRS_FOR_P95 = 20;
export const MIN_P95_GAP = 0.15;
export const PERCENT_MIN = 60;
export const PERCENT_MAX = 97;

/** Nearest-rank 95th percentile. Empty input gives NaN. */
export function percentile95(scores: readonly number[]): number {
  if (scores.length === 0) return Number.NaN;
  const sorted = [...scores].sort((a, b) => a - b);
  const rank = Math.ceil(0.95 * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

/**
 * Constants for this run: the frozen ones when given, else measured from the scores of every pair
 * that passes the filters.
 */
export function resolveConstants(
  passingScores: readonly number[],
  frozen: PercentConstants | null,
): PercentConstants {
  if (frozen) return frozen;
  const floor = DEFAULT_FLOOR;
  if (passingScores.length < MIN_PAIRS_FOR_P95) return { floor, p95: FALLBACK_P95 };
  const p95 = percentile95(passingScores);
  if (!(p95 >= floor + MIN_P95_GAP)) return { floor, p95: FALLBACK_P95 };
  return { floor, p95 };
}

export function toPercent(score: number, c: PercentConstants): number {
  const span = c.p95 - c.floor;
  const raw = span > 0 ? PERCENT_MIN + (37 * (score - c.floor)) / span : PERCENT_MIN;
  const pct = Math.round(raw);
  return Math.min(PERCENT_MAX, Math.max(PERCENT_MIN, Number.isFinite(pct) ? pct : PERCENT_MIN));
}
