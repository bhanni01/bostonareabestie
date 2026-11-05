import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminPost, contact, fakeStore, introRow, PASSWORD, round } from "./admin-fakes";
import { captureLogs } from "./helpers";

vi.mock("@/lib/server/matching-store", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/matching-store")>()),
  getMatchingStore: vi.fn(),
}));

const { getMatchingStore } = await import("@/lib/server/matching-store");
const send = await import("@/app/admin/send/route.local");
const { resetAdminFailures } = await import("@/lib/server/admin-auth");

const KEY = "re_secret_key_never_logged";
const fetchMock = vi.fn<typeof fetch>();
let logs: ReturnType<typeof captureLogs>;

const people = [1, 2, 3, 4, 5].map((id) => contact(id));

function setup(rows = [introRow(11, [1, 2]), introRow(12, [3, 4])], contacts = people) {
  const store = fakeStore({ round: round(rows), contacts });
  vi.mocked(getMatchingStore).mockReturnValue(store);
  return store;
}

function post(form: Record<string, string>) {
  return send.POST(adminPost("/admin/send", form));
}

function location(res: Response): URLSearchParams {
  return new URL(res.headers.get("location") ?? "", "http://localhost").searchParams;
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
});

function expectNothingPersonalLogged() {
  const text = logs.text();
  for (const c of people) {
    expect(text).not.toContain(c.email);
    expect(text).not.toContain(c.phone);
    expect(text).not.toContain(c.firstName);
  }
  expect(text).not.toContain(KEY);
}

describe("POST /admin/send", () => {
  it("has maxDuration 60", () => {
    expect(send.maxDuration).toBe(60);
  });

  it("claims, sends one email per intro with its idempotency key, then finishes", async () => {
    const store = setup();
    const res = await post({ round_id: "7", expected: "2", confirm: "yes" });
    expect(res.status).toBe(303);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(Object.fromEntries(location(res))).toEqual({ result: "sent", n: "2", f: "0", left: "0" });

    expect(store.claimIntro.mock.calls.map((c) => c[0]).sort()).toEqual([11, 12]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const bodies = fetchMock.mock.calls.map(([url, init]) => {
      expect(String(url)).toBe("https://api.resend.com/emails");
      return { key: new Headers(init?.headers).get("idempotency-key"), body: JSON.parse(String(init?.body)) };
    });
    const first = bodies.find((b) => b.key === "intro-11");
    expect(first?.body.to).toEqual([people[0]?.email, people[1]?.email]);
    expect(first?.body.from).toBe("Boston Area Bestie <bestie@bostonareabestie.com>");
    expect(first?.body).not.toHaveProperty("reply_to");
    expect(first?.body.subject).toBe("meet your boston area bestie");
    expect(bodies.map((b) => b.key).sort()).toEqual(["intro-11", "intro-12"]);
    expect(store.finishIntro).toHaveBeenCalledWith(11, "re_abc123");
    expect(store.finishIntro).toHaveBeenCalledWith(12, "re_abc123");
    expect(store.failIntro).not.toHaveBeenCalled();
    expectNothingPersonalLogged();
  });

  it("when=8am hands each intro to Resend with scheduled_at at the next 8am in Boston", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-05T05:05:00Z") });
    try {
      const store = setup();
      const res = await post({ round_id: "7", expected: "2", confirm: "yes", when: "8am" });
      expect(Object.fromEntries(location(res))).toEqual({ result: "scheduled", n: "2", f: "0" });
      for (const [, init] of fetchMock.mock.calls) {
        expect(JSON.parse(String(init?.body)).scheduled_at).toBe("2026-11-05T08:00:00-05:00");
      }
      expect(store.finishIntro).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends right away with no scheduled_at when `when` is missing or now", async () => {
    setup();
    await post({ round_id: "7", expected: "2", confirm: "yes", when: "now" });
    for (const [, init] of fetchMock.mock.calls) {
      expect(JSON.parse(String(init?.body))).not.toHaveProperty("scheduled_at");
    }
  });

  it("refuses an unknown `when`", async () => {
    const store = setup();
    const res = await post({ round_id: "7", expected: "2", confirm: "yes", when: "tuesday" });
    expect(location(res).get("result")).toBe("bad_request");
    expect(store.openRound).not.toHaveBeenCalled();
  });

  it("refuses without the checkbox, before touching the store", async () => {
    const store = setup();
    const res = await post({ round_id: "7", expected: "2" });
    expect(location(res).get("result")).toBe("not_confirmed");
    expect(store.openRound).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses when the expected count or round doesn't match", async () => {
    setup();
    expect(location(await post({ round_id: "7", expected: "3", confirm: "yes" })).get("result")).toBe("count_mismatch");
    expect(location(await post({ round_id: "8", expected: "2", confirm: "yes" })).get("result")).toBe("round_changed");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses past the daily cap", async () => {
    vi.stubEnv("RESEND_DAILY_CAP", "5");
    const store = setup();
    store.countSentToday.mockResolvedValue(2);
    const res = await post({ round_id: "7", expected: "2", confirm: "yes" });
    expect(location(res).get("result")).toBe("over_cap");
    expect(store.claimIntro).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses in production without RESEND_API_KEY", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    setup();
    expect(location(await post({ round_id: "7", expected: "2", confirm: "yes" })).get("result")).toBe("resend_missing");
  });

  it("never sends an intro it didn't claim (a second click or tab)", async () => {
    const store = setup();
    store.claimIntro.mockResolvedValue(false);
    const res = await post({ round_id: "7", expected: "2", confirm: "yes" });
    expect(location(res).get("n")).toBe("0");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.finishIntro).not.toHaveBeenCalled();
  });

  it("skips intros already sent, removed or stuck; sends nothing when none are left", async () => {
    const old = new Date(Date.now() - 25 * 3_600_000).toISOString();
    const store = setup([
      introRow(11, [1, 2], { status: "sent", sentAt: old }),
      introRow(12, [3, 4], { status: "removed" }),
      introRow(13, [1, 5], { status: "sending", claimedAt: old }),
    ]);
    const res = await post({ round_id: "7", expected: "0", confirm: "yes" });
    expect(location(res).get("result")).toBe("sent");
    expect(store.claimIntro).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a partial failure marks only the failed intro, without logging Resend's body", async () => {
    const store = setup();
    fetchMock.mockImplementation(async (_url, init) => {
      const key = new Headers(init?.headers).get("idempotency-key");
      return key === "intro-12"
        ? Response.json({ message: `invalid to: ${people[2]?.email}` }, { status: 422 })
        : Response.json({ id: "re_ok" });
    });
    const res = await post({ round_id: "7", expected: "2", confirm: "yes" });
    expect(Object.fromEntries(location(res))).toMatchObject({ result: "sent", n: "1", f: "1" });
    expect(store.finishIntro).toHaveBeenCalledTimes(1);
    expect(store.finishIntro).toHaveBeenCalledWith(11, "re_ok");
    expect(store.failIntro).toHaveBeenCalledTimes(1);
    expect(store.failIntro).toHaveBeenCalledWith(12, "http_422");
    expect(logs.text()).toContain('"status":422');
    expectNothingPersonalLogged();
  });

  it("leaves an intro `sending` (no failIntro) when Resend times out", async () => {
    const store = setup([introRow(11, [1, 2])]);
    fetchMock.mockRejectedValue(Object.assign(new Error("t"), { name: "TimeoutError" }));
    const res = await post({ round_id: "7", expected: "1", confirm: "yes" });
    expect(location(res).get("f")).toBe("1");
    expect(store.failIntro).not.toHaveBeenCalled();
    expect(store.finishIntro).not.toHaveBeenCalled();
  });

  it("retries once on Resend's 429 with the same key", async () => {
    const store = setup([introRow(11, [1, 2])]);
    fetchMock
      .mockResolvedValueOnce(new Response("{}", { status: 429, headers: { "retry-after": "0" } }))
      .mockResolvedValueOnce(Response.json({ id: "re_2" }));
    await post({ round_id: "7", expected: "1", confirm: "yes" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const keys = fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).get("idempotency-key"));
    expect(keys).toEqual(["intro-11", "intro-11"]);
    expect(store.finishIntro).toHaveBeenCalledWith(11, "re_2");
  });

  it("drops an intro whose member is no longer eligible at send time", async () => {
    const store = setup([introRow(11, [1, 2]), introRow(12, [3, 4])], people.filter((c) => c.id !== 4));
    const res = await post({ round_id: "7", expected: "2", confirm: "yes" });
    expect(Object.fromEntries(location(res))).toMatchObject({ n: "1", f: "1" });
    expect(store.failIntro).toHaveBeenCalledWith(12, "member_ineligible");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("drops a pair whose other member was deleted", async () => {
    const store = setup([introRow(11, [1], { size: 2 })]);
    await post({ round_id: "7", expected: "1", confirm: "yes" });
    expect(store.failIntro).toHaveBeenCalledWith(11, "member_left");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never sends a group short after a member was deleted (regression)", async () => {
    // A group of 3 lost one member to deletion: 2 people are left, both still eligible.
    const store = setup([introRow(12, [1, 2], { kind: "group", size: 3 })]);
    await post({ round_id: "7", expected: "1", confirm: "yes" });
    expect(store.claimIntro).toHaveBeenCalledWith(12);
    expect(store.failIntro).toHaveBeenCalledWith(12, "member_left");
    expect(store.finishIntro).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends at most 3 at a time", async () => {
    const rows = [1, 2, 3, 4, 5, 6].map((i) => introRow(20 + i, [1, 2]));
    setup(rows);
    let live = 0;
    let peak = 0;
    fetchMock.mockImplementation(async () => {
      live++;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 5));
      live--;
      return Response.json({ id: "re_x" });
    });
    await post({ round_id: "7", expected: "6", confirm: "yes" });
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(peak).toBe(3);
  });

  it("escapes member text in the email and keeps `to` to bare addresses", async () => {
    const evil = [
      contact(1, { firstName: '<img src=x onerror="alert(1)">', icebreaker: "<b>hi</b>" + "x".repeat(300) }),
      contact(2, { neighborhood: "back bay</td><script>" }),
    ];
    setup([introRow(11, [1, 2])], evil);
    await post({ round_id: "7", expected: "1", confirm: "yes" });
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.to).toEqual([evil[0]?.email, evil[1]?.email]);
    expect(body.html).not.toContain("<img src=x");
    expect(body.html).not.toContain("<script>");
    expect(body.html).toContain("&lt;img src=x");
    expect(body.html).toContain(`mailto:${evil[0]?.email ?? ""}`);
    expect(body.html).not.toContain("tel:");
    expect(body.text.length).toBeLessThan(2000);
  });
});
