import { describe, expect, it } from "vitest";
import { runMatching } from "@/lib/matching";
import { checkPair, passesGroupTime } from "@/lib/matching/filters";
import { buildInterestIndex } from "@/lib/matching/interests";
import { scorePair } from "@/lib/matching/score";
import type { MatchRun, Member } from "@/lib/matching/types";
import { member, randomMember, rng } from "./matching-helpers";

function run(members: Member[], pastPairs: Array<[number, number]> = []): MatchRun {
  return runMatching({ members, pastPairs, constants: null });
}

function key(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

function everyPair(ids: readonly number[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) out.push([ids[i], ids[j]]);
  return out;
}

/** Checks the invariants every run must keep. */
function checkRun(members: Member[], result: MatchRun, pastPairs: Array<[number, number]> = []): void {
  const byId = new Map(members.map((m) => [m.id, m]));
  const seen = new Set<number>();
  const past = new Set(pastPairs.map(([a, b]) => key(a, b)));
  for (const intro of result.intros) {
    for (const id of intro.memberIds) {
      expect(seen.has(id), `member ${id} is in two intros`).toBe(false);
      seen.add(id);
    }
    expect(intro.score).toBeGreaterThanOrEqual(result.constants.floor);
    expect(intro.score).toBeLessThanOrEqual(1);
    expect(intro.percent).toBeGreaterThanOrEqual(60);
    expect(intro.percent).toBeLessThanOrEqual(97);
    expect(intro.reasons.length).toBeLessThanOrEqual(3);
    const ms = intro.memberIds.map((id) => byId.get(id)).filter((m): m is Member => m !== undefined);
    expect(ms).toHaveLength(intro.memberIds.length);
    if (intro.kind === "pair") {
      expect(intro.memberIds).toHaveLength(2);
      const hs = ms.map((m) => m.hangSize).sort();
      expect(hs).not.toEqual(["one_on_one", "small_group"]);
    } else {
      expect(intro.memberIds.length).toBeGreaterThanOrEqual(3);
      expect(intro.memberIds.length).toBeLessThanOrEqual(5);
      expect(ms.every((m) => m.hangSize !== "one_on_one")).toBe(true);
      expect(passesGroupTime(ms)).toBe(true);
    }
    for (const [a, b] of everyPair(intro.memberIds)) {
      const ma = byId.get(a);
      const mb = byId.get(b);
      if (!ma || !mb) throw new Error("missing member");
      expect(checkPair(ma, mb).ok).toBe(true);
      expect(past.has(key(a, b)), `past pair ${a}-${b} repeated`).toBe(false);
    }
  }
  for (const u of result.unmatched) {
    expect(seen.has(u.memberId), `unmatched ${u.memberId} is also in an intro`).toBe(false);
    seen.add(u.memberId);
  }
  expect(seen.size).toBe(new Set(members.map((m) => m.id)).size);
}

describe("edge cases", () => {
  it("0 members: nothing", () => {
    const r = run([]);
    expect(r.intros).toEqual([]);
    expect(r.unmatched).toEqual([]);
    expect(r.histogram).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(r.constants).toEqual({ floor: 0.3, p95: 0.7 });
  });

  it("1 member: no intro, listed as no_compatible", () => {
    const r = run([member(1)]);
    expect(r.intros).toEqual([]);
    expect(r.unmatched).toEqual([{ memberId: 1, why: "no_compatible" }]);
    expect(r.compatibleCounts).toEqual({ 1: 0 });
  });

  it("2 compatible members: one pair", () => {
    const r = run([member(1), member(2)]);
    expect(r.intros).toHaveLength(1);
    expect(r.intros[0]).toMatchObject({ kind: "pair", memberIds: [1, 2] });
    expect(r.intros[0].reasons.length).toBeGreaterThanOrEqual(2);
    expect(r.compatibleCounts).toEqual({ 1: 1, 2: 1 });
    expect(r.histogram.reduce((a, b) => a + b, 0)).toBe(1);
  });

  it("2 members who fail a filter: both unmatched", () => {
    const r = run([member(1, { meet: "men" }), member(2)]);
    expect(r.intros).toEqual([]);
    expect(r.unmatched.map((u) => u.why)).toEqual(["no_compatible", "no_compatible"]);
    expect(r.histogram.reduce((a, b) => a + b, 0)).toBe(0);
  });

  it("duplicate rows for one id count once", () => {
    const r = run([member(1), member(2), member(1)]);
    expect(r.intros).toHaveLength(1);
    expect(r.unmatched).toEqual([]);
  });
});

describe("history", () => {
  it("never repeats a past pair, and says all_seen when that was the only option", () => {
    const r = run([member(1), member(2)], [[2, 1]]);
    expect(r.intros).toEqual([]);
    expect(r.unmatched).toEqual([
      { memberId: 1, why: "all_seen" },
      { memberId: 2, why: "all_seen" },
    ]);
  });

  it("picks someone new when the best partner was already introduced", () => {
    const pool = [member(1), member(2), member(3, { age: 35 }), member(4, { age: 35 })];
    const past: Array<[number, number]> = [[1, 2], [3, 4]];
    const r = run(pool, past);
    checkRun(pool, r, past);
    expect(r.intros).toHaveLength(2);
  });

  it("random pools with lots of history never repeat a pair", () => {
    const r0 = rng(11);
    for (let t = 0; t < 10; t++) {
      const pool = Array.from({ length: 16 }, (_, i) => randomMember(r0, i + 1));
      const past: Array<[number, number]> = [];
      for (const [a, b] of everyPair(pool.map((m) => m.id))) if (r0() < 0.4) past.push([a, b]);
      checkRun(pool, run(pool, past), past);
    }
  });
});

describe("groups", () => {
  it("small_group people form a group of 3 to 5 that passes every filter and shares a slot", () => {
    const pool = [1, 2, 3, 4].map((id) => member(id, { hangSize: "small_group" }));
    const r = run(pool);
    checkRun(pool, r);
    expect(r.intros).toHaveLength(1);
    expect(r.intros[0].kind).toBe("group");
    expect(r.intros[0].memberIds).toEqual([1, 2, 3, 4]);
    expect(r.intros[0].reasons.some((x) => x.kind === "time")).toBe(true);
  });

  it("splits into groups of 3 or 4 when everyone wants groups", () => {
    const pool = Array.from({ length: 7 }, (_, i) => member(i + 1, { hangSize: "small_group" }));
    const r = run(pool);
    checkRun(pool, r);
    expect(r.intros.map((i) => i.memberIds.length).sort()).toEqual([3, 4]);
    expect(r.unmatched).toEqual([]);
  });

  it("a 5th small_group person joins a group rather than sitting out", () => {
    const pool = Array.from({ length: 5 }, (_, i) => member(i + 1, { hangSize: "small_group" }));
    const r = run(pool);
    checkRun(pool, r);
    expect(r.intros).toHaveLength(1);
    expect(r.intros[0].memberIds).toHaveLength(5);
  });

  it("leaves out anyone who fails a filter with one member, and needs a shared time", () => {
    const pool = [
      member(1, { hangSize: "small_group" }),
      member(2, { hangSize: "small_group" }),
      member(3, { hangSize: "small_group" }),
      member(4, { hangSize: "small_group", meet: "men" }), // nobody here is a man
      member(5, { hangSize: "small_group", availability: ["weekday_evenings"] }),
    ];
    const r = run(pool);
    checkRun(pool, r);
    const group = r.intros.find((i) => i.kind === "group");
    expect(group?.memberIds).toEqual([1, 2, 3]);
  });

  it("random pools: every group passes the filters, shares a slot, has 3 to 5 people", () => {
    const r0 = rng(23);
    let groups = 0;
    for (let t = 0; t < 30; t++) {
      const pool = Array.from({ length: 20 }, (_, i) =>
        randomMember(r0, i + 1, { hangSize: r0() < 0.5 ? "small_group" : r0() < 0.5 ? "either" : "one_on_one" }),
      );
      const r = run(pool);
      checkRun(pool, r);
      groups += r.intros.filter((i) => i.kind === "group").length;
    }
    expect(groups).toBeGreaterThan(0);
  });
});

describe("hang size routing", () => {
  it("small_group is never paired with one_on_one", () => {
    const pool = [member(1, { hangSize: "small_group" }), member(2, { hangSize: "one_on_one" })];
    const r = run(pool);
    expect(r.intros).toEqual([]);
    expect(r.unmatched.map((u) => u.why)).toEqual(["odd_one_out", "odd_one_out"]);
  });

  it("a small_group person who can't close a group pairs with small_group or either", () => {
    const pool = [
      member(1, { hangSize: "small_group" }),
      member(2, { hangSize: "one_on_one" }),
      member(3, { hangSize: "either" }),
    ];
    const r = run(pool);
    checkRun(pool, r);
    // 1 and 3 can't make a group of 3 (2 won't do groups), so 1 pairs with 3
    expect(r.intros).toHaveLength(1);
    expect(r.intros[0]).toMatchObject({ kind: "pair", memberIds: [1, 3] });
    expect(r.unmatched).toEqual([{ memberId: 2, why: "odd_one_out" }]);
  });
});

describe("odd one out", () => {
  it("joins a pair of group-takers as a trio", () => {
    const pool = [1, 2, 3].map((id) => member(id, { hangSize: "either" }));
    const r = run(pool);
    checkRun(pool, r);
    expect(r.intros).toHaveLength(1);
    expect(r.intros[0]).toMatchObject({ kind: "group", memberIds: [1, 2, 3] });
  });

  it("sits out when everyone is one_on_one", () => {
    const pool = [1, 2, 3].map((id) => member(id, { hangSize: "one_on_one" }));
    const r = run(pool);
    checkRun(pool, r);
    expect(r.intros).toHaveLength(1);
    expect(r.unmatched).toHaveLength(1);
    expect(r.unmatched[0].why).toBe("odd_one_out");
  });

  it("never joins a pair where someone is one_on_one", () => {
    const pool = [member(1, { hangSize: "one_on_one" }), member(2, { hangSize: "either" }), member(3, { hangSize: "either" })];
    const r = run(pool);
    checkRun(pool, r);
    expect(r.intros.every((i) => i.kind === "pair")).toBe(true);
    expect(r.unmatched).toHaveLength(1);
  });
});

describe("determinism", () => {
  it("same input, same output, whatever order the rows came in", () => {
    const r0 = rng(5);
    const pool = Array.from({ length: 25 }, (_, i) =>
      randomMember(r0, i + 1, { hangSize: r0() < 0.3 ? "small_group" : r0() < 0.5 ? "either" : "one_on_one" }),
    );
    const past: Array<[number, number]> = [[1, 2], [3, 7], [10, 4]];
    const first = run(pool, past);
    expect(run(pool, past)).toEqual(first);
    const shuffled = [...pool].reverse();
    expect(run(shuffled, [...past].reverse())).toEqual(first);
  });

  it("breaks score ties by member id", () => {
    const pool = [4, 3, 2, 1].map((id) => member(id));
    const r = run(pool);
    expect(r.intros.map((i) => i.memberIds)).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });
});

describe("compatible counts and histogram", () => {
  it("counts people who pass the filters at or above the floor, and buckets every passing pair", () => {
    const pool = [member(1), member(2), member(3), member(4, { meet: "men" })];
    const r = run(pool);
    expect(r.compatibleCounts).toEqual({ 1: 2, 2: 2, 3: 2, 4: 0 });
    expect(r.histogram).toHaveLength(10);
    expect(r.histogram.reduce((a, b) => a + b, 0)).toBe(3);
  });
});

/** Best total score over every matching of the edge graph (pairs only), by brute force. */
function bestMatching(ids: number[], edge: (a: number, b: number) => number | null): number {
  if (ids.length < 2) return 0;
  const [first, ...rest] = ids;
  let best = bestMatching(rest, edge); // first sits out
  for (let i = 0; i < rest.length; i++) {
    const s = edge(first, rest[i]);
    if (s === null) continue;
    const others = rest.filter((_, j) => j !== i);
    best = Math.max(best, s + bestMatching(others, edge));
  }
  return best;
}

describe("greedy plus swap vs brute force", () => {
  it("reaches at least 90% of the best total pair score on 10 random members", () => {
    const r0 = rng(2026);
    let worst = 1;
    for (let t = 0; t < 60; t++) {
      const pool = Array.from({ length: 10 }, (_, i) => randomMember(r0, i + 1, { hangSize: "one_on_one" }, t % 2 === 1));
      const past: Array<[number, number]> = [];
      for (const [a, b] of everyPair(pool.map((m) => m.id))) if (r0() < 0.15) past.push([a, b]);
      const result = run(pool, past);
      checkRun(pool, result, past);

      const index = buildInterestIndex(pool);
      const pastSet = new Set(past.map(([a, b]) => key(a, b)));
      const byId = new Map(pool.map((m) => [m.id, m]));
      const edge = (a: number, b: number): number | null => {
        const ma = byId.get(a);
        const mb = byId.get(b);
        if (!ma || !mb || pastSet.has(key(a, b)) || !checkPair(ma, mb).ok) return null;
        const s = scorePair(ma, mb, index).score;
        return s >= result.constants.floor ? s : null;
      };
      const best = bestMatching(pool.map((m) => m.id), edge);
      const got = result.intros.reduce((sum, i) => sum + i.score, 0);
      if (best > 0) {
        expect(got).toBeGreaterThanOrEqual(0.9 * best - 1e-9);
        worst = Math.min(worst, got / best);
      } else {
        expect(got).toBe(0);
      }
    }
    expect(worst).toBeGreaterThanOrEqual(0.9);
  });
});
