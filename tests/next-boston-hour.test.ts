import { describe, expect, it } from "vitest";
import { nextBostonHour } from "@/lib/next-thursday";

describe("nextBostonHour", () => {
  it("is 8am today when it is past midnight in Boston", () => {
    expect(nextBostonHour(new Date("2026-11-05T05:05:00Z"), 8)).toBe("2026-11-05T08:00:00-05:00");
  });
  it("is 8am tomorrow once today's 8am has passed", () => {
    expect(nextBostonHour(new Date("2026-11-05T20:00:00Z"), 8)).toBe("2026-11-06T08:00:00-05:00");
  });
  it("uses Boston's date, not UTC's, late at night", () => {
    // 11pm Nov 5 in Boston is already Nov 6 in UTC.
    expect(nextBostonHour(new Date("2026-11-06T04:00:00Z"), 8)).toBe("2026-11-06T08:00:00-05:00");
  });
  it("uses summer time in July", () => {
    expect(nextBostonHour(new Date("2026-07-01T15:00:00Z"), 8)).toBe("2026-07-02T08:00:00-04:00");
  });
  it("reads the offset after a DST change overnight", () => {
    // Clocks fall back at 2am Nov 1 2026.
    expect(nextBostonHour(new Date("2026-10-31T15:00:00Z"), 8)).toBe("2026-11-01T08:00:00-05:00");
  });
});
