import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminGet, adminIp, adminPost, basic, fakeStore, PASSWORD } from "./admin-fakes";
import { captureLogs } from "./helpers";

vi.mock("@/lib/server/matching-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/matching-store")>()),
  getMatchingStore: vi.fn(),
}));

const { getMatchingStore } = await import("@/lib/server/matching-store");
const { GET } = await import("@/app/admin/route.local");
const intro = await import("@/app/admin/intro/route.local");
const { resetAdminFailures, ADMIN_MAX_FAILURES } = await import("@/lib/server/admin-auth");

let logs: ReturnType<typeof captureLogs>;
beforeEach(() => {
  vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
  vi.stubEnv("ADMIN_LOCAL", "1");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.mocked(getMatchingStore).mockReturnValue(fakeStore());
  resetAdminFailures();
  logs = captureLogs();
});
afterEach(() => {
  logs.restore();
  vi.unstubAllEnvs();
});

function expectAdminHeaders(res: Response) {
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(res.headers.get("vary")).toBe("Authorization");
  expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  expect(res.headers.get("referrer-policy")).toBe("same-origin");
}

describe("admin auth", () => {
  it("lets the right password in, with no-store, Vary and noindex", async () => {
    const res = await GET(adminGet());
    expect(res.status).toBe(200);
    expectAdminHeaders(res);
    expect(await res.text()).not.toMatch(/<script/i);
  });

  it("asks for a password without counting it as a failure", async () => {
    const res = await GET(new Request("http://localhost/admin"));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toMatch(/^Basic/);
    expectAdminHeaders(res);
    expect(logs.text()).not.toContain("admin_auth_failed");
  });

  it("refuses a wrong password", async () => {
    const res = await GET(adminGet("/admin", { authorization: basic("nope") }));
    expect(res.status).toBe(401);
    expect(logs.text()).toContain("admin_auth_failed");
    expect(logs.text()).not.toContain("nope");
  });

  it.each([
    ["unset", ""],
    ["shorter than 24 characters", "short-password-1234"],
  ])("is off when ADMIN_PASSWORD is %s", async (_label, value) => {
    vi.stubEnv("ADMIN_PASSWORD", value);
    const res = await GET(adminGet("/admin", { authorization: basic(value) }));
    expect(res.status).toBe(401);
    expect(await res.text()).toContain("Admin is off");
  });

  it("does not exist under plain npm run dev (no ADMIN_LOCAL)", async () => {
    vi.stubEnv("ADMIN_LOCAL", "");
    const res = await GET(adminGet("/admin", { authorization: basic(PASSWORD) }));
    expect(res.status).toBe(404);
  });

  it("does not answer other devices on the network", async () => {
    const res = await GET(adminGet("/admin", { authorization: basic(PASSWORD), host: "192.168.1.20:3001" }));
    expect(res.status).toBe(404);
  });

  it.each(["localhost:3001", "127.0.0.1:3001", "[::1]:3001"])("answers on %s", async (host) => {
    const res = await GET(adminGet("/admin", { authorization: basic(PASSWORD), host }));
    expect(res.status).toBe(200);
  });

  it.each(["production", "preview"])("does not exist on Vercel %s deployments (404, no login box)", async (env) => {
    vi.stubEnv("VERCEL_ENV", env);
    const res = await GET(adminGet("/admin", { authorization: basic(PASSWORD) }));
    expect(res.status).toBe(404);
    expect(res.headers.get("www-authenticate")).toBeNull();
  });

  it("locks an IP out after too many wrong passwords, even for the right one", async () => {
    const ip = adminIp();
    for (let i = 0; i < ADMIN_MAX_FAILURES; i++) {
      await GET(adminGet("/admin", { authorization: basic(`wrong-${i}`), "x-forwarded-for": ip }));
    }
    const locked = await GET(adminGet("/admin", { "x-forwarded-for": ip }));
    expect(locked.status).toBe(429);
    expect(locked.headers.get("retry-after")).toBeTruthy();
    // Another IP still gets in.
    expect((await GET(adminGet())).status).toBe(200);
  });

  describe("POST same-origin check", () => {
    it.each([
      ["cross-site fetch metadata", { "sec-fetch-site": "cross-site" }],
      ["same-site fetch metadata", { "sec-fetch-site": "same-site" }],
      ["a foreign Origin", { "sec-fetch-site": "", origin: "https://evil.example", host: "localhost" }],
      ["no Origin at all", { "sec-fetch-site": "" }],
    ])("refuses %s", async (_label, headers) => {
      const req = adminPost("/admin/intro", { intro_id: "1", removed: "1" }, headers);
      // An empty header value still counts as present; drop it to simulate an old browser.
      if (headers["sec-fetch-site"] === "") req.headers.delete("sec-fetch-site");
      const res = await intro.POST(req);
      expect(res.status).toBe(403);
      expectAdminHeaders(res);
      expect(logs.text()).toContain("admin_cross_origin");
    });

    it("accepts a matching Origin when fetch metadata is missing", async () => {
      const req = adminPost("/admin/intro", { intro_id: "1", removed: "1" }, { origin: "http://localhost", host: "localhost" });
      req.headers.delete("sec-fetch-site");
      const res = await intro.POST(req);
      expect(res.status).toBe(303);
    });

    it("needs the password on POST too", async () => {
      const res = await intro.POST(adminPost("/admin/intro", { intro_id: "1", removed: "1" }, { authorization: "" }));
      expect(res.status).toBe(401);
    });

    it("refuses bodies over 4 KB and non-form bodies", async () => {
      const big = await intro.POST(adminPost("/admin/intro", { intro_id: "1", pad: "x".repeat(5000) }));
      expect(big.status).toBe(413);
      const json = await intro.POST(adminPost("/admin/intro", { intro_id: "1" }, { "content-type": "application/json" }));
      expect(json.status).toBe(415);
    });
  });

  it("answers other methods with 405 and the admin headers", async () => {
    const res = intro.GET(adminGet("/admin/intro"));
    expect(res.status).toBe(405);
    expectAdminHeaders(res);
  });
});
