// End to end through the real store, verification and email modules, with Supabase and
// Resend mocked at fetch. The point: what an outsider sees (status, body, headers) is the
// same whether the address is new, signed up but unverified, verified, or over its cap.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bestieTypes, neighborhoods } from "@/content/landing";
import { captureLogs, chatAnswers, jsonRequest } from "./helpers";

const pending = vi.hoisted(() => [] as Array<() => unknown>);
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void pending.push(fn) }));

const signup = await import("@/app/api/signup/route");
const resend = await import("@/app/api/verify/resend/route");

const EMAIL = "jordan.secretname@acme-corp.io";
type Rpc = "created" | "rate_limited" | "already_verified" | "no_signup";

const fetchMock = vi.fn<typeof fetch>();
let logs: ReturnType<typeof captureLogs>;

function backend({ inserted, rpc }: { inserted: boolean; rpc: Rpc }) {
  fetchMock.mockImplementation(async (input) => {
    const url = String(input);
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
  const seen = { status: res.status, body: await res.text(), headers };
  await Promise.all(pending.splice(0).map((fn) => fn()));
  return seen;
}

describe("no enumeration", () => {
  const cases: Array<[string, { inserted: boolean; rpc: Rpc }, number]> = [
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
    const all: Array<[string, { inserted: boolean; rpc: Rpc }, number]> = [
      ...cases,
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

  it("the email goes out after the response, not before", async () => {
    backend({ inserted: true, rpc: "created" });
    const res = await signup.POST(jsonRequest("http://localhost/api/signup", profile()));
    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls.map(([u]) => String(u)).some((u) => u.includes("rpc"))).toBe(false);
    expect(pending).toHaveLength(1);
    await Promise.all(pending.splice(0).map((fn) => fn()));
    expect(resendCalls()).toHaveLength(1);
  });
});
