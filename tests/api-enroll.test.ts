import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureLogs, freshIp, jsonRequest, rawRequest } from "./helpers";

vi.mock("@/lib/server/store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/store")>();
  return { ...actual, saveLead: vi.fn(async () => {}), saveSignup: vi.fn(async () => {}) };
});

const { POST } = await import("@/app/api/enroll/route");
const store = await import("@/lib/server/store");
const saveLead = vi.mocked(store.saveLead);

const URL = "http://localhost/api/enroll";
const EMAIL = "jordan.secretname@acme-corp.io";

let logs: ReturnType<typeof captureLogs>;
beforeEach(() => {
  saveLead.mockReset();
  saveLead.mockResolvedValue(undefined);
  logs = captureLogs();
});
afterEach(() => logs.restore());

async function call(req: Request) {
  const res = await POST(req);
  const text = await res.text();
  return { res, text, body: JSON.parse(text) as Record<string, unknown> };
}

function expectNoPii(text: string) {
  expect(text).not.toContain(EMAIL);
  expect(text).not.toContain("jordan.secretname");
  expect(logs.text()).not.toContain(EMAIL);
  expect(logs.text()).not.toContain("jordan.secretname");
}

describe("POST /api/enroll", () => {
  it("200 on a valid work email, saves the normalized lead", async () => {
    const { res, body, text } = await call(
      jsonRequest(
        URL,
        { email: `  ${EMAIL.toUpperCase()} `, referrer: " https://x.com ", attribution: { utm_source: "x" } },
        { headers: { "user-agent": "vitest" } },
      ),
    );
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(saveLead).toHaveBeenCalledTimes(1);
    expect(saveLead.mock.calls[0]?.[0]).toMatchObject({
      email: EMAIL,
      domain: "acme-corp.io",
      referrer: "https://x.com",
      attribution: { utm_source: "x" },
      userAgent: "vitest",
    });
    expectNoPii(text);
    expect(logs.text()).toContain("acme-corp.io");
  });

  it("drops bad attribution instead of failing", async () => {
    const { res } = await call(jsonRequest(URL, { email: EMAIL, attribution: { a: 1 } }));
    expect(res.status).toBe(200);
    expect(saveLead.mock.calls[0]?.[0].attribution).toEqual({});
  });

  it.each([
    ["consumer_domain", { email: "jordan@gmail.com" }],
    ["malformed", { email: "nope@" }],
    ["empty", { email: "" }],
    ["empty", {}],
    ["empty", { email: 42 }],
  ])("400 %s", async (reason, payload) => {
    const { res, body, text } = await call(jsonRequest(URL, payload));
    expect(res.status).toBe(400);
    expect(body).toEqual({ ok: false, reason });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(saveLead).not.toHaveBeenCalled();
    expect(text).not.toContain("gmail.com");
  });

  it.each(['{"email":', "", "null", "[]", '"str"', "42"])("400 invalid_json for %j", async (raw) => {
    const { res, body } = await call(rawRequest(URL, raw));
    expect(res.status).toBe(400);
    expect(body).toEqual({ ok: false, reason: "invalid_json" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it.each(["text/plain", "application/x-www-form-urlencoded", "multipart/form-data", null])(
    "415 for content-type %j",
    async (contentType) => {
      const { res, body } = await call(rawRequest(URL, JSON.stringify({ email: EMAIL }), { contentType }));
      expect(res.status).toBe(415);
      expect(body).toEqual({ ok: false, reason: "unsupported_media_type" });
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(saveLead).not.toHaveBeenCalled();
    },
  );

  it("accepts application/json with a charset", async () => {
    const { res } = await call(
      rawRequest(URL, JSON.stringify({ email: EMAIL }), { contentType: "application/json; charset=utf-8" }),
    );
    expect(res.status).toBe(200);
  });

  it("413 when the streamed body is over 4KB", async () => {
    const { res, body } = await call(jsonRequest(URL, { email: EMAIL, pad: "a".repeat(5000) }));
    expect(res.status).toBe(413);
    expect(body).toEqual({ ok: false, reason: "too_large" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(saveLead).not.toHaveBeenCalled();
  });

  it("413 when Content-Length declares more than 4KB", async () => {
    const { res } = await call(
      jsonRequest(URL, { email: EMAIL }, { headers: { "content-length": "999999" } }),
    );
    expect(res.status).toBe(413);
  });

  it("413 counts bytes, not characters", async () => {
    // 1500 three-byte chars = 4500 bytes, under 4096 chars but over 4096 bytes.
    const { res } = await call(jsonRequest(URL, { email: EMAIL, pad: "€".repeat(1500) }));
    expect(res.status).toBe(413);
  });

  it("honeypot `company` returns 200 and stores nothing", async () => {
    const { res, body, text } = await call(jsonRequest(URL, { email: EMAIL, company: "Spam LLC" }));
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true });
    expect(saveLead).not.toHaveBeenCalled();
    expectNoPii(text);
  });

  it("an empty or whitespace honeypot is ignored", async () => {
    const { res } = await call(jsonRequest(URL, { email: EMAIL, company: "  " }));
    expect(res.status).toBe(200);
    expect(saveLead).toHaveBeenCalledTimes(1);
  });

  it("429 with Retry-After after 5 requests per minute from one IP", async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i++) {
      // Invalid emails still count: the limiter runs before validation.
      const { res } = await call(jsonRequest(URL, { email: "x@gmail.com" }, { ip }));
      expect(res.status).toBe(400);
    }
    const { res, body } = await call(jsonRequest(URL, { email: EMAIL }, { ip }));
    expect(res.status).toBe(429);
    expect(body).toEqual({ ok: false, reason: "rate_limited" });
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    expect(Number(res.headers.get("retry-after"))).toBeLessThanOrEqual(60);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(saveLead).not.toHaveBeenCalled();

    const other = await call(jsonRequest(URL, { email: EMAIL }, { ip: freshIp() }));
    expect(other.res.status).toBe(200);
  });

  it("uses the first x-forwarded-for hop as the key", async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i++) await call(jsonRequest(URL, { email: "" }, { ip: `${ip}, 1.1.1.1` }));
    const { res } = await call(jsonRequest(URL, { email: EMAIL }, { ip: `${ip}, 2.2.2.2` }));
    expect(res.status).toBe(429);
  });

  it("503 when no store is configured", async () => {
    saveLead.mockRejectedValueOnce(new store.StoreUnavailableError());
    const { res, body, text } = await call(jsonRequest(URL, { email: EMAIL }));
    expect(res.status).toBe(503);
    expect(body).toEqual({ ok: false, reason: "unavailable" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expectNoPii(text);
  });

  it("500 when the store write fails, logs without PII", async () => {
    saveLead.mockRejectedValueOnce(new store.StoreWriteError("supabase", 500));
    const { res, body, text } = await call(jsonRequest(URL, { email: EMAIL }));
    expect(res.status).toBe(500);
    expect(body).toEqual({ ok: false, reason: "server_error" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(logs.text()).toContain("enroll_save_failed");
    expect(logs.text()).toContain("StoreWriteError");
    expectNoPii(text);
  });

  it("500 on an unexpected error whose message contains the email", async () => {
    saveLead.mockRejectedValueOnce(new Error(`duplicate key for ${EMAIL}`));
    const { res, text } = await call(jsonRequest(URL, { email: EMAIL }));
    expect(res.status).toBe(500);
    expectNoPii(text);
  });
});
