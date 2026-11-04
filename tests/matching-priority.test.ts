import { describe, expect, it } from "vitest";
import { runMatching } from "@/lib/matching";
import { lostMember, sendPlan } from "@/lib/server/admin-round";
import { createMemoryMatchingStore, roundPayload } from "@/lib/server/matching-store";
import { introRow, round } from "./admin-fakes";
import { member } from "./matching-helpers";

// The two gaps from the review: "sat out last round goes first" and "a group that lost a member
// to deletion never sends", plus the send plan's retry window.

describe("sat out last round goes first", () => {
  // Three equal people: one has to sit out. Without priority the lowest ids pair up.
  const trio = [member(1), member(2), member(3)];

  it("without priority, id 3 sits out", () => {
    const run = runMatching({ members: trio, pastPairs: [], constants: null });
    expect(run.unmatched.map((u) => u.memberId)).toEqual([3]);
  });

  it("with priority, the person who sat out last time is paired", () => {
    const run = runMatching({ members: trio, pastPairs: [], constants: null, priorityIds: [3] });
    expect(run.intros.flatMap((i) => i.memberIds)).toContain(3);
    expect(run.unmatched).toHaveLength(1);
  });

  it("is still deterministic and ignores unknown ids", () => {
    const a = runMatching({ members: trio, pastPairs: [], constants: null, priorityIds: [3, 99] });
    const b = runMatching({ members: [...trio].reverse(), pastPairs: [], constants: null, priorityIds: [99, 3] });
    expect(a).toEqual(b);
  });

  it("the local search never trades a priority person for a higher total", () => {
    // 1 and 2 are a near perfect pair; 3 (priority) only fits with 1 or 2.
    const pool = [
      member(1, { interests: ["pottery", "jazz"], neighborhood: "somerville" }),
      member(2, { interests: ["pottery", "jazz"], neighborhood: "somerville" }),
      member(3, { interests: ["k-pop"], neighborhood: "dorchester", socialBattery: "high" }),
    ];
    const run = runMatching({ members: pool, pastPairs: [], constants: null, priorityIds: [3] });
    expect(run.intros.flatMap((i) => i.memberIds)).toContain(3);
  });

  it("the round payload stores who sat out", () => {
    const run = runMatching({ members: trio, pastPairs: [], constants: null });
    expect(roundPayload(run).sat_out).toEqual([3]);
  });

  it("the memory store hands back last round's sat-out and unsent members", async () => {
    const store = createMemoryMatchingStore();
    const { members } = await store.loadPool();
    const run = runMatching({ members, pastPairs: [], constants: null });
    const made = await store.createRound(run);
    const [first, ...rest] = made.intros;
    if (!first) throw new Error("no intros");
    for (const r of rest) await store.setIntroRemoved(r.id, true);
    expect(await store.claimIntro(first.id)).toBe(true);
    await store.finishIntro(first.id, null);
    expect((await store.openRound())).toBeNull();
    const want = [...run.unmatched.map((u) => u.memberId), ...rest.flatMap((r) => r.memberIds)].sort((a, b) => a - b);
    expect(await store.loadPriorityIds()).toEqual(want);
  });
});

describe("an intro that lost a member never sends", () => {
  it("flags a group of 3 down to 2, and a pair down to 1", () => {
    expect(lostMember(introRow(1, [1, 2], { kind: "group", size: 3 }))).toBe(true);
    expect(lostMember(introRow(2, [1], { size: 2 }))).toBe(true);
    expect(lostMember(introRow(3, [1, 2, 3], { kind: "group", size: 3 }))).toBe(false);
  });

  it("the memory store keeps the original size after a deletion", async () => {
    const store = createMemoryMatchingStore();
    const { members } = await store.loadPool();
    const made = await store.createRound(runMatching({ members, pastPairs: [], constants: null }));
    const group = made.intros.find((i) => i.memberIds.length >= 3) ?? made.intros[0];
    if (!group) throw new Error("no intros");
    store.signups.delete(group.memberIds[0] ?? 0);
    const row = (await store.openRound())?.intros.find((i) => i.id === group.id);
    expect(row?.size).toBe(group.memberIds.length);
    expect(row && lostMember(row)).toBe(true);
  });
});

describe("send plan windows match claim_match_intro", () => {
  it("a retried row is in flight for 5 minutes from its latest try, not its first claim", () => {
    const now = Date.parse("2026-11-03T12:00:00Z");
    const ago = (min: number) => new Date(now - min * 60_000).toISOString();
    const plan = sendPlan(
      round([
        introRow(1, [1, 2], { status: "sending", claimedAt: ago(30), lastTryAt: ago(2) }),
        introRow(2, [3, 4], { status: "sending", claimedAt: ago(30), lastTryAt: ago(10) }),
        introRow(3, [5, 6], { status: "sending", claimedAt: ago(25 * 60), lastTryAt: ago(10) }),
      ]),
      now,
    );
    expect(plan.inFlight.map((r) => r.id)).toEqual([1]);
    expect(plan.retry.map((r) => r.id)).toEqual([2]);
    expect(plan.stuck.map((r) => r.id)).toEqual([3]);
  });
});
