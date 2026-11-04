import { vi } from "vitest";
import type { Member } from "@/lib/matching/types";
import type { Contact, MatchingStore, Round, RoundIntroRow } from "@/lib/server/matching-store";

// A hand-rolled MatchingStore for the /admin tests. Every method is a vi.fn, so tests can
// assert calls and override answers.

export const PASSWORD = "correct-horse-battery-staple-42";

export function member(id: number, over: Partial<Member> = {}): Member {
  return {
    id,
    firstName: `Person${id}`,
    age: 28,
    gender: "woman",
    pronouns: "she_her",
    meet: "everyone",
    ageMin: 22,
    ageMax: 40,
    lifeStage: "professional",
    openToOtherStages: true,
    neighborhood: "somerville",
    travel: "transit",
    tenure: "2_to_5",
    lifeNow: [],
    bestieTypes: ["gym"],
    interests: ["running"],
    hangSize: "either",
    socialBattery: "middle",
    availability: ["weekday_evenings"],
    ...over,
  };
}

export function contact(id: number, over: Partial<Contact> = {}): Contact {
  return {
    ...member(id),
    email: `secret.person${id}@example.com`,
    phone: `+1617555${String(1000 + id).slice(-4)}`,
    icebreaker: null,
    ...over,
  };
}

export function introRow(id: number, memberIds: number[], over: Partial<RoundIntroRow> = {}): RoundIntroRow {
  return {
    id,
    kind: memberIds.length > 2 ? "group" : "pair",
    memberIds,
    size: memberIds.length,
    score: 0.71,
    percent: 82,
    reasons: [{ kind: "interest", text: "you both love running" }],
    status: "draft",
    sentAt: null,
    error: null,
    claimedAt: null,
    ...over,
  };
}

export function round(intros: RoundIntroRow[], id = 7): Round {
  return { id, createdAt: "2026-11-03T15:00:00.000Z", status: "draft", constants: { floor: 0.3, p95: 0.7 }, intros };
}

export function fakeStore(
  opts: { round?: Round | null; lastSent?: Round | null; contacts?: Contact[]; members?: Member[] } = {},
) {
  const contacts = opts.contacts ?? [];
  const store = {
    kind: "supabase" as const,
    loadPreviewPool: vi.fn<MatchingStore["loadPreviewPool"]>(async () => ({
      members: opts.members ?? [],
      incomplete: [],
      consentedIds: (opts.members ?? []).map((m) => m.id),
    })),
    loadPool: vi.fn<MatchingStore["loadPool"]>(async () => ({
      members: opts.members ?? contacts.map((c) => member(c.id, { firstName: c.firstName, neighborhood: c.neighborhood })),
      incomplete: [],
      notConsented: 0,
    })),
    loadPastPairs: vi.fn<MatchingStore["loadPastPairs"]>(async () => []),
    loadFrozenConstants: vi.fn<MatchingStore["loadFrozenConstants"]>(async () => null),
    loadPriorityIds: vi.fn<MatchingStore["loadPriorityIds"]>(async () => []),
    openRound: vi.fn<MatchingStore["openRound"]>(async () => opts.round ?? null),
    lastSentRound: vi.fn<MatchingStore["lastSentRound"]>(async () => opts.lastSent ?? null),
    createRound: vi.fn<MatchingStore["createRound"]>(async () => round([])),
    setIntroRemoved: vi.fn<MatchingStore["setIntroRemoved"]>(async () => {}),
    discardRound: vi.fn<MatchingStore["discardRound"]>(async () => {}),
    loadContacts: vi.fn<MatchingStore["loadContacts"]>(async (ids) => contacts.filter((c) => ids.includes(c.id))),
    claimIntro: vi.fn<MatchingStore["claimIntro"]>(async () => true),
    finishIntro: vi.fn<MatchingStore["finishIntro"]>(async () => {}),
    failIntro: vi.fn<MatchingStore["failIntro"]>(async () => {}),
    listNeedingShareConsent: vi.fn<MatchingStore["listNeedingShareConsent"]>(async () => []),
    createShareToken: vi.fn<MatchingStore["createShareToken"]>(async () => {}),
    dropShareToken: vi.fn<MatchingStore["dropShareToken"]>(async () => {}),
    consumeShareToken: vi.fn<MatchingStore["consumeShareToken"]>(async () => "ok"),
    countSentToday: vi.fn<MatchingStore["countSentToday"]>(async () => 0),
    listFinishProfile: vi.fn<MatchingStore["listFinishProfile"]>(async () => []),
    claimFinishProfile: vi.fn<MatchingStore["claimFinishProfile"]>(async () => true),
    releaseFinishProfile: vi.fn<MatchingStore["releaseFinishProfile"]>(async () => {}),
    listFinishSignup: vi.fn<MatchingStore["listFinishSignup"]>(async () => []),
    claimFinishSignup: vi.fn<MatchingStore["claimFinishSignup"]>(async () => true),
    releaseFinishSignup: vi.fn<MatchingStore["releaseFinishSignup"]>(async () => {}),
  };
  return store satisfies MatchingStore;
}

export function basic(password = PASSWORD): string {
  return `Basic ${Buffer.from(`owner:${password}`).toString("base64")}`;
}

let ip = 0;
export function adminIp(): string {
  ip += 1;
  return `10.9.${Math.floor(ip / 250)}.${ip % 250}`;
}

export function adminGet(path = "/admin", headers: Record<string, string> = {}): Request {
  return new Request(`http://localhost${path}`, {
    headers: { authorization: basic(), "x-forwarded-for": adminIp(), ...headers },
  });
}

export function adminPost(path: string, form: Record<string, string>, headers: Record<string, string> = {}): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: {
      authorization: basic(),
      "content-type": "application/x-www-form-urlencoded",
      "sec-fetch-site": "same-origin",
      "x-forwarded-for": adminIp(),
      ...headers,
    },
    body: new URLSearchParams(form).toString(),
  });
}
