import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureLogs, freshIp, jsonRequest, rawRequest } from "./helpers";

const route = await import("@/app/api/verify/route");
const { POST } = route;
const { generateToken, hashToken } = await import("@/lib/server/verification");
const { isTokenShape } = await import("@/lib/verify");

const URL = "http://localhost/api/verify";
const fetchMock = vi.fn<typeof fetch>();
let logs: ReturnType<typeof captureLogs>;

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://proj.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(Response.json("verified"));
  vi.stubGlobal("fetch", fetchMock);
  logs = captureLogs();
});
afterEach(() => {
  logs.restore();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function call(req: Request) {
  const res = await POST(req);
  return { res, body: (await res.json()) as Record<string, unknown> };
}

describe("POST /api/verify", () => {
  it.each(["expired", "used", "invalid"] as const)("200 {status: %s} from the rpc, no face check", async (status) => {
    fetchMock.mockResolvedValueOnce(Response.json(status));
    const { token, tokenHash } = generateToken();
    const { res, body } = await call(jsonRequest(URL, { token }));
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true, status });
    expect(res.headers.get("cache-control")).toBe("no-store");
    const init = fetchMock.mock.calls[0]?.[1];
    expect(JSON.parse(String(init?.body))).toEqual({ p_token_hash: tokenHash });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(logs.text()).toContain(`"status":"${status}"`);
    expect(logs.text()).not.toContain(token);
  });

  it("verified starts a face check and hands its token to the browser, never to the logs", async () => {
    fetchMock.mockResolvedValueOnce(Response.json("verified")).mockResolvedValueOnce(Response.json("created"));
    const { token, tokenHash } = generateToken();
    const { res, body } = await call(jsonRequest(URL, { token }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(body).toMatchObject({ ok: true, status: "verified" });
    const faceToken = body.faceToken;
    if (!isTokenShape(faceToken)) throw new Error("expected a face token");
    expect(faceToken).not.toBe(token);

    const second = fetchMock.mock.calls[1];
    expect(String(second?.[0])).toBe("https://proj.supabase.co/rest/v1/rpc/create_face_check");
    expect(JSON.parse(String(second?.[1]?.body))).toEqual({
      p_verify_token_hash: tokenHash,
      p_face_token_hash: hashToken(faceToken),
    });
    expect(logs.text()).toContain("face_check_started");
    expect(logs.text()).not.toContain(token);
    expect(logs.text()).not.toContain(faceToken);
  });

  it.each(["exists", "not_verified"] as const)("verified without a face token when the database says %s", async (result) => {
    fetchMock.mockResolvedValueOnce(Response.json("verified")).mockResolvedValueOnce(Response.json(result));
    const { body } = await call(jsonRequest(URL, { token: generateToken().token }));
    expect(body).toEqual({ ok: true, status: "verified" });
    expect(logs.text()).toContain(`face_check_skipped_${result}`);
  });

  it("verified without a face token when starting the check fails", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json("verified"))
      .mockResolvedValueOnce(Response.json({ code: "PGRST202", message: "no function" }, { status: 404 }));
    const { res, body } = await call(jsonRequest(URL, { token: generateToken().token }));
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true, status: "verified" });
    expect(logs.text()).toContain("face_check_create_failed");
    // Never retried: a lost response may have inserted.
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([{}, { token: "" }, { token: "short" }, { token: "a".repeat(44) }, { token: 123 }])(
    "badly shaped token %j is 'invalid' without touching the store",
    async (payload) => {
      const { res, body } = await call(jsonRequest(URL, payload));
      expect(res.status).toBe(200);
      expect(body).toEqual({ ok: true, status: "invalid" });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("503 when Supabase is unreachable, 500 on a 4xx", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    const a = await call(jsonRequest(URL, { token: generateToken().token }));
    expect(a.res.status).toBe(503);
    expect(a.body).toEqual({ ok: false, reason: "unavailable" });
    expect(a.res.headers.get("retry-after")).toBe("30");

    fetchMock.mockResolvedValueOnce(Response.json({ code: "PGRST202", message: "no function" }, { status: 404 }));
    const b = await call(jsonRequest(URL, { token: generateToken().token }));
    expect(b.res.status).toBe(500);
    expect(b.body).toEqual({ ok: false, reason: "server_error" });
  });

  it("503 in production without Supabase", async () => {
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("NODE_ENV", "production");
    const { res, body } = await call(jsonRequest(URL, { token: generateToken().token }));
    expect(res.status).toBe(503);
    expect(body).toEqual({ ok: false, reason: "unavailable" });
  });

  it("429 after 10 requests a minute from one IP, junk tokens included", async () => {
    const ip = freshIp();
    for (let i = 0; i < 10; i++) {
      expect((await call(jsonRequest(URL, { token: "junk" }, { ip }))).res.status).toBe(200);
    }
    const { res, body } = await call(jsonRequest(URL, { token: generateToken().token }, { ip }));
    expect(res.status).toBe(429);
    expect(body).toEqual({ ok: false, reason: "rate_limited" });
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
  });

  it.each(["text/plain", "application/x-www-form-urlencoded", null])("415 for %j", async (contentType) => {
    const { res } = await call(rawRequest(URL, JSON.stringify({ token: "x" }), { contentType }));
    expect(res.status).toBe(415);
  });

  it("400 for bad JSON, 413 over 1KB", async () => {
    expect((await call(rawRequest(URL, '{"token":'))).res.status).toBe(400);
    expect((await call(rawRequest(URL, "[]"))).res.status).toBe(400);
    expect((await call(jsonRequest(URL, { token: "a".repeat(2000) }))).res.status).toBe(413);
  });

  it.each(["GET", "HEAD", "PUT", "PATCH", "DELETE"] as const)("%s is a JSON 405 and never consumes", async (method) => {
    const res = route[method](new Request(`${URL}?token=${generateToken().token}`, { method }));
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
