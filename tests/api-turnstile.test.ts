import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bestieTypes, neighborhoods } from "@/content/landing";
import { captureLogs, chatAnswers, freshIp, jsonRequest } from "./helpers";

// The bot check wired into the two routes that send email, with the real verifyTurnstile and
// only Cloudflare's siteverify mocked (answers shaped like the real ones recorded in
// .claude/ralph/turnstile/progress.md).

const pending = vi.hoisted(() => [] as Array<() => unknown>);
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void pending.push(fn) }));
vi.mock("@/lib/server/verification", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/verification")>();
  return {
    ...actual,
    issueVerification: vi.fn(async () => "sent"),
    reissueSignupVerification: vi.fn(async () => "sent"),
    // The old insert-then-verify flow, so these tests keep checking saveSignup.
    startSignupVerification: vi.fn(async () => ({ kind: "legacy" })),
  };
});
vi.mock("@/lib/server/store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/store")>();
  return { ...actual, saveSignup: vi.fn(async () => ({ created: true })) };
});

const signupRoute = await import("@/app/api/signup/route");
const resendRoute = await import("@/app/api/verify/resend/route");
const store = await import("@/lib/server/store");
const saveSignup = vi.mocked(store.saveSignup);
const { issueVerification } = await import("@/lib/server/verification");
const issueMock = vi.mocked(issueVerification);

const SIGNUP_URL = "http://localhost/api/signup";
const RESEND_URL = "http://localhost/api/verify/resend";
const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const EMAIL = "jordan.secretname@gmail.com";
const TOKEN = "0.widget-token-for-tests";

const validSignup = () => ({
  firstName: "Jordan",
  email: EMAIL,
  phone: "(617) 555-0142",
  meet: "everyone",
  neighborhood: neighborhoods[0],
  bestieTypes: [bestieTypes.items[0], bestieTypes.items[1]],
  saturday: "long run, then brunch",
  ...chatAnswers(),
  smsConsent: true,
});

type Verdict = "pass" | "pass_wrong_action" | "reject" | "down";
let verdict: Verdict;
const fetchMock = vi.fn<typeof fetch>();
let logs: ReturnType<typeof captureLogs>;

beforeEach(() => {
  vi.stubEnv("TURNSTILE_SECRET_KEY", "0x4AAAA-test-secret");
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "0x4AAAA-public-site-key");
  vi.stubEnv("VERCEL_ENV", "");
  verdict = "pass";
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input, init) => {
    if (String(input) !== SITEVERIFY) throw new Error(`unexpected fetch ${String(input)}`);
    const action = new URLSearchParams(String(init?.body)).get("response")?.startsWith(TOKEN) ? currentAction : "other";
    if (verdict === "down") throw new TypeError("fetch failed");
    if (verdict === "reject") return Response.json({ success: false, "error-codes": ["invalid-input-response"] });
    return Response.json({
      success: true,
      "error-codes": [],
      hostname: "bostonareabestie.com",
      action: verdict === "pass_wrong_action" ? "somewhere_else" : action,
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  pending.length = 0;
  saveSignup.mockClear();
  issueMock.mockClear();
  logs = captureLogs();
});
afterEach(() => {
  logs.restore();
  expect(logs.text()).not.toContain(TOKEN);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** The action Cloudflare reports back for TOKEN: whichever route the test is calling. */
let currentAction = "signup";

async function signup(body: Record<string, unknown>, ip = freshIp()) {
  currentAction = "signup";
  const res = await signupRoute.POST(jsonRequest(SIGNUP_URL, body, { ip }));
  const text = await res.text();
  await Promise.all(pending.splice(0).map((fn) => fn()));
  return { res, text, body: JSON.parse(text) as Record<string, unknown> };
}

async function resend(body: Record<string, unknown>, ip = freshIp()) {
  currentAction = "resend";
  const res = await resendRoute.POST(jsonRequest(RESEND_URL, body, { ip }));
  const text = await res.text();
  await Promise.all(pending.splice(0).map((fn) => fn()));
  return { res, text, body: JSON.parse(text) as Record<string, unknown> };
}

const siteverifyCalls = () => fetchMock.mock.calls.filter(([u]) => String(u) === SITEVERIFY).length;

describe("POST /api/signup with Turnstile", () => {
  it("saves and emails when Cloudflare accepts the token", async () => {
    const { res, body } = await signup({ ...validSignup(), turnstileToken: TOKEN });
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true, handle: expect.any(String) });
    expect(siteverifyCalls()).toBe(1);
    expect(saveSignup).toHaveBeenCalledTimes(1);
    expect(issueMock).toHaveBeenCalledWith(EMAIL);
  });

  it.each([
    ["Cloudflare rejects the token", "reject", TOKEN],
    ["the token was minted for another action", "pass_wrong_action", TOKEN],
    ["the token is missing", "pass", undefined],
  ] as const)("403 bot_check, nothing saved or sent, when %s", async (_label, v, token) => {
    verdict = v;
    const { res, body } = await signup({ ...validSignup(), turnstileToken: token });
    expect(res.status).toBe(403);
    expect(body).toEqual({ ok: false, reason: "bot_check" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(saveSignup).not.toHaveBeenCalled();
    expect(issueMock).not.toHaveBeenCalled();
  });

  it("goes through when Cloudflare is down: the bot check never blocks on our side", async () => {
    verdict = "down";
    const { res } = await signup({ ...validSignup(), turnstileToken: TOKEN });
    expect(res.status).toBe(200);
    expect(saveSignup).toHaveBeenCalledTimes(1);
    expect(logs.text()).toContain("turnstile_unavailable");
  });

  it("never calls Cloudflare for a honeypot hit, an invalid body or a rate-limited request", async () => {
    await signup({ ...validSignup(), turnstileToken: TOKEN, bestie_hp: "bot" });
    await signup({ ...validSignup(), firstName: "", turnstileToken: TOKEN });
    expect(siteverifyCalls()).toBe(0);

    const ip = freshIp();
    for (let i = 0; i < 3; i++) await signup({ ...validSignup(), turnstileToken: TOKEN }, ip);
    const limited = await signup({ ...validSignup(), turnstileToken: TOKEN }, ip);
    expect(limited.res.status).toBe(429);
    expect(siteverifyCalls()).toBe(3);
  });
});

describe("POST /api/verify/resend with Turnstile", () => {
  it("emails a link when Cloudflare accepts the token", async () => {
    const { res, body } = await resend({ email: EMAIL, turnstileToken: TOKEN });
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true });
    expect(issueMock).toHaveBeenCalledWith(EMAIL);
  });

  it("403 bot_check before reading the email, so it reveals nothing about who signed up", async () => {
    verdict = "reject";
    const a = await resend({ email: EMAIL, turnstileToken: TOKEN });
    const b = await resend({ email: "not an email", turnstileToken: TOKEN });
    expect([a.res.status, b.res.status]).toEqual([403, 403]);
    expect(a.text).toBe(b.text);
    expect(issueMock).not.toHaveBeenCalled();
  });

  it("refuses a signup token replayed on resend", async () => {
    // Cloudflare reports the action the widget was rendered with.
    currentAction = "signup";
    const res = await resendRoute.POST(jsonRequest(RESEND_URL, { email: EMAIL, turnstileToken: TOKEN }));
    expect(res.status).toBe(403);
  });

  it("with a good token, still answers the same 200 for known, unknown and invalid emails", async () => {
    const texts = [];
    for (const email of [EMAIL, "someone.else@acme.io", "nope@"]) {
      const r = await resend({ email, turnstileToken: TOKEN });
      expect(r.res.status).toBe(200);
      texts.push(r.text);
    }
    expect(new Set(texts).size).toBe(1);
    expect(issueMock).toHaveBeenCalledTimes(2);
  });

  it("never calls Cloudflare for a honeypot hit or a rate-limited request", async () => {
    await resend({ email: EMAIL, turnstileToken: TOKEN, bestie_hp: "bot" });
    expect(siteverifyCalls()).toBe(0);
    const ip = freshIp();
    for (let i = 0; i < 3; i++) await resend({ email: EMAIL, turnstileToken: TOKEN }, ip);
    expect((await resend({ email: EMAIL, turnstileToken: TOKEN }, ip)).res.status).toBe(429);
    expect(siteverifyCalls()).toBe(3);
  });

  it("accepts a 3.5 KB body (a long token fits) and refuses 5 KB with 413", async () => {
    const longToken = TOKEN + "t".repeat(2048 - TOKEN.length);
    const payload = { email: EMAIL, turnstileToken: longToken, pad: "p".repeat(1400) };
    expect(JSON.stringify(payload).length).toBeGreaterThan(3500);
    const ok = await resend(payload);
    expect(ok.res.status).toBe(200);
    expect(issueMock).toHaveBeenCalledWith(EMAIL);
    const big = await resend({ email: EMAIL, turnstileToken: TOKEN, pad: "p".repeat(5000) });
    expect(big.res.status).toBe(413);
  });

  it("goes through when Cloudflare is down", async () => {
    verdict = "down";
    const { res } = await resend({ email: EMAIL, turnstileToken: TOKEN });
    expect(res.status).toBe(200);
    expect(issueMock).toHaveBeenCalledWith(EMAIL);
  });

  it.each(["TURNSTILE_SECRET_KEY", "NEXT_PUBLIC_TURNSTILE_SITE_KEY"])("skips the check entirely when %s is missing", async (name) => {
    vi.stubEnv(name, "");
    const { res } = await resend({ email: EMAIL });
    expect(res.status).toBe(200);
    expect(siteverifyCalls()).toBe(0);
  });
});
