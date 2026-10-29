import "server-only";

// In-memory sliding-window rate limiter.
//
// This only works per server instance: each serverless instance or Node
// process keeps its own counters. For multi-instance production, swap in a
// shared store (Upstash Redis, Redis, etc.) that implements the same
// `RateLimiter` interface, and keep the routes unchanged.

export type RateLimitResult =
  | { ok: true; remaining: number }
  | { ok: false; retryAfterSeconds: number };

export interface RateLimiter {
  check(key: string): Promise<RateLimitResult>;
}

type Options = {
  limit: number;
  windowMs: number;
  /** Max tracked keys. The least recently touched key is evicted past this. */
  maxKeys?: number;
};

export function createMemoryRateLimiter({
  limit,
  windowMs,
  maxKeys = 10_000,
}: Options): RateLimiter {
  // Map keeps insertion order, so re-inserting on every hit makes the first
  // entry the least recently used one.
  const hits = new Map<string, number[]>();

  return {
    async check(key) {
      const now = Date.now();
      const cutoff = now - windowMs;
      const recent = (hits.get(key) ?? []).filter((t) => t > cutoff);
      hits.delete(key);

      if (recent.length >= limit) {
        hits.set(key, recent);
        const oldest = recent[0] ?? now;
        const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
        return { ok: false, retryAfterSeconds };
      }

      recent.push(now);
      hits.set(key, recent);

      while (hits.size > maxKeys) {
        const lru = hits.keys().next().value;
        if (lru === undefined) break;
        hits.delete(lru);
      }

      return { ok: true, remaining: limit - recent.length };
    },
  };
}

const MINUTE = 60_000;

export const enrollLimiter = createMemoryRateLimiter({ limit: 5, windowMs: MINUTE });
export const signupLimiter = createMemoryRateLimiter({ limit: 3, windowMs: MINUTE });
// Confirm clicks. Tokens have 256 bits, so this is about load, not guessing.
export const verifyLimiter = createMemoryRateLimiter({ limit: 10, windowMs: MINUTE });
// "send me a new link". The per-email cap (3/hour) lives in SQL; this one is per IP.
export const resendLimiter = createMemoryRateLimiter({ limit: 3, windowMs: MINUTE });
// Face check (/api/face-check/*). Every request runs the face models, so these are about CPU.
// Per IP, shared by the three routes: a full check is about 3 photos + 2 challenges + 2 selfies.
export const faceIpLimiter = createMemoryRateLimiter({ limit: 20, windowMs: MINUTE });
// Per face-check token (keyed by its hash), per route.
export const faceTokenLimiter = createMemoryRateLimiter({ limit: 30, windowMs: 60 * MINUTE });

export function rateLimitKey(route: string, ip: string): string {
  return `${route}:${ip}`;
}
