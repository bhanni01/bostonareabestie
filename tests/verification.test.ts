import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureLogs } from "./helpers";

vi.mock("@/lib/server/email", () => ({
  sendVerificationEmail: vi.fn(async () => ({ sent: true })),
}));

const verification = await import("@/lib/server/verification");
const { createMemoryVerificationStore, expiresAt, generateToken, getVerificationStore, hashToken, issueVerification, verifyUrl } =
  verification;
const { sendVerificationEmail } = await import("@/lib/server/email");
const sendMock = vi.mocked(sendVerificationEmail);
const { getSupabaseStore } = await import("@/lib/server/store");
const { TOKEN_PATTERN, VERIFY_MAX_PER_HOUR, VERIFY_TTL_MINUTES, isTokenShape } = await import("@/lib/verify");

const EMAIL = "jordan.secretname@acme-corp.io";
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

describe("tokens", () => {
  it("are 32 random bytes as 43 base64url chars, different every time", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const { token } = generateToken();
      expect(token).toMatch(TOKEN_PATTERN);
      expect(Buffer.from(token, "base64url")).toHaveLength(32);
      seen.add(token);
    }
    expect(seen.size).toBe(200);
  });

  it("store only the SHA-256 hex of the token", () => {
    const { token, tokenHash } = generateToken();
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash).toBe(hashToken(token));
    expect(tokenHash).not.toContain(token);
    // Known vector: sha256("abc")
    expect(hashToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("isTokenShape accepts only 43 base64url chars", () => {
    expect(isTokenShape(generateToken().token)).toBe(true);
    for (const bad of ["", "a".repeat(42), "a".repeat(44), "a".repeat(42) + "=", "a".repeat(42) + "/", 42, null]) {
      expect(isTokenShape(bad)).toBe(false);
    }
  });

  it("expire 30 minutes after creation", () => {
    expect(VERIFY_TTL_MINUTES).toBe(30);
    const created = new Date("2026-10-29T12:00:00.000Z");
    expect(expiresAt(created).toISOString()).toBe("2026-10-29T12:30:00.000Z");
  });

  it("link points at /verify on the site origin", () => {
    const { token } = generateToken();
    const url = new URL(verifyUrl(token));
    expect(url.pathname).toBe("/verify");
    // In the fragment, which browsers never send to a server.
    expect(url.search).toBe("");
    expect(new URLSearchParams(url.hash.slice(1)).get("token")).toBe(token);
  });
});

describe("memory store (dev)", () => {
  it("is single use and maps verified / used / expired / invalid", async () => {
    let now = Date.parse("2026-10-29T12:00:00Z");
    const store = createMemoryVerificationStore(() => now);
    const a = generateToken();
    const b = generateToken();
    expect(await store.createEmailVerification(EMAIL, a.tokenHash)).toBe("created");
    expect(await store.createEmailVerification("other@acme.io", b.tokenHash)).toBe("created");

    expect(await store.consumeEmailVerification(hashToken("nope"))).toBe("invalid");
    expect(await store.consumeEmailVerification(a.tokenHash)).toBe("verified");
    expect(await store.consumeEmailVerification(a.tokenHash)).toBe("used");

    now += 30 * 60_000; // exactly at expiry: expired
    expect(await store.consumeEmailVerification(b.tokenHash)).toBe("expired");
    expect(await store.createEmailVerification(EMAIL, generateToken().tokenHash)).toBe("already_verified");
  });

  it("caps links at 3 per email per rolling hour", async () => {
    let now = Date.parse("2026-10-29T12:00:00Z");
    const store = createMemoryVerificationStore(() => now);
    expect(VERIFY_MAX_PER_HOUR).toBe(3);
    for (let i = 0; i < 3; i++) {
      expect(await store.createEmailVerification(EMAIL, generateToken().tokenHash)).toBe("created");
      now += 60_000;
    }
    expect(await store.createEmailVerification(EMAIL, generateToken().tokenHash)).toBe("rate_limited");
    expect(await store.createEmailVerification("someone.else@acme.io", generateToken().tokenHash)).toBe("created");
    now = Date.parse("2026-10-29T13:00:30Z"); // first link is now over an hour old
    expect(await store.createEmailVerification(EMAIL, generateToken().tokenHash)).toBe("created");
  });
});

describe("Supabase verification RPCs", () => {
  it("create sends email + hash (never the token) to the rpc", async () => {
    useSupabase();
    fetchMock.mockResolvedValueOnce(Response.json("created"));
    const sb = getSupabaseStore();
    const { token, tokenHash } = generateToken();
    await expect(sb?.createEmailVerification(EMAIL, tokenHash)).resolves.toBe("created");
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe("https://proj.supabase.co/rest/v1/rpc/create_email_verification");
    expect(JSON.parse(String(init?.body))).toEqual({ p_email: EMAIL, p_token_hash: tokenHash });
    expect(String(init?.body)).not.toContain(token);
  });

  it.each(["verified", "expired", "used", "invalid"] as const)("consume maps %s", async (status) => {
    useSupabase();
    fetchMock.mockResolvedValueOnce(Response.json(status));
    const sb = getSupabaseStore();
    await expect(sb?.consumeEmailVerification("f".repeat(64))).resolves.toBe(status);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe("https://proj.supabase.co/rest/v1/rpc/consume_email_verification");
    expect(JSON.parse(String(init?.body))).toEqual({ p_token_hash: "f".repeat(64) });
  });

  it("an unknown rpc result is an error, not a status", async () => {
    useSupabase();
    fetchMock.mockResolvedValueOnce(Response.json("maybe"));
    await expect(getSupabaseStore()?.consumeEmailVerification("f".repeat(64))).rejects.toMatchObject({
      name: "StoreWriteError",
      providerCode: "unexpected_result",
    });
  });

  it("consume is not retried on a network error (a retry would answer 'used')", async () => {
    useSupabase();
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(getSupabaseStore()?.consumeEmailVerification("f".repeat(64))).rejects.toMatchObject({
      providerCode: "network",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("getVerificationStore", () => {
  it("prefers Supabase", () => {
    useSupabase();
    expect(getVerificationStore()?.kind).toBe("supabase");
  });
  it("is the memory store in development", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(getVerificationStore()?.kind).toBe("memory");
  });
  it("is null in production without Supabase, and with the webhook adapter", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(getVerificationStore()).toBeNull();
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SIGNUP_WEBHOOK_URL", "https://hooks.example.com/x");
    expect(getVerificationStore()).toBeNull();
  });
});

describe("issueVerification", () => {
  it("sends one email with a fresh /verify link when the rpc says created", async () => {
    useSupabase();
    fetchMock.mockResolvedValueOnce(Response.json("created"));
    await expect(issueVerification(EMAIL)).resolves.toBe("sent");
    expect(sendMock).toHaveBeenCalledTimes(1);
    const arg = sendMock.mock.calls[0]?.[0];
    expect(arg?.to).toBe(EMAIL);
    const token = new URLSearchParams(new URL(arg?.url ?? "").hash.slice(1)).get("token");
    expect(isTokenShape(token)).toBe(true);
    // The rpc got the hash of exactly that token.
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).p_token_hash).toBe(hashToken(token ?? ""));
    expect(logs.text()).not.toContain(EMAIL);
    expect(logs.text()).not.toContain(token);
  });

  it.each(["rate_limited", "already_verified", "no_signup"] as const)("sends nothing when %s", async (status) => {
    useSupabase();
    fetchMock.mockResolvedValueOnce(Response.json(status));
    await expect(issueVerification(EMAIL)).resolves.toBe(status);
    expect(sendMock).not.toHaveBeenCalled();
    expect(logs.text()).toContain(`verify_skipped_${status}`);
    expect(logs.text()).toContain('"kind":"work"');
    expect(logs.text()).not.toContain("acme-corp.io");
    expect(logs.text()).not.toContain(EMAIL);
  });

  it("never throws on a store failure", async () => {
    useSupabase();
    fetchMock.mockResolvedValueOnce(new Response("boom", { status: 500 }));
    await expect(issueVerification(EMAIL)).resolves.toBe("store_error");
    expect(sendMock).not.toHaveBeenCalled();
    expect(logs.text()).toContain("verify_create_failed");
    expect(logs.text()).not.toContain(EMAIL);
  });

  it("is a logged no-op without a verification store", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(issueVerification(EMAIL)).resolves.toBe("unsupported");
    expect(sendMock).not.toHaveBeenCalled();
    expect(logs.text()).toContain("verify_store_unsupported");
  });
});
