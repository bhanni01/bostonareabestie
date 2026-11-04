// Neighborhood adjacency and T lines, from docs/matching/research-filters-and-scoring.md.
// Fix a neighborhood here and the filters and the score follow. Names match `neighborhoods` in
// src/content/landing.ts.

export const ELSEWHERE = "elsewhere in greater boston";
export const NOT_IN_BOSTON = "not in boston yet";

/** Shares a border or a short walk or bike over a bridge. Listed one way, read both ways. */
const ADJACENT_LIST: Record<string, readonly string[]> = {
  "allston / brighton": ["brookline", "cambridge", "fenway / kenmore"],
  "back bay": ["beacon hill", "cambridge", "fenway / kenmore", "south end"],
  "beacon hill": ["back bay", "cambridge", "north end"],
  brookline: ["allston / brighton", "fenway / kenmore", "jamaica plain"],
  cambridge: ["allston / brighton", "back bay", "beacon hill", "somerville"],
  charlestown: ["north end", "somerville"],
  dorchester: ["jamaica plain", "south boston"],
  "fenway / kenmore": ["allston / brighton", "back bay", "brookline", "jamaica plain", "south end"],
  "jamaica plain": ["brookline", "dorchester", "fenway / kenmore"],
  "north end": ["beacon hill", "charlestown", "seaport"],
  seaport: ["north end", "south boston"],
  somerville: ["cambridge", "charlestown"],
  "south boston": ["dorchester", "seaport", "south end"],
  "south end": ["back bay", "fenway / kenmore", "south boston"],
};

/** Rapid transit lines and the neighborhoods each one serves well. */
const T_LINES: Record<string, readonly string[]> = {
  red: ["cambridge", "somerville", "beacon hill", "south boston", "dorchester"],
  green: [
    "allston / brighton",
    "brookline",
    "fenway / kenmore",
    "back bay",
    "beacon hill",
    "north end",
    "somerville",
  ],
  orange: ["somerville", "charlestown", "north end", "back bay", "south end", "jamaica plain"],
  silver: ["seaport", "south boston", "south end"],
};

const ADJACENT = new Map<string, Set<string>>();
for (const [a, list] of Object.entries(ADJACENT_LIST)) {
  for (const b of list) {
    if (!ADJACENT.has(a)) ADJACENT.set(a, new Set());
    if (!ADJACENT.has(b)) ADJACENT.set(b, new Set());
    ADJACENT.get(a)?.add(b);
    ADJACENT.get(b)?.add(a);
  }
}

const LINES_OF = new Map<string, Set<string>>();
for (const [line, list] of Object.entries(T_LINES)) {
  for (const n of list) {
    if (!LINES_OF.has(n)) LINES_OF.set(n, new Set());
    LINES_OF.get(n)?.add(line);
  }
}

/** The 14 named neighborhoods the tables know. */
export const NAMED_NEIGHBORHOODS: readonly string[] = Object.keys(ADJACENT_LIST);

/**
 * 0 same, 1 adjacent, 2 shared T line or two hops, 3 both on the T with a transfer,
 * "X" at least one side is elsewhere (location unknown), null when either is not in boston yet
 * or the name is unknown (never matchable).
 */
export type DistanceTier = 0 | 1 | 2 | 3 | "X";

export function distanceTier(a: string, b: string): DistanceTier | null {
  if (a === NOT_IN_BOSTON || b === NOT_IN_BOSTON) return null;
  if (a === ELSEWHERE || b === ELSEWHERE) {
    const known = (n: string) => n === ELSEWHERE || ADJACENT.has(n);
    return known(a) && known(b) ? "X" : null;
  }
  const na = ADJACENT.get(a);
  const nb = ADJACENT.get(b);
  if (!na || !nb) return null;
  if (a === b) return 0;
  if (na.has(b)) return 1;
  const linesA = LINES_OF.get(a);
  const linesB = LINES_OF.get(b);
  let sharedLine = false;
  if (linesA && linesB) for (const l of linesA) if (linesB.has(l)) sharedLine = true;
  let twoHops = false;
  for (const mid of na) if (nb.has(mid)) twoHops = true;
  if (sharedLine || twoHops) return 2;
  return 3;
}

/** Which tiers each travel answer accepts. */
export const TRAVEL_ACCEPTS = {
  neighborhood: [0, 1],
  transit: [0, 1, 2, 3],
  anywhere: [0, 1, 2, 3, "X"],
} as const satisfies Record<"neighborhood" | "transit" | "anywhere", readonly DistanceTier[]>;

export function travelAccepts(travel: keyof typeof TRAVEL_ACCEPTS, tier: DistanceTier): boolean {
  const accepted: readonly DistanceTier[] = TRAVEL_ACCEPTS[travel];
  return accepted.includes(tier);
}

export const PROXIMITY_SIM = { 0: 1, 1: 0.75, 2: 0.5, 3: 0.25, X: 0.2 } as const satisfies Record<
  DistanceTier,
  number
>;

export function proximitySim(a: string, b: string): number {
  const tier = distanceTier(a, b);
  return tier === null ? 0 : PROXIMITY_SIM[tier];
}
