// "why you matched": 2 or 3 reasons built from what actually scored, so each one is true.
// Order: a shared life event, the rarest shared interests, a shared bestie type, then nearby,
// a shared free time and the same social battery. Copy lives in src/content/matching.ts.

import { matchReasons, type Variants } from "@/content/matching";
import { availabilityOptions } from "@/content/signup";
import { groupSlots } from "./filters";
import { idfWeight, matchKey, type InterestIndex } from "./interests";
import { distanceTier, ELSEWHERE, NOT_IN_BOSTON } from "./neighborhoods";
import type { PairScore } from "./score";
import type { Member, Reason } from "./types";

export const MAX_REASONS = 3;

const SLOT_LABEL: ReadonlyMap<string, string> = new Map(availabilityOptions.map((o) => [o.value, o.label]));
const SLOT_ORDER: readonly string[] = availabilityOptions.map((o) => o.value);

function pick<T extends unknown[]>(variants: Variants<T>, seed: number, ...args: T): string {
  return variants[Math.abs(seed) % variants.length](...args);
}

function slotLabel(slot: string): string {
  return SLOT_LABEL.get(slot) ?? slot;
}

function bySlotOrder(a: string, b: string): number {
  return SLOT_ORDER.indexOf(a) - SLOT_ORDER.indexOf(b);
}

/** Bestie type labels carry an emoji; reasons read better without it. */
function bestieLabel(label: string): string {
  return matchKey(label);
}

function bestieNoun(label: string): string {
  const clean = bestieLabel(label);
  return matchReasons.bestieNoun[clean] ?? clean;
}

function isPlace(n: string): boolean {
  return n !== ELSEWHERE && n !== NOT_IN_BOSTON;
}

export function pairReasons(a: Member, b: Member, s: PairScore): Reason[] {
  const seed = a.id + b.id;
  const out: Reason[] = [];
  if (s.sharedLifeNow.length > 0) {
    const key = [...s.sharedLifeNow].sort()[0];
    out.push({ kind: "life_now", text: matchReasons.lifeNow[key] ?? matchReasons.lifeNowFallback });
  }
  const [i1, i2] = s.sharedInterests;
  if (i1 !== undefined && i2 !== undefined) {
    out.push({ kind: "interest", text: pick(matchReasons.interestTwo, seed, i1, i2) });
  } else if (i1 !== undefined) {
    out.push({ kind: "interest", text: pick(matchReasons.interestOne, seed, i1) });
  }
  if (s.sharedBestieTypes.length > 0) {
    out.push({ kind: "bestie_type", text: matchReasons.bestieType(bestieNoun(s.sharedBestieTypes[0])) });
  }
  const tier = distanceTier(a.neighborhood, b.neighborhood);
  if (tier === 0) {
    out.push({ kind: "nearby", text: matchReasons.sameNeighborhood(a.neighborhood) });
  } else if (tier === 1) {
    const [x, y] = [a.neighborhood, b.neighborhood].sort();
    out.push({ kind: "nearby", text: matchReasons.nextDoor(x, y) });
  }
  if (s.sharedSlots.length > 0) {
    const slot = [...s.sharedSlots].sort(bySlotOrder)[0];
    out.push({ kind: "time", text: pick(matchReasons.time, seed, slotLabel(slot)) });
  }
  if (a.socialBattery !== null && a.socialBattery === b.socialBattery) {
    out.push({ kind: "battery", text: matchReasons.battery[a.socialBattery] });
  }
  return out.slice(0, MAX_REASONS);
}

/** Items listed by at least 2 of the group, most common first, then by `tiebreak`, then by name. */
function commonItems(
  lists: ReadonlyArray<readonly string[]>,
  tiebreak: (item: string) => number = () => 0,
): Array<{ item: string; count: number }> {
  const counts = new Map<string, number>();
  for (const list of lists) for (const item of new Set(list)) counts.set(item, (counts.get(item) ?? 0) + 1);
  return [...counts]
    .filter(([, c]) => c >= 2)
    .map(([item, count]) => ({ item, count }))
    .sort(
      (x, y) =>
        y.count - x.count || tiebreak(y.item) - tiebreak(x.item) || (x.item < y.item ? -1 : x.item > y.item ? 1 : 0),
    );
}

export function groupReasons(members: readonly Member[], index: InterestIndex): Reason[] {
  const total = members.length;
  const out: Reason[] = [];
  const life = commonItems(members.map((m) => m.lifeNow))[0];
  if (life) {
    const line = matchReasons.lifeNowGroup[life.item] ?? matchReasons.lifeNowGroupFallback;
    out.push({ kind: "life_now", text: line(life.count) });
  }
  const interest = commonItems(
    members.map((m) => index.keys.get(m.id) ?? []),
    (k) => idfWeight(index, k),
  )[0];
  if (interest) {
    out.push({ kind: "interest", text: matchReasons.interestGroup(interest.item, interest.count, total) });
  }
  const bestie = commonItems(members.map((m) => m.bestieTypes))[0];
  if (bestie) {
    out.push({ kind: "bestie_type", text: matchReasons.bestieTypeGroup(bestieNoun(bestie.item), bestie.count, total) });
  }
  const slots = groupSlots(members);
  if (slots === null) {
    out.push({ kind: "time", text: matchReasons.groupTimeVaries });
  } else if (slots.length > 0) {
    out.push({ kind: "time", text: matchReasons.groupTime(slotLabel([...slots].sort(bySlotOrder)[0])) });
  }
  const place = commonItems(members.map((m) => (isPlace(m.neighborhood) ? [m.neighborhood] : [])))[0];
  if (place) out.push({ kind: "nearby", text: matchReasons.groupNearby(place.item, place.count) });
  const battery = members[0]?.socialBattery ?? null;
  if (battery !== null && members.every((m) => m.socialBattery === battery)) {
    out.push({ kind: "battery", text: matchReasons.groupBattery[battery] });
  }
  return out.slice(0, MAX_REASONS);
}
