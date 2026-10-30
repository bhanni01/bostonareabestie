import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureLogs, freshIp, jsonRequest, rawRequest } from "./helpers";

const pending = vi.hoisted(() => [] as Array<() => unknown>);
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void pending.push(fn) }));
vi.mock("@/lib/server/verification", () => ({
  issueVerification: vi.fn(async () => "sent"),
  reissueSignupVerification: vi.fn(async () => "sent"),
}));

const route = await import("@/app/api/verify/resend/route");
const { POST } = route;
const { issueVerification, reissueSignupVerification } = await import("@/lib/server/verification");
const issueMock = vi.mocked(issueVerification);
const reissueMock = vi.mocked(reissueSignupVerification);
const HANDLE = "h".repeat(43);

const URL = "http://localhost/api/verify/resend";
const EMAIL = "jordan.secretname@acme-corp.io";
let logs: ReturnType<typeof captureLogs>;

beforeEach(() => {
  pending.length = 0;
  issueMock.mockClear();
  reissueMock.mockClear();
  logs = captureLogs();
});
afterEach(() => logs.restore());

async function call(req: Request) {
  const res = await POST(req);
  const text = await res.text();
  await Promise.all(pending.splice(0).map((fn) => fn()));
  return { res, text, body: JSON.parse(text) as Record<string, unknown> };
}

describe("POST /api/verify/resend", () => {
  it("200 and issues a link after the response for a valid email", async () => {
    const { res, body, text } = await call(jsonRequest(URL, { email: `  ${EMAIL.toUpperCase()} ` }));
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(issueMock).toHaveBeenCalledWith(EMAIL);
    expect(text).not.toContain("jordan");
    expect(logs.text()).not.toContain(EMAIL);
    expect(logs.text()).toContain('"by":"email","kind":"work"');
  });

  it("a handle resends the same answers after the response, never by email", async () => {
    const res = await POST(jsonRequest(URL, { handle: HANDLE, email: EMAIL }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(reissueMock).not.toHaveBeenCalled();
    await Promise.all(pending.splice(0).map((fn) => fn()));
    expect(reissueMock).toHaveBeenCalledWith(HANDLE);
    expect(issueMock).not.toHaveBeenCalled();
    expect(logs.text()).not.toContain(HANDLE);
  });

  it("a badly shaped handle falls back to the email path", async () => {
    const { res } = await call(jsonRequest(URL, { handle: "short", email: EMAIL }));
    expect(res.status).toBe(200);
    expect(reissueMock).not.toHaveBeenCalled();
    expect(issueMock).toHaveBeenCalledWith(EMAIL);
  });

  it("same 200 for invalid and missing emails, without issuing", async () => {
    const valid = await call(jsonRequest(URL, { email: EMAIL }));
    issueMock.mockClear();
    for (const payload of [{ email: "nope@" }, { email: "jordan@" }, {}, { email: 42 }]) {
      const r = await call(jsonRequest(URL, payload));
      expect(r.res.status).toBe(200);
      expect(r.text).toBe(valid.text);
    }
    expect(issueMock).not.toHaveBeenCalled();
  });

  it("honeypot: same 200, nothing issued, not rate counted", async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i++) {
      const { res, body } = await call(jsonRequest(URL, { email: EMAIL, bestie_hp: "spam llc" }, { ip }));
      expect(res.status).toBe(200);
      expect(body).toEqual({ ok: true });
    }
    expect(issueMock).not.toHaveBeenCalled();
    expect((await call(jsonRequest(URL, { email: EMAIL }, { ip }))).res.status).toBe(200);
  });

  it("429 with Retry-After on the 4th request a minute from one IP", async () => {
    const ip = freshIp();
    for (let i = 0; i < 3; i++) expect((await call(jsonRequest(URL, { email: EMAIL }, { ip }))).res.status).toBe(200);
    const { res, body } = await call(jsonRequest(URL, { email: EMAIL }, { ip }));
    expect(res.status).toBe(429);
    expect(body).toEqual({ ok: false, reason: "rate_limited" });
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    expect(issueMock).toHaveBeenCalledTimes(3);
  });

  it("415 / 400 / 413 for malformed requests", async () => {
    expect((await call(rawRequest(URL, JSON.stringify({ email: EMAIL }), { contentType: "text/plain" }))).res.status).toBe(415);
    expect((await call(rawRequest(URL, '{"email":'))).res.status).toBe(400);
    expect((await call(rawRequest(URL, "null"))).res.status).toBe(400);
    expect((await call(jsonRequest(URL, { email: EMAIL, pad: "a".repeat(5000) }))).res.status).toBe(413);
    expect(issueMock).not.toHaveBeenCalled();
  });

  it.each(["GET", "HEAD", "PUT", "PATCH", "DELETE"] as const)("%s is a JSON 405", async (method) => {
    const res = route[method](new Request(URL, { method }));
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });
});
