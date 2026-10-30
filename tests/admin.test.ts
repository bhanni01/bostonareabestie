import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { basicPassword, checkAdminAuth } from "@/lib/server/admin-auth";
import { captureLogs } from "./helpers";

const page = await import("@/app/admin/route");
const file = await import("@/app/admin/file/route");
const decide = await import("@/app/admin/decide/route");

const PASSWORD = "correct-horse-battery-staple";
const basic = (pw: string) => `Basic ${Buffer.from(`admin:${pw}`).toString("base64")}`;

const fetchMock = vi.fn<typeof fetch>();
let logs: ReturnType<typeof captureLogs>;

beforeEach(() => {
  vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
  vi.stubEnv("SUPABASE_URL", "https://proj.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  logs = captureLogs();
});
afterEach(() => {
  logs.restore();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function get(url: string, auth: string | null = basic(PASSWORD)) {
  const headers = new Headers();
  if (auth) headers.set("authorization", auth);
  return new Request(url, { headers });
}

function post(body: string, opts: { auth?: string; origin?: string | null } = {}) {
  const headers = new Headers({ "content-type": "application/x-www-form-urlencoded", host: "localhost" });
  headers.set("authorization", opts.auth ?? basic(PASSWORD));
  if (opts.origin !== null) headers.set("origin", opts.origin ?? "http://localhost");
  return new Request("http://localhost/admin/decide", { method: "POST", headers, body });
}

describe("admin auth", () => {
  it("reads the password after the first colon", () => {
    expect(basicPassword(basic("a:b:c"))).toBe("a:b:c");
    expect(basicPassword("Bearer x")).toBeNull();
    expect(basicPassword(null)).toBeNull();
  });

  it("is off without a strong ADMIN_PASSWORD", () => {
    vi.stubEnv("ADMIN_PASSWORD", "");
    expect(checkAdminAuth(new Headers({ authorization: basic("") }))).toEqual({ ok: false, reason: "unconfigured" });
    vi.stubEnv("ADMIN_PASSWORD", "short");
    expect(checkAdminAuth(new Headers({ authorization: basic("short") }))).toEqual({
      ok: false,
      reason: "weak_password",
    });
  });

  it("asks for a login on every route without the right password", async () => {
    for (const res of [
      await page.GET(get("http://localhost/admin", null)),
      await page.GET(get("http://localhost/admin", basic("wrong-password-123456"))),
      await file.GET(get("http://localhost/admin/file?id=1&name=photo-1.jpg", null)),
      await decide.POST(post("id=1&decision=approve", { auth: basic("nope") })),
    ]) {
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toMatch(/^Basic /);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("GET /admin", () => {
  it("lists waiting checks with names, escaped, and their images", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/face_checks?")) {
        return Response.json([
          {
            id: 7,
            email: "sam@acme.io",
            review_reason: "grey_zone",
            score: 0.41,
            selfie_attempts: 2,
            photo_slots: [1, 2],
            created_at: "2026-10-29T15:00:00Z",
          },
        ]);
      }
      return Response.json([{ email: "sam@acme.io", first_name: "<b>Sam</b>", phone: "+16175550100", birth_date: "2000-01-15", gender: "man", pronouns: "he_they" }]);
    });
    const res = await page.GET(get("http://localhost/admin"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const html = await res.text();
    expect(html).toContain("1 person waiting");
    expect(html).toContain("&lt;b&gt;Sam&lt;/b&gt;");
    expect(html).not.toContain("<b>Sam</b>");
    expect(html).toContain("name=photo-2.jpg");
    expect(html).toContain("name=selfie-2-left.jpg");
    expect(html).toContain("match score 0.41");
    expect(html).toMatch(/\d{2}, man, he\/they/);
    expect(String(fetchMock.mock.calls[1][0])).toContain(encodeURIComponent('("sam@acme.io")'));
  });

  it("says so when nobody is waiting", async () => {
    fetchMock.mockResolvedValue(Response.json([]));
    const html = await (await page.GET(get("http://localhost/admin"))).text();
    expect(html).toContain("nobody is waiting");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("GET /admin/file", () => {
  it("serves only face-check file names", async () => {
    fetchMock.mockResolvedValue(new Response(new Uint8Array([0xff, 0xd8]), { status: 200 }));
    const ok = await file.GET(get("http://localhost/admin/file?id=7&name=selfie-1-straight.jpg"));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/jpeg");
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://proj.supabase.co/storage/v1/object/face-checks/7/selfie-1-straight.jpg",
    );

    for (const q of ["id=7&name=../x.jpg", "id=0&name=photo-1.jpg", "id=7&name=photo-4.jpg", "id=x&name=photo-1.jpg"]) {
      expect((await file.GET(get(`http://localhost/admin/file?${q}`))).status).toBe(404);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("POST /admin/decide", () => {
  it("approves: marks the check passed, then stamps the signup", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json([{ email: "sam@acme.io" }]))
      .mockResolvedValueOnce(Response.json([{ id: 3 }]));
    const res = await decide.POST(post("id=7&decision=approve"));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/admin?result=passed");

    const [checkUrl, checkInit] = fetchMock.mock.calls[0];
    expect(String(checkUrl)).toContain("face_checks?id=eq.7&status=eq.needs_review");
    expect(checkInit?.method).toBe("PATCH");
    expect(JSON.parse(String(checkInit?.body))).toMatchObject({ status: "passed", decided_by: "human" });
    const [signupUrl, signupInit] = fetchMock.mock.calls[1];
    expect(String(signupUrl)).toContain(`signups?email=eq.${encodeURIComponent("sam@acme.io")}&face_checked_at=is.null`);
    expect(JSON.parse(String(signupInit?.body))).toHaveProperty("face_checked_at");
  });

  it("rejects without touching the signup", async () => {
    fetchMock.mockResolvedValueOnce(Response.json([{ email: "sam@acme.io" }]));
    const res = await decide.POST(post("id=7&decision=reject"));
    expect(res.headers.get("location")).toBe("/admin?result=failed");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reports a check that was already decided", async () => {
    fetchMock.mockResolvedValueOnce(Response.json([]));
    const res = await decide.POST(post("id=7&decision=approve"));
    expect(res.headers.get("location")).toBe("/admin?result=not_waiting");
  });

  it("puts the check back in review when the signup stamp fails", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json([{ email: "sam@acme.io" }]))
      .mockResolvedValueOnce(Response.json({ code: "XX000" }, { status: 500 }))
      .mockResolvedValueOnce(Response.json([{ id: 7 }]));
    const res = await decide.POST(post("id=7&decision=approve"));
    expect(res.headers.get("location")).toBe("/admin?result=error");
    const revert = fetchMock.mock.calls.at(-1);
    expect(String(revert?.[0])).toContain("face_checks?id=eq.7&status=eq.passed");
    expect(JSON.parse(String(revert?.[1]?.body))).toMatchObject({ status: "needs_review" });
    expect(logs.text()).not.toContain("sam@acme.io");
  });

  it("refuses cross-site posts and bad input", async () => {
    expect((await decide.POST(post("id=7&decision=approve", { origin: "https://evil.example" }))).status).toBe(403);
    expect((await decide.POST(post("id=7&decision=approve", { origin: null }))).status).toBe(403);
    expect((await decide.POST(post("id=7&decision=maybe"))).status).toBe(400);
    expect((await decide.POST(post("id=-1&decision=approve"))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
