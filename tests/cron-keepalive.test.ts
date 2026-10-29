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
    String(input).includes("/rpc/face_files_due")
      ? Response.json([])
      : String(input).includes("/rpc/")
        ? Response.json(3)
        : Response.json([{ id: 1 }]),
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
      faceRetention: { checks: 0, paths: 0 },
    });
    const urls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(urls).toEqual([
      "https://proj.supabase.co/rest/v1/leads?select=id&limit=1",
      "https://proj.supabase.co/rest/v1/rpc/purge_stale_leads",
      "https://proj.supabase.co/rest/v1/rpc/purge_email_verifications",
      "https://proj.supabase.co/rest/v1/rpc/purge_unverified_signups",
      "https://proj.supabase.co/rest/v1/rpc/face_files_due",
    ]);
    for (const i of [1, 2, 3]) {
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
      faceRetention: "skipped",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("deletes due face files through Storage, then marks those checks, with no dry run", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/rpc/face_files_due")) {
        return Response.json([
          { id: 7, scope: "selfies" },
          { id: 9, scope: "all" },
        ]);
      }
      if (url.includes("/storage/v1/")) return Response.json([]);
      return url.includes("/rpc/") ? Response.json(1) : Response.json([]);
    });
    const res = await get(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    // Selfies: 2 attempts x 3 steps. All: 3 photos + 6 selfie frames.
    expect(await res.json()).toMatchObject({ faceRetention: { checks: 2, paths: 15 } });

    const calls = fetchMock.mock.calls.map(([u, init]) => ({ url: String(u), init }));
    const due = calls.find((c) => c.url.endsWith("/rpc/face_files_due"));
    expect(JSON.parse(String(due?.init?.body))).toEqual({ p_limit: 100 });

    const deletes = calls.filter((c) => c.url.includes("/storage/v1/"));
    expect(deletes.map((c) => [c.url, c.init?.method])).toEqual([
      ["https://proj.supabase.co/storage/v1/object/face-checks", "DELETE"],
      ["https://proj.supabase.co/storage/v1/object/face-checks", "DELETE"],
    ]);
    expect(JSON.parse(String(deletes[0]?.init?.body)).prefixes).toEqual([
      "9/photo-1.jpg",
      "9/photo-2.jpg",
      "9/photo-3.jpg",
      "9/selfie-1-straight.jpg",
      "9/selfie-1-left.jpg",
      "9/selfie-1-right.jpg",
      "9/selfie-2-straight.jpg",
      "9/selfie-2-left.jpg",
      "9/selfie-2-right.jpg",
    ]);
    expect(JSON.parse(String(deletes[1]?.init?.body)).prefixes).toEqual([
      "7/selfie-1-straight.jpg",
      "7/selfie-1-left.jpg",
      "7/selfie-1-right.jpg",
      "7/selfie-2-straight.jpg",
      "7/selfie-2-left.jpg",
      "7/selfie-2-right.jpg",
    ]);

    const marks = calls.filter((c) => c.url.endsWith("/rpc/mark_face_files_deleted"));
    expect(marks.map((c) => JSON.parse(String(c.init?.body)))).toEqual([
      { p_ids: [9], p_scope: "all" },
      { p_ids: [7], p_scope: "selfies" },
    ]);
    // Each mark comes after its delete, so a failed delete is retried tomorrow.
    expect(calls.findIndex((c) => c === marks[0])).toBeGreaterThan(calls.findIndex((c) => c === deletes[0]));

    const line = logs.lines.find((l) => l.includes('"event":"face_file_retention"')) ?? "";
    expect(JSON.parse(line)).toMatchObject({ checks: 2, paths: 15 });
    expect(logs.text()).not.toContain("photo-1.jpg");
  });

  it("a failed Storage delete marks nothing and doesn't stop the keepalive", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/rpc/face_files_due")) return Response.json([{ id: 9, scope: "all" }]);
      if (url.includes("/storage/v1/")) return Response.json({ statusCode: "500", error: "boom" }, { status: 500 });
      return url.includes("/rpc/") ? Response.json(1) : Response.json([]);
    });
    const res = await get(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, faceRetention: "error" });
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("mark_face_files_deleted"))).toBe(false);
    expect(logs.text()).toContain("face_file_retention_failed");
  });

  it("a missing face_files_due (migration 004 not run) is an error, not a failed keepalive", async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).includes("/rpc/face_files_due")
        ? Response.json({ code: "PGRST202", message: "Could not find the function" }, { status: 404 })
        : String(input).includes("/rpc/")
          ? Response.json(3)
          : Response.json([]),
    );
    const res = await get(`Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, faceRetention: "error", retention: { count: 3 } });
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"] as const)("%s is a JSON 405 with Allow: GET", async (method) => {
    const res = route[method](new Request(URL, { method }));
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});
