// Weighted pair score from 0 to 1 (docs/matching/ALGORITHM.md section 3). Each part is a similarity
// from 0 to 1; the weights sum to 100. Hard filters run first: a pair that fails them gets no score.

import { realSlots, VARIES } from "./filters";
import { interestSim, sharedInterests, type InterestIndex } from "./interests";
import { proximitySim } from "./neighborhoods";
import type { Member } from "./types";

export const WEIGHTS = {
  interests: 22,
  availability: 15,
  proximity: 15,
  bestieTypes: 14,
  age: 10,
  battery: 8,
  hangSize: 5,
  lifeStage: 4,
  tenure: 4,
  lifeNow: 3,
} as const;

export type ScorePart = keyof typeof WEIGHTS;
const SCORE_PARTS = [
  "interests",
  "availability",
  "proximity",
  "bestieTypes",
  "age",
  "battery",
  "hangSize",
  "lifeStage",
  "tenure",
  "lifeNow",
] as const satisfies readonly ScorePart[];
export type ScoreParts = Record<ScorePart, number>;

export type PairScore = {
  score: number;
  parts: ScoreParts;
  sharedInterests: string[];
  sharedBestieTypes: string[];
  sharedSlots: string[];
  sharedLifeNow: string[];
};

const TENURE_STEPS: Readonly<Record<string, number>> = {
  new: 0,
  under_2: 1,
  "2_to_5": 2,
  over_5: 3,
  local: 4,
};

const BATTERY_STEPS = { low: 0, middle: 1, high: 2 } as const;

function shared(a: readonly string[], b: readonly string[]): string[] {
  const sb = new Set(b);
  const out: string[] = [];
  for (const x of a) if (sb.has(x) && !out.includes(x)) out.push(x);
  return out;
}

/** Plain Ochiai: shared / sqrt(lenA * lenB). Neutral 0.5 when either list is empty. */
export function ochiai(a: readonly string[], b: readonly string[]): number {
  const da = new Set(a);
  const db = new Set(b);
  if (da.size === 0 || db.size === 0) return 0.5;
  return shared([...da], [...db]).length / Math.sqrt(da.size * db.size);
}

/**
 * Shared real slots over the shorter real list. `varies` is left out of both the overlap and the
 * list length, and gives 0.75 only when the real overlap is empty.
 */
export function availabilitySim(a: readonly string[], b: readonly string[]): number {
  const ra = realSlots(a);
  const rb = realSlots(b);
  const both = shared(ra, rb).length;
  if (both > 0) return both / Math.min(new Set(ra).size, new Set(rb).size);
  return a.includes(VARIES) || b.includes(VARIES) ? 0.75 : 0;
}

export function ageSim(a: number, b: number): number {
  return Math.max(0, 1 - Math.abs(a - b) / 10);
}

export function batterySim(a: Member["socialBattery"], b: Member["socialBattery"]): number {
  if (a === null || b === null) return 0.5;
  return 1 - Math.abs(BATTERY_STEPS[a] - BATTERY_STEPS[b]) / 2;
}

export function hangSizeSim(a: Member["hangSize"], b: Member["hangSize"]): number {
  if (a === b) return 1;
  if (a === "either" || b === "either") return 0.75;
  return 0.25;
}

export function tenureSim(a: string | null, b: string | null): number {
  const sa = a === null ? undefined : TENURE_STEPS[a];
  const sb = b === null ? undefined : TENURE_STEPS[b];
  if (sa === undefined || sb === undefined) return 0.5;
  return 1 - Math.abs(sa - sb) / 4;
}

export function lifeNowSim(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0.5;
  return shared(a, b).length > 0 ? 1 : 0;
}

export function scorePair(a: Member, b: Member, index: InterestIndex): PairScore {
  const parts: ScoreParts = {
    interests: interestSim(index, a.id, b.id),
    availability: availabilitySim(a.availability, b.availability),
    proximity: proximitySim(a.neighborhood, b.neighborhood),
    bestieTypes: ochiai(a.bestieTypes, b.bestieTypes),
    age: ageSim(a.age, b.age),
    battery: batterySim(a.socialBattery, b.socialBattery),
    hangSize: hangSizeSim(a.hangSize, b.hangSize),
    lifeStage: a.lifeStage === b.lifeStage ? 1 : 0.5,
    tenure: tenureSim(a.tenure, b.tenure),
    lifeNow: lifeNowSim(a.lifeNow, b.lifeNow),
  };
  let total = 0;
  for (const key of SCORE_PARTS) total += WEIGHTS[key] * parts[key];
  const score = Math.min(1, Math.max(0, total / 100));
  return {
    score,
    parts,
    sharedInterests: sharedInterests(index, a.id, b.id),
    sharedBestieTypes: shared(a.bestieTypes, b.bestieTypes),
    sharedSlots: shared(realSlots(a.availability), realSlots(b.availability)),
    sharedLifeNow: shared(a.lifeNow, b.lifeNow),
  };
}
