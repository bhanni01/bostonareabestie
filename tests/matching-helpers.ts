// Shared fixtures for tests/matching-*.test.ts. Not a test file itself.

import { interestOptions } from "@/content/signup";
import { bestieTypes } from "@/content/landing";
import { NAMED_NEIGHBORHOODS } from "@/lib/matching/neighborhoods";
import type { Member } from "@/lib/matching/types";

/** A member who passes every filter with any other default member. */
export function member(id: number, over: Partial<Member> = {}): Member {
  return {
    id,
    firstName: `p${id}`,
    age: 28,
    gender: "woman",
    pronouns: "she_her",
    meet: "everyone",
    ageMin: 18,
    ageMax: 60,
    lifeStage: "professional",
    openToOtherStages: true,
    neighborhood: "cambridge",
    travel: "anywhere",
    tenure: "under_2",
    lifeNow: [],
    bestieTypes: ["coffee & brunch ☕"],
    interests: ["hiking", "brunch", "pottery"],
    hangSize: "one_on_one",
    socialBattery: "middle",
    availability: ["weekend_mornings"],
    ...over,
  };
}

/** mulberry32: a tiny seeded PRNG so random pools are the same on every run. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickSome<T>(r: () => number, list: readonly T[], min: number, max: number): T[] {
  const n = min + Math.floor(r() * (max - min + 1));
  const pool = [...list];
  const out: T[] = [];
  while (out.length < n && pool.length > 0) out.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  return out;
}

function one<T>(r: () => number, list: readonly T[]): T {
  return list[Math.floor(r() * list.length)];
}

const SLOTS = ["weekday_mornings", "weekday_evenings", "weekend_mornings", "weekend_afternoons", "weekend_nights", "varies"];
const LIFE_NOW = ["new_job", "new_grad", "remote", "new_parent", "recently_single", "career_change"];
const TENURE = ["new", "under_2", "2_to_5", "over_5", "local"];

/**
 * A random but mostly compatible member. `loose` keeps the hard filters wide open so most pairs
 * pass and the pairing has real choices to make.
 */
export function randomMember(r: () => number, id: number, over: Partial<Member> = {}, loose = true): Member {
  const age = 22 + Math.floor(r() * 15);
  return member(id, {
    age,
    gender: one(r, ["woman", "man", "nonbinary"] as const),
    meet: loose ? "everyone" : one(r, ["women", "men", "nonbinary", "everyone"] as const),
    ageMin: loose ? 18 : age - 5,
    ageMax: loose ? 60 : age + 5,
    lifeStage: one(r, ["student", "professional", "other"] as const),
    openToOtherStages: loose ? true : r() < 0.7,
    neighborhood: one(r, NAMED_NEIGHBORHOODS),
    travel: loose ? one(r, ["transit", "anywhere"] as const) : one(r, ["neighborhood", "transit", "anywhere"] as const),
    tenure: one(r, TENURE),
    lifeNow: pickSome(r, LIFE_NOW, 0, 2),
    bestieTypes: pickSome(r, bestieTypes.items, 1, 4),
    interests: pickSome(r, interestOptions, 3, 8),
    socialBattery: one(r, ["low", "middle", "high"] as const),
    availability: pickSome(r, SLOTS, 1, 4),
    ...over,
  });
}
