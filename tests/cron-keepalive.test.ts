import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureLogs } from "./helpers";

const route = await import("@/app/api/cron/keepalive/route");
const URL = "http://localhost/api/cron/keepalive";
const SECRET = "a".repeat(20) + "-cron-secret-for-tests";
const SERVICE_KEY = "service-key-should-never-be-logged";

const fetchMock = vi.fn<typeof fetch>();
let logs: ReturnType<typeof captureLogs>;

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", SECRET);
  vi.stubEnv("SUPABASE_URL", "https://proj.supabase.co/rest/v1/");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE_KEY);
  vi.stubEnv("LEADS_RETENTION_MODE", "");
  vi.stubEnv("VERIFY_RETENTION_MODE", "");
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (input) =>
    String(input).includes("/rpc/") ? Response.json(3) : Response.json([{ id: 1 }]),
  );
  vi.stubGlobal("fetch", fetchMock);
  logs = captureLogs();
});
afterEach(() => {
  logs.restore();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function get(auth?: string) {
  const headers = new Headers();
  if (auth !== undefined) headers.set("authorization", auth);
  return route.GET(new Request(URL, { headers }));
}

describe("GET /api/cron/keepalive", () => {
  it("200 with the right bearer: pings Supabase and dry-runs retention", async () => {
    const res = await get(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      ok: true,
      pinged: true,
      retention: { mode: "dry_run", count: 3 },
      verifyRetention: {
        tokens: { mode: "dry_run", count: 3 },
        unverifiedSignups: { mode: "dry_run", count: 3 },
      },
      consentRetention: { mode: "dry_run", count: 3 },
    });
    const urls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(urls).toEqual([
      "https://proj.supabase.co/rest/v1/leads?select=id&limit=1",
      "https://proj.supabase.co/rest/v1/rpc/purge_stale_leads",
      "https://proj.supabase.co/rest/v1/rpc/purge_email_verifications",
      "https://proj.supabase.co/rest/v1/rpc/purge_unverified_signups",
      "https://proj.supabase.co/rest/v1/rpc/purge_sms_consent_log",
    ]);
    for (const i of [1, 2, 3, 4]) {
      expect(JSON.parse(String(fetchMock.mock.calls[i]?.[1]?.body))).toEqual({ dry_run: true });
    }
    for (const event of ["verify_token_retention", "unverified_signup_retention"]) {
      const l = logs.lines.find((x) => x.includes(`"event":"${event}"`)) ?? "";
      expect(JSON.parse(l)).toMatchObject({ mode: "dry_run", count: 3 });
    }
    const line = logs.lines.find((l) => l.includes('"event":"lead_retention"')) ?? "";
    expect(JSON.parse(line)).toMatchObject({ mode: "dry_run", count: 3 });
    expect(logs.text()).not.toContain(SECRET);
    expect(logs.text()).not.toContain(SERVICE_KEY);
  });

  it("deletes only when LEADS_RETENTION_MODE=delete", async () => {
    vi.stubEnv("LEADS_RETENTION_MODE", "delete");
    const res = await get(`Bearer ${SECRET}`);
    expect(await res.json()).toMatchObject({ retention: { mode: "delete", count: 3 } });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({ dry_run: false });
    // Verification retention has its own switch and stays a dry run.
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({ dry_run: true });
    expect(JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body))).toEqual({ dry_run: true });
  });

  it("VERIFY_RETENTION_MODE=delete purges old links and unverified signups", async () => {
    vi.stubEnv("VERIFY_RETENTION_MODE", "delete");
    const res = await get(`Bearer ${SECRET}`);
    expect(await res.json()).toMatchObject({
      retention: { mode: "dry_run" },
      verifyRetention: { tokens: { mode: "delete", count: 3 }, unverifiedSignups: { mode: "delete", count: 3 } },
    });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({ dry_run: true });
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({ dry_run: false });
    expect(JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body))).toEqual({ dry_run: false });
  });

  it("one missing verification function doesn't stop the other or the keepalive", async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).includes("purge_email_verifications")
        ? Response.json({ code: "PGRST202", message: "Could not find the function" }, { status: 404 })
        : String(input).includes("/rpc/")
          ? Response.json(2)
          : Response.json([]),
    );
    const res = await get(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      verifyRetention: { tokens: "error", unverifiedSignups: { mode: "dry_run", count: 2 } },
    });
    expect(logs.text()).toContain("verify_token_retention_failed");
  });

  it.each([undefined, "", `Bearer ${SECRET}x`, `Bearer ${SECRET.slice(1)}`, SECRET, `Basic ${SECRET}`, "Bearer "])(
    "401 for authorization %j, and never touches Supabase",
    async (auth) => {
      const res = await get(auth);
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toBe("Bearer");
      expect(await res.json()).toEqual({ ok: false, reason: "unauthorized" });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("503 with a clear log line when CRON_SECRET is not set", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const res = await get("Bearer ");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, reason: "cron_unconfigured" });
    expect(logs.text()).toContain("cron_secret_missing");
    expect(logs.text()).toContain("CRON_SECRET");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("503 when CRON_SECRET is too short to be safe", async () => {
    vi.stubEnv("CRON_SECRET", "short");
    const res = await get("Bearer short");
    expect(res.status).toBe(503);
    expect(logs.text()).toContain("cron_secret_weak");
  });

  it("503 when the Supabase ping fails", async () => {
    fetchMock.mockImplementation(async () => new Response("paused", { status: 503 }));
    const res = await get(`Bearer ${SECRET}`);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, reason: "store_error" });
    expect(logs.text()).toContain("keepalive_failed");
  });

  it("still 200 when the retention function is missing (PGRST202)", async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).includes("/rpc/")
        ? Response.json({ code: "PGRST202", message: "Could not find the function public.purge_stale_leads(dry_run) in the schema cache" }, { status: 404 })
        : Response.json([]),
    );
    const res = await get(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, pinged: true, retention: "error" });
    expect(logs.text()).toContain("PGRST202");
  });

  it("200 skipped when Supabase is not configured", async () => {
    vi.stubEnv("SUPABASE_URL", "");
    const res = await get(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      pinged: false,
      retention: "skipped",
      verifyRetention: "skipped",
      consentRetention: "skipped",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"] as const)("%s is a JSON 405 with Allow: GET", async (method) => {
    const res = route[method](new Request(URL, { method }));
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("deletes old consent records only with LEADS_RETENTION_MODE=delete", async () => {
    vi.stubEnv("LEADS_RETENTION_MODE", "delete");
    const res = await get(`Bearer ${SECRET}`);
    expect(await res.json()).toMatchObject({ consentRetention: { mode: "delete", count: 3 } });
    const call = fetchMock.mock.calls.find(([u]) => String(u).endsWith("/rpc/purge_sms_consent_log"));
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ dry_run: false });
  });

  it("a missing purge_sms_consent_log (migration 007 not run) doesn't fail the keepalive", async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).includes("purge_sms_consent_log")
        ? Response.json({ code: "PGRST202", message: "x" }, { status: 404 })
        : String(input).includes("/rpc/")
          ? Response.json(3)
          : Response.json([{ id: 1 }]),
    );
    const res = await get(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, consentRetention: "error" });
    expect(logs.text()).toContain("consent_log_retention_failed");
  });
});
