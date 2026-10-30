// Steps, bot lines and answer summaries for the chat-style /signup.
// Pure functions used by src/app/signup/chat-signup.tsx and the tests. Safe on the client.

import {
  availabilityOptions,
  chatCopy,
  frequencyOptions,
  genderOptions,
  hangSizeOptions,
  lifeNowOptions,
  plannerOptions,
  pronounOptions,
  socialBatteryOptions,
  tenureOptions,
  travelOptions,
} from "@/content/signup";
import {
  LIMITS,
  MEET_OPTIONS,
  type Availability,
  type BestieType,
  type Frequency,
  type Gender,
  type HangSize,
  type LifeNow,
  type Meet,
  type Neighborhood,
  type Planner,
  type Pronouns,
  type SignupField,
  type SocialBattery,
  type Tenure,
  type Travel,
} from "@/lib/signup-schema";

export const STEP_IDS = [
  "email",
  "firstName",
  "birthday",
  "gender",
  "pronouns",
  "neighborhood",
  "travel",
  "tenure",
  "lifeNow",
  "meet",
  "ageRange",
  "bestieTypes",
  "interests",
  "saturday",
  "hangSize",
  "socialBattery",
  "availability",
  "frequency",
  "planner",
  "phone",
  "icebreaker",
] as const;

export type StepId = (typeof STEP_IDS)[number];

const CHAPTER = {
  email: "you",
  firstName: "you",
  birthday: "you",
  gender: "you",
  pronouns: "you",
  neighborhood: "spot",
  travel: "spot",
  tenure: "spot",
  lifeNow: "spot",
  meet: "people",
  ageRange: "people",
  bestieTypes: "people",
  interests: "vibe",
  saturday: "vibe",
  hangSize: "vibe",
  socialBattery: "vibe",
  availability: "plans",
  frequency: "plans",
  planner: "plans",
  phone: "last",
  icebreaker: "last",
} as const satisfies Record<StepId, keyof typeof chatCopy.chapters>;

/** Rough time per question, for the "about 2 min left" label. Most answers are one tap. */
export const SECONDS_PER_STEP = 6;

export function chapterOf(step: StepId): string {
  return chatCopy.chapters[CHAPTER[step]];
}

/** The email step is skipped when the landing form already handed us a valid address. */
export function stepsFor(emailKnown: boolean): readonly StepId[] {
  return emailKnown ? STEP_IDS.filter((s) => s !== "email") : STEP_IDS;
}

export type Answers = {
  email?: string;
  firstName?: string;
  /** Up to 8 digits, MMDDYYYY, as typed. */
  birthDigits?: string;
  gender?: Gender;
  pronouns?: Pronouns;
  neighborhood?: Neighborhood;
  travel?: Travel;
  tenure?: Tenure;
  /** Empty means "nothing new". */
  lifeNow?: LifeNow[];
  meet?: Meet;
  ageMin?: number;
  ageMax?: number;
  bestieTypes?: BestieType[];
  interests?: string[];
  /** Empty means skipped. */
  saturday?: string;
  hangSize?: HangSize;
  socialBattery?: SocialBattery;
  availability?: Availability[];
  frequency?: Frequency;
  planner?: Planner;
  /** Up to 10 digits, as typed. */
  phoneDigits?: string;
  smsConsent?: boolean;
  /** Empty means skipped. */
  icebreaker?: string;
};

// ---- formatting -----------------------------------------------------------

/** Up to 8 digits, MMDDYYYY. Autofill can paste "1998-04-12", which is reordered. */
export function birthDigitsFrom(raw: string): string {
  const v = raw.normalize("NFKC").trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (iso) return `${iso[2]}${iso[3]}${iso[1]}`;
  return v.replace(/\D/g, "").slice(0, 8);
}

/** "04121998" -> "04 / 12 / 1998", growing as people type. */
export function formatBirthDigits(d: string): string {
  let out = d.slice(0, 2);
  if (d.length > 2) out += ` / ${d.slice(2, 4)}`;
  if (d.length > 4) out += ` / ${d.slice(4, 8)}`;
  return out;
}

/** "04121998" -> "1998-04-12", or null until all 8 digits are there. */
export function birthDigitsToIso(d: string): string | null {
  if (!/^\d{8}$/.test(d)) return null;
  return `${d.slice(4, 8)}-${d.slice(0, 2)}-${d.slice(2, 4)}`;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "04121998" -> "apr 12, 1998". */
export function birthdayWords(d: string): string {
  const month = MONTHS[Number(d.slice(0, 2)) - 1] ?? d.slice(0, 2);
  return `${month} ${Number(d.slice(2, 4))}, ${d.slice(4, 8)}`;
}

/** Digits only, a leading US 1 dropped, at most 10. */
export function phoneDigitsFrom(raw: string): string {
  let d = raw.normalize("NFKC").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  return d.slice(0, 10);
}

/** "6175550123" -> "(617) 555-0123", growing as people type. */
export function formatPhoneDigits(d: string): string {
  if (!d) return "";
  if (d.length <= 3) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6, 10)}`;
}

export function ageLabel(age: number): string {
  return age >= LIMITS.ageMax ? `${LIMITS.ageMax}+` : String(age);
}

/** "a", "a and b", "a, b and c". */
export function listWords(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function labelOf<T extends string>(options: readonly { value: T; label: string }[], value: T | undefined): string {
  return options.find((o) => o.value === value)?.label ?? "";
}

function labelsOf<T extends string>(options: readonly { value: T; label: string }[], values: readonly T[]): string[] {
  return values.map((v) => labelOf(options, v));
}

// ---- conversation ---------------------------------------------------------

/** What bestie sends before asking `step`. `first` adds the greeting. */
export function botLines(step: StepId, a: Answers, first: boolean): string[] {
  const l = chatCopy.lines;
  const name = a.firstName ?? "";
  let lines: readonly string[];
  switch (step) {
    case "email":
      lines = l.email;
      break;
    case "firstName":
      lines = first ? l.firstNameFirst : l.firstNameAfterEmail;
      break;
    case "birthday":
      lines = l.birthday(name);
      break;
    case "gender":
      lines = l.gender;
      break;
    case "pronouns":
      lines = l.pronouns;
      break;
    case "neighborhood":
      lines = l.neighborhood;
      break;
    case "travel":
      lines = l.travel(a.neighborhood ?? "");
      break;
    case "tenure":
      lines = l.tenure;
      break;
    case "lifeNow":
      lines = l.lifeNow(a.tenure === "new");
      break;
    case "meet":
      lines = l.meet;
      break;
    case "ageRange":
      lines = l.ageRange;
      break;
    case "bestieTypes":
      lines = l.bestieTypes;
      break;
    case "interests":
      lines = l.interests;
      break;
    case "saturday":
      lines = l.saturday;
      break;
    case "hangSize":
      lines = l.hangSize;
      break;
    case "socialBattery":
      lines = l.socialBattery;
      break;
    case "availability":
      lines = l.availability;
      break;
    case "frequency":
      lines = l.frequency;
      break;
    case "planner":
      lines = l.planner;
      break;
    case "phone":
      lines = l.phone(a.planner);
      break;
    case "icebreaker":
      lines = l.icebreaker;
      break;
    default: {
      const never: never = step;
      return never;
    }
  }
  return first ? [...l.greeting, ...lines] : [...lines];
}

export function doneLines(a: Answers): string[] {
  // The address is repeated so a typo is obvious before anyone waits on an email.
  return [...chatCopy.lines.done(a.firstName ?? "", a.email ?? "")];
}

/** The person's own bubble for an answered step. */
export function answerSummary(step: StepId, a: Answers): string {
  const s = chatCopy.answers;
  switch (step) {
    case "email":
      return a.email ?? "";
    case "firstName":
      return a.firstName ?? "";
    case "birthday":
      return birthdayWords(a.birthDigits ?? "");
    case "gender":
      return labelOf(genderOptions, a.gender);
    case "pronouns":
      return labelOf(pronounOptions, a.pronouns);
    case "neighborhood":
      return a.neighborhood ?? "";
    case "travel":
      return labelOf(travelOptions, a.travel);
    case "tenure":
      return labelOf(tenureOptions, a.tenure);
    case "lifeNow":
      return a.lifeNow && a.lifeNow.length > 0 ? listWords(labelsOf(lifeNowOptions, a.lifeNow)) : s.lifeNowNone;
    case "meet":
      return labelOf(MEET_OPTIONS, a.meet);
    case "ageRange":
      return s.ages(a.ageMin ?? LIMITS.ageMin, ageLabel(a.ageMax ?? LIMITS.ageMax));
    case "bestieTypes":
      return listWords(a.bestieTypes ?? []);
    case "interests":
      return listWords(a.interests ?? []);
    case "saturday":
      return a.saturday ? a.saturday : s.saturdaySkip;
    case "hangSize":
      return labelOf(hangSizeOptions, a.hangSize);
    case "socialBattery":
      return labelOf(socialBatteryOptions, a.socialBattery);
    case "availability":
      return listWords(labelsOf(availabilityOptions, a.availability ?? []));
    case "frequency":
      return labelOf(frequencyOptions, a.frequency);
    case "planner":
      return labelOf(plannerOptions, a.planner);
    case "phone":
      return formatPhoneDigits(a.phoneDigits ?? "");
    case "icebreaker":
      return a.icebreaker ? a.icebreaker : s.icebreakerSkip;
    default: {
      const never: never = step;
      return never;
    }
  }
}

/** The JSON body for POST /api/signup (validateSignup runs on it first, on both sides). */
export function toPayload(a: Answers): Record<string, unknown> {
  return {
    email: a.email ?? "",
    firstName: a.firstName ?? "",
    phone: a.phoneDigits ?? "",
    birthDate: birthDigitsToIso(a.birthDigits ?? "") ?? "",
    gender: a.gender ?? "",
    pronouns: a.pronouns ?? "",
    meet: a.meet ?? "",
    neighborhood: a.neighborhood ?? "",
    travel: a.travel ?? "",
    tenure: a.tenure ?? "",
    lifeNow: a.lifeNow ?? [],
    ageMin: a.ageMin ?? 0,
    ageMax: a.ageMax ?? 0,
    bestieTypes: a.bestieTypes ?? [],
    interests: a.interests ?? [],
    saturday: a.saturday ?? "",
    hangSize: a.hangSize ?? "",
    socialBattery: a.socialBattery ?? "",
    availability: a.availability ?? [],
    frequency: a.frequency ?? "",
    planner: a.planner ?? "",
    icebreaker: a.icebreaker ?? "",
    smsConsent: a.smsConsent === true,
  };
}

const FIELD_STEP = {
  email: "email",
  firstName: "firstName",
  birthDate: "birthday",
  ageConfirmed: "birthday",
  gender: "gender",
  pronouns: "pronouns",
  neighborhood: "neighborhood",
  travel: "travel",
  tenure: "tenure",
  lifeNow: "lifeNow",
  meet: "meet",
  ageMin: "ageRange",
  ageMax: "ageRange",
  bestieTypes: "bestieTypes",
  interests: "interests",
  saturday: "saturday",
  hangSize: "hangSize",
  socialBattery: "socialBattery",
  availability: "availability",
  frequency: "frequency",
  planner: "planner",
  phone: "phone",
  smsConsent: "phone",
  icebreaker: "icebreaker",
  attribution: null,
} as const satisfies Record<SignupField, StepId | null>;

function isSignupField(field: string): field is SignupField {
  return Object.hasOwn(FIELD_STEP, field);
}

/** Which question to reopen for a field error from the server, if any. */
export function stepForField(field: string): StepId | null {
  return isSignupField(field) ? FIELD_STEP[field] : null;
}
