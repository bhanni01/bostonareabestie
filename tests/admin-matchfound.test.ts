import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminPost, contact, fakeStore, introRow, member, PASSWORD, round } from "./admin-fakes";
import { captureLogs } from "./helpers";

vi.mock("@/lib/server/matching-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/matching-store")>()),
  getMatchingStore: vi.fn(),
}));

const { getMatchingStore } = await import("@/lib/server/matching-store");
const matchfound = await import("@/app/admin/matchfound/route.local");
const send = await import("@/app/admin/send/route.local");
const roundRoute = await import("@/app/admin/round/route.local");
const { resetAdminFailures } = await import("@/lib/server/admin-auth");
const { notYetConsented, splitByConsent } = await import("@/lib/server/admin-round");

const KEY = "re_secret_key_never_logged";
const fetchMock = vi.fn<typeof fetch>();
let logs: ReturnType<typeof captureLogs>;

// 1+2 both said yes. 3+4: 4 hasn't. 5+6: neither has, and 6 already got a yes link.
const everyone = [1, 2, 3, 4, 5, 6].map((id) => member(id));
const consented = [1, 2, 3];
const rows = [introRow(11, [1, 2]), introRow(12, [3, 4]), introRow(13, [5, 6])];

function setup() {
  const store = fakeStore({ round: round(rows), contacts: consented.map((id) => contact(id)), members: everyone });
  store.loadPreviewPool.mockResolvedValue({ members: everyone, incomplete: [], consentedIds: consented });
  // Never sent a yes link: 4 and 5 (6 got one before), plus 9, who isn't in the round.
  store.listNeedingShareConsent.mockResolvedValue(
    [4, 5, 9].map((id) => ({ id, email: `secret.person${id}@example.com`, firstName: `Person${id}` })),
  );
  vi.mocked(getMatchingStore).mockReturnValue(store);
  return store;
}

function location(res: Response): Record<string, string> {
  return Object.fromEntries(new URL(res.headers.get("location") ?? "", "http://localhost").searchParams);
}

function bodies() {
  return fetchMock.mock.calls.map(([, init]) => ({
    key: new Headers(init?.headers).get("idempotency-key"),
    body: JSON.parse(String(init?.body)) as Record<string, unknown>,
  }));
}

beforeEach(() => {
  vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
  vi.stubEnv("ADMIN_LOCAL", "1");
  vi.stubEnv("RESEND_API_KEY", KEY);
  vi.stubEnv("NODE_ENV", "production");
  resetAdminFailures();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => Response.json({ id: "re_abc123" }));
  vi.stubGlobal("fetch", fetchMock);
  logs = captureLogs();
});
afterEach(() => {
  logs.restore();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("consent split", () => {
  it("waits on any intro with someone who hasn't said yes", () => {
    const waiting = notYetConsented({ members: everyone, consentedIds: consented });
    expect([...waiting].sort()).toEqual([4, 5, 6]);
    const split = splitByConsent(rows, waiting);
    expect(split.ready.map((r) => r.id)).toEqual([11]);
    expect(split.waiting.map((r) => r.id)).toEqual([12, 13]);
  });
});

describe("POST /admin/matchfound", () => {
  it("emails only round members who haven't said yes and never got a link, scheduled for 8am", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-05T05:05:00Z") });
    const store = setup();
    const res = await matchfound.POST(
      adminPost("/admin/matchfound", { round_id: "7", expected: "2", confirm: "1", when: "8am" }),
    );
    expect(location(res)).toEqual({ result: "matchfound_sent", n: "2", f: "0", left: "0" });
    expect(store.createShareToken.mock.calls.map((c) => c[0]).sort()).toEqual([4, 5]);
    const sent = bodies();
    expect(sent.map((b) => b.key).sort()).toEqual(["matchfound-7-4", "matchfound-7-5"]);
    for (const { body } of sent) {
      expect(body.subject).toBe("we found you a boston bestie");
      expect(body.scheduled_at).toBe("2026-11-05T08:00:00-05:00");
      expect(String(body.html)).toMatch(/\/share-ok#token=[A-Za-z0-9_-]+/);
      // Names nobody: no other member's name in the email.
      for (const id of [1, 2, 3, 6]) expect(String(body.text)).not.toContain(`Person${id}`);
    }
    expect(logs.text()).not.toContain("secret.person");
    expect(logs.text()).not.toContain("share-ok#token");
  });

  it("refuses when the count changed since the page loaded", async () => {
    setup();
    const res = await matchfound.POST(adminPost("/admin/matchfound", { round_id: "7", expected: "3", confirm: "1" }));
    expect(location(res).result).toBe("count_mismatch");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses without the checkbox", async () => {
    setup();
    const res = await matchfound.POST(adminPost("/admin/matchfound", { round_id: "7", expected: "2" }));
    expect(location(res).result).toBe("not_confirmed");
  });

  it("drops the link when Resend refuses, so the next click asks again", async () => {
    const store = setup();
    fetchMock.mockImplementation(async () => new Response("bad", { status: 422 }));
    const res = await matchfound.POST(adminPost("/admin/matchfound", { round_id: "7", expected: "2", confirm: "1" }));
    expect(location(res)).toMatchObject({ result: "matchfound_sent", n: "0", f: "2" });
    expect(store.dropShareToken).toHaveBeenCalledTimes(2);
  });
});

describe("POST /admin/send with a mixed round", () => {
  it("sends only intros where everyone said yes and leaves the rest as drafts", async () => {
    const store = setup();
    const res = await send.POST(adminPost("/admin/send", { round_id: "7", expected: "1", confirm: "yes" }));
    expect(location(res)).toMatchObject({ result: "sent", n: "1" });
    expect(store.claimIntro.mock.calls.map((c) => c[0])).toEqual([11]);
    expect(store.failIntro).not.toHaveBeenCalled();
    expect(bodies().map((b) => b.key)).toEqual(["intro-11"]);
  });
});

describe("POST /admin/round everyone=yes", () => {
  it("matches from the preview pool (opted in or not)", async () => {
    const store = setup();
    store.openRound.mockResolvedValue(null);
    await roundRoute.POST(adminPost("/admin/round", { action: "create", everyone: "yes" }));
    expect(store.loadPreviewPool).toHaveBeenCalled();
    expect(store.loadPool).not.toHaveBeenCalled();
  });

  it("uses the opted-in pool without it", async () => {
    const store = setup();
    store.openRound.mockResolvedValue(null);
    await roundRoute.POST(adminPost("/admin/round", { action: "create" }));
    expect(store.loadPool).toHaveBeenCalled();
    expect(store.loadPreviewPool).not.toHaveBeenCalled();
  });
});
