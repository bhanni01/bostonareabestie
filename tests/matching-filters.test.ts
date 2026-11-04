import { describe, expect, it } from "vitest";
import {
  checkPair,
  groupSlots,
  needsManualReview,
  passesAge,
  passesGender,
  passesGeography,
  passesGroupTime,
  passesLifeStage,
} from "@/lib/matching/filters";
import { distanceTier, NAMED_NEIGHBORHOODS } from "@/lib/matching/neighborhoods";
import { runMatching } from "@/lib/matching";
import type { Member } from "@/lib/matching/types";
import { member } from "./matching-helpers";

/** Runs a filter both ways and checks it gives the same answer. */
function both(fn: (a: Member, b: Member) => boolean, a: Member, b: Member): boolean {
  const ab = fn(a, b);
  expect(fn(b, a)).toBe(ab);
  return ab;
}

describe("F1 gender and meet", () => {
  it("maps women -> woman, men -> man, nonbinary -> nonbinary, everyone -> all", () => {
    const cases: Array<[Member["meet"], Member["gender"], boolean]> = [
      ["women", "woman", true],
      ["women", "man", false],
      ["women", "nonbinary", false],
      ["men", "man", true],
      ["men", "woman", false],
      ["men", "nonbinary", false],
      ["nonbinary", "nonbinary", true],
      ["nonbinary", "woman", false],
      ["nonbinary", "man", false],
      ["everyone", "woman", true],
      ["everyone", "man", true],
      ["everyone", "nonbinary", true],
    ];
    for (const [meet, gender, ok] of cases) {
      const viewer = member(1, { meet, gender: "woman" });
      const other = member(2, { gender, meet: "everyone" });
      expect(both(passesGender, viewer, other)).toBe(ok);
    }
  });

  it("is mutual: one side accepting is not enough", () => {
    const maya = member(1, { gender: "woman", meet: "women" });
    const jordan = member(2, { gender: "man", meet: "everyone" });
    expect(both(passesGender, maya, jordan)).toBe(false);
    expect(checkPair(maya, jordan)).toEqual({ ok: false, failed: "F1" });
    expect(checkPair(jordan, maya)).toEqual({ ok: false, failed: "F1" });
  });
});

describe("F2 age", () => {
  it("each age must sit inside the other's range, ends inclusive", () => {
    const a = member(1, { age: 27, ageMin: 24, ageMax: 32 });
    expect(both(passesAge, a, member(2, { age: 32, ageMin: 25, ageMax: 35 }))).toBe(true);
    expect(both(passesAge, a, member(2, { age: 24, ageMin: 25, ageMax: 35 }))).toBe(true);
    // b is in a's range but a is not in b's
    expect(both(passesAge, a, member(2, { age: 30, ageMin: 28, ageMax: 35 }))).toBe(false);
    // a is in b's range but b is not in a's
    expect(both(passesAge, a, member(2, { age: 33, ageMin: 18, ageMax: 60 }))).toBe(false);
    expect(checkPair(a, member(2, { age: 33 }))).toEqual({ ok: false, failed: "F2" });
  });

  it("age_max 60 means no upper bound", () => {
    const open = member(1, { age: 40, ageMin: 30, ageMax: 60 });
    const older = member(2, { age: 67, ageMin: 30, ageMax: 60 });
    expect(both(passesAge, open, older)).toBe(true);
    const capped = member(3, { age: 40, ageMin: 30, ageMax: 59 });
    expect(both(passesAge, capped, older)).toBe(false);
    // the lower bound still holds
    expect(both(passesAge, member(4, { age: 25, ageMin: 30, ageMax: 60 }), open)).toBe(false);
  });
});

describe("F3 life stage", () => {
  it("same stage passes whatever openToOtherStages says", () => {
    const a = member(1, { lifeStage: "student", openToOtherStages: false });
    const b = member(2, { lifeStage: "student", openToOtherStages: false });
    expect(both(passesLifeStage, a, b)).toBe(true);
  });

  it("different stages pass only if both are open", () => {
    const open = member(1, { lifeStage: "student", openToOtherStages: true });
    const closed = member(2, { lifeStage: "professional", openToOtherStages: false });
    const open2 = member(3, { lifeStage: "professional", openToOtherStages: true });
    expect(both(passesLifeStage, open, closed)).toBe(false);
    expect(both(passesLifeStage, open, open2)).toBe(true);
    expect(checkPair(open, closed)).toEqual({ ok: false, failed: "F3" });
  });
});

describe("F4 geography", () => {
  it("tiers: same, adjacent, shared line or two hops, transfer, elsewhere", () => {
    expect(distanceTier("cambridge", "cambridge")).toBe(0);
    expect(distanceTier("somerville", "cambridge")).toBe(1);
    expect(distanceTier("cambridge", "somerville")).toBe(1);
    expect(distanceTier("cambridge", "dorchester")).toBe(2); // red line
    expect(distanceTier("charlestown", "brookline")).toBe(3);
    expect(distanceTier("brookline", "charlestown")).toBe(3);
    expect(distanceTier("elsewhere in greater boston", "cambridge")).toBe("X");
    expect(distanceTier("elsewhere in greater boston", "elsewhere in greater boston")).toBe("X");
    expect(distanceTier("not in boston yet", "cambridge")).toBeNull();
  });

  it("the adjacency table is symmetric over all 14 neighborhoods", () => {
    expect(NAMED_NEIGHBORHOODS).toHaveLength(14);
    for (const a of NAMED_NEIGHBORHOODS) {
      for (const b of NAMED_NEIGHBORHOODS) expect(distanceTier(a, b)).toBe(distanceTier(b, a));
    }
  });

  it("the stricter travel answer decides, both ways", () => {
    const near = (n: string) => member(1, { neighborhood: n, travel: "neighborhood" });
    const t = (n: string) => member(2, { neighborhood: n, travel: "transit" });
    const any = (n: string) => member(3, { neighborhood: n, travel: "anywhere" });
    expect(both(passesGeography, near("somerville"), any("cambridge"))).toBe(true); // adjacent
    expect(both(passesGeography, near("cambridge"), any("dorchester"))).toBe(false); // tier 2
    expect(both(passesGeography, t("cambridge"), any("dorchester"))).toBe(true);
    expect(both(passesGeography, t("charlestown"), any("brookline"))).toBe(true); // tier 3
    expect(both(passesGeography, t("cambridge"), any("elsewhere in greater boston"))).toBe(false);
    expect(both(passesGeography, any("cambridge"), any("elsewhere in greater boston"))).toBe(true);
    expect(both(passesGeography, any("cambridge"), any("not in boston yet"))).toBe(false);
    expect(checkPair(near("cambridge"), any("dorchester"))).toEqual({ ok: false, failed: "F4" });
  });

  it("elsewhere plus a strict travel answer goes to manual review", () => {
    expect(needsManualReview(member(1, { neighborhood: "elsewhere in greater boston", travel: "transit" }))).toBe(true);
    expect(needsManualReview(member(1, { neighborhood: "elsewhere in greater boston", travel: "anywhere" }))).toBe(false);
    const run = runMatching({
      members: [member(1, { neighborhood: "elsewhere in greater boston", travel: "neighborhood" }), member(2)],
      pastPairs: [],
      constants: null,
    });
    expect(run.intros).toEqual([]);
    expect(run.unmatched).toContainEqual({ memberId: 1, why: "manual_review" });
  });
});

describe("F5 shared time", () => {
  it("does not gate pairs: no shared slot still passes F1 to F4", () => {
    const a = member(1, { availability: ["weekday_mornings"] });
    const b = member(2, { availability: ["weekend_nights"] });
    expect(checkPair(a, b)).toEqual({ ok: true });
    const run = runMatching({ members: [a, b], pastPairs: [], constants: null });
    expect(run.intros).toHaveLength(1);
  });

  it("gates groups: needs one slot every member can make, varies is a wildcard", () => {
    const g = (slots: string[][]) => slots.map((availability, i) => member(i + 1, { availability }));
    expect(passesGroupTime(g([["weekend_mornings"], ["weekend_mornings", "weekday_evenings"], ["weekend_mornings"]]))).toBe(true);
    expect(passesGroupTime(g([["weekend_mornings"], ["weekday_evenings"], ["weekend_mornings"]]))).toBe(false);
    expect(passesGroupTime(g([["weekend_mornings"], ["varies"], ["weekend_mornings"]]))).toBe(true);
    expect(groupSlots(g([["weekend_mornings"], ["varies"], ["weekend_mornings", "weekend_nights"]]))).toEqual([
      "weekend_mornings",
    ]);
    expect(groupSlots(g([["varies"], ["varies"], ["varies"]]))).toBeNull();
  });

  it("small groups with no common slot are not formed", () => {
    const members = [
      member(1, { hangSize: "small_group", availability: ["weekday_mornings"] }),
      member(2, { hangSize: "small_group", availability: ["weekday_evenings"] }),
      member(3, { hangSize: "small_group", availability: ["weekend_nights"] }),
    ];
    const run = runMatching({ members, pastPairs: [], constants: null });
    expect(run.intros.filter((i) => i.kind === "group")).toEqual([]);
  });
});
