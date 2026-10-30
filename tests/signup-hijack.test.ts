// The security review's top finding, end to end through the real routes and the in-memory
// verification store: someone signs up first with another person's email, then the owner signs
// up, then the owner clicks their link. The owner's answers must be what gets confirmed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bestieTypes, neighborhoods } from "@/content/landing";
import { captureLogs, chatAnswers, freshIp, jsonRequest } from "./helpers";

const pending = vi.hoisted(() => [] as Array<() => unknown>);
const sent = vi.hoisted(() => [] as Array<{ to: string; url: string }>);
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void pending.push(fn) }));
vi.mock("@/lib/server/email", () => ({
  sendVerificationEmail: vi.fn(async (m: { to: string; url: string }) => {
    sent.push(m);
    return { sent: true };
  }),
}));

const signup = await import("@/app/api/signup/route");
const verify = await import("@/app/api/verify/route");
const resend = await import("@/app/api/verify/resend/route");
const { getVerificationStore } = await import("@/lib/server/verification");

const EMAIL = "sam.owner@gmail.com";
let logs: ReturnType<typeof captureLogs>;

beforeEach(() => {
  for (const n of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SIGNUP_WEBHOOK_URL", "TURNSTILE_SECRET_KEY"]) vi.stubEnv(n, "");
  pending.length = 0;
  sent.length = 0;
  logs = captureLogs();
});
afterEach(() => {
  logs.restore();
  vi.unstubAllEnvs();
});

const profile = (firstName: string, phone: string) => ({
  firstName,
  email: EMAIL,
  phone,
  meet: "everyone",
  neighborhood: neighborhoods[0],
  bestieTypes: [bestieTypes.items[0]],
  saturday: "",
  ...chatAnswers(),
  lifeStage: "professional",
  openToOtherStages: true,
  smsConsent: true,
});

async function post(route: { POST: (r: Request) => Promise<Response> }, url: string, body: unknown) {
  const res = await route.POST(jsonRequest(url, body, { ip: freshIp() }));
  const json = (await res.json()) as Record<string, unknown>;
  await Promise.all(pending.splice(0).map((fn) => fn()));
  return { status: res.status, json };
}

const tokenOf = (url: string) => new URLSearchParams(new URL(url).hash.slice(1)).get("token") ?? "";

describe("signup hijack", () => {
  it("an attacker who signs up first can't get their profile verified by the owner", async () => {
    const attacker = await post(signup, "http://localhost/api/signup", profile("Mallory", "(212) 555-0199"));
    const owner = await post(signup, "http://localhost/api/signup", profile("Sam", "(617) 555-0142"));
    expect([attacker.status, owner.status]).toEqual([200, 200]);
    expect(sent.map((m) => m.to)).toEqual([EMAIL, EMAIL]);
    const [attackerLink, ownerLink] = sent.map((m) => tokenOf(m.url));

    // The newer link replaced the older one.
    expect((await post(verify, "http://localhost/api/verify", { token: attackerLink })).json.status).toBe("expired");
    expect((await post(verify, "http://localhost/api/verify", { token: ownerLink })).json.status).toBe("verified");

    const store = getVerificationStore();
    const profiles = store && "profiles" in store ? (store.profiles as Map<string, Record<string, unknown>>) : null;
    expect(profiles?.get(EMAIL)).toMatchObject({ first_name: "Sam", phone: "+16175550142" });
  });

  it("resend by handle sends a link for that browser's answers only", async () => {
    const first = await post(signup, "http://localhost/api/signup", { ...profile("Lee", "(617) 555-0123"), email: "lee@acme.io" });
    sent.length = 0;
    const again = await post(resend, "http://localhost/api/verify/resend", { handle: first.json.handle });
    expect(again.status).toBe(200);
    expect(sent.map((m) => m.to)).toEqual(["lee@acme.io"]);
    expect((await post(verify, "http://localhost/api/verify", { token: tokenOf(sent[0]?.url ?? "") })).json.status).toBe("verified");

    // A made-up handle sends nothing and answers the same.
    sent.length = 0;
    const fake = await post(resend, "http://localhost/api/verify/resend", { handle: "x".repeat(43) });
    expect(fake).toEqual(again);
    expect(sent).toHaveLength(0);
  });
});
