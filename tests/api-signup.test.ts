import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bestieTypes, neighborhoods } from "@/content/landing";
import { captureLogs, chatAnswers, freshIp, jsonRequest, rawRequest } from "./helpers";

const pending = vi.hoisted(() => [] as Array<() => unknown>);
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void pending.push(fn) }));
vi.mock("@/lib/server/verification", () => ({ issueVerification: vi.fn(async () => "sent") }));

vi.mock("@/lib/server/store", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/server/store")>();
  return { ...actual, saveLead: vi.fn(async () => {}), saveSignup: vi.fn(async () => {}) };
});

const route = await import("@/app/api/signup/route");
const { POST } = route;
const store = await import("@/lib/server/store");
const saveSignup = vi.mocked(store.saveSignup);
const { issueVerification } = await import("@/lib/server/verification");
const issueMock = vi.mocked(issueVerification);

const URL = "http://localhost/api/signup";
const EMAIL = "jordan.secretname@acme-corp.io";
const PHONE_DIGITS = "6175550142";

const valid = () => ({
  firstName: "Jordan",
  email: EMAIL,
  phone: "(617) 555-0142",
  meet: "everyone",
  neighborhood: neighborhoods[0],
  bestieTypes: [bestieTypes.items[0], bestieTypes.items[1]],
  saturday: "long run, then brunch",
  ...chatAnswers(),
  smsConsent: true,
  attribution: { utm_source: "web" },
});

const REQUIRED = [
  "ageMin",
  "availability",
  "bestieTypes",
  "birthDate",
  "email",
  "firstName",
  "gender",
  "hangSize",
  "interests",
  "meet",
  "neighborhood",
  "openToOtherStages",
  "phone",
  "pronouns",
  "smsConsent",
  "socialBattery",
  "tenure",
  "travel",
];

let logs: ReturnType<typeof captureLogs>;
beforeEach(() => {
  saveSignup.mockReset();
  saveSignup.mockResolvedValue({ created: true });
  pending.length = 0;
  issueMock.mockClear();
  logs = captureLogs();
});
afterEach(() => logs.restore());

async function call(req: Request) {
  const res = await POST(req);
  const text = await res.text();
  await Promise.all(pending.splice(0).map((fn) => fn()));
  return { res, text, body: JSON.parse(text) as Record<string, unknown> };
}

function expectNoPii(text: string) {
  for (const s of [EMAIL, "jordan.secretname", PHONE_DIGITS, "+1" + PHONE_DIGITS, "555-0142"]) {
    expect(text).not.toContain(s);
    expect(logs.text()).not.toContain(s);
  }
}

describe("POST /api/signup", () => {
  it("200 on a valid payload, saves normalized data", async () => {
    const { res, body, text } = await call(
      jsonRequest(URL, valid(), { headers: { "user-agent": "vitest" } }),
    );
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(saveSignup).toHaveBeenCalledTimes(1);
    expect(saveSignup.mock.calls[0]?.[0]).toMatchObject({
      email: EMAIL,
      domain: "acme-corp.io",
      phone: "+16175550142",
      birthDate: "1996-04-12",
      ageMin: 24,
      ageMax: 34,
      interests: ["red sox", "live music", "dogs"],
      availability: ["weekday_evenings", "weekend_mornings"],
      ageConfirmed: true,
      userAgent: "vitest",
      attribution: { utm_source: "web" },
    });
    expectNoPii(text);
  });

  it("saves the life stage a work email implies, ignoring the client's", async () => {
    const { res } = await call(jsonRequest(URL, { ...valid(), lifeStage: "other", openToOtherStages: false }));
    expect(res.status).toBe(200);
    expect(saveSignup.mock.calls[0]?.[0]).toMatchObject({
      emailKind: "work",
      lifeStage: "professional",
      openToOtherStages: false,
    });
  });

  it("accepts a personal inbox with the life stage it picked", async () => {
    const { res } = await call(jsonRequest(URL, { ...valid(), email: "jordan@gmail.com", lifeStage: "other" }));
    expect(res.status).toBe(200);
    expect(saveSignup.mock.calls[0]?.[0]).toMatchObject({
      email: "jordan@gmail.com",
      emailKind: "personal",
      lifeStage: "other",
      openToOtherStages: true,
    });
  });

  it.each([
    ["firstName", { firstName: "" }],
    ["lifeStage", { email: "jordan@gmail.com", lifeStage: "" }],
    ["lifeStage", { email: "jordan@harvard.edu", lifeStage: "other" }],
    ["openToOtherStages", { openToOtherStages: "yes" }],
    ["email", { email: "nope@" }],
    ["phone", { phone: "555-0100" }],
    ["phone", { phone: "" }],
    ["meet", { meet: "dogs" }],
    ["neighborhood", { neighborhood: "manhattan" }],
    ["bestieTypes", { bestieTypes: [] }],
    ["bestieTypes", { bestieTypes: ["unknown"] }],
    ["bestieTypes", { bestieTypes: bestieTypes.items.slice(0, 6) }],
    ["saturday", { saturday: "a".repeat(281) }],
    ["birthDate", { birthDate: "2015-06-01" }],
    ["birthDate", { birthDate: "04/12/1996" }],
    ["travel", { travel: "boat" }],
    ["lifeNow", { lifeNow: ["astronaut"] }],
    ["ageMin", { ageMin: 40, ageMax: 30 }],
    ["interests", { interests: ["dogs"] }],
    ["availability", { availability: [] }],
    ["hangSize", { hangSize: "" }],
    ["icebreaker", { icebreaker: "a".repeat(141) }],
    ["smsConsent", { smsConsent: "yes" }],
  ])("400 with errors.%s", async (field, patch) => {
    const { res, body, text } = await call(jsonRequest(URL, { ...valid(), ...patch }));
    expect(res.status).toBe(400);
    expect(body.ok).toBe(false);
    const errors = body.errors as Record<string, string>;
    expect(Object.keys(errors)).toEqual([field]);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(saveSignup).not.toHaveBeenCalled();
    expectNoPii(text);
  });

  it("400 with every required field for an empty object", async () => {
    const { res, body } = await call(jsonRequest(URL, {}));
    expect(res.status).toBe(400);
    expect(Object.keys(body.errors as object).sort()).toEqual(REQUIRED);
  });

  it.each(['{"email":', "", "null", "[]", '"x"'])("400 invalid_json for %j", async (raw) => {
    const { res, body } = await call(rawRequest(URL, raw));
    expect(res.status).toBe(400);
    expect(body).toEqual({ ok: false, reason: "invalid_json" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it.each(["text/plain", "application/x-www-form-urlencoded", null])("415 for %j", async (contentType) => {
    const { res, body } = await call(rawRequest(URL, JSON.stringify(valid()), { contentType }));
    expect(res.status).toBe(415);
    expect(body).toEqual({ ok: false, reason: "unsupported_media_type" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("413 over 12KB", async () => {
    const { res, body } = await call(jsonRequest(URL, { ...valid(), pad: "a".repeat(13000) }));
    expect(res.status).toBe(413);
    expect(body).toEqual({ ok: false, reason: "too_large" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(saveSignup).not.toHaveBeenCalled();
  });

  it("a max-size legit payload fits under 12KB", async () => {
    const attribution = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`key_${i}`, "a".repeat(200)]));
    const payload = {
      ...valid(),
      firstName: "a".repeat(40),
      bestieTypes: bestieTypes.items.slice(0, 5),
      saturday: "😀".repeat(280),
      icebreaker: "😀".repeat(140),
      // 20 distinct interests of 32 code points each (a letter plus 31 emoji).
      interests: Array.from({ length: 20 }, (_, i) => `${String.fromCharCode(97 + i)}${"😀".repeat(31)}`),
      lifeNow: ["new_job", "new_grad", "remote", "new_parent", "recently_single", "career_change"],
      availability: ["weekday_mornings", "weekday_evenings", "weekend_mornings", "weekend_afternoons", "weekend_nights", "varies"],
      attribution,
    };
    expect(new TextEncoder().encode(JSON.stringify(payload)).length).toBeLessThan(12 * 1024);
    const { res } = await call(jsonRequest(URL, payload));
    expect(res.status).toBe(200);
  });

  it("honeypot `bestie_hp` returns 200 and stores nothing", async () => {
    const { res, body, text } = await call(jsonRequest(URL, { ...valid(), bestie_hp: "Spam LLC" }));
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true });
    expect(saveSignup).not.toHaveBeenCalled();
    expectNoPii(text);
  });

  it("429 with Retry-After after 3 valid signups per minute from one IP", async () => {
    const ip = freshIp();
    for (let i = 0; i < 3; i++) {
      const { res } = await call(jsonRequest(URL, valid(), { ip }));
      expect(res.status).toBe(200);
    }
    const { res, body } = await call(jsonRequest(URL, valid(), { ip }));
    expect(res.status).toBe(429);
    expect(body).toEqual({ ok: false, reason: "rate_limited" });
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(saveSignup).toHaveBeenCalledTimes(3);
  });

  it("validation errors do not count against the limit", async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i++) {
      const { res } = await call(jsonRequest(URL, { ...valid(), phone: "nope" }, { ip }));
      expect(res.status).toBe(400);
    }
    const { res } = await call(jsonRequest(URL, valid(), { ip }));
    expect(res.status).toBe(200);
  });

  it("503 when no store is configured", async () => {
    saveSignup.mockRejectedValueOnce(new store.StoreUnavailableError());
    const { res, body, text } = await call(jsonRequest(URL, valid()));
    expect(res.status).toBe(503);
    expect(body).toEqual({ ok: false, reason: "unavailable" });
    expectNoPii(text);
  });

  it("500 on StoreWriteError, logs without PII", async () => {
    saveSignup.mockRejectedValueOnce(new store.StoreWriteError("webhook", 401));
    const { res, body, text } = await call(jsonRequest(URL, valid()));
    expect(res.status).toBe(500);
    expect(body).toEqual({ ok: false, reason: "server_error" });
    expect(logs.text()).toContain("signup_save_failed");
    expectNoPii(text);
  });

  it("500 on an unexpected error whose message contains PII", async () => {
    saveSignup.mockRejectedValueOnce(new Error(`dup ${EMAIL} +1${PHONE_DIGITS}`));
    const { res, text } = await call(jsonRequest(URL, valid()));
    expect(res.status).toBe(500);
    expectNoPii(text);
  });

  it("same 200 for an existing email; the stored profile is not overwritten", async () => {
    const first = await call(jsonRequest(URL, valid()));
    // The store reports the email already existed (insert ignored).
    saveSignup.mockResolvedValueOnce({ created: false });
    const attacker = await call(
      jsonRequest(URL, { ...valid(), firstName: "Mallory", phone: "(212) 555-0199" }),
    );
    expect(attacker.res.status).toBe(200);
    expect(attacker.text).toBe(first.text);
    expect([...attacker.res.headers.keys()].sort()).toEqual([...first.res.headers.keys()].sort());
    expect(logs.text()).toContain("signup_duplicate");
    expectNoPii(attacker.text);
  });

  it("503 with Retry-After when Supabase is unreachable", async () => {
    saveSignup.mockRejectedValueOnce(new store.StoreWriteError("supabase", undefined, "network"));
    const { res, body } = await call(jsonRequest(URL, valid()));
    expect(res.status).toBe(503);
    expect(body).toEqual({ ok: false, reason: "unavailable" });
    expect(res.headers.get("retry-after")).toBe("30");
  });

  it("saves a saturday answer with NUL/control chars stripped (Postgres would reject NUL)", async () => {
    const { res } = await call(jsonRequest(URL, { ...valid(), saturday: "run\u0000 then\r\nbrunch\u0007 ☕" }));
    expect(res.status).toBe(200);
    expect(saveSignup.mock.calls[0]?.[0].saturday).toBe("run then\nbrunch ☕");
  });

  it("accepts 280 emoji (280 code points, like Postgres char_length), rejects 281", async () => {
    expect((await call(jsonRequest(URL, { ...valid(), saturday: "😀".repeat(280) }))).res.status).toBe(200);
    const over = await call(jsonRequest(URL, { ...valid(), saturday: "😀".repeat(281) }));
    expect(over.res.status).toBe(400);
    expect(Object.keys(over.body.errors as object)).toEqual(["saturday"]);
  });

  it("drops oversized attribution instead of blocking the signup", async () => {
    const { res } = await call(jsonRequest(URL, { ...valid(), attribution: { fbclid: "a".repeat(500) } }));
    expect(res.status).toBe(200);
    expect(saveSignup.mock.calls[0]?.[0].attribution).toBeUndefined();
  });

  it("schedules a verification email for new and duplicate signups alike", async () => {
    await call(jsonRequest(URL, valid()));
    saveSignup.mockResolvedValueOnce({ created: false });
    await call(jsonRequest(URL, valid()));
    expect(issueMock).toHaveBeenCalledTimes(2);
    expect(issueMock).toHaveBeenNthCalledWith(1, EMAIL);
    expect(issueMock).toHaveBeenNthCalledWith(2, EMAIL);
  });

  it("no verification email for honeypot hits, invalid bodies or failed saves", async () => {
    await call(jsonRequest(URL, { ...valid(), bestie_hp: "x" }));
    await call(jsonRequest(URL, { ...valid(), phone: "nope" }));
    saveSignup.mockRejectedValueOnce(new store.StoreUnavailableError());
    await call(jsonRequest(URL, valid()));
    expect(issueMock).not.toHaveBeenCalled();
  });

  it.each(["GET", "HEAD", "PUT", "PATCH", "DELETE"] as const)("%s returns JSON 405 with Allow: POST", async (method) => {
    const res = route[method](new Request(URL, { method }));
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ok: false, reason: "method_not_allowed" });
  });
});
