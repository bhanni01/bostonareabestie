// Interest match keys, a small alias table and IDF weights (docs/matching/research-interests-and-text.md).
// The stored interest stays what the person typed. The match key only lives inside a matching run,
// so a better rule here just means running the matcher again.

import { interestOptions } from "@/content/signup";

const PICTOGRAPHIC = new RegExp("[\\p{Extended_Pictographic}\\p{Emoji_Modifier}\\u{1F1E6}-\\u{1F1FF}\\uFE0F\\u200D\\u20E3]", "gu");
const MARKS = new RegExp("\\p{M}", "gu");
const NOT_WORDISH = new RegExp("[^\\p{L}\\p{N}&\\s]", "gu");
const AND_WORD = /(^|\s)and(?=\s|$)/g;

/**
 * Hand-kept aliases, keyed by match key, pointing at one canonical key. Add a row when the owner sees
 * two spellings of the same thing in the pool. Canonical keys are the starter interests where one fits.
 */
export const INTEREST_ALIASES: Readonly<Record<string, string>> = {
  hike: "hiking",
  hikes: "hiking",
  hiker: "hiking",
  "day hikes": "hiking",
  run: "running",
  runs: "running",
  runner: "running",
  jogging: "running",
  "running the esplanade": "running",
  "esplanade runs": "running",
  boardgames: "board games",
  "board gaming": "board games",
  tabletop: "board games",
  "tabletop games": "board games",
  catan: "board games",
  sox: "red sox",
  redsox: "red sox",
  "boston red sox": "red sox",
  "sox games": "red sox",
  celts: "celtics",
  thrift: "thrifting",
  "thrift shopping": "thrifting",
  "thrift stores": "thrifting",
  "vintage shopping": "thrifting",
  dog: "dogs",
  puppies: "dogs",
  "dog walks": "dogs",
  "book clubs": "book club",
  trivia: "trivia nights",
  "pub trivia": "trivia nights",
  "trivia night": "trivia nights",
  concerts: "live music",
  gigs: "live music",
  "live shows": "live music",
  cook: "cooking",
  "film photography": "photography",
  ceramics: "pottery",
  "wheel throwing": "pottery",
  volunteer: "volunteering",
  "volunteer work": "volunteering",
  "community service": "volunteering",
  startups: "startups & ai",
  startup: "startups & ai",
  ai: "startups & ai",
  "startups & tech": "startups & ai",
  brunches: "brunch",
  bouldering: "climbing",
  "rock climbing": "climbing",
  "climbing gym": "climbing",
  "pickle ball": "pickleball",
};

/** Lowercase, NFKC, no emoji, accents or punctuation, "and" as "&", single spaces. */
export function matchKey(raw: string): string {
  return raw
    .normalize("NFKC")
    .toLowerCase()
    .replace(PICTOGRAPHIC, "")
    .normalize("NFD")
    .replace(MARKS, "")
    .normalize("NFC")
    .replace(AND_WORD, "$1&")
    .replace(NOT_WORDISH, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const CANONICAL: ReadonlySet<string> = new Set([
  ...interestOptions.map((o) => INTEREST_ALIASES[matchKey(o)] ?? matchKey(o)),
  ...Object.values(INTEREST_ALIASES),
]);

/** Match key, then the alias table, then "drop a trailing s" when the singular is a known key. */
export function canonicalInterest(raw: string): string {
  const key = matchKey(raw);
  const aliased = INTEREST_ALIASES[key];
  if (aliased) return aliased;
  if (CANONICAL.has(key)) return key;
  if (key.endsWith("s")) {
    const single = key.slice(0, -1);
    const viaAlias = INTEREST_ALIASES[single];
    if (viaAlias) return viaAlias;
    if (CANONICAL.has(single)) return single;
  }
  return key;
}

/** A person's interests as distinct canonical keys, empty keys dropped. */
export function interestKeys(interests: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of interests) {
    const k = canonicalInterest(raw);
    if (k !== "" && !out.includes(k)) out.push(k);
  }
  return out;
}

/** Weights above this would let one odd shared item outrank five solid ones at small pool sizes. */
export const IDF_CAP = 3;

export type InterestIndex = {
  /** Pool size. */
  n: number;
  /** How many members list each key. */
  df: ReadonlyMap<string, number>;
  /** Canonical keys per member id. */
  keys: ReadonlyMap<number, readonly string[]>;
  /** S(A): sum of weights over a member's keys that at least 2 members list. */
  norm: ReadonlyMap<number, number>;
};

export function idfWeight(index: InterestIndex, key: string): number {
  const df = index.df.get(key) ?? 0;
  if (df === 0 || index.n === 0) return 0;
  return Math.min(IDF_CAP, Math.log(1 + index.n / df));
}

export function buildInterestIndex(members: ReadonlyArray<{ id: number; interests: readonly string[] }>): InterestIndex {
  const keys = new Map<number, readonly string[]>();
  const df = new Map<string, number>();
  for (const m of members) {
    const ks = interestKeys(m.interests);
    keys.set(m.id, ks);
    for (const k of ks) df.set(k, (df.get(k) ?? 0) + 1);
  }
  const index: InterestIndex = { n: members.length, df, keys, norm: new Map() };
  const norm = new Map<number, number>();
  for (const [id, ks] of keys) {
    let s = 0;
    for (const k of ks) if ((df.get(k) ?? 0) >= 2) s += idfWeight(index, k);
    norm.set(id, s);
  }
  return { ...index, norm };
}

/** Shared canonical keys, rarest first (highest weight), ties by key. */
export function sharedInterests(index: InterestIndex, a: number, b: number): string[] {
  const ka = index.keys.get(a) ?? [];
  const kb = new Set(index.keys.get(b) ?? []);
  return ka
    .filter((k) => kb.has(k))
    .sort((x, y) => idfWeight(index, y) - idfWeight(index, x) || (x < y ? -1 : x > y ? 1 : 0));
}

/** IDF-weighted Ochiai: sum of w over shared keys / sqrt(S(A) * S(B)). 0 when either S is 0. */
export function interestSim(index: InterestIndex, a: number, b: number): number {
  const sa = index.norm.get(a) ?? 0;
  const sb = index.norm.get(b) ?? 0;
  if (sa <= 0 || sb <= 0) return 0;
  let shared = 0;
  for (const k of sharedInterests(index, a, b)) shared += idfWeight(index, k);
  return Math.min(1, shared / Math.sqrt(sa * sb));
}
