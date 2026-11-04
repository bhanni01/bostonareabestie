// "why you matched" lines for intros (src/lib/matching/reasons.ts picks which ones apply).
// Lowercase, short, always true: every line is built only from answers both people gave.
// Never quote someone's saturday answer here; the privacy policy does not say matches see it.

/** Pick one of several wordings so weekly intros don't all read the same. */
export type Variants<T extends unknown[]> = ReadonlyArray<(...args: T) => string>;

type MatchReasons = {
  lifeNow: Readonly<Record<string, string>>;
  lifeNowFallback: string;
  lifeNowGroup: Readonly<Record<string, (n: number) => string>>;
  lifeNowGroupFallback: (n: number) => string;
  interestOne: Variants<[string]>;
  interestTwo: Variants<[string, string]>;
  interestGroup: (a: string, n: number, total: number) => string;
  /** How a bestie type reads after "looking for", keyed by the label without its emoji. */
  bestieNoun: Readonly<Record<string, string>>;
  bestieType: (noun: string) => string;
  bestieTypeGroup: (noun: string, n: number, total: number) => string;
  sameNeighborhood: (place: string) => string;
  nextDoor: (a: string, b: string) => string;
  groupNearby: (place: string, n: number) => string;
  time: Variants<[string]>;
  groupTime: (slot: string) => string;
  groupTimeVaries: string;
  battery: Readonly<Record<"low" | "middle" | "high", string>>;
  groupBattery: Readonly<Record<"low" | "middle" | "high", string>>;
};

export const matchReasons: MatchReasons = {
  lifeNow: {
    new_job: "you both just started new jobs",
    new_grad: "you're both fresh grads",
    remote: "you both work from home",
    new_parent: "you're both new parents",
    recently_single: "you're both recently single",
    career_change: "you're both in the middle of a career change",
  },
  lifeNowFallback: "you're in the same season of life",
  lifeNowGroup: {
    new_job: (n: number) => `${n} of you just started new jobs`,
    new_grad: (n: number) => `${n} of you are fresh grads`,
    remote: (n: number) => `${n} of you work from home`,
    new_parent: (n: number) => `${n} of you are new parents`,
    recently_single: (n: number) => `${n} of you are recently single`,
    career_change: (n: number) => `${n} of you are changing careers`,
  },
  lifeNowGroupFallback: (n: number) => `${n} of you are in the same season of life`,

  interestOne: [
    (a: string) => `you're both into ${a}`,
    (a: string) => `you both picked ${a}`,
  ],
  interestTwo: [
    (a: string, b: string) => `you're both into ${a} and ${b}`,
    (a: string, b: string) => `${a} and ${b}, for both of you`,
  ],
  interestGroup: (a: string, n: number, total: number) =>
    n === total ? `all ${n} of you are into ${a}` : `${n} of you are into ${a}`,

  bestieNoun: {
    "coffee & brunch": "a coffee & brunch friend",
    "workout buddy": "a workout buddy",
    "adventure buddy": "an adventure buddy",
    "going out bestie": "a going out bestie",
    "creative partner": "a creative partner",
    "career & founder friend": "a career & founder friend",
    "deep talk friend": "a deep talk friend",
    "sox game buddy": "a sox game buddy",
    "a whole group chat": "a whole group chat",
  },
  bestieType: (noun: string) => `you're both looking for ${noun}`,
  bestieTypeGroup: (noun: string, n: number, total: number) =>
    n === total ? `all ${n} of you want ${noun}` : `${n} of you want ${noun}`,

  sameNeighborhood: (place: string) => `you both live in ${place}`,
  nextDoor: (a: string, b: string) => `${a} and ${b} are right next door`,
  groupNearby: (place: string, n: number) => `${n} of you live in ${place}`,

  time: [
    (slot: string) => `you're both free ${slot}`,
    (slot: string) => `${slot} work for both of you`,
  ],
  groupTime: (slot: string) => `everyone's free ${slot}`,
  groupTimeVaries: "everyone's schedule moves week to week, so pick a day together",

  battery: {
    low: "you both like low-key, quiet hangs",
    middle: "same social battery, somewhere in the middle",
    high: "you're both always down to go out",
  },
  groupBattery: {
    low: "the whole group likes low-key hangs",
    middle: "everyone's social battery sits in the middle",
    high: "everyone's always down to go out",
  },
};
