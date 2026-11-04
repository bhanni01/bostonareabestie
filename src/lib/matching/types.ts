// Shared matching types. The exported shapes below are the contract in
// docs/matching/CONTRACT.md; the store and /admin code against them, so change both sides together.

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
