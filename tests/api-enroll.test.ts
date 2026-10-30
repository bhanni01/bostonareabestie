import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureLogs, freshIp, jsonRequest, rawRequest } from "./helpers";

vi.mock("@/lib/server/store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/store")>();
  return { ...actual, saveLead: vi.fn(async () => {}), saveSignup: vi.fn(async () => {}) };
});

const route = await import("@/app/api/enroll/route");
const { POST } = route;
const store = await import("@/lib/server/store");
const saveLead = vi.mocked(store.saveLead);

const URL = "http://localhost/api/enroll";
const EMAIL = "jordan.secretname@acme-corp.io";

let logs: ReturnType<typeof captureLogs>;
beforeEach(() => {
  saveLead.mockReset();
  saveLead.mockResolvedValue({ created: true });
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
    expect(logs.text()).toContain('"kind":"work"');
    expect(logs.text()).not.toContain("acme-corp.io");
    expect(logs.text()).toContain('"kind":"work"');
  });

  it("drops bad attribution instead of failing", async () => {
    const { res } = await call(jsonRequest(URL, { email: EMAIL, attribution: { a: 1 } }));
    expect(res.status).toBe(200);
    expect(saveLead.mock.calls[0]?.[0].attribution).toEqual({});
  });

  it.each([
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
    expect(text).not.toContain("nope@");
  });

  it("200 on a personal email, logs the kind but not the address", async () => {
    const { res, body, text } = await call(jsonRequest(URL, { email: "jordan.secretname@gmail.com" }));
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true });
    expect(saveLead.mock.calls[0]?.[0]).toMatchObject({ email: "jordan.secretname@gmail.com", domain: "gmail.com" });
    expect(text).not.toContain("jordan.secretname");
    expect(logs.text()).not.toContain("jordan.secretname");
    expect(logs.text()).toContain('"kind":"personal"');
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

  it("honeypot `bestie_hp` returns 200 and stores nothing", async () => {
    const { res, body, text } = await call(jsonRequest(URL, { email: EMAIL, bestie_hp: "Spam LLC" }));
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true });
    expect(saveLead).not.toHaveBeenCalled();
    expectNoPii(text);
  });

  it("an empty or whitespace honeypot is ignored", async () => {
    const { res } = await call(jsonRequest(URL, { email: EMAIL, bestie_hp: "  " }));
    expect(res.status).toBe(200);
    expect(saveLead).toHaveBeenCalledTimes(1);
  });

  it("429 with Retry-After after 5 requests per minute from one IP", async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i++) {
      // Invalid emails still count: the limiter runs before validation.
      const { res } = await call(jsonRequest(URL, { email: "nope@" }, { ip }));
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

  it("off Vercel, keys on the last x-forwarded-for hop (the one our proxy appended)", async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i++) await call(jsonRequest(URL, { email: "" }, { ip: `1.1.1.${i}, ${ip}` }));
    const { res } = await call(jsonRequest(URL, { email: EMAIL }, { ip: `9.9.9.9, ${ip}` }));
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
    saveLead.mockRejectedValueOnce(new store.StoreWriteError("supabase", 400, "23514"));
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

  it("same 200 body for a new and an already-enrolled email, logged as lead_duplicate", async () => {
    const first = await call(jsonRequest(URL, { email: EMAIL }));
    saveLead.mockResolvedValueOnce({ created: false });
    const again = await call(jsonRequest(URL, { email: EMAIL, referrer: "https://evil.example" }));
    expect(again.res.status).toBe(first.res.status);
    expect(again.text).toBe(first.text);
    expect([...again.res.headers.keys()].sort()).toEqual([...first.res.headers.keys()].sort());
    expect(logs.text()).toContain("lead_duplicate");
    expectNoPii(again.text);
  });

  it("503 with Retry-After when Supabase times out or is unreachable", async () => {
    saveLead.mockRejectedValueOnce(new store.StoreWriteError("supabase", undefined, "timeout"));
    const { res, body } = await call(jsonRequest(URL, { email: EMAIL }));
    expect(res.status).toBe(503);
    expect(body).toEqual({ ok: false, reason: "unavailable" });
    expect(res.headers.get("retry-after")).toBe("30");
    expect(logs.text()).toContain('"providerCode":"timeout"');
  });

  it.each(["text/plain; x=application/json", "application/jsonp", "application/json; charset=utf-16", "application/x-json"])(
    "415 for look-alike content-type %j",
    async (contentType) => {
      const { res } = await call(rawRequest(URL, JSON.stringify({ email: EMAIL }), { contentType }));
      expect(res.status).toBe(415);
    },
  );

  it.each(["Application/JSON", "application/json;charset=UTF-8", 'application/json; charset="utf-8"'])(
    "accepts %j",
    async (contentType) => {
      const { res } = await call(rawRequest(URL, JSON.stringify({ email: EMAIL }), { contentType }));
      expect(res.status).toBe(200);
    },
  );

  it("413 for a streamed body with no Content-Length", async () => {
    const chunk = new TextEncoder().encode(" ".repeat(1024));
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent++ < 10) controller.enqueue(chunk);
        else controller.close();
      },
    });
    const req = new Request(URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": freshIp() },
      body: stream,
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    expect(req.headers.get("content-length")).toBeNull();
    const { res } = await call(req);
    expect(res.status).toBe(413);
  });

  it("an own __proto__ key does not pollute and is not stored", async () => {
    const raw = `{"email":"${EMAIL}","attribution":{"__proto__":"x","utm_source":"web"},"__proto__":{"polluted":true}}`;
    const { res } = await call(rawRequest(URL, raw));
    expect(res.status).toBe(200);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    const saved = saveLead.mock.calls[0]?.[0];
    expect(saved?.attribution).toEqual({ utm_source: "web" });
    expect(Object.prototype.hasOwnProperty.call(saved?.attribution, "__proto__")).toBe(false);
  });

  it("strips NUL and broken surrogates from referrer and attribution (Postgres rejects them)", async () => {
    const raw = `{"email":"${EMAIL}","referrer":"https://x.com/\\u0000a\\ud800","attribution":{"utm_source":"we\\u0000b"}}`;
    const { res } = await call(rawRequest(URL, raw));
    expect(res.status).toBe(200);
    const saved = saveLead.mock.calls[0]?.[0];
    expect(saved?.referrer).toBe("https://x.com/ a\ufffd");
    expect(saved?.attribution).toEqual({ utm_source: "we b" });
  });

  it("the old `company` field is no longer a honeypot (autofill made real users look like bots)", async () => {
    const { res } = await call(jsonRequest(URL, { email: EMAIL, company: "Acme" }));
    expect(res.status).toBe(200);
    expect(saveLead).toHaveBeenCalledTimes(1);
  });

  it.each(["GET", "HEAD", "PUT", "PATCH", "DELETE"] as const)("%s returns JSON 405 with Allow: POST", async (method) => {
    const handler = route[method];
    const res = handler(new Request(URL, { method }));
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual({ ok: false, reason: "method_not_allowed" });
  });
});
