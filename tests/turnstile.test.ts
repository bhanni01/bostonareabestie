import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifyTurnstile } from "@/lib/server/turnstile";
import { TURNSTILE_TOKEN_MAX } from "@/lib/turnstile";
import { captureLogs } from "./helpers";

const SECRET = "0x4AAAAA-real-looking-secret-never-logged";
const TOKEN = "0.tok3n-from-the-widget-never-logged.abc";
const URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

const fetchMock = vi.fn<typeof fetch>();
let logs: ReturnType<typeof captureLogs>;

/** A real-key siteverify answer (test keys answer differently, see below). */
function answer(fields: Record<string, unknown>, status = 200) {
  return Response.json(
    { success: true, "error-codes": [], hostname: "bostonareabestie.com", action: "signup", challenge_ts: "2026-10-30T06:00:00Z", ...fields },
    { status },
  );
}

beforeEach(() => {
  vi.stubEnv("TURNSTILE_SECRET_KEY", SECRET);
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "0x4AAAAA-public-site-key");
  vi.stubEnv("VERCEL_ENV", "");
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(answer({}));
  vi.stubGlobal("fetch", fetchMock);
  logs = captureLogs();
});
afterEach(() => {
  logs.restore();
  // Whatever happened, the token and the secret never reach a log line.
  expect(logs.text()).not.toContain(TOKEN);
  expect(logs.text()).not.toContain(SECRET);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("verifyTurnstile: pass and refuse", () => {
  it("passes a token Cloudflare accepts for the same action", async () => {
    await expect(verifyTurnstile(TOKEN, "signup")).resolves.toEqual({ ok: true });
  });

  it("posts form-encoded secret, token and a fresh idempotency key, and no IP", async () => {
    await verifyTurnstile(TOKEN, "signup");
    await verifyTurnstile(TOKEN, "signup");
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(URL);
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("content-type")).toBe("application/x-www-form-urlencoded");
    const body = new URLSearchParams(String(init?.body));
    expect(body.get("secret")).toBe(SECRET);
    expect(body.get("response")).toBe(TOKEN);
    expect(body.get("idempotency_key")).toMatch(/^[0-9a-f-]{36}$/);
    expect(body.has("remoteip")).toBe(false);
    const second = new URLSearchParams(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(second.get("idempotency_key")).not.toBe(body.get("idempotency_key"));
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("refuses a token minted for another action", async () => {
    fetchMock.mockResolvedValueOnce(answer({ action: "resend" }));
    await expect(verifyTurnstile(TOKEN, "signup")).resolves.toEqual({ ok: false, reason: "rejected" });
    fetchMock.mockResolvedValueOnce(answer({ action: undefined }));
    await expect(verifyTurnstile(TOKEN, "signup")).resolves.toEqual({ ok: false, reason: "rejected" });
    expect(logs.text()).toContain('"why":"action"');
  });

  it.each(["invalid-input-response", "timeout-or-duplicate", "missing-input-response"])(
    "refuses when Cloudflare says %s",
    async (code) => {
      fetchMock.mockResolvedValueOnce(Response.json({ success: false, "error-codes": [code], messages: [] }));
      await expect(verifyTurnstile(TOKEN, "resend")).resolves.toEqual({ ok: false, reason: "rejected" });
      expect(logs.text()).toContain(code);
    },
  );

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["a number", 42],
    ["an object", { token: TOKEN }],
    ["empty", ""],
    ["too long", "a".repeat(TURNSTILE_TOKEN_MAX + 1)],
  ])("refuses a token that is %s without calling Cloudflare", async (_label, token) => {
    await expect(verifyTurnstile(token, "signup")).resolves.toEqual({ ok: false, reason: "missing" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepts a token of exactly the maximum length", async () => {
    await expect(verifyTurnstile("a".repeat(TURNSTILE_TOKEN_MAX), "signup")).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("verifyTurnstile: hostname", () => {
  it("ignores the hostname outside production", async () => {
    fetchMock.mockResolvedValueOnce(answer({ hostname: "someone-else.example" }));
    await expect(verifyTurnstile(TOKEN, "signup")).resolves.toEqual({ ok: true });
  });

  it("accepts the site host and its www. twin in production", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    fetchMock.mockResolvedValueOnce(answer({ hostname: "bostonareabestie.com" }));
    await expect(verifyTurnstile(TOKEN, "signup")).resolves.toEqual({ ok: true });
    fetchMock.mockResolvedValueOnce(answer({ hostname: "WWW.bostonareabestie.com" }));
    await expect(verifyTurnstile(TOKEN, "signup")).resolves.toEqual({ ok: true });
  });

  it("fails open, loudly, on a production hostname mismatch: that is our config, not a bot", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    fetchMock.mockResolvedValueOnce(answer({ hostname: "bostonbestie-preview.vercel.app" }));
    await expect(verifyTurnstile(TOKEN, "signup")).resolves.toEqual({ ok: true, skipped: "misconfigured" });
    expect(logs.text()).toContain('"event":"turnstile_misconfigured"');
    expect(logs.text()).toContain('"why":"hostname"');
  });
});

describe("verifyTurnstile: test keys (as the real siteverify answers them)", () => {
  // Recorded from the real API on 2026-10-30: no action, hostname example.com.
  const testPass = () =>
    Response.json({ success: true, "error-codes": [], hostname: "example.com", metadata: { result_with_testing_key: true } });

  it("passes locally even without an action or our hostname", async () => {
    fetchMock.mockResolvedValueOnce(testPass());
    await expect(verifyTurnstile(TOKEN, "resend")).resolves.toEqual({ ok: true });
  });

  it("fails open but logs misconfigured when a test secret runs in production", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    fetchMock.mockResolvedValueOnce(testPass());
    await expect(verifyTurnstile(TOKEN, "signup")).resolves.toEqual({ ok: true, skipped: "misconfigured" });
    expect(logs.text()).toContain("test_key_in_production");
  });

  it("still refuses what the always-fail test secret refuses", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ success: false, "error-codes": ["invalid-input-response"], metadata: { result_with_testing_key: true } }),
    );
    await expect(verifyTurnstile(TOKEN, "signup")).resolves.toEqual({ ok: false, reason: "rejected" });
  });
});

describe("verifyTurnstile: fail open, never throw", () => {
  it.each(["", "   "])("skips with no network call when the secret is %j", async (secret) => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", secret);
    await expect(verifyTurnstile(undefined, "signup")).resolves.toEqual({ ok: true, skipped: "unconfigured" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logs.text()).toContain("turnstile_unconfigured");
  });

  it("skips, even with a secret, when this build has no site key: the forms can't get tokens", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    await expect(verifyTurnstile(undefined, "signup")).resolves.toEqual({ ok: true, skipped: "unconfigured" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logs.text()).toContain('"secret":true');
  });

  it("fails open when siteverify doesn't answer within the timeout", async () => {
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => realTimeout(20));
    fetchMock.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
        }),
    );
    await expect(verifyTurnstile(TOKEN, "signup")).resolves.toEqual({ ok: true, skipped: "unavailable" });
    expect(timeoutSpy).toHaveBeenCalledWith(5000);
    expect(logs.text()).toContain('"kind":"timeout"');
  });

  it("fails open on a network error", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(verifyTurnstile(TOKEN, "signup")).resolves.toEqual({ ok: true, skipped: "unavailable" });
    expect(logs.text()).toContain('"kind":"network"');
  });

  it("fails open on a fetch that throws synchronously", async () => {
    fetchMock.mockImplementationOnce(() => {
      throw new Error("boom");
    });
    await expect(verifyTurnstile(TOKEN, "signup")).resolves.toEqual({ ok: true, skipped: "unavailable" });
  });

  it.each([
    ["a 500 with an HTML page", () => new Response("<html>oops</html>", { status: 500 })],
    ["a 200 that isn't JSON", () => new Response("not json", { status: 200 })],
    ["a JSON array", () => Response.json([])],
    ["JSON without success", () => Response.json({ hostname: "x" })],
    ["a 502 with a JSON error", () => Response.json({ success: false, "error-codes": [] }, { status: 502 })],
    ["internal-error", () => Response.json({ success: false, "error-codes": ["internal-error"] })],
    ["bad-request", () => Response.json({ success: false, "error-codes": ["bad-request"] })],
  ])("fails open on %s", async (_label, make) => {
    fetchMock.mockResolvedValueOnce(make());
    await expect(verifyTurnstile(TOKEN, "resend")).resolves.toEqual({ ok: true, skipped: "unavailable" });
    expect(logs.text()).toContain("turnstile_unavailable");
  });

  it.each(["invalid-input-secret", "missing-input-secret"])("fails open as misconfigured on %s (sent as HTTP 400)", async (code) => {
    // Recorded from the real API: a junk secret is HTTP 400 with invalid-input-secret.
    fetchMock.mockResolvedValueOnce(Response.json({ success: false, "error-codes": [code], messages: [] }, { status: 400 }));
    await expect(verifyTurnstile(TOKEN, "signup")).resolves.toEqual({ ok: true, skipped: "misconfigured" });
    expect(logs.text()).toContain("turnstile_misconfigured");
  });

  it("keeps only code-shaped strings from Cloudflare's error codes in the logs", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ success: false, "error-codes": ["invalid-input-response", `x ${"y".repeat(80)}`, 7] }),
    );
    await verifyTurnstile(TOKEN, "signup");
    const line = logs.lines.find((l) => l.includes("turnstile_rejected")) ?? "";
    expect(JSON.parse(line).codes).toEqual(["invalid-input-response"]);
  });
});
