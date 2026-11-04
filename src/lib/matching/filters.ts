// Hard filters (docs/matching/ALGORITHM.md section 2). Every check is mutual: A must accept B and
// B must accept A. F1 to F4 gate every intro. F5 (a shared free time) gates groups only; for pairs
// availability is just part of the score.

import { distanceTier, ELSEWHERE, travelAccepts } from "./neighborhoods";
import type { Member } from "./types";

export type FilterId = "F1" | "F2" | "F3" | "F4" | "F5";

export const FILTER_NAMES = {
  F1: "gender",
  F2: "age",
  F3: "life stage",
  F4: "geography",
  F5: "time",
} as const satisfies Record<FilterId, string>;

export type FilterResult = { ok: true } | { ok: false; failed: Exclude<FilterId, "F5"> };

/** `meet` is one value; map it to the genders it takes. */
const MEET_ACCEPTS = {
  women: ["woman"],
  men: ["man"],
  nonbinary: ["nonbinary"],
  everyone: ["woman", "man", "nonbinary"],
} as const satisfies Record<Member["meet"], readonly Member["gender"][]>;

/** An age range that ends at 60 means "no upper bound" (the "any age" preset stores 18 to 60). */
export const AGE_NO_CAP = 60;

function accepts(meet: Member["meet"], gender: Member["gender"]): boolean {
  const list: readonly Member["gender"][] = MEET_ACCEPTS[meet];
  return list.includes(gender);
}

function inRange(viewer: Member, other: Member): boolean {
  if (other.age < viewer.ageMin) return false;
  return viewer.ageMax >= AGE_NO_CAP || other.age <= viewer.ageMax;
}

export function passesGender(a: Member, b: Member): boolean {
  return accepts(a.meet, b.gender) && accepts(b.meet, a.gender);
}

export function passesAge(a: Member, b: Member): boolean {
  return inRange(a, b) && inRange(b, a);
}

export function passesLifeStage(a: Member, b: Member): boolean {
  return a.lifeStage === b.lifeStage || (a.openToOtherStages && b.openToOtherStages);
}

export function passesGeography(a: Member, b: Member): boolean {
  const tier = distanceTier(a.neighborhood, b.neighborhood);
  if (tier === null) return false;
  return travelAccepts(a.travel, tier) && travelAccepts(b.travel, tier);
}

/** F1 to F4 in order; the first one that fails is reported. */
export function checkPair(a: Member, b: Member): FilterResult {
  if (a.id === b.id) return { ok: false, failed: "F1" };
  if (!passesGender(a, b)) return { ok: false, failed: "F1" };
  if (!passesAge(a, b)) return { ok: false, failed: "F2" };
  if (!passesLifeStage(a, b)) return { ok: false, failed: "F3" };
  if (!passesGeography(a, b)) return { ok: false, failed: "F4" };
  return { ok: true };
}

export const VARIES = "varies";

/** Real slots, `varies` left out. */
export function realSlots(availability: readonly string[]): string[] {
  return availability.filter((s) => s !== VARIES);
}

/**
 * Slots every member of a group can make. A `varies` member counts as free for any slot.
 * Returns null when nobody listed a real slot but everyone said `varies` (a slot is possible but
 * not named), and an empty list when there is no common slot.
 */
export function groupSlots(members: readonly Member[]): string[] | null {
  let common: string[] | null = null;
  for (const m of members) {
    const real = realSlots(m.availability);
    if (m.availability.includes(VARIES)) continue;
    common = common === null ? real : common.filter((s) => real.includes(s));
  }
  return common;
}

/** F5 for a group: at least one shared slot (or everyone said `varies`). */
export function passesGroupTime(members: readonly Member[]): boolean {
  const slots = groupSlots(members);
  return slots === null || slots.length > 0;
}

/**
 * "elsewhere in greater boston" plus travel neighborhood or transit can match nobody automatically.
 * They go on a manual review list so the owner can ask for their town.
 */
export function needsManualReview(m: Member): boolean {
  return m.neighborhood === ELSEWHERE && m.travel !== "anywhere";
}
