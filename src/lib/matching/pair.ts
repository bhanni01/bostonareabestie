// Turns pair scores into intros (docs/matching/ALGORITHM.md section 5, research-pairing-and-percent.md).
//
// Priority: people who sat out last round go first wherever an order is picked (group seeds, the
// scarcity greedy, odd ones out), and no polishing step may leave more of them out.
//
// 1. Groups for small_group people, with `either` people as filler: seed with the hardest to match,
//    add whoever keeps the group's lowest pair score highest. Every pair inside is an edge and the
//    whole group shares a free time. 3 or 4 people; 5 only to take in an odd one out.
// 2. Pairs for everyone left: greedy, fewest options first, then a swap pass and an augment pass
//    that only ever raise the total score.
// 3. Odd one out: someone left who takes groups joins a group, or a pair whose members both take
//    groups, when every new pair is an edge. Otherwise they sit out.
//
// Everything iterates in a fixed order and breaks ties by member id, so the same input always gives
// the same intros. A small_group person is never paired with a one_on_one person.

import { passesGroupTime } from "./filters";
import type { Member } from "./types";

/** Score of an allowed pair (passes the filters, at or above the floor, never met), else null. */
export type EdgeFn = (a: number, b: number) => number | null;

export type Pairing = {
  groups: number[][];
  pairs: Array<[number, number]>;
  leftover: number[];
};

export const GROUP_MIN = 3;
export const GROUP_SIZE = 4;
export const GROUP_MAX = 5;
/** `either` people fill a group only up to the minimum size. */
const FILLER_UP_TO = GROUP_MIN;
const EPS = 1e-9;
const MAX_IMPROVE_ROUNDS = 1000;

type Ctx = {
  byId: ReadonlyMap<number, Member>;
  edge: EdgeFn;
  /** Sat out last round: picked first. */
  priority: ReadonlySet<number>;
};

function hang(ctx: Ctx, id: number): Member["hangSize"] {
  return ctx.byId.get(id)?.hangSize ?? "one_on_one";
}

function takesGroups(ctx: Ctx, id: number): boolean {
  return hang(ctx, id) !== "one_on_one";
}

/** Pairs follow the edge, except small_group never goes 1:1 with one_on_one. */
function pairEdge(ctx: Ctx, a: number, b: number): number | null {
  const ha = hang(ctx, a);
  const hb = hang(ctx, b);
  if ((ha === "small_group" && hb === "one_on_one") || (ha === "one_on_one" && hb === "small_group")) return null;
  return ctx.edge(a, b);
}

/** Lowest and mean pair score if `id` joined `group`; null if any pair is not an edge. */
function joinStats(ctx: Ctx, group: readonly number[], id: number): { min: number; mean: number } | null {
  const all = [...group, id];
  let min = Infinity;
  let sum = 0;
  let n = 0;
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const s = ctx.edge(all[i], all[j]);
      if (s === null) return null;
      min = Math.min(min, s);
      sum += s;
      n++;
    }
  }
  return { min: n === 0 ? 0 : min, mean: n === 0 ? 0 : sum / n };
}

function groupTimeOk(ctx: Ctx, ids: readonly number[]): boolean {
  const ms: Member[] = [];
  for (const id of ids) {
    const m = ctx.byId.get(id);
    if (m) ms.push(m);
  }
  return passesGroupTime(ms);
}

function countEdges(ctx: Ctx, id: number, pool: ReadonlySet<number>, fn: (a: number, b: number) => number | null): number {
  let n = 0;
  for (const other of pool) if (other !== id && fn(id, other) !== null) n++;
  return n;
}

/** Sat out last round first, then fewest options, then lowest id. */
function fewestOptionsFirst(ctx: Ctx, ids: number[], options: ReadonlyMap<number, number>): number[] {
  const rank = (id: number) => (ctx.priority.has(id) ? 0 : 1);
  return ids.sort((a, b) => rank(a) - rank(b) || (options.get(a) ?? 0) - (options.get(b) ?? 0) || a - b);
}

function priorityLeftOut(ctx: Ctx, ids: Iterable<number>, used: ReadonlySet<number>): number {
  let n = 0;
  for (const id of ids) if (ctx.priority.has(id) && !used.has(id)) n++;
  return n;
}

function buildGroups(ctx: Ctx, pool: Set<number>): number[][] {
  const groups: number[][] = [];
  const tried = new Set<number>();
  for (;;) {
    const groupable = new Set([...pool].filter((id) => takesGroups(ctx, id)));
    const seeds = [...groupable].filter((id) => hang(ctx, id) === "small_group" && !tried.has(id));
    if (seeds.length === 0) break;
    const options = new Map(seeds.map((id) => [id, countEdges(ctx, id, groupable, ctx.edge)]));
    const seed = fewestOptionsFirst(ctx, seeds, options)[0];
    tried.add(seed);
    const group = [seed];
    while (group.length < GROUP_SIZE) {
      let best: { id: number; min: number; mean: number; core: boolean } | null = null;
      for (const id of [...groupable].sort((a, b) => a - b)) {
        if (group.includes(id)) continue;
        const core = hang(ctx, id) === "small_group";
        if (!core && group.length >= FILLER_UP_TO) continue;
        const stats = joinStats(ctx, group, id);
        if (!stats || !groupTimeOk(ctx, [...group, id])) continue;
        const better =
          best === null ||
          (core && !best.core) ||
          (core === best.core &&
            (stats.min > best.min + EPS || (Math.abs(stats.min - best.min) <= EPS && stats.mean > best.mean + EPS)));
        if (better) best = { id, ...stats, core };
      }
      if (!best) break;
      group.push(best.id);
    }
    if (group.length >= GROUP_MIN) {
      for (const id of group) pool.delete(id);
      groups.push([...group].sort((a, b) => a - b));
    }
  }
  return groups;
}

/**
 * "scarcity": the person with the fewest options left picks their best partner (serves the hardest
 * to match first). "best_edge": the highest scoring pair left goes first.
 */
type GreedyMode = "scarcity" | "best_edge";

function bestEdgeFirst(ctx: Ctx, pool: Set<number>): [number, number] | null {
  const ids = [...pool].sort((a, b) => a - b);
  let best: [number, number] | null = null;
  let bestScore = -Infinity;
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const s = pairEdge(ctx, ids[i], ids[j]);
      if (s !== null && s > bestScore + EPS) {
        best = [ids[i], ids[j]];
        bestScore = s;
      }
    }
  }
  return best;
}

function greedyPairs(ctx: Ctx, pool: Set<number>, mode: GreedyMode): Array<[number, number]> {
  const pairs: Array<[number, number]> = [];
  const fn = (a: number, b: number) => pairEdge(ctx, a, b);
  for (;;) {
    if (mode === "best_edge") {
      const pick = bestEdgeFirst(ctx, pool);
      if (pick === null) break;
      pool.delete(pick[0]);
      pool.delete(pick[1]);
      pairs.push(pick);
      continue;
    }
    const options = new Map<number, number>();
    for (const id of pool) options.set(id, countEdges(ctx, id, pool, fn));
    const ready = [...pool].filter((id) => (options.get(id) ?? 0) > 0);
    if (ready.length === 0) break;
    const person = fewestOptionsFirst(ctx, ready, options)[0];
    let partner: number | null = null;
    let bestScore = -Infinity;
    for (const other of [...pool].sort((a, b) => a - b)) {
      if (other === person) continue;
      const s = fn(person, other);
      if (s === null) continue;
      const tie = Math.abs(s - bestScore) <= EPS;
      const fewer = partner !== null && (options.get(other) ?? 0) < (options.get(partner) ?? 0);
      if (s > bestScore + EPS || (tie && fewer)) {
        partner = other;
        bestScore = s;
      }
    }
    if (partner === null) break;
    pool.delete(person);
    pool.delete(partner);
    pairs.push(person < partner ? [person, partner] : [partner, person]);
  }
  return pairs;
}

function sorted(a: number, b: number): [number, number] {
  return a < b ? [a, b] : [b, a];
}

type SubMatching = { pairs: Array<[number, number]>; total: number };

/** Every way to pair up some of `ids` (people may sit out), best total first wins. Small inputs only. */
function bestSubMatching(ids: readonly number[], fn: EdgeFn, minPairs: number): SubMatching | null {
  let best: SubMatching | null = null;
  const chosen: Array<[number, number]> = [];
  const walk = (rest: readonly number[], total: number) => {
    if (rest.length < 2) {
      if (chosen.length >= minPairs && (best === null || total > best.total + EPS)) {
        best = { pairs: [...chosen], total };
      }
      return;
    }
    const [first, ...others] = rest;
    walk(others, total);
    for (let k = 0; k < others.length; k++) {
      const s = fn(first, others[k]);
      if (s === null) continue;
      chosen.push(sorted(first, others[k]));
      walk(
        others.filter((_, x) => x !== k),
        total + s,
      );
      chosen.pop();
    }
  };
  walk(ids, 0);
  return best;
}

function subsets<T>(items: readonly T[], maxSize: number): T[][] {
  const out: T[][] = [[]];
  for (const item of items) {
    const grown = out.filter((s) => s.length < maxSize).map((s) => [...s, item]);
    out.push(...grown);
  }
  return out;
}

/**
 * Local search that only ever raises the total score and never lowers the number of pairs. It takes
 * one or two pairs plus up to two people left over and re-pairs those (at most 6) people the best
 * way. That covers swapping partners, a loner taking someone's place, and one pair plus two loners
 * becoming two pairs.
 */
function improvePairs(ctx: Ctx, pairs: Array<[number, number]>, pool: Set<number>): void {
  const fn = (a: number, b: number) => pairEdge(ctx, a, b);
  for (let round = 0; round < MAX_IMPROVE_ROUNDS; round++) {
    let changed = false;
    const loners = [...pool].sort((x, y) => x - y);
    const lonerSets = subsets(loners, 2);
    search: for (let i = 0; i < pairs.length; i++) {
      for (let j = i; j < pairs.length; j++) {
        const picked = i === j ? [pairs[i]] : [pairs[i], pairs[j]];
        const now = picked.reduce((sum, p) => sum + (fn(p[0], p[1]) ?? 0), 0);
        for (const extra of lonerSets) {
          if (i === j && extra.length === 0) continue;
          const ids = [...picked.flat(), ...extra];
          const best = bestSubMatching(ids, fn, picked.length);
          if (best === null || best.total <= now + EPS) continue;
          const usedIds = new Set(best.pairs.flat());
          // Never trade a person who sat out last round for a higher total.
          if (priorityLeftOut(ctx, ids, usedIds) > priorityLeftOut(ctx, extra, new Set())) continue;
          const kept = pairs.filter((_, x) => x !== i && x !== j);
          pairs.length = 0;
          pairs.push(...kept.slice(0, i), ...best.pairs, ...kept.slice(i));
          for (const id of ids) {
            if (usedIds.has(id)) pool.delete(id);
            else pool.add(id);
          }
          changed = true;
          break search;
        }
      }
    }
    if (!changed) break;
  }
}

type Spot = { kind: "group" | "pair"; at: number; min: number; mean: number };

function betterSpot(stats: { min: number; mean: number }, best: Spot | null): boolean {
  if (best === null) return true;
  if (stats.min > best.min + EPS) return true;
  return Math.abs(stats.min - best.min) <= EPS && stats.mean > best.mean + EPS;
}

/** Leftovers who take groups join a group (up to 5) or a pair of two group-takers (making a trio). */
function placeOddOnesOut(ctx: Ctx, groups: number[][], pairs: Array<[number, number]>, pool: Set<number>): void {
  const options = new Map([...pool].map((id) => [id, countEdges(ctx, id, pool, ctx.edge)]));
  for (const id of fewestOptionsFirst(ctx, [...pool], options)) {
    if (!takesGroups(ctx, id)) continue;
    let best: Spot | null = null;
    for (let at = 0; at < groups.length; at++) {
      const g = groups[at];
      if (g.length >= GROUP_MAX) continue;
      const stats = joinStats(ctx, g, id);
      if (stats && groupTimeOk(ctx, [...g, id]) && betterSpot(stats, best)) best = { kind: "group", at, ...stats };
    }
    for (let at = 0; at < pairs.length; at++) {
      const p = pairs[at];
      if (!takesGroups(ctx, p[0]) || !takesGroups(ctx, p[1])) continue;
      const stats = joinStats(ctx, p, id);
      if (stats && groupTimeOk(ctx, [...p, id]) && betterSpot(stats, best)) best = { kind: "pair", at, ...stats };
    }
    if (best === null) continue;
    pool.delete(id);
    if (best.kind === "group") {
      groups[best.at] = [...groups[best.at], id].sort((a, b) => a - b);
    } else {
      groups.push([...pairs[best.at], id].sort((a, b) => a - b));
      pairs.splice(best.at, 1);
    }
  }
}

export function makePairing(members: readonly Member[], edge: EdgeFn, priorityIds: readonly number[] = []): Pairing {
  const byId = new Map(members.map((m) => [m.id, m]));
  const ctx: Ctx = { byId, edge, priority: new Set(priorityIds.filter((id) => byId.has(id))) };
  const pool = new Set([...byId.keys()].sort((a, b) => a - b));
  const groups = buildGroups(ctx, pool);
  // Two greedy starts, each polished by the local search. Keep the one with more pairs, then fewer
  // people left out who sat out last round, then the higher total; on a tie the scarcity start wins.
  let pairs: Array<[number, number]> = [];
  let rest = pool;
  let bestKey: [number, number, number] | null = null;
  for (const mode of ["scarcity", "best_edge"] as const) {
    const trialPool = new Set(pool);
    const trial = greedyPairs(ctx, trialPool, mode);
    improvePairs(ctx, trial, trialPool);
    const total = trial.reduce((sum, p) => sum + (pairEdge(ctx, p[0], p[1]) ?? 0), 0);
    const waiting = priorityLeftOut(ctx, trialPool, new Set());
    const better =
      bestKey === null ||
      trial.length > bestKey[0] ||
      (trial.length === bestKey[0] &&
        (waiting < bestKey[1] || (waiting === bestKey[1] && total > bestKey[2] + EPS)));
    if (better) {
      bestKey = [trial.length, waiting, total];
      pairs = trial;
      rest = trialPool;
    }
  }
  pool.clear();
  for (const id of rest) pool.add(id);
  placeOddOnesOut(ctx, groups, pairs, pool);
  return {
    groups,
    pairs,
    leftover: [...pool].sort((a, b) => a - b),
  };
}
