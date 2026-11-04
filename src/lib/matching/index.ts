// The weekly matcher: pure, no I/O, deterministic (same input, same output).
// The store loads the pool and history; /admin shows the result and sends it.

import { checkPair, needsManualReview } from "./filters";
import { buildInterestIndex } from "./interests";
import { makePairing } from "./pair";
import { resolveConstants, toPercent } from "./percent";
import { groupReasons, pairReasons } from "./reasons";
import { scorePair, type PairScore } from "./score";
import type { Intro, MatchRun, Member, PercentConstants, Unmatched } from "./types";

export type { Intro, MatchRun, Member, PercentConstants, Reason, Unmatched } from "./types";

export const HISTOGRAM_BUCKETS = 10;

function pairKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export function runMatching(input: {
  members: Member[];
  pastPairs: Array<[number, number]>;
  constants: PercentConstants | null;
  /** Members who sat out last round (no intro). They go first when picking who to pair. */
  priorityIds?: number[];
}): MatchRun {
  // One row per id, in id order, so ties and loops never depend on the order rows came in.
  const byId = new Map<number, Member>();
  for (const m of [...input.members].sort((a, b) => a.id - b.id)) if (!byId.has(m.id)) byId.set(m.id, m);
  const members = [...byId.values()];
  const index = buildInterestIndex(members);
  const past = new Set(input.pastPairs.map(([a, b]) => pairKey(a, b)));

  const scored = new Map<string, PairScore>();
  const passingScores: number[] = [];
  const histogram: number[] = Array.from({ length: HISTOGRAM_BUCKETS }, () => 0);
  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      const a = members[i];
      const b = members[j];
      if (!checkPair(a, b).ok) continue;
      const s = scorePair(a, b, index);
      scored.set(pairKey(a.id, b.id), s);
      passingScores.push(s.score);
      histogram[Math.min(HISTOGRAM_BUCKETS - 1, Math.floor(s.score * HISTOGRAM_BUCKETS))]++;
    }
  }

  const constants = resolveConstants(passingScores, input.constants);

  // Compatible: passes the filters and scores at or above the floor, history aside.
  const compatibleCounts: Record<number, number> = {};
  const unseenCounts = new Map<number, number>();
  for (const m of members) {
    compatibleCounts[m.id] = 0;
    unseenCounts.set(m.id, 0);
  }
  for (const [key, s] of scored) {
    if (s.score < constants.floor) continue;
    const [a, b] = key.split(":").map(Number);
    compatibleCounts[a]++;
    compatibleCounts[b]++;
    if (!past.has(key)) {
      unseenCounts.set(a, (unseenCounts.get(a) ?? 0) + 1);
      unseenCounts.set(b, (unseenCounts.get(b) ?? 0) + 1);
    }
  }

  const edge = (a: number, b: number): number | null => {
    const key = pairKey(a, b);
    if (a === b || past.has(key)) return null;
    const s = scored.get(key);
    return s && s.score >= constants.floor ? s.score : null;
  };

  const pairing = makePairing(members, edge, input.priorityIds ?? []);
  const intros: Intro[] = [];

  for (const ids of pairing.groups) {
    const group = ids.flatMap((id) => {
      const m = byId.get(id);
      return m ? [m] : [];
    });
    let sum = 0;
    let n = 0;
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        sum += edge(ids[i], ids[j]) ?? 0;
        n++;
      }
    }
    const score = n === 0 ? 0 : sum / n;
    intros.push({
      kind: "group",
      memberIds: ids,
      score,
      percent: toPercent(score, constants),
      reasons: groupReasons(group, index),
    });
  }

  for (const [x, y] of pairing.pairs) {
    const a = byId.get(x);
    const b = byId.get(y);
    const s = scored.get(pairKey(x, y));
    if (!a || !b || !s) continue;
    intros.push({
      kind: "pair",
      memberIds: [x, y],
      score: s.score,
      percent: toPercent(s.score, constants),
      reasons: pairReasons(a, b, s),
    });
  }

  const unmatched: Unmatched[] = pairing.leftover.map((id) => {
    const m = byId.get(id);
    if (m && needsManualReview(m)) return { memberId: id, why: "manual_review" };
    if ((compatibleCounts[id] ?? 0) === 0) return { memberId: id, why: "no_compatible" };
    if ((unseenCounts.get(id) ?? 0) === 0) return { memberId: id, why: "all_seen" };
    return { memberId: id, why: "odd_one_out" };
  });

  return { intros, unmatched, constants, compatibleCounts, histogram };
}
