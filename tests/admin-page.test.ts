import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminGet, adminPost, contact, fakeStore, introRow, PASSWORD, round } from "./admin-fakes";
import { captureLogs } from "./helpers";

vi.mock("@/lib/server/matching-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/matching-store")>()),
  getMatchingStore: vi.fn(),
}));

const storeModule = await import("@/lib/server/matching-store");
const { getMatchingStore, createMemoryMatchingStore, MatchingStateError, MatchingSchemaMissingError } = storeModule;
const { GET } = await import("@/app/admin/route.local");
const roundRoute = await import("@/app/admin/round/route.local");
const introRoute = await import("@/app/admin/intro/route.local");
const sendRoute = await import("@/app/admin/send/route.local");
const policyRoute = await import("@/app/admin/policy/route.local");
const { resetAdminFailures } = await import("@/lib/server/admin-auth");
const robots = (await import("@/app/robots")).default;

const fetchMock = vi.fn<typeof fetch>();
let logs: ReturnType<typeof captureLogs>;

beforeEach(() => {
  vi.stubEnv("ADMIN_PASSWORD", PASSWORD);
  vi.stubEnv("ADMIN_LOCAL", "1");
  vi.stubEnv("RESEND_API_KEY", "re_key");
  resetAdminFailures();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => Response.json({ id: "re_1" }));
  vi.stubGlobal("fetch", fetchMock);
  logs = captureLogs();
});
afterEach(() => {
  logs.restore();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function html(req = adminGet()): Promise<string> {
  const res = await GET(req);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("text/html");
  return res.text();
}

function result(res: Response): string | null {
  return new URL(res.headers.get("location") ?? "", "http://localhost").searchParams.get("result");
}

describe("GET /admin", () => {
  it("shows the draft: people, percent, reasons, preview, send form with a required checkbox", async () => {
    const people = [contact(1, { firstName: "Ana" }), contact(2, { firstName: "Bea" })];
    vi.mocked(getMatchingStore).mockReturnValue(fakeStore({ round: round([introRow(11, [1, 2])]), contacts: people }));
    const page = await html();
    expect(page).toContain("Ana");
    expect(page).toContain("82%");
    expect(page).toContain("you both love running");
    expect(page).toContain("<pre>");
    expect(page).toContain(people[0]?.email);
    expect(page).toMatch(/<input type="checkbox" name="confirm" value="yes" required> i checked 1 intro/);
    expect(page).toContain('name="expected" value="1"');
    expect(page).toContain('name="round_id" value="7"');
    expect(page).toContain("send 1 intro");
    expect(page).not.toMatch(/<script/i);
    expect(page).not.toMatch(/\son[a-z]+=/i);
  });

  it("escapes everything members typed", async () => {
    const people = [
      contact(1, { firstName: "<script>alert(1)</script>", neighborhood: '"><img src=x>' }),
      contact(2, { icebreaker: "</pre><script>x</script>" }),
    ];
    vi.mocked(getMatchingStore).mockReturnValue(fakeStore({ round: round([introRow(11, [1, 2])]), contacts: people }));
    const page = await html();
    expect(page).not.toMatch(/<script/i);
    expect(page).not.toContain("<img src=x>");
    expect(page).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("shows setup problems and the quota", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("MATCH_FROM_EMAIL", "someone@gmail.com");
    vi.stubEnv("RESEND_DAILY_CAP", "50");
    const store = fakeStore();
    store.countSentToday.mockResolvedValue(20);
    vi.mocked(getMatchingStore).mockReturnValue(store);
    const page = await html();
    expect(page).toContain("RESEND_API_KEY is not set");
    expect(page).toContain("MATCH_FROM_EMAIL must be");
    expect(page).toContain("20 of 50");
    expect(page).toContain("30 more fit today");
    expect(page).toContain("make this week&#39;s matches");
  });

  it("says when migration 008 is missing", async () => {
    const store = fakeStore();
    store.loadPool.mockRejectedValue(new MatchingSchemaMissingError());
    vi.mocked(getMatchingStore).mockReturnValue(store);
    expect(await html()).toContain("008_matching.sql");
  });

  it("hides the send button when the recipients pass today's cap", async () => {
    vi.stubEnv("RESEND_DAILY_CAP", "1");
    vi.mocked(getMatchingStore).mockReturnValue(
      fakeStore({ round: round([introRow(11, [1, 2])]), contacts: [contact(1), contact(2)] }),
    );
    const page = await html();
    expect(page).toContain("more than fit today");
    expect(page).not.toContain('action="/admin/send"');
  });

  it("offers the policy update with how many fit today", async () => {
    vi.stubEnv("RESEND_DAILY_CAP", "10");
    const store = fakeStore();
    store.loadPool.mockResolvedValue({ members: [], incomplete: [{ id: 9, firstName: "Zed", missing: ["gender"] }], notConsented: 25 });
    store.countSentToday.mockResolvedValue(4);
    vi.mocked(getMatchingStore).mockReturnValue(store);
    const page = await html();
    expect(page).toContain("email the policy update (6 fit today)");
    expect(page).toContain("Zed");
    expect(page).toContain("missing gender");
  });

  it("shows a banner for a result code and ignores unknown ones", async () => {
    vi.mocked(getMatchingStore).mockReturnValue(fakeStore());
    expect(await html(adminGet("/admin?result=sent&n=3&f=1"))).toContain("sent 3 intros. 1 didn");
    expect(await html(adminGet("/admin?result=<b>"))).not.toContain('class="banner"');
  });

  it("is disallowed in robots.txt", () => {
    const rules = robots().rules;
    const list = Array.isArray(rules) ? rules : [rules];
    expect(list.flatMap((r) => r.disallow ?? [])).toEqual(expect.arrayContaining(["/admin", "/share-ok"]));
  });
});

describe("POST /admin/round and /admin/intro", () => {
  it("refuses to make a second draft", async () => {
    const store = fakeStore({ round: round([introRow(11, [1, 2])]) });
    vi.mocked(getMatchingStore).mockReturnValue(store);
    expect(result(await roundRoute.POST(adminPost("/admin/round", { action: "create" })))).toBe("round_exists");
    expect(store.createRound).not.toHaveBeenCalled();
  });

  it("maps the store's round_exists race to the same result", async () => {
    const store = fakeStore({ contacts: [1, 2, 3, 4].map((i) => contact(i)) });
    store.createRound.mockRejectedValue(new MatchingStateError("round_exists"));
    vi.mocked(getMatchingStore).mockReturnValue(store);
    const res = await roundRoute.POST(adminPost("/admin/round", { action: "create" }));
    expect(["round_exists", "round_empty"]).toContain(result(res));
  });

  it("feeds last round's sat-out members to the matcher", async () => {
    const store = fakeStore({ contacts: [1, 2, 3].map((i) => contact(i)) });
    store.loadPriorityIds.mockResolvedValue([3]);
    vi.mocked(getMatchingStore).mockReturnValue(store);
    expect(result(await roundRoute.POST(adminPost("/admin/round", { action: "create" })))).toBe("created");
    const run = store.createRound.mock.calls[0]?.[0];
    expect(run?.intros.flatMap((i) => i.memberIds)).toContain(3);
  });

  it("won't discard once something went out", async () => {
    const store = fakeStore({ round: round([introRow(11, [1, 2], { status: "sent" })]) });
    vi.mocked(getMatchingStore).mockReturnValue(store);
    expect(result(await roundRoute.POST(adminPost("/admin/round", { action: "discard", round_id: "7" })))).toBe(
      "round_changed",
    );
    expect(store.discardRound).not.toHaveBeenCalled();
  });

  it("removes and restores a draft intro, never a sent one", async () => {
    const store = fakeStore({
      round: round([introRow(11, [1, 2]), introRow(12, [3, 4], { status: "removed" }), introRow(13, [1, 3], { status: "sent" })]),
    });
    vi.mocked(getMatchingStore).mockReturnValue(store);
    expect(result(await introRoute.POST(adminPost("/admin/intro", { intro_id: "11", removed: "1" })))).toBe("intro_removed");
    expect(result(await introRoute.POST(adminPost("/admin/intro", { intro_id: "12", removed: "0" })))).toBe("intro_restored");
    expect(result(await introRoute.POST(adminPost("/admin/intro", { intro_id: "13", removed: "1" })))).toBe("intro_failed");
    expect(result(await introRoute.POST(adminPost("/admin/intro", { intro_id: "x", removed: "1" })))).toBe("bad_request");
    expect(store.setIntroRemoved.mock.calls).toEqual([
      [11, true],
      [12, false],
    ]);
  });

  it("marks an intro stuck over 24h as failed, but not a recent one", async () => {
    const old = new Date(Date.now() - 25 * 3_600_000).toISOString();
    const recent = new Date(Date.now() - 60_000).toISOString();
    const store = fakeStore({
      round: round([introRow(11, [1, 2], { status: "sending", claimedAt: old }), introRow(12, [3, 4], { status: "sending", claimedAt: recent })]),
    });
    vi.mocked(getMatchingStore).mockReturnValue(store);
    expect(result(await introRoute.POST(adminPost("/admin/intro", { intro_id: "11", stuck: "1" })))).toBe("intro_marked_failed");
    expect(result(await introRoute.POST(adminPost("/admin/intro", { intro_id: "12", stuck: "1" })))).toBe("intro_failed");
    expect(store.failIntro.mock.calls).toEqual([[11, "stuck"]]);
  });
});

describe("POST /admin/policy", () => {
  it("sends one email per member with its own single-use link, up to today's cap", async () => {
    vi.stubEnv("RESEND_DAILY_CAP", "10");
    const store = fakeStore();
    store.countSentToday.mockResolvedValue(8);
    store.listNeedingShareConsent.mockResolvedValue([
      { id: 1, email: "first.person@example.com", firstName: "Ana" },
      { id: 2, email: "second.person@example.com", firstName: "Bea" },
    ]);
    vi.mocked(getMatchingStore).mockReturnValue(store);
    const res = await policyRoute.POST(adminPost("/admin/policy", {}));
    expect(result(res)).toBe("policy_sent");
    expect(store.listNeedingShareConsent).toHaveBeenCalledWith(2);
    expect(store.createShareToken).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const hashes = store.createShareToken.mock.calls.map((c) => c[1]);
    expect(new Set(hashes).size).toBe(2);
    for (const [, init] of fetchMock.mock.calls) {
      const body = JSON.parse(String(init?.body));
      expect(body.to).toHaveLength(1);
      const token = /\/share-ok#token=([A-Za-z0-9_-]{43})/.exec(body.text)?.[1];
      expect(token).toBeTruthy();
      expect(hashes).not.toContain(token);
      expect(logs.text()).not.toContain(token);
      expect(body.text).toContain("pause or stop intros");
    }
    expect(logs.text()).not.toContain("first.person");
  });

  it("drops the link when Resend refuses the email, so the member is asked again (regression)", async () => {
    const store = fakeStore();
    store.listNeedingShareConsent.mockResolvedValue([
      { id: 1, email: "first.person@example.com", firstName: "Ana" },
      { id: 2, email: "second.person@example.com", firstName: "Bea" },
    ]);
    vi.mocked(getMatchingStore).mockReturnValue(store);
    fetchMock.mockReset();
    fetchMock
      .mockImplementationOnce(async () => new Response("bad", { status: 422 }))
      .mockImplementationOnce(async () => {
        throw new TypeError("fetch failed");
      });
    await policyRoute.POST(adminPost("/admin/policy", {}));
    const hashes = store.createShareToken.mock.calls.map((c) => c[1]);
    // The refused one is dropped; the network error may have landed, so its link stays.
    expect(store.dropShareToken).toHaveBeenCalledTimes(1);
    expect(hashes).toContain(store.dropShareToken.mock.calls[0]?.[0]);
  });

  it("refuses when today's cap is used up", async () => {
    vi.stubEnv("RESEND_DAILY_CAP", "5");
    const store = fakeStore();
    store.countSentToday.mockResolvedValue(5);
    vi.mocked(getMatchingStore).mockReturnValue(store);
    expect(result(await policyRoute.POST(adminPost("/admin/policy", {})))).toBe("policy_over_cap");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("the whole flow on the dev memory store", () => {
  it("make -> review -> send -> a second send sends nothing", async () => {
    const store = createMemoryMatchingStore();
    vi.mocked(getMatchingStore).mockReturnValue(store);

    const made = await roundRoute.POST(adminPost("/admin/round", { action: "create" }));
    expect(result(made)).toBe("created");
    const draft = await store.openRound();
    expect(draft).not.toBeNull();
    if (!draft) return;
    const n = draft.intros.length;
    expect(n).toBeGreaterThan(0);

    const page = await html();
    expect(page).toContain(`i checked ${n} intro`);

    const sent = await sendRoute.POST(adminPost("/admin/send", { round_id: String(draft.id), expected: String(n), confirm: "yes" }));
    expect(result(sent)).toBe("sent");
    expect(fetchMock).toHaveBeenCalledTimes(n);
    const keys = fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).get("idempotency-key"));
    expect(new Set(keys).size).toBe(n);

    fetchMock.mockClear();
    const again = await sendRoute.POST(adminPost("/admin/send", { round_id: String(draft.id), expected: String(n), confirm: "yes" }));
    expect(["round_changed", "count_mismatch"]).toContain(result(again));
    expect(fetchMock).not.toHaveBeenCalled();

    // Regression: the sent round used to vanish from /admin once it closed.
    const after = await html();
    expect(after).toContain(`last round #${draft.id}, sent`);
    expect(after).toContain(`${n} ${n === 1 ? "intro" : "intros"} sent.`);
    expect(after).not.toContain(`action="/admin/send"`);
    expect(after.match(/<span class="tag">sent<\/span>/g)?.length).toBe(n);
  });
});
