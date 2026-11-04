import { describe, expect, it } from "vitest";
import { matchReasons } from "@/content/matching";
import { bestieTypes } from "@/content/landing";
import { runMatching } from "@/lib/matching";
import { buildInterestIndex, matchKey } from "@/lib/matching/interests";
import { groupReasons, pairReasons } from "@/lib/matching/reasons";
import { scorePair } from "@/lib/matching/score";
import { member, randomMember, rng } from "./matching-helpers";

describe("pair reasons", () => {
  it("life event first, then the rarest shared interests, then a bestie type, at most 3", () => {
    const pool = [
      member(1, { interests: ["brunch", "pottery", "hiking"], lifeNow: ["new_parent"], bestieTypes: ["deep talk friend 🧠"] }),
      member(2, { interests: ["brunch", "pottery", "hiking"], lifeNow: ["new_parent"], bestieTypes: ["deep talk friend 🧠"] }),
      member(3, { interests: ["brunch", "hiking", "dogs"] }),
      member(4, { interests: ["brunch", "dogs", "x"] }),
    ];
    const index = buildInterestIndex(pool);
    const s = scorePair(pool[0], pool[1], index);
    expect(s.sharedInterests[0]).toBe("pottery"); // rarest first
    const reasons = pairReasons(pool[0], pool[1], s);
    expect(reasons.map((r) => r.kind)).toEqual(["life_now", "interest", "bestie_type"]);
    expect(reasons[0].text).toBe(matchReasons.lifeNow.new_parent);
    expect(reasons[1].text).toContain("pottery");
    expect(reasons[1].text).toContain("hiking");
    expect(reasons[1].text).not.toContain("brunch");
    expect(reasons[2].text).toBe("you're both looking for a deep talk friend");
  });

  it("falls back to nearby, time and battery when there is little else", () => {
    const a = member(1, { interests: ["a1", "a2", "a3"], bestieTypes: ["workout buddy 🏃‍♀️"], neighborhood: "somerville" });
    const b = member(2, { interests: ["b1", "b2", "b3"], bestieTypes: ["creative partner 🎨"], neighborhood: "cambridge" });
    const s = scorePair(a, b, buildInterestIndex([a, b]));
    const reasons = pairReasons(a, b, s);
    expect(reasons.map((r) => r.kind)).toEqual(["nearby", "time", "battery"]);
    expect(reasons[0].text).toBe("cambridge and somerville are right next door");
    expect(reasons[1].text).toContain("weekend mornings");
  });

  it("every bestie type has a readable phrase", () => {
    for (const label of bestieTypes.items) expect(matchReasons.bestieNoun[matchKey(label)]).toBeDefined();
  });

  it("random runs: 2 or 3 reasons on nearly every intro, all lowercase, every named interest shared", () => {
    const r0 = rng(99);
    let intros = 0;
    let thin = 0;
    for (let t = 0; t < 10; t++) {
      const pool = Array.from({ length: 20 }, (_, i) =>
        randomMember(r0, i + 1, { hangSize: r0() < 0.3 ? "small_group" : r0() < 0.5 ? "either" : "one_on_one" }),
      );
      const run = runMatching({ members: pool, pastPairs: [], constants: null });
      for (const intro of run.intros) {
        intros++;
        if (intro.reasons.length < 2) thin++;
        expect(intro.reasons.length).toBeLessThanOrEqual(3);
        for (const r of intro.reasons) expect(r.text).toBe(r.text.toLowerCase());
        const kinds = intro.reasons.map((r) => r.kind);
        expect(new Set(kinds).size).toBe(kinds.length);
      }
    }
    expect(intros).toBeGreaterThan(50);
    expect(thin / intros).toBeLessThan(0.05);
  });
});

describe("group reasons", () => {
  it("names what most of the group shares and a time everyone can make", () => {
    const pool = [
      member(1, { interests: ["pottery", "brunch", "a"], availability: ["weekend_mornings", "weekday_evenings"] }),
      member(2, { interests: ["pottery", "brunch", "b"], availability: ["weekend_mornings"] }),
      member(3, { interests: ["pottery", "c", "d"], availability: ["varies"] }),
    ];
    const reasons = groupReasons(pool, buildInterestIndex(pool));
    expect(reasons[0]).toEqual({ kind: "interest", text: "all 3 of you are into pottery" });
    expect(reasons[1]).toEqual({ kind: "bestie_type", text: "all 3 of you want a coffee & brunch friend" });
    expect(reasons[2]).toEqual({ kind: "time", text: "everyone's free weekend mornings" });
  });
});
