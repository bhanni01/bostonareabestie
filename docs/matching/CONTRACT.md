# Build contract (shared by the build agents)

Read BUILD-PLAN.md (all "Changes from" sections override the top), ALGORITHM.md and this file.

## Rules for every agent
- Another session is redesigning the site in this same working tree (colors, fonts, globals.css,
  site.ts, landing.ts, legal.ts, running-friends.tsx). Never revert, reformat or stash changes you did
  not make. Use small targeted edits in shared files.
- Do not commit. Leave your work in the working tree. Do not push or call Supabase, Resend or the live site.
- Only touch the files your section owns. If you need something from another section, code against
  the types below; do not write the other side.
- `npm run lint`, `npm run typecheck`, `npm test` must pass for your files before you report.
- Plain words in comments, no em dashes, copy in `src/content/`.

## Matching types, `src/lib/matching/types.ts` (owned by the matcher agent)
```ts
export type Member = {
  id: number; firstName: string; age: number;
  gender: "woman" | "man" | "nonbinary";
  pronouns: string;
  meet: "women" | "men" | "nonbinary" | "everyone";
  ageMin: number; ageMax: number;
  lifeStage: "student" | "professional" | "other"; openToOtherStages: boolean;
  neighborhood: string; travel: "neighborhood" | "transit" | "anywhere";
  tenure: string | null; lifeNow: string[];
  bestieTypes: string[]; interests: string[];
  hangSize: "one_on_one" | "small_group" | "either";
  socialBattery: "low" | "middle" | "high" | null;
  availability: string[];
};
export type PercentConstants = { floor: number; p95: number };
export type Reason = { kind: "life_now" | "interest" | "bestie_type" | "nearby" | "time" | "battery"; text: string };
export type Intro = { kind: "pair" | "group"; memberIds: number[]; score: number; percent: number; reasons: Reason[] };
export type Unmatched = { memberId: number; why: "no_compatible" | "all_seen" | "odd_one_out" | "manual_review" };
export type MatchRun = {
  intros: Intro[]; unmatched: Unmatched[]; constants: PercentConstants;
  compatibleCounts: Record<number, number>; histogram: number[]; // 10 buckets of 0.1
};
// src/lib/matching/index.ts
export function runMatching(input: {
  members: Member[]; pastPairs: Array<[number, number]>; constants: PercentConstants | null;
  priorityIds?: number[]; // sat out last round: picked first, never traded away by the swap pass
}): MatchRun;
```

## Server store, `src/lib/server/matching-store.ts` (owned by the database agent)
```ts
import "server-only";
export type IncompleteMember = { id: number; firstName: string; missing: string[] };
export type RoundIntroRow = {
  id: number; kind: "pair" | "group";
  memberIds: number[]; // members still present (deletion cascades)
  size: number;        // members when made; memberIds shorter -> never send (fails "member_left")
  score: number; percent: number;
  reasons: Reason[]; status: "draft" | "removed" | "sending" | "sent" | "failed";
  sentAt: string | null; error: string | null; claimedAt: string | null;
  lastTryAt?: string | null; // latest claim; the 5 minute retry window runs from it
};
export type Round = { id: number; createdAt: string; status: "draft" | "sent"; constants: PercentConstants; intros: RoundIntroRow[] };
export type Contact = Member & { email: string; phone: string; icebreaker: string | null };
export interface MatchingStore {
  kind: "supabase" | "memory";
  // pool: verified, not paused, contact_share_ok_at set, complete profile
  loadPool(): Promise<{ members: Member[]; incomplete: IncompleteMember[]; notConsented: number }>;
  loadPastPairs(): Promise<Array<[number, number]>>;
  loadFrozenConstants(): Promise<PercentConstants | null>;
  // last closed round: match_rounds.sat_out plus members of its intros that never sent
  loadPriorityIds(): Promise<number[]>;
  openRound(): Promise<Round | null>;          // the draft round, or null
  createRound(run: MatchRun): Promise<Round>;  // throws "round_exists" if a draft exists
  setIntroRemoved(introId: number, removed: boolean): Promise<void>;
  discardRound(roundId: number): Promise<void>;
  loadContacts(ids: number[]): Promise<Contact[]>; // fresh rows at send time, same eligibility as pool
  claimIntro(introId: number): Promise<boolean>;
  finishIntro(introId: number, resendId: string | null): Promise<void>;
  failIntro(introId: number, code: string): Promise<void>;
  // policy update opt-in
  listNeedingShareConsent(limit: number): Promise<Array<{ id: number; email: string; firstName: string }>>;
  createShareToken(signupId: number, tokenHash: string): Promise<void>;
  dropShareToken(tokenHash: string): Promise<void>; // email refused: the member is asked again
  consumeShareToken(tokenHash: string): Promise<"ok" | "invalid" | "used" | "expired">;
  countSentToday(): Promise<number>;           // intro recipients plus policy emails today (America/New_York)
}
export function getMatchingStore(): MatchingStore | null; // Supabase, else memory in dev, else null
```

## Email sender, `src/lib/server/intro-email.ts` (owned by the admin agent)
`sendIntroEmail(intro, contacts, opts)` and `sendShareConsentEmail(...)` POST `/emails` one at a time
with an Idempotency-Key, From `MATCH_FROM_EMAIL` (default `bestie@bostonareabestie.com`), no reply_to.
Reuse escaping and redaction from `src/lib/server/email.ts` and `store.ts`.
