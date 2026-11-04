import { describe, expect, it } from "vitest";
import {
  buildInterestIndex,
  canonicalInterest,
  IDF_CAP,
  idfWeight,
  interestKeys,
  interestSim,
  matchKey,
} from "@/lib/matching/interests";
import {
  ageSim,
  availabilitySim,
  batterySim,
  hangSizeSim,
  lifeNowSim,
  ochiai,
  scorePair,
  tenureSim,
  WEIGHTS,
} from "@/lib/matching/score";
import { member, randomMember, rng } from "./matching-helpers";

describe("interest match keys", () => {
  it("lowercases, strips emoji, accents and punctuation, and writes and as &", () => {
    expect(matchKey("  Hiking 🥾 ")).toBe("hiking");
    expect(matchKey("Café Hopping!")).toBe("cafe hopping");
    expect(matchKey("Startups and AI")).toBe("startups & ai");
    expect(matchKey("ｂｏａｒｄ games")).toBe("board games"); // fullwidth folds under NFKC
    expect(matchKey("#pottery.")).toBe("pottery");
    expect(matchKey("🎨")).toBe("");
  });

  it("runs the alias table and the trailing s rule", () => {
    expect(canonicalInterest("day hikes")).toBe("hiking");
    expect(canonicalInterest("Boston Red Sox ⚾")).toBe("red sox");
    expect(canonicalInterest("running the esplanade")).toBe("running");
    expect(canonicalInterest("Bouldering")).toBe("climbing");
    expect(canonicalInterest("board game")).toBe("board game"); // unknown stays its own tag
    expect(canonicalInterest("brunches")).toBe("brunch");
    expect(canonicalInterest("potterys")).toBe("pottery");
    expect(canonicalInterest("competitive yo-yo")).toBe("competitive yo yo");
    expect(interestKeys(["hiking", "Hikes", "🥾", "brunch"])).toEqual(["hiking", "brunch"]);
  });
});

describe("IDF-weighted Ochiai", () => {
  const items20 = Array.from({ length: 20 }, (_, i) => `thing ${i}`);

  it("is fair to someone with 3 picks matched with someone with 20", () => {
    // A picks 3 of B's 20. D picks the other 17, so every item is listed by exactly 2 people and
    // all weights are equal: the score is plain Ochiai, 3 / sqrt(3 * 20).
    const a = member(1, { interests: items20.slice(0, 3) });
    const b = member(2, { interests: items20 });
    const d = member(3, { interests: items20.slice(3) });
    const index = buildInterestIndex([a, b, d]);
    const sim = interestSim(index, 1, 2);
    expect(sim).toBeCloseTo(3 / Math.sqrt(60), 10);
    // Jaccard would give 3/20 = 0.15 and punish the 20-picker; overlap would give 1.0
    expect(sim).toBeGreaterThan(0.15);
    expect(sim).toBeLessThan(1);
    // and it is not worse than two 10-pickers sharing 3 (Ochiai 3/10)
    expect(sim).toBeGreaterThan(0.3);
  });

  it("weights a shared rare item over a shared common one", () => {
    const pool = [
      member(1, { interests: ["brunch", "pottery", "x1"] }),
      member(2, { interests: ["brunch", "pottery", "x2"] }),
      member(3, { interests: ["brunch", "y1", "y2"] }),
      member(4, { interests: ["brunch", "y3", "y4"] }),
      member(5, { interests: ["brunch", "y5", "y6"] }),
    ];
    const index = buildInterestIndex(pool);
    expect(idfWeight(index, "pottery")).toBeGreaterThan(idfWeight(index, "brunch"));
    expect(idfWeight(index, "pottery")).toBeCloseTo(Math.log(1 + 5 / 2), 10);
    expect(interestSim(index, 1, 2)).toBeGreaterThan(interestSim(index, 1, 3));
  });

  it("ignores items nobody else lists in the norm, and S = 0 gives 0", () => {
    const pool = [
      member(1, { interests: ["pottery", "only mine 1", "only mine 2", "only mine 3"] }),
      member(2, { interests: ["pottery", "hiking", "brunch"] }),
      member(3, { interests: ["hiking", "brunch", "dogs"] }),
      member(4, { interests: ["zzz 1", "zzz 2", "zzz 3"] }),
    ];
    const index = buildInterestIndex(pool);
    expect(index.norm.get(1)).toBeCloseTo(idfWeight(index, "pottery"), 10);
    expect(index.norm.get(4)).toBe(0);
    expect(interestSim(index, 4, 2)).toBe(0);
    expect(interestSim(index, 2, 4)).toBe(0);
  });

  it("caps a weight at 3.0", () => {
    const pool = Array.from({ length: 60 }, (_, i) => member(i + 1, { interests: i < 2 ? ["rare"] : ["common"] }));
    const index = buildInterestIndex(pool);
    expect(Math.log(1 + 60 / 2)).toBeGreaterThan(IDF_CAP);
    expect(idfWeight(index, "rare")).toBe(IDF_CAP);
  });
});

describe("availability and varies", () => {
  it("scores shared real slots over the shorter real list", () => {
    expect(availabilitySim(["weekend_mornings", "weekend_nights"], ["weekend_mornings"])).toBe(1);
    expect(availabilitySim(["weekend_mornings", "weekend_nights"], ["weekend_mornings", "weekday_evenings"])).toBe(0.5);
    expect(availabilitySim(["weekend_mornings"], ["weekday_evenings"])).toBe(0);
  });

  it("leaves varies out of the overlap and the list length", () => {
    // without the rule, varies would lengthen the list and drop this to 0.5
    expect(availabilitySim(["weekend_mornings", "varies"], ["weekend_mornings", "weekday_evenings"])).toBe(1);
    expect(availabilitySim(["varies"], ["varies"])).toBe(0.75);
  });

  it("gives 0.75 only when the real overlap is empty", () => {
    expect(availabilitySim(["varies"], ["weekend_mornings"])).toBe(0.75);
    expect(availabilitySim(["varies", "weekday_mornings"], ["weekend_mornings"])).toBe(0.75);
    expect(availabilitySim(["varies", "weekend_mornings"], ["weekend_mornings"])).toBe(1);
  });
});

describe("other parts", () => {
  it("each part matches the algorithm table", () => {
    expect(ochiai(["a", "b"], ["b", "c", "d", "e"])).toBeCloseTo(1 / Math.sqrt(8), 10);
    expect(ochiai([], ["a"])).toBe(0.5);
    expect(ageSim(27, 30)).toBeCloseTo(0.7, 10);
    expect(ageSim(20, 35)).toBe(0);
    expect(batterySim("low", "low")).toBe(1);
    expect(batterySim("low", "middle")).toBe(0.5);
    expect(batterySim("low", "high")).toBe(0);
    expect(batterySim(null, "high")).toBe(0.5);
    expect(hangSizeSim("either", "one_on_one")).toBe(0.75);
    expect(hangSizeSim("small_group", "one_on_one")).toBe(0.25);
    expect(hangSizeSim("small_group", "small_group")).toBe(1);
    expect(tenureSim("new", "local")).toBe(0);
    expect(tenureSim("under_2", "new")).toBe(0.75);
    expect(tenureSim(null, "new")).toBe(0.5);
    expect(lifeNowSim(["new_job"], ["new_job", "remote"])).toBe(1);
    expect(lifeNowSim([], ["new_job"])).toBe(0.5);
    expect(lifeNowSim(["new_grad"], ["new_job"])).toBe(0);
  });

  it("weights sum to 100", () => {
    expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });
});

describe("scorePair", () => {
  it("stays in 0..1 for many random pairs, and is symmetric", () => {
    const r = rng(7);
    const pool = Array.from({ length: 40 }, (_, i) => randomMember(r, i + 1, {}, false));
    const index = buildInterestIndex(pool);
    for (const a of pool) {
      for (const b of pool) {
        if (a.id >= b.id) continue;
        const s = scorePair(a, b, index).score;
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(1);
        expect(scorePair(b, a, index).score).toBeCloseTo(s, 12);
      }
    }
  });

  it("hits 1 for two identical people and stays low for opposites", () => {
    const twin = { interests: ["pottery", "hiking", "dogs"], lifeNow: ["new_job"] };
    const pool = [member(1, twin), member(2, twin), member(3)];
    const index = buildInterestIndex(pool);
    expect(scorePair(pool[0], pool[1], index).score).toBeCloseTo(1, 10);

    const opp = [
      member(1, { interests: ["a1", "a2", "a3"], neighborhood: "charlestown", age: 22, socialBattery: "low", hangSize: "one_on_one", tenure: "new", lifeNow: ["new_grad"], availability: ["weekday_mornings"], bestieTypes: ["workout buddy 🏃‍♀️"] }),
      member(2, { interests: ["b1", "b2", "b3"], neighborhood: "brookline", age: 40, socialBattery: "high", hangSize: "small_group", tenure: "local", lifeNow: ["new_parent"], availability: ["weekend_nights"], bestieTypes: ["deep talk friend 🧠"], lifeStage: "student" }),
    ];
    const s = scorePair(opp[0], opp[1], buildInterestIndex(opp));
    expect(s.score).toBeLessThan(0.1);
    expect(s.sharedInterests).toEqual([]);
  });
});
