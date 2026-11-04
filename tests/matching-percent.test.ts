import { describe, expect, it } from "vitest";
import {
  DEFAULT_FLOOR,
  FALLBACK_P95,
  percentile95,
  resolveConstants,
  toPercent,
} from "@/lib/matching/percent";
import { runMatching } from "@/lib/matching";
import { member } from "./matching-helpers";

describe("percent constants", () => {
  it("floor starts at 0.30", () => {
    expect(DEFAULT_FLOOR).toBe(0.3);
    expect(resolveConstants([], null).floor).toBe(0.3);
  });

  it("uses p95 = 0.70 with fewer than 20 passing pairs", () => {
    const scores = Array.from({ length: 19 }, () => 0.9);
    expect(resolveConstants(scores, null)).toEqual({ floor: 0.3, p95: FALLBACK_P95 });
  });

  it("uses p95 = 0.70 when the measured p95 is under floor + 0.15", () => {
    const scores = Array.from({ length: 40 }, (_, i) => 0.2 + (i / 40) * 0.2); // max 0.395
    expect(percentile95(scores)).toBeLessThan(0.45);
    expect(resolveConstants(scores, null).p95).toBe(0.7);
  });

  it("measures p95 by nearest rank when there is enough data", () => {
    const scores = Array.from({ length: 100 }, (_, i) => (i + 1) / 100); // 0.01 .. 1.00
    expect(percentile95(scores)).toBeCloseTo(0.95, 10);
    expect(resolveConstants(scores, null)).toEqual({ floor: 0.3, p95: percentile95(scores) });
  });

  it("frozen constants win over anything measured", () => {
    const frozen = { floor: 0.35, p95: 0.8 };
    expect(resolveConstants([0.1, 0.2], frozen)).toBe(frozen);
    const run = runMatching({ members: [member(1), member(2)], pastPairs: [], constants: frozen });
    expect(run.constants).toEqual(frozen);
  });
});

describe("toPercent", () => {
  const c = { floor: 0.3, p95: 0.7 };

  it("maps floor to 60 and p95 to 97 on the clamp formula", () => {
    expect(toPercent(0.3, c)).toBe(60);
    expect(toPercent(0.7, c)).toBe(97);
    expect(toPercent(0.5, c)).toBe(Math.round(60 + (37 * 0.2) / 0.4));
  });

  it("clamps to 60..97 and never shows 100", () => {
    expect(toPercent(0, c)).toBe(60);
    expect(toPercent(1, c)).toBe(97);
    for (let s = 0; s <= 1; s += 0.01) {
      const p = toPercent(s, c);
      expect(p).toBeGreaterThanOrEqual(60);
      expect(p).toBeLessThanOrEqual(97);
      expect(Number.isInteger(p)).toBe(true);
    }
  });

  it("survives a broken p95 at or below the floor", () => {
    expect(toPercent(0.5, { floor: 0.3, p95: 0.3 })).toBe(60);
  });
});
