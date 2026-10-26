import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryRateLimiter, rateLimitKey } from "@/lib/server/rate-limit";

describe("createMemoryRateLimiter", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows `limit` hits, then blocks with Retry-After", async () => {
    const rl = createMemoryRateLimiter({ limit: 3, windowMs: 60_000 });
    expect(await rl.check("a")).toEqual({ ok: true, remaining: 2 });
    expect(await rl.check("a")).toEqual({ ok: true, remaining: 1 });
    expect(await rl.check("a")).toEqual({ ok: true, remaining: 0 });
    expect(await rl.check("a")).toEqual({ ok: false, retryAfterSeconds: 60 });
  });

  it("blocked hits do not extend the window", async () => {
    const rl = createMemoryRateLimiter({ limit: 1, windowMs: 60_000 });
    await rl.check("a");
    vi.advanceTimersByTime(30_000);
    expect(await rl.check("a")).toEqual({ ok: false, retryAfterSeconds: 30 });
    vi.advanceTimersByTime(30_001);
    expect((await rl.check("a")).ok).toBe(true);
  });

  it("slides: old hits expire one by one", async () => {
    const rl = createMemoryRateLimiter({ limit: 2, windowMs: 10_000 });
    await rl.check("a"); // t=0
    vi.advanceTimersByTime(5_000);
    await rl.check("a"); // t=5s
    expect((await rl.check("a")).ok).toBe(false);

    vi.advanceTimersByTime(5_001); // t=10.001s: first hit expired, second still in window
    expect(await rl.check("a")).toEqual({ ok: true, remaining: 0 });
    const blocked = await rl.check("a");
    expect(blocked).toEqual({ ok: false, retryAfterSeconds: 5 });
  });

  it("Retry-After is at least 1 second", async () => {
    const rl = createMemoryRateLimiter({ limit: 1, windowMs: 1_000 });
    await rl.check("a");
    vi.advanceTimersByTime(999);
    expect(await rl.check("a")).toEqual({ ok: false, retryAfterSeconds: 1 });
  });

  it("keys are independent", async () => {
    const rl = createMemoryRateLimiter({ limit: 1, windowMs: 60_000 });
    expect((await rl.check("a")).ok).toBe(true);
    expect((await rl.check("a")).ok).toBe(false);
    expect((await rl.check("b")).ok).toBe(true);
    expect((await rl.check("b")).ok).toBe(false);
  });

  it("evicts the least recently used key past maxKeys", async () => {
    const rl = createMemoryRateLimiter({ limit: 1, windowMs: 60_000, maxKeys: 2 });
    await rl.check("a");
    await rl.check("b");
    await rl.check("a"); // blocked, but touches "a" so "b" becomes LRU
    await rl.check("c"); // evicts "b"
    expect((await rl.check("b")).ok).toBe(true); // forgotten, so allowed again (evicts "a")
    expect((await rl.check("c")).ok).toBe(false); // still tracked
  });

  it("never tracks more than maxKeys", async () => {
    const rl = createMemoryRateLimiter({ limit: 1, windowMs: 60_000, maxKeys: 100 });
    for (let i = 0; i < 1_000; i++) await rl.check(`k${i}`);
    // The 100 most recent keys are still blocked; older ones were evicted.
    expect((await rl.check("k999")).ok).toBe(false);
    expect((await rl.check("k900")).ok).toBe(false);
    expect((await rl.check("k0")).ok).toBe(true);
  });
});

describe("rateLimitKey", () => {
  it("namespaces by route", () => {
    expect(rateLimitKey("enroll", "1.2.3.4")).toBe("enroll:1.2.3.4");
    expect(rateLimitKey("signup", "1.2.3.4")).not.toBe(rateLimitKey("enroll", "1.2.3.4"));
  });
});
