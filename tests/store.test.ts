import { createHmac, timingSafeEqual } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getStore,
  saveLead,
  saveSignup,
  StoreUnavailableError,
  StoreWriteError,
  type Lead,
  type Signup,
} from "@/lib/server/store";

const lead: Lead = {
  email: "alex@acme.io",
  domain: "acme.io",
  referrer: null,
  attribution: { utm_source: "web" },
  userAgent: "vitest",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const signup: Signup = {
  firstName: "Alex",
  email: "alex@acme.io",
  phone: "+16175550100",
  meet: "everyone",
  neighborhood: "back bay",
  bestieTypes: ["coffee & brunch ☕"],
  saturday: "",
  ageConfirmed: true,
  smsConsent: true,
  domain: "acme.io",
  userAgent: null,
  createdAt: "2026-01-01T00:00:00.000Z",
};

const ALL = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SIGNUP_WEBHOOK_URL", "SIGNUP_WEBHOOK_SECRET"];

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  for (const name of ALL) vi.stubEnv(name, "");
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response(null, { status: 201 }));
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function lastCall() {
  const call = fetchMock.mock.calls.at(-1);
  if (!call) throw new Error("fetch not called");
  const [url, init] = call;
  return { url: String(url), init: init ?? {}, headers: new Headers(init?.headers) };
}

describe("supabase adapter", () => {
  beforeEach(() => {
    vi.stubEnv("SUPABASE_URL", "https://proj.supabase.co/");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key-123");
    vi.stubEnv("SIGNUP_WEBHOOK_URL", "https://hooks.example.com/should-not-be-used");
  });

  it("wins over the webhook", () => {
    expect(getStore().kind).toBe("supabase");
  });

  it("upserts a lead into leads with service key headers", async () => {
    await saveLead(lead);
    const { url, init, headers } = lastCall();
    expect(url).toBe("https://proj.supabase.co/rest/v1/leads?on_conflict=email");
    expect(init.method).toBe("POST");
    expect(headers.get("apikey")).toBe("service-key-123");
    expect(headers.get("authorization")).toBe("Bearer service-key-123");
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("prefer")).toContain("resolution=merge-duplicates");
    expect(JSON.parse(String(init.body))).toEqual({
      email: "alex@acme.io",
      domain: "acme.io",
      referrer: null,
      attribution: { utm_source: "web" },
      user_agent: "vitest",
      created_at: "2026-01-01T00:00:00.000Z",
    });
  });

  it("upserts a signup into signups with snake_case columns", async () => {
    await saveSignup(signup);
    const { url, init } = lastCall();
    expect(url).toBe("https://proj.supabase.co/rest/v1/signups?on_conflict=email");
    expect(JSON.parse(String(init.body))).toMatchObject({
      first_name: "Alex",
      phone: "+16175550100",
      bestie_types: ["coffee & brunch ☕"],
      age_confirmed: true,
      sms_consent: true,
      attribution: {},
    });
  });

  it("throws StoreWriteError on a non-2xx response", async () => {
    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 409 }));
    const err = await saveLead(lead).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StoreWriteError);
    expect(err).toMatchObject({ adapter: "supabase", status: 409 });
  });

  it("needs both url and key", () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    expect(getStore().kind).toBe("webhook");
  });
});

describe("webhook adapter", () => {
  beforeEach(() => {
    vi.stubEnv("SIGNUP_WEBHOOK_URL", "https://hooks.example.com/bestie");
  });

  it("posts {type, data} with a verifiable HMAC signature", async () => {
    vi.stubEnv("SIGNUP_WEBHOOK_SECRET", "whsec_test");
    await saveSignup(signup);
    const { url, init, headers } = lastCall();
    expect(url).toBe("https://hooks.example.com/bestie");
    expect(init.method).toBe("POST");

    const raw = String(init.body);
    expect(JSON.parse(raw)).toEqual({ type: "signup", data: signup });

    const timestamp = headers.get("x-bestie-timestamp");
    expect(timestamp).toMatch(/^\d+$/);
    expect(Math.abs(Number(timestamp) - Date.now() / 1000)).toBeLessThan(5);

    const sig = headers.get("x-bestie-signature") ?? "";
    expect(sig).toMatch(/^sha256=[0-9a-f]{64}$/);
    const expected = createHmac("sha256", "whsec_test").update(`${timestamp}.${raw}`).digest("hex");
    expect(timingSafeEqual(Buffer.from(sig.slice(7), "hex"), Buffer.from(expected, "hex"))).toBe(true);

    const wrong = createHmac("sha256", "other").update(`${timestamp}.${raw}`).digest("hex");
    expect(sig).not.toBe(`sha256=${wrong}`);
  });

  it("sends type lead for leads", async () => {
    await saveLead(lead);
    expect(JSON.parse(String(lastCall().init.body))).toEqual({ type: "lead", data: lead });
  });

  it("omits the signature without a secret", async () => {
    await saveLead(lead);
    const { headers } = lastCall();
    expect(headers.get("x-bestie-signature")).toBeNull();
    expect(headers.get("x-bestie-timestamp")).not.toBeNull();
  });

  it("throws StoreWriteError on failure", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 502 }));
    await expect(saveLead(lead)).rejects.toMatchObject({ name: "StoreWriteError", adapter: "webhook", status: 502 });
  });
});

describe("no adapter configured", () => {
  it("throws StoreUnavailableError in production and never calls fetch", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(() => getStore()).toThrow(StoreUnavailableError);
    await expect(saveLead(lead)).rejects.toBeInstanceOf(StoreUnavailableError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("treats whitespace-only values as unset", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SIGNUP_WEBHOOK_URL", "   ");
    expect(() => getStore()).toThrow(StoreUnavailableError);
  });

  it("falls back to the file store outside production", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(getStore().kind).toBe("file");
  });
});

describe("supabaseRoot", () => {
  it("keeps only the origin, whatever form the dashboard URL was pasted in", async () => {
    const { supabaseRoot } = await import("@/lib/server/store");
    for (const raw of [
      "https://proj.supabase.co",
      "https://proj.supabase.co/",
      "https://proj.supabase.co/rest/v1",
      "https://proj.supabase.co/rest/v1/",
      "  https://proj.supabase.co/rest/v1/  ",
    ]) {
      expect(supabaseRoot(raw)).toBe("https://proj.supabase.co");
    }
  });
});
