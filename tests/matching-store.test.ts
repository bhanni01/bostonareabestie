import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MatchRun } from "@/lib/matching/types";
import {
  createMemoryMatchingStore,
  createSupabaseMatchingStore,
  getMatchingStore,
  isMatchingSchemaMissing,
  MatchingSchemaMissingError,
  MatchingStateError,
  parseMemberRow,
  safeCode,
  seedMembers,
} from "@/lib/server/matching-store";
import { StoreWriteError } from "@/lib/server/store";

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function calls() {
  return fetchMock.mock.calls.map(([url, init]) => ({
    url: decodeURIComponent(String(url)),
    method: init?.method,
    body: init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined,
    headers: new Headers(init?.headers),
  }));
}

const row = (over: Record<string, unknown> = {}) => ({
  id: 1,
  first_name: "Maya",
  age: 30,
  birth_date: "1996-04-12",
  gender: "woman",
  pronouns: "she_her",
  meet: "everyone",
  age_min: 24,
  age_max: 38,
  life_stage: "professional",
  open_to_other_stages: true,
  neighborhood: "back bay",
  travel: "transit",
  tenure: "2_to_5",
  life_now: ["new_job"],
  bestie_types: ["coffee & brunch ☕"],
  interests: ["dogs"],
  hang_size: "either",
  social_battery: "middle",
  availability: ["weekday_evenings"],
  contact_share_ok_at: "2026-11-01T00:00:00Z",
  ...over,
});

const run = (intros: MatchRun["intros"]): MatchRun => ({
  intros,
  unmatched: [],
  constants: { floor: 0.3, p95: 0.7 },
  compatibleCounts: {},
  histogram: Array.from({ length: 10 }, () => 0),
});
const reasons = [{ kind: "interest" as const, text: "you both love pottery" }];

describe("getMatchingStore", () => {
  it("is the memory store in development without Supabase", () => {
    expect(getMatchingStore()?.kind).toBe("memory");
  });
  it("is Supabase when configured", () => {
    vi.stubEnv("SUPABASE_URL", "https://proj.supabase.co/rest/v1/");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    expect(getMatchingStore()?.kind).toBe("supabase");
  });
  it("is null in production without Supabase", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(getMatchingStore()).toBeNull();
  });
});

describe("parseMemberRow", () => {
  it("maps snake_case columns to a Member", () => {
    expect(parseMemberRow(row())).toEqual({
      ok: true,
      member: {
        id: 1, firstName: "Maya", age: 30, gender: "woman", pronouns: "she_her", meet: "everyone",
        ageMin: 24, ageMax: 38, lifeStage: "professional", openToOtherStages: true, neighborhood: "back bay",
        travel: "transit", tenure: "2_to_5", lifeNow: ["new_job"], bestieTypes: ["coffee & brunch ☕"],
        interests: ["dogs"], hangSize: "either", socialBattery: "middle", availability: ["weekday_evenings"],
      },
    });
  });
  it("treats null as unknown and lists what is missing", () => {
    expect(parseMemberRow(row({ birth_date: null, age: null, travel: null, open_to_other_stages: null }))).toEqual({
      ok: false,
      incomplete: { id: 1, firstName: "Maya", missing: ["birth_date", "open_to_other_stages", "travel"] },
    });
  });
  it("rejects values outside the CHECKs", () => {
    const parsed = parseMemberRow(row({ gender: "robot" }));
    expect(parsed?.ok).toBe(false);
  });
  it("keeps optional fields null and pronouns empty", () => {
    const parsed = parseMemberRow(row({ pronouns: null, tenure: null, social_battery: null }));
    expect(parsed?.ok && parsed.member).toMatchObject({ pronouns: "", tenure: null, socialBattery: null });
  });
});

describe("supabase matching store", () => {
  const store = () => createSupabaseMatchingStore("https://proj.supabase.co/rest/v1/", "service-key");

  it("loads the pool from signups_with_age without email or phone", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json([
        row(),
        row({ id: 2, first_name: "Old", birth_date: null, age: null }),
        row({ id: 3, first_name: "Tess", contact_share_ok_at: null }),
      ]),
    );
    const pool = await store().loadPool();
    expect(pool.members.map((m) => m.id)).toEqual([1]);
    expect(pool.incomplete).toEqual([{ id: 2, firstName: "Old", missing: ["birth_date"] }]);
    expect(pool.notConsented).toBe(1);

    const [c] = calls();
    expect(c?.url).toMatch(/^https:\/\/proj\.supabase\.co\/rest\/v1\/signups_with_age\?select=/);
    expect(c?.url).toContain("email_verified_at=not.is.null");
    expect(c?.url).toContain("matching_paused=is.false");
    expect(c?.url).toContain("contact_share_ok_at");
    expect(c?.url).not.toMatch(/[,=](email|phone)[,&]/);
    expect(c?.headers.get("apikey")).toBe("service-key");
    expect(c?.headers.get("authorization")).toBe("Bearer service-key");
  });

  it("pages past 1000 rows", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(Array.from({ length: 1000 }, (_, i) => row({ id: i + 1 }))))
      .mockResolvedValueOnce(Response.json([row({ id: 1001 })]));
    const pool = await store().loadPool();
    expect(pool.members).toHaveLength(1001);
    expect(calls().map((c) => c.url.match(/offset=\d+/)?.[0])).toEqual(["offset=0", "offset=1000"]);
  });

  it("reloads contacts with the same eligibility and the contact columns", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json([row({ email: "maya@example.com", phone: "+16175550101", icebreaker: "" })]),
    );
    const contacts = await store().loadContacts([1, 2, 2, -1]);
    expect(contacts).toEqual([
      expect.objectContaining({ id: 1, email: "maya@example.com", phone: "+16175550101", icebreaker: null }),
    ]);
    const url = calls()[0]?.url ?? "";
    expect(url).toContain("id=in.(1,2)");
    expect(url).toContain("contact_share_ok_at=not.is.null");
    expect(url).toContain(",email,phone,icebreaker");
  });

  it("does not call out for no contacts", async () => {
    await expect(store().loadContacts([])).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads past pairs and the frozen constants", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json([{ signup_a: 1, signup_b: 2 }]))
      .mockResolvedValueOnce(Response.json([{ floor: 0.3, p95: 0.72 }]))
      .mockResolvedValueOnce(Response.json([]));
    const s = store();
    await expect(s.loadPastPairs()).resolves.toEqual([[1, 2]]);
    await expect(s.loadFrozenConstants()).resolves.toEqual({ floor: 0.3, p95: 0.72 });
    await expect(s.loadFrozenConstants()).resolves.toBeNull();
    expect(calls()[1]?.url).toContain("match_rounds?select=floor,p95&sent_at=not.is.null&order=sent_at.asc,id.asc");
  });

  it("creates a round through the RPC, then reads it back", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json(7))
      .mockResolvedValueOnce(Response.json([{ id: 7, created_at: "2026-11-03T12:00:00Z", status: "draft", floor: 0.3, p95: 0.7 }]))
      .mockResolvedValueOnce(
        Response.json([
          { id: 11, kind: "pair", size: 2, score: 0.61, percent: 82, reasons, status: "draft", sent_at: null, error: null,
            claimed_at: null, last_try_at: null },
        ]),
      )
      .mockResolvedValueOnce(Response.json([{ intro_id: 11, signup_id: 1 }, { intro_id: 11, signup_id: 2 }]));
    const round = await store().createRound(run([{ kind: "pair", memberIds: [1, 2], score: 0.61, percent: 82, reasons }]));
    expect(round).toEqual({
      id: 7,
      createdAt: "2026-11-03T12:00:00Z",
      status: "draft",
      constants: { floor: 0.3, p95: 0.7 },
      intros: [
        { id: 11, kind: "pair", memberIds: [1, 2], size: 2, score: 0.61, percent: 82, reasons, status: "draft",
          sentAt: null, error: null, claimedAt: null, lastTryAt: null },
      ],
    });
    const [create] = calls();
    expect(create?.url).toBe("https://proj.supabase.co/rest/v1/rpc/create_match_round");
    expect(create?.method).toBe("POST");
    expect(create?.body).toEqual({
      p_run: {
        floor: 0.3,
        p95: 0.7,
        sat_out: [],
        intros: [{ kind: "pair", member_ids: [1, 2], score: 0.61, percent: 82, reasons }],
      },
    });
  });

  it("turns 'round_exists' into a MatchingStateError", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ code: "P0001", message: "round_exists" }, { status: 400 }));
    const err = await store().createRound(run([])).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MatchingStateError);
    expect((err as MatchingStateError).code).toBe("round_exists");
  });

  it("throws a clear error when 008 hasn't run", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ code: "PGRST205", message: "Could not find the table" }, { status: 404 }));
    const err = await store().openRound().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MatchingSchemaMissingError);
    expect((err as Error).message).toContain("008_matching.sql");
    expect(isMatchingSchemaMissing(err)).toBe(true);

    fetchMock.mockResolvedValueOnce(Response.json({ code: "42703", message: "column does not exist" }, { status: 400 }));
    await expect(store().loadPool()).rejects.toBeInstanceOf(MatchingSchemaMissingError);
    fetchMock.mockResolvedValueOnce(Response.json({ code: "PGRST202", message: "Could not find the function" }, { status: 404 }));
    await expect(store().claimIntro(1)).rejects.toBeInstanceOf(MatchingSchemaMissingError);
  });

  it("other errors stay StoreWriteErrors with redacted messages", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ code: "22P02", message: 'invalid input: "sam@gmail.com"', details: "secret" }, { status: 400 }),
    );
    const err = await store().countSentToday().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StoreWriteError);
    expect(JSON.stringify(err)).not.toContain("sam@");
    expect((err as StoreWriteError).providerMessage).toBe("invalid input");
  });

  it("claims through the RPC and never retries a claim", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(true)).mockResolvedValueOnce(Response.json(false));
    const s = store();
    await expect(s.claimIntro(5)).resolves.toBe(true);
    await expect(s.claimIntro(5)).resolves.toBe(false);
    expect(calls()[0]).toMatchObject({ url: "https://proj.supabase.co/rest/v1/rpc/claim_match_intro", body: { p_intro_id: 5 } });

    fetchMock.mockReset();
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(s.claimIntro(5)).rejects.toMatchObject({ providerCode: "network" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("finishes and fails intros with safe codes", async () => {
    fetchMock.mockImplementation(async () => Response.json(true));
    const s = store();
    await s.finishIntro(5, "re_123");
    await s.failIntro(5, "Resend 422: bad <to> sam@gmail.com");
    expect(calls().map((c) => [c.url.split("/").at(-1), c.body])).toEqual([
      ["finish_match_intro", { p_intro_id: 5, p_resend_id: "re_123" }],
      ["fail_match_intro", { p_intro_id: 5, p_code: "resend_422__bad__to__sam_gmail_com" }],
    ]);
  });

  it("refused remove and discard throw MatchingStateErrors", async () => {
    fetchMock.mockImplementation(async () => Response.json(false));
    await expect(store().setIntroRemoved(1, true)).rejects.toMatchObject({ code: "intro_locked" });
    await expect(store().discardRound(1)).rejects.toMatchObject({ code: "round_locked" });
  });

  it("share consent: list, create token, consume, count", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json([{ id: 3, email: "tess@example.com", first_name: "Tess" }]))
      .mockResolvedValueOnce(new Response(null, { status: 201 }))
      .mockResolvedValueOnce(Response.json("ok"))
      .mockResolvedValueOnce(Response.json(4))
      .mockResolvedValueOnce(Response.json("surprise"));
    const s = store();
    await expect(s.listNeedingShareConsent(50)).resolves.toEqual([{ id: 3, email: "tess@example.com", firstName: "Tess" }]);
    await s.createShareToken(3, "a".repeat(64));
    await expect(s.consumeShareToken("a".repeat(64))).resolves.toBe("ok");
    await expect(s.countSentToday()).resolves.toBe(4);
    await expect(s.consumeShareToken("b".repeat(64))).rejects.toBeInstanceOf(StoreWriteError);
    const c = calls();
    expect(c[0]).toMatchObject({ url: "https://proj.supabase.co/rest/v1/rpc/list_share_consent_needed", body: { p_limit: 50 } });
    expect(c[1]).toMatchObject({
      url: "https://proj.supabase.co/rest/v1/share_consent_tokens",
      method: "POST",
      body: { signup_id: 3, token_hash: "a".repeat(64) },
    });
    expect(c[1]?.headers.get("prefer")).toBe("return=minimal");
  });

  it("never logs an email", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ code: "PGRST205", message: "sam@gmail.com" }, { status: 404 }));
    await store().loadContacts([1]).catch(() => {});
    const logged = [...vi.mocked(console.error).mock.calls, ...vi.mocked(console.warn).mock.calls].flat().join(" ");
    expect(logged).toContain("migration_008_missing");
    expect(logged).not.toContain("@");
  });
});

describe("memory matching store", () => {
  it("seeds a pool with incomplete, unconsented and paused people kept apart", async () => {
    const s = createMemoryMatchingStore();
    const pool = await s.loadPool();
    expect(pool.members.length).toBeGreaterThanOrEqual(8);
    expect(pool.incomplete).toEqual([
      { id: 10, firstName: "Old", missing: ["birth_date", "life_stage", "open_to_other_stages", "travel", "hang_size"] },
    ]);
    expect(pool.notConsented).toBe(1);
    expect(pool.members.some((m) => m.firstName === "Paula")).toBe(false);
  });

  it("runs a round end to end like the SQL", async () => {
    let t = Date.parse("2026-11-05T15:00:00Z");
    const s = createMemoryMatchingStore({ now: () => t });
    const round = await s.createRound(
      run([
        { kind: "pair", memberIds: [2, 1], score: 0.7, percent: 90, reasons },
        { kind: "group", memberIds: [3, 4, 5], score: 0.5, percent: 75, reasons },
        { kind: "pair", memberIds: [6, 7], score: 0.4, percent: 65, reasons },
      ]),
    );
    expect(round.intros.map((i) => i.memberIds)).toEqual([[1, 2], [3, 4, 5], [6, 7]]);
    await expect(s.createRound(run([]))).rejects.toMatchObject({ code: "round_exists" });
    await expect(s.loadFrozenConstants()).resolves.toBeNull();

    const [a, g, p] = round.intros.map((i) => i.id) as [number, number, number];
    await s.setIntroRemoved(p, true);
    await expect(s.claimIntro(a)).resolves.toBe(true);
    await expect(s.claimIntro(a)).resolves.toBe(false);
    await expect(s.setIntroRemoved(a, true)).rejects.toMatchObject({ code: "intro_locked" });
    await expect(s.discardRound(round.id)).rejects.toMatchObject({ code: "round_locked" });
    await s.finishIntro(a, "re_1");

    await expect(s.claimIntro(g)).resolves.toBe(true);
    await s.failIntro(g, "timeout");
    expect((await s.openRound())?.intros.find((i) => i.id === g)).toMatchObject({ status: "failed", error: "timeout" });
    await expect(s.claimIntro(g)).resolves.toBe(true);
    t += 60_000;
    await expect(s.claimIntro(g)).resolves.toBe(false);
    t += 10 * 60_000;
    await expect(s.claimIntro(g)).resolves.toBe(true);
    await s.finishIntro(g, "re_2");

    await expect(s.openRound()).resolves.toBeNull();
    await expect(s.loadPastPairs()).resolves.toEqual([[1, 2], [3, 4], [3, 5], [4, 5]]);
    await expect(s.loadFrozenConstants()).resolves.toEqual({ floor: 0.3, p95: 0.7 });
    await expect(s.countSentToday()).resolves.toBe(5);

    const contacts = await s.loadContacts([1, 10, 11, 12]);
    expect(contacts.map((c) => c.id)).toEqual([1]);
    expect(contacts[0]?.icebreaker).toBe("ask me about my sourdough");
  });

  it("refuses intros of the wrong size or with someone twice", async () => {
    const s = createMemoryMatchingStore();
    await expect(s.createRound(run([{ kind: "pair", memberIds: [1, 2, 3], score: 0.5, percent: 70, reasons }]))).rejects.toThrow(
      "bad_intro",
    );
    await expect(
      s.createRound(
        run([
          { kind: "pair", memberIds: [1, 2], score: 0.5, percent: 70, reasons },
          { kind: "pair", memberIds: [1, 3], score: 0.5, percent: 70, reasons },
        ]),
      ),
    ).rejects.toThrow("bad_intro");
    await expect(s.openRound()).resolves.toBeNull();
  });

  it("share consent tokens are single use and expire after 7 days", async () => {
    let t = Date.parse("2026-11-05T15:00:00Z");
    const s = createMemoryMatchingStore({ now: () => t });
    await expect(s.listNeedingShareConsent(10)).resolves.toEqual([{ id: 11, email: "tess@example.com", firstName: "Tess" }]);
    await s.createShareToken(11, "a".repeat(64));
    await expect(s.listNeedingShareConsent(10)).resolves.toEqual([]);
    await expect(s.countSentToday()).resolves.toBe(1);
    await expect(s.consumeShareToken("a".repeat(64))).resolves.toBe("ok");
    await expect(s.consumeShareToken("a".repeat(64))).resolves.toBe("used");
    await expect(s.consumeShareToken("c".repeat(64))).resolves.toBe("invalid");
    expect((await s.loadPool()).notConsented).toBe(0);

    s.signups.set(13, { ...seedMembers()[0]!, id: 13, first_name: "Nia", email: "nia@example.com", contact_share_ok_at: null });
    await s.createShareToken(13, "b".repeat(64));
    t += 7 * 86_400_000;
    await expect(s.consumeShareToken("b".repeat(64))).resolves.toBe("expired");
  });

  it("a deleted signup drops out of intros", async () => {
    const s = createMemoryMatchingStore();
    await s.createRound(run([{ kind: "group", memberIds: [3, 4, 5], score: 0.5, percent: 75, reasons }]));
    s.signups.delete(4);
    expect((await s.openRound())?.intros[0]?.memberIds).toEqual([3, 5]);
  });
});

describe("safeCode", () => {
  it("keeps only short code-shaped text", () => {
    expect(safeCode("rate_limit_exceeded")).toBe("rate_limit_exceeded");
    expect(safeCode("")).toBe("unknown");
    expect(safeCode("x".repeat(100))).toHaveLength(60);
  });
});
