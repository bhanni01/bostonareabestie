// /all-set: the date of the coming Thursday (Boston time), its copy, and keeping the page out
// of search. The page itself is static; the date is worked out in the browser.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { allSetPage, verifyPage } from "@/content/landing";
import { dayIn, isoDay, monthDayLabel, nextThursday, parseIsoDay } from "@/lib/next-thursday";

const thursdayAfter = (instant: string) => isoDay(nextThursday(new Date(instant)));

describe("nextThursday (Boston time)", () => {
  it("picks this week's Thursday from earlier in the week", () => {
    expect(thursdayAfter("2026-11-03T17:00:00Z")).toBe("2026-11-05"); // Tue noon
    expect(thursdayAfter("2026-11-01T14:00:00Z")).toBe("2026-11-05"); // Sun, the day DST ends
  });

  it("is strictly after today: a Thursday gets next week's", () => {
    expect(thursdayAfter("2026-11-05T05:30:00Z")).toBe("2026-11-12"); // Thu 00:30
    expect(thursdayAfter("2026-11-06T04:59:00Z")).toBe("2026-11-12"); // Thu 23:59
    expect(thursdayAfter("2026-11-06T05:00:00Z")).toBe("2026-11-12"); // Fri 00:00
  });

  it("uses the day in Boston, not UTC or the visitor's zone", () => {
    // 22:00 Wednesday in Boston is already Thursday in UTC.
    expect(thursdayAfter("2026-11-05T03:00:00Z")).toBe("2026-11-05");
    expect(dayIn(new Date("2026-11-05T03:00:00Z"), "America/New_York")).toEqual({ year: 2026, month: 11, day: 4 });
  });

  it("crosses months, years, leap days and DST", () => {
    expect(thursdayAfter("2026-10-31T16:00:00Z")).toBe("2026-11-05"); // Sat, month change
    expect(thursdayAfter("2026-12-31T17:00:00Z")).toBe("2027-01-07"); // Thu, year change
    expect(thursdayAfter("2028-02-29T17:00:00Z")).toBe("2028-03-02"); // leap day
    expect(thursdayAfter("2026-03-08T15:00:00Z")).toBe("2026-03-12"); // DST starts
  });

  it("always lands on a Thursday one to seven days ahead", () => {
    const start = Date.UTC(2026, 0, 1);
    for (let t = start; t < start + 366 * 86_400_000; t += 5 * 3_600_000) {
      const today = dayIn(new Date(t), "America/New_York");
      const next = nextThursday(new Date(t));
      const from = Date.UTC(today.year, today.month - 1, today.day);
      const to = Date.UTC(next.year, next.month - 1, next.day);
      expect(new Date(to).getUTCDay()).toBe(4);
      const days = (to - from) / 86_400_000;
      expect(days).toBeGreaterThanOrEqual(1);
      expect(days).toBeLessThanOrEqual(7);
    }
  });
});

describe("date formatting", () => {
  it("round-trips an ISO day and labels it in lowercase English", () => {
    const day = parseIsoDay("2026-11-05");
    expect(day).toEqual({ year: 2026, month: 11, day: 5 });
    expect(day && isoDay(day)).toBe("2026-11-05");
    expect(day && allSetPage.dateLabel(monthDayLabel(day))).toBe("thursday, november 5");
  });

  it("rejects strings that aren't a real day", () => {
    expect(parseIsoDay("2026-02-30")).toBeNull();
    expect(parseIsoDay("2026-11-5")).toBeNull();
    expect(parseIsoDay("")).toBeNull();
  });
});

describe("/all-set copy", () => {
  it("promises thursday and shows no date until the browser knows it", () => {
    expect(allSetPage.heading).toContain("thursday");
    expect(allSetPage.datePending).toBe("this thursday");
    expect(allSetPage.nextSteps.length).toBeGreaterThan(0);
    expect(verifyPage.allSetLink).toBeTruthy();
  });

  it("no source file still says intros go out on wednesday", () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.(ts|tsx)$/.test(entry.name) && /wednesday/i.test(readFileSync(path, "utf8"))) hits.push(path);
      }
    };
    walk(join(process.cwd(), "src"));
    expect(hits).toEqual([]);
  });
});

describe("/all-set stays out of search", () => {
  it("is disallowed in robots.txt", () => {
    const rules = robots().rules;
    const list = Array.isArray(rules) ? rules : [rules];
    expect(list.flatMap((r) => r.disallow ?? [])).toContain("/all-set");
  });

  it("is not in the sitemap", () => {
    expect(sitemap().some((entry) => entry.url.includes("all-set"))).toBe(false);
  });
});
