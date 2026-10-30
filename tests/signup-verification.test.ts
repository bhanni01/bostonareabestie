import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Signup } from "@/lib/server/store";
import { captureLogs } from "./helpers";

vi.mock("@/lib/server/email", () => ({
  sendVerificationEmail: vi.fn(async () => ({ sent: true })),
}));

const verification = await import("@/lib/server/verification");
const { createMemoryVerificationStore, generateToken, hashToken, reissueSignupVerification, startSignupVerification } =
  verification;
const { sendVerificationEmail } = await import("@/lib/server/email");
const sendMock = vi.mocked(sendVerificationEmail);
const { signupSubmission, isMissingSchema, StoreWriteError } = await import("@/lib/server/store");

const signup = (over: Partial<Signup> = {}): Signup => ({
  firstName: "Sam",
  email: "sam@gmail.com",
  emailKind: "personal",
  lifeStage: "professional",
  openToOtherStages: true,
  phone: "+16175550199",
  meet: "everyone",
  neighborhood: "back bay",
  bestieTypes: ["coffee & brunch ☕"],
  saturday: "",
  birthDate: "1996-04-12",
  gender: "woman",
  pronouns: "she_her",
  travel: "transit",
  tenure: "2_to_5",
  lifeNow: ["new_job"],
  ageMin: 24,
  ageMax: 34,
  interests: ["red sox", "live music", "dogs"],
  hangSize: "small_group",
  socialBattery: "middle",
  availability: ["weekday_evenings"],
  icebreaker: "",
  ageConfirmed: true,
  smsConsent: true,
  domain: "gmail.com",
  userAgent: null,
  createdAt: "2026-10-30T00:00:00.000Z",
  ...over,
});

const fetchMock = vi.fn<typeof fetch>();
let logs: ReturnType<typeof captureLogs>;

beforeEach(() => {
  for (const n of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SIGNUP_WEBHOOK_URL", "RESEND_API_KEY"]) vi.stubEnv(n, "");
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  sendMock.mockClear();
  logs = captureLogs();
});
afterEach(() => {
  logs.restore();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function useSupabase() {
  vi.stubEnv("SUPABASE_URL", "https://proj.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
}

const missingFunction = () =>
  Response.json({ code: "PGRST202", message: "Could not find the function" }, { status: 404 });

describe("signupSubmission", () => {
  it("is the snake_case row without email or created_at, plus the consent version", () => {
    const s = signupSubmission(signup());
    expect(s).not.toHaveProperty("email");
    expect(s).not.toHaveProperty("created_at");
    expect(s).toMatchObject({ first_name: "Sam", phone: "+16175550199", life_stage: "professional", sms_consent: true });
    expect(typeof s.sms_consent_version).toBe("string");
  });
});

describe("memory store: one submission per link", () => {
  it("the owner's click confirms the owner's answers even when an attacker submitted first", async () => {
    const store = createMemoryVerificationStore();
    const attacker = generateToken();
    const owner = generateToken();
    await store.createSignupVerification("sam@gmail.com", attacker.tokenHash, hashToken("h1"), signupSubmission(signup({ firstName: "Mallory" })));
    await store.createSignupVerification("sam@gmail.com", owner.tokenHash, hashToken("h2"), signupSubmission(signup()));
    expect(await store.consumeEmailVerification(attacker.tokenHash)).toBe("expired");
    expect(await store.consumeEmailVerification(owner.tokenHash)).toBe("verified");
    expect(store.profiles.get("sam@gmail.com")).toMatchObject({ first_name: "Sam" });
  });

  it("reissues by handle or old token, never after the email is verified", async () => {
    const store = createMemoryVerificationStore();
    const first = generateToken();
    await store.createSignupVerification("lee@acme.io", first.tokenHash, hashToken("handle"), signupSubmission(signup({ firstName: "Lee" })));
    const second = generateToken();
    expect(await store.reissueSignupVerification(hashToken("handle"), second.tokenHash)).toEqual({ status: "created", email: "lee@acme.io" });
    const third = generateToken();
    expect(await store.reissueSignupVerification(first.tokenHash, third.tokenHash)).toEqual({ status: "created", email: "lee@acme.io" });
    expect(await store.consumeEmailVerification(third.tokenHash)).toBe("verified");
    expect(await store.reissueSignupVerification(hashToken("handle"), generateToken().tokenHash)).toEqual({ status: "not_found", email: null });
    expect(await store.reissueSignupVerification(hashToken("nope"), generateToken().tokenHash)).toEqual({ status: "not_found", email: null });
  });

  it("caps links at 3 per email per hour", async () => {
    const store = createMemoryVerificationStore();
    for (let i = 0; i < 3; i++) {
      expect(await store.createSignupVerification("a@x.io", generateToken().tokenHash, "h", {})).toBe("created");
    }
    expect(await store.createSignupVerification("a@x.io", generateToken().tokenHash, "h", {})).toBe("rate_limited");
  });
});

describe("startSignupVerification (Supabase)", () => {
  it("sends the hashes and the submission to create_signup_verification, never the token", async () => {
    useSupabase();
    fetchMock.mockResolvedValueOnce(Response.json("created"));
    const r = await startSignupVerification(signup(), "h".repeat(64));
    expect(r.kind).toBe("created");
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://proj.supabase.co/rest/v1/rpc/create_signup_verification");
    const body = JSON.parse(String(init?.body));
    expect(body.p_email).toBe("sam@gmail.com");
    expect(body.p_handle_hash).toBe("h".repeat(64));
    expect(body.p_submission).toMatchObject({ first_name: "Sam" });
    if (r.kind === "created") {
      expect(body.p_token_hash).toBe(hashToken(r.token));
      expect(String(init?.body)).not.toContain(r.token);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to the old flow when migration 007 isn't run", async () => {
    useSupabase();
    fetchMock.mockResolvedValueOnce(missingFunction());
    expect(await startSignupVerification(signup(), "h".repeat(64))).toEqual({ kind: "legacy" });
    expect(logs.text()).toContain("migration_007_missing");
  });

  it("throws other store errors so the route can answer 503 or 500", async () => {
    useSupabase();
    fetchMock.mockResolvedValueOnce(Response.json({ code: "XX000" }, { status: 500 }));
    await expect(startSignupVerification(signup(), "h".repeat(64))).rejects.toBeInstanceOf(StoreWriteError);
  });

  it("logs the global cap loudly, without the email", async () => {
    useSupabase();
    fetchMock.mockResolvedValueOnce(Response.json("global_limited"));
    expect(await startSignupVerification(signup(), "h".repeat(64))).toEqual({ kind: "skipped", status: "global_limited" });
    expect(logs.text()).toContain('"level":"error","event":"verify_skipped_global_limited"');
    expect(logs.text()).not.toContain("sam@gmail.com");
  });

  it("is legacy without a verification store (production, no Supabase)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(await startSignupVerification(signup(), "h".repeat(64))).toEqual({ kind: "legacy" });
  });
});

describe("reissueSignupVerification", () => {
  it("hashes the secret, emails the returned address, never logs either", async () => {
    useSupabase();
    fetchMock.mockResolvedValueOnce(Response.json([{ status: "created", email: "lee@acme.io" }]));
    const secret = generateToken().token;
    expect(await reissueSignupVerification(secret)).toBe("sent");
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.p_old_hash).toBe(hashToken(secret));
    expect(sendMock).toHaveBeenCalledWith(expect.objectContaining({ to: "lee@acme.io" }));
    expect(logs.text()).not.toContain(secret);
    expect(logs.text()).not.toContain("lee@acme.io");
  });

  it.each(["not_found", "rate_limited", "global_limited"] as const)("%s sends nothing", async (status) => {
    useSupabase();
    fetchMock.mockResolvedValueOnce(Response.json([{ status, email: null }]));
    expect(await reissueSignupVerification(generateToken().token)).toBe(status);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("never throws: missing 007, store errors, odd answers", async () => {
    useSupabase();
    fetchMock.mockResolvedValueOnce(missingFunction());
    expect(await reissueSignupVerification(generateToken().token)).toBe("migration_missing");
    fetchMock.mockResolvedValueOnce(Response.json({ code: "XX000" }, { status: 500 }));
    expect(await reissueSignupVerification(generateToken().token)).toBe("store_error");
    fetchMock.mockResolvedValueOnce(Response.json([{ status: "created", email: null }]));
    expect(await reissueSignupVerification(generateToken().token)).toBe("store_error");
    expect(sendMock).not.toHaveBeenCalled();
  });
});

describe("isMissingSchema", () => {
  it("is true only for missing function or column codes", () => {
    expect(isMissingSchema(new StoreWriteError("supabase", 404, "PGRST202"))).toBe(true);
    expect(isMissingSchema(new StoreWriteError("supabase", 400, "PGRST204"))).toBe(true);
    expect(isMissingSchema(new StoreWriteError("supabase", 500, "XX000"))).toBe(false);
    expect(isMissingSchema(new Error("x"))).toBe(false);
  });
});
