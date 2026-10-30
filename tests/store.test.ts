import { createHmac, timingSafeEqual } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getStore,
  getSupabaseStore,
  redactProviderMessage,
  storeErrorFields,
  storeFailureStatus,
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
  emailKind: "work",
  lifeStage: "professional",
  openToOtherStages: false,
  phone: "+16175550100",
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
  domain: "acme.io",
  userAgent: null,
  createdAt: "2026-01-01T00:00:00.000Z",
};

const ALL = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SIGNUP_WEBHOOK_URL", "SIGNUP_WEBHOOK_SECRET"];

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  for (const name of ALL) vi.stubEnv(name, "");
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => Response.json([{ id: 1 }], { status: 201 }));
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

  it("inserts a lead into leads, ignoring duplicates, with service key headers", async () => {
    await expect(saveLead(lead)).resolves.toEqual({ created: true });
    const { url, init, headers } = lastCall();
    expect(url).toBe("https://proj.supabase.co/rest/v1/leads?on_conflict=email&select=id");
    expect(init.method).toBe("POST");
    expect(headers.get("apikey")).toBe("service-key-123");
    expect(headers.get("authorization")).toBe("Bearer service-key-123");
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("prefer")).toBe("resolution=ignore-duplicates,return=representation");
    expect(headers.get("prefer")).not.toContain("merge");
    expect(JSON.parse(String(init.body))).toEqual({
      email: "alex@acme.io",
      domain: "acme.io",
      referrer: null,
      attribution: { utm_source: "web" },
      user_agent: "vitest",
      created_at: "2026-01-01T00:00:00.000Z",
    });
  });

  it("inserts a signup into signups with snake_case columns, never merging", async () => {
    await saveSignup(signup);
    const { url, init, headers } = lastCall();
    expect(url).toBe("https://proj.supabase.co/rest/v1/signups?on_conflict=email&select=id");
    expect(headers.get("prefer")).toBe("resolution=ignore-duplicates,return=representation");
    expect(JSON.parse(String(init.body))).toMatchObject({
      first_name: "Alex",
      phone: "+16175550100",
      bestie_types: ["coffee & brunch ☕"],
      birth_date: "1996-04-12",
      email_kind: "work",
      life_stage: "professional",
      open_to_other_stages: false,
      travel: "transit",
      tenure: "2_to_5",
      life_now: ["new_job"],
      age_min: 24,
      age_max: 34,
      interests: ["red sox", "live music", "dogs"],
      hang_size: "small_group",
      social_battery: "middle",
      availability: ["weekday_evenings"],
      icebreaker: "",
      age_confirmed: true,
      sms_consent: true,
      attribution: {},
    });
  });

  it("an ignored duplicate (201 []) resolves with created: false, not an error", async () => {
    fetchMock.mockResolvedValueOnce(Response.json([], { status: 201 }));
    await expect(saveSignup(signup)).resolves.toEqual({ created: false });
  });

  it("a 409 unique violation (23505) is a duplicate, not an error", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json(
        {
          code: "23505",
          message: 'duplicate key value violates unique constraint "signups_email_key"',
          details: "Key (email)=(alex@acme.io) already exists.",
        },
        { status: 409 },
      ),
    );
    await expect(saveSignup(signup)).resolves.toEqual({ created: false });
  });

  it("throws StoreWriteError on other non-2xx responses, dropping details", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json(
        {
          code: "23514",
          message: 'new row for relation "signups" violates check constraint "signups_phone_check"',
          details: "Failing row contains (alex@acme.io, +16175550100)",
        },
        { status: 400 },
      ),
    );
    const err = await saveSignup(signup).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StoreWriteError);
    expect(err).toMatchObject({ adapter: "supabase", status: 400, providerCode: "23514" });
    const fields = JSON.stringify(storeErrorFields(err));
    expect(fields).toContain("signups_phone_check");
    expect(fields).not.toContain("alex@acme.io");
    expect(fields).not.toContain("6175550100");
    expect(storeFailureStatus(err)).toBe(500);
  });

  it("retries once on a network error, then succeeds", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(saveLead(lead)).resolves.toEqual({ created: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives up after the retry with a network StoreWriteError (503)", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    const err = await saveLead(lead).catch((e: unknown) => e);
    expect(err).toMatchObject({ name: "StoreWriteError", adapter: "supabase", providerCode: "network" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(storeFailureStatus(err)).toBe(503);
  });

  it("maps a timeout to a timeout StoreWriteError (503) without retrying", async () => {
    fetchMock.mockRejectedValue(new DOMException("The operation timed out.", "TimeoutError"));
    const err = await saveSignup(signup).catch((e: unknown) => e);
    expect(err).toMatchObject({ name: "StoreWriteError", providerCode: "timeout" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(storeFailureStatus(err)).toBe(503);
  });

  it("treats upstream 5xx (paused or overloaded project) as 503", async () => {
    fetchMock.mockResolvedValueOnce(new Response("<html>", { status: 503 }));
    const err = await saveLead(lead).catch((e: unknown) => e);
    expect(storeFailureStatus(err)).toBe(503);
  });

  it("every request has a timeout signal and no-store", async () => {
    await saveLead(lead);
    const { init } = lastCall();
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.cache).toBe("no-store");
  });

  it("ping reads one id from leads", async () => {
    const sb = getSupabaseStore();
    if (!sb) throw new Error("expected supabase");
    await sb.ping();
    const { url, init, headers } = lastCall();
    expect(url).toBe("https://proj.supabase.co/rest/v1/leads?select=id&limit=1");
    expect(init.method).toBe("GET");
    expect(headers.get("authorization")).toBe("Bearer service-key-123");
  });

  it("purgeStaleLeads calls the rpc and returns the count", async () => {
    const sb = getSupabaseStore();
    if (!sb) throw new Error("expected supabase");
    fetchMock.mockResolvedValueOnce(Response.json(7, { status: 200 }));
    await expect(sb.purgeStaleLeads(true)).resolves.toEqual({ mode: "dry_run", count: 7 });
    const { url, init } = lastCall();
    expect(url).toBe("https://proj.supabase.co/rest/v1/rpc/purge_stale_leads");
    expect(JSON.parse(String(init.body))).toEqual({ dry_run: true });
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

describe("redactProviderMessage", () => {
  it.each([
    ['duplicate key value violates unique constraint "leads_email_key"', 'duplicate key value violates unique constraint "leads_email_key"'],
    ['malformed array literal: "jordan"', "malformed array literal"],
    ["invalid input syntax for type json: alex@acme.io", "invalid input syntax for type json"],
    ['value "Alex Smith" is bad', 'value "[redacted]" is bad'],
    ["contact alex@acme.io now", "contact [redacted] now"],
    ["phone 6175550100 failed", "phone [redacted] failed"],
    ["Could not find the 'foo_bar' column of 'signups' in the schema cache", "Could not find the 'foo_bar' column of 'signups' in the schema cache"],
  ])("%j -> %j", (input, expected) => {
    expect(redactProviderMessage(input)).toBe(expected);
  });
});

describe("storeFailureStatus", () => {
  it("503 for an unconfigured store, 500 for unknown errors", () => {
    expect(storeFailureStatus(new StoreUnavailableError())).toBe(503);
    expect(storeFailureStatus(new Error("x"))).toBe(500);
    expect(storeFailureStatus(new StoreWriteError("supabase", 401))).toBe(500);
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
