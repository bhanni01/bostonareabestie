// End to end through the real store, verification and email modules, with Supabase and
// Resend mocked at fetch. The point: what an outsider sees (status, body, headers) is the
// same whether the address is new, signed up but unverified, verified, or over its cap, with
// migration 007 (answers ride on the link) and without it (insert, then link).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bestieTypes, neighborhoods } from "@/content/landing";
import { captureLogs, chatAnswers, jsonRequest } from "./helpers";

const pending = vi.hoisted(() => [] as Array<() => unknown>);
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void pending.push(fn) }));

const signup = await import("@/app/api/signup/route");
const resend = await import("@/app/api/verify/resend/route");

const EMAIL = "jordan.secretname@acme-corp.io";
type Rpc = "created" | "rate_limited" | "global_limited" | "already_verified" | "no_signup";
type Setup = { inserted: boolean; rpc: Rpc; schema?: "007" | "legacy" };

const fetchMock = vi.fn<typeof fetch>();
let logs: ReturnType<typeof captureLogs>;

function backend({ inserted, rpc, schema = "legacy" }: Setup) {
  fetchMock.mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("/rpc/create_signup_verification") || url.includes("/rpc/reissue_signup_verification")) {
      if (schema === "legacy") return Response.json({ code: "PGRST202", message: "x" }, { status: 404 });
      if (url.includes("reissue")) {
        return Response.json([{ status: rpc === "created" ? "created" : "not_found", email: rpc === "created" ? EMAIL : null }]);
      }
      return Response.json(rpc);
    }
    if (url.includes("/rest/v1/signups")) return Response.json(inserted ? [{ id: 1 }] : [], { status: 201 });
    if (url.includes("/rpc/create_email_verification")) return Response.json(rpc);
    if (url === "https://api.resend.com/emails") return Response.json({ id: "e_1" });
    return new Response("unexpected", { status: 500 });
  });
}

const resendCalls = () => fetchMock.mock.calls.filter(([u]) => String(u) === "https://api.resend.com/emails");

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "https://proj.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  vi.stubEnv("RESEND_API_KEY", "re_test");
  pending.length = 0;
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  logs = captureLogs();
});
afterEach(() => {
  logs.restore();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const profile = () => ({
  firstName: "Jordan",
  email: EMAIL,
  phone: "(617) 555-0142",
  meet: "everyone",
  neighborhood: neighborhoods[0],
  bestieTypes: [bestieTypes.items[0]],
  saturday: "",
  ...chatAnswers(),
  smsConsent: true,
});

async function observe(res: Response) {
  const headers = [...res.headers.entries()].filter(([k]) => k !== "date").sort();
  // The signup handle is random per request: compare its shape, not its value.
  const body = (await res.text()).replace(/"handle":"[A-Za-z0-9_-]{43}"/, '"handle":"<43>"');
  const seen = { status: res.status, body, headers };
  await Promise.all(pending.splice(0).map((fn) => fn()));
  return seen;
}

describe("no enumeration", () => {
  const cases: Array<[string, Setup, number]> = [
    ["007: link created", { inserted: false, rpc: "created", schema: "007" }, 1],
    ["007: over 3/hour", { inserted: false, rpc: "rate_limited", schema: "007" }, 0],
    ["007: over the global cap", { inserted: false, rpc: "global_limited", schema: "007" }, 0],
    ["new signup", { inserted: true, rpc: "created" }, 1],
    ["existing, not verified", { inserted: false, rpc: "created" }, 1],
    ["existing, not verified, over 3/hour", { inserted: false, rpc: "rate_limited" }, 0],
    ["existing, already verified", { inserted: false, rpc: "already_verified" }, 0],
  ];

  it("POST /api/signup answers identically; only unverified, under-cap addresses get mail", async () => {
    const seen = [];
    for (const [, setup, mails] of cases) {
      backend(setup);
      fetchMock.mockClear();
      seen.push(await observe(await signup.POST(jsonRequest("http://localhost/api/signup", profile()))));
      expect(resendCalls()).toHaveLength(mails);
    }
    for (const s of seen) expect(s).toEqual(seen[0]);
    expect(seen[0]?.status).toBe(200);
    expect(logs.text()).not.toContain(EMAIL);
  });

  it("POST /api/verify/resend answers identically, unknown addresses included", async () => {
    const all: Array<[string, Setup, number]> = [
      ...cases.filter(([, s]) => s.schema !== "007"),
      ["never signed up", { inserted: false, rpc: "no_signup" }, 0],
    ];
    const seen = [];
    for (const [, setup, mails] of all) {
      backend(setup);
      fetchMock.mockClear();
      seen.push(await observe(await resend.POST(jsonRequest("http://localhost/api/verify/resend", { email: EMAIL }))));
      expect(resendCalls()).toHaveLength(mails);
    }
    for (const s of seen) expect(s).toEqual(seen[0]);
    expect(logs.text()).not.toContain(EMAIL);
  });

  it("POST /api/verify/resend by handle answers identically whether or not a link goes out", async () => {
    const seen = [];
    for (const [rpc, mails] of [["created", 1], ["rate_limited", 0]] as const) {
      backend({ inserted: false, rpc, schema: "007" });
      fetchMock.mockClear();
      seen.push(await observe(await resend.POST(jsonRequest("http://localhost/api/verify/resend", { handle: "h".repeat(43) }))));
      expect(resendCalls()).toHaveLength(mails);
    }
    backend({ inserted: false, rpc: "created" });
    seen.push(await observe(await resend.POST(jsonRequest("http://localhost/api/verify/resend", { handle: "h".repeat(43) }))));
    for (const s of seen) expect(s).toEqual(seen[0]);
    expect(logs.text()).not.toContain(EMAIL);
  });

  it("the email goes out after the response, not before", async () => {
    backend({ inserted: false, rpc: "created", schema: "007" });
    const res = await signup.POST(jsonRequest("http://localhost/api/signup", profile()));
    expect(res.status).toBe(200);
    // The create call runs before the response (it never reads signups); the email doesn't.
    expect(resendCalls()).toHaveLength(0);
    expect(pending).toHaveLength(1);
    await Promise.all(pending.splice(0).map((fn) => fn()));
    expect(resendCalls()).toHaveLength(1);
  });
});
