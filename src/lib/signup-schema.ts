// Signup payload validation shared by the /signup chat and POST /api/signup.
// Hand-written on purpose (no schema library). Safe to import on the client.

import { bestieTypes, emailFormCopy, neighborhoods } from "@/content/landing";
import {
  availabilityOptions,
  genderOptions,
  hangSizeOptions,
  lifeNowOptions,
  lifeStageOptions,
  pronounOptions,
  socialBatteryOptions,
  tenureOptions,
  travelOptions,
} from "@/content/signup";
import { checkEmail, type EmailKind } from "@/lib/email";
import { charLength, cleanText } from "@/lib/text";

export const MEET_OPTIONS = [
  { value: "women", label: "women" },
  { value: "men", label: "men" },
  { value: "nonbinary", label: "nonbinary folks" },
  { value: "everyone", label: "everyone" },
] as const;

type Option = { readonly value: string; readonly label: string };
type ValueOf<T extends readonly Option[]> = T[number]["value"];

export type Meet = ValueOf<typeof MEET_OPTIONS>;
export type Gender = ValueOf<typeof genderOptions>;
export type Pronouns = ValueOf<typeof pronounOptions>;
export type Travel = ValueOf<typeof travelOptions>;
export type Tenure = ValueOf<typeof tenureOptions>;
export type LifeNow = ValueOf<typeof lifeNowOptions>;
export type LifeStage = ValueOf<typeof lifeStageOptions>;
export type HangSize = ValueOf<typeof hangSizeOptions>;
export type SocialBattery = ValueOf<typeof socialBatteryOptions>;
export type Availability = ValueOf<typeof availabilityOptions>;
export type Neighborhood = (typeof neighborhoods)[number];
export type BestieType = (typeof bestieTypes.items)[number];

// Lengths are Unicode code points (see charLength in src/lib/text.ts), matching the
// char_length() CHECKs in docs/DATABASE.md exactly.
export const LIMITS = {
  firstNameMax: 40,
  saturdayMax: 280,
  bestieTypesMax: 5,
  interestsMin: 3,
  interestsMax: 20,
  interestMax: 32,
  icebreakerMax: 140,
  ageMin: 18,
  ageMax: 60,
  oldestAge: 120,
  attributionKeysMax: 20,
  attributionValueMax: 200,
  attributionKeyMax: 64,
} as const;

export type SignupData = {
  firstName: string;
  email: string;
  /** From the email's domain (src/lib/email.ts), never from the client. */
  emailKind: EmailKind;
  /** Inferred for work emails, asked for school (student or professional) and personal ones. */
  lifeStage: LifeStage;
  /** Would they also meet people at a different life stage. */
  openToOtherStages: boolean;
  phone: string; // E.164, e.g. +16175550123
  birthDate: string; // YYYY-MM-DD
  gender: Gender;
  pronouns: Pronouns;
  meet: Meet;
  neighborhood: Neighborhood;
  travel: Travel;
  tenure: Tenure;
  lifeNow: LifeNow[];
  ageMin: number;
  ageMax: number;
  bestieTypes: BestieType[];
  interests: string[];
  saturday: string;
  hangSize: HangSize;
  socialBattery: SocialBattery;
  availability: Availability[];
  icebreaker: string;
  ageConfirmed: true; // derived from birthDate
  smsConsent: true;
  attribution?: Record<string, string>;
};

export type SignupField = keyof SignupData;

export type SignupErrors = Partial<Record<SignupField, string>>;

export type SignupResult =
  | { ok: true; data: SignupData }
  | { ok: false; errors: SignupErrors };

/** Question order in the chat, used to send someone back to the first answer that needs a fix. */
export const SIGNUP_FIELDS: readonly SignupField[] = [
  "email",
  "firstName",
  "birthDate",
  "ageConfirmed",
  "gender",
  "pronouns",
  "lifeStage",
  "neighborhood",
  "travel",
  "tenure",
  "lifeNow",
  "meet",
  "ageMin",
  "ageMax",
  "openToOtherStages",
  "bestieTypes",
  "interests",
  "saturday",
  "hangSize",
  "socialBattery",
  "availability",
  "phone",
  "smsConsent",
  "icebreaker",
  "attribution",
];

/** Field messages that can come from more than one place (the chat shows them inline). */
export const SIGNUP_MESSAGES = {
  firstNameMissing: "tell us your first name",
  firstNameLong: `keep it under ${LIMITS.firstNameMax} characters`,
  birthDateMissing: "add your birthday as MM / DD / YYYY",
  birthDateImpossible: "that date doesn't exist. check the month and day.",
  underAge: "you need to be 18 or older to join",
  phoneMissing: "add your mobile number so your matches can reach you",
  phoneInvalid: "enter a 10-digit us mobile number",
  smsConsent: "we need your ok to text you about your account",
  interestsFew: `pick at least ${LIMITS.interestsMin} things you're into`,
  interestsMany: `pick up to ${LIMITS.interestsMax}`,
  interestLong: `use a word or two, up to ${LIMITS.interestMax} characters`,
  ageRange: "pick an age range from 18 to 60+",
  icebreakerLong: `keep it under ${LIMITS.icebreakerMax} characters`,
  pickOne: "pick one of the options",
  pickFromList: "pick from the options shown",
} as const;

const MEET_VALUES: ReadonlySet<string> = new Set(MEET_OPTIONS.map((o) => o.value));
const NEIGHBORHOODS: ReadonlySet<string> = new Set(neighborhoods);
const BESTIE_TYPES: ReadonlySet<string> = new Set(bestieTypes.items);

function isMeet(v: string): v is Meet {
  return MEET_VALUES.has(v);
}
function isNeighborhood(v: string): v is Neighborhood {
  return NEIGHBORHOODS.has(v);
}
function isBestieType(v: string): v is BestieType {
  return BESTIE_TYPES.has(v);
}

/** The option's value when `v` is one of them, else null. */
function oneOf<T extends string>(options: readonly { readonly value: T }[], v: unknown): T | null {
  if (typeof v !== "string") return null;
  return options.find((o) => o.value === v)?.value ?? null;
}

/** Deduped values in the order given, or null if `v` is not an array of known values. */
function someOf<T extends string>(options: readonly { readonly value: T }[], v: unknown): T[] | null {
  if (!Array.isArray(v) || v.length > options.length * 2) return null;
  const out: T[] = [];
  for (const item of v) {
    const value = oneOf(options, item);
    if (value === null) return null;
    if (!out.includes(value)) out.push(value);
  }
  return out;
}

/**
 * US numbers only. Accepts any formatting ("(617) 555-0123", "617.555.0123",
 * "+1 617 555 0123") and returns E.164 (+16175550123), or null if invalid.
 */
export function normalizeUsPhone(raw: string): string | null {
  // Anything longer than a formatted number with an extension is not a phone number.
  if (raw.length > 40) return null;
  // NFKC turns full-width digits into ASCII; everything else non-digit is formatting.
  // "617 555 0123 x5" keeps the extension digit and fails the length check on purpose:
  // we can't text an extension.
  let digits = raw.normalize("NFKC").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length !== 10) return null;
  // NANP: area code and exchange can't start with 0 or 1.
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return null;
  return `+1${digits}`;
}

// RegExp constructor because \p{...} needs ES2018 and tsconfig targets ES2017.
const HAS_LETTER_OR_DIGIT = new RegExp("[\\p{L}\\p{N}]", "u");

export type Check<T> = { ok: true; value: T } | { ok: false; error: string };

export function checkFirstName(raw: unknown): Check<string> {
  const firstName = cleanText(typeof raw === "string" ? raw : "").replace(/\s+/g, " ");
  // A name needs at least one letter or digit: "   ", "​" or "..." don't count.
  if (!HAS_LETTER_OR_DIGIT.test(firstName)) return { ok: false, error: SIGNUP_MESSAGES.firstNameMissing };
  if (charLength(firstName) > LIMITS.firstNameMax) return { ok: false, error: SIGNUP_MESSAGES.firstNameLong };
  return { ok: true, value: firstName };
}

/**
 * A YYYY-MM-DD birth date for someone 18 to 120 years old on `today` (UTC). Returns the
 * same string and the age. UTC is ahead of Boston, so the server is never stricter than
 * the browser on someone's 18th birthday.
 */
export function checkBirthDate(raw: unknown, today: Date = new Date()): Check<string> & { age?: number } {
  const m = typeof raw === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw) : null;
  if (!m) return { ok: false, error: SIGNUP_MESSAGES.birthDateMissing };
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    year < 1900 ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return { ok: false, error: SIGNUP_MESSAGES.birthDateImpossible };
  }
  const ty = today.getUTCFullYear();
  const tm = today.getUTCMonth() + 1;
  const td = today.getUTCDate();
  let age = ty - year;
  if (tm < month || (tm === month && td < day)) age -= 1;
  if (age < 0 || age > LIMITS.oldestAge) return { ok: false, error: SIGNUP_MESSAGES.birthDateImpossible };
  if (age < 18) return { ok: false, error: SIGNUP_MESSAGES.underAge };
  return { ok: true, value: m[0], age };
}

/** Lowercase, cleaned, 1..32 code points with a letter or digit, or null. */
export function normalizeInterest(raw: string): string | null {
  const v = cleanText(raw).replace(/\s+/g, " ").trim().toLowerCase();
  if (!HAS_LETTER_OR_DIGIT.test(v) || charLength(v) > LIMITS.interestMax) return null;
  return v;
}

export function checkInterests(raw: unknown): Check<string[]> {
  if (!Array.isArray(raw) || raw.length > LIMITS.interestsMax * 2) {
    return { ok: false, error: SIGNUP_MESSAGES.interestsFew };
  }
  const out: string[] = [];
  for (const item of raw) {
    const v = typeof item === "string" ? normalizeInterest(item) : null;
    if (v === null) return { ok: false, error: SIGNUP_MESSAGES.interestLong };
    if (!out.includes(v)) out.push(v);
  }
  if (out.length < LIMITS.interestsMin) return { ok: false, error: SIGNUP_MESSAGES.interestsFew };
  if (out.length > LIMITS.interestsMax) return { ok: false, error: SIGNUP_MESSAGES.interestsMany };
  return { ok: true, value: out };
}

export function checkAgeRange(min: unknown, max: unknown): Check<{ min: number; max: number }> {
  const inRange = (n: unknown): n is number =>
    typeof n === "number" && Number.isInteger(n) && n >= LIMITS.ageMin && n <= LIMITS.ageMax;
  if (!inRange(min) || !inRange(max) || min >= max) return { ok: false, error: SIGNUP_MESSAGES.ageRange };
  return { ok: true, value: { min, max } };
}

export function checkIcebreaker(raw: unknown): Check<string> {
  if (raw !== undefined && typeof raw !== "string") return { ok: false, error: SIGNUP_MESSAGES.icebreakerLong };
  const v = cleanText(typeof raw === "string" ? raw : "").replace(/\s+/g, " ").trim();
  if (charLength(v) > LIMITS.icebreakerMax) return { ok: false, error: SIGNUP_MESSAGES.icebreakerLong };
  return { ok: true, value: v };
}

// Attribution keys come from src/lib/attribution.ts (utm_*, gclid, ...). Anything
// outside this charset is not ours.
const ATTRIBUTION_KEY = /^[A-Za-z0-9_.-]+$/;
// Keys that mean something to JS objects. JSON.parse can produce them as own keys.
const RESERVED_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Keeps only string values, at most 20 keys, each key/value length-capped.
 * Values are cleaned (no control chars or broken surrogates, which jsonb rejects).
 * Reserved keys like "__proto__" are dropped. Returns null when the input is
 * present but not a usable record.
 */
export function parseAttribution(input: unknown): Record<string, string> | null {
  if (input === undefined || input === null) return {};
  if (typeof input !== "object" || Array.isArray(input)) return null;
  const entries = Object.entries(input as Record<string, unknown>);
  if (entries.length > LIMITS.attributionKeysMax) return null;
  const out: Record<string, string> = {};
  for (const [key, value] of entries) {
    if (typeof value !== "string") return null;
    if (!key || key.length > LIMITS.attributionKeyMax || !ATTRIBUTION_KEY.test(key)) return null;
    if (RESERVED_KEYS.has(key)) continue;
    const clean = cleanText(value);
    if (charLength(clean) > LIMITS.attributionValueMax) return null;
    out[key] = clean;
  }
  return out;
}

/**
 * The life stage choices for an email kind. A work email settles it ("professional"), so
 * there is nothing to ask. A .edu inbox can belong to a student or to staff and faculty, so
 * it gets two choices. A personal inbox gets all three.
 */
export function lifeStageOptionsFor(kind: EmailKind): readonly (typeof lifeStageOptions)[number][] {
  if (kind === "work") return [];
  if (kind === "school") return lifeStageOptions.filter((o) => o.value !== "other");
  return lifeStageOptions;
}

/** "professional" for a work email, where the chat never asks. Null when it must ask. */
export function inferredLifeStage(kind: EmailKind): LifeStage | null {
  return kind === "work" ? "professional" : null;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function validateSignup(input: unknown, today: Date = new Date()): SignupResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, errors: { email: "something went wrong, please try again" } };
  }
  const body = input as Record<string, unknown>;
  const errors: SignupErrors = {};

  const name = checkFirstName(body.firstName);
  if (!name.ok) errors.firstName = name.error;

  const emailCheck = checkEmail(str(body.email));
  if (!emailCheck.ok) errors.email = emailFormCopy.malformedError;

  // A work email settles the life stage, whatever the client sent. School and personal
  // inboxes need an answer from the choices for that kind ("other" is not one for .edu).
  // With a bad email there is nothing to check it against.
  const lifeStage = emailCheck.ok
    ? (inferredLifeStage(emailCheck.kind) ?? oneOf(lifeStageOptionsFor(emailCheck.kind), body.lifeStage))
    : null;
  if (emailCheck.ok && !lifeStage) errors.lifeStage = SIGNUP_MESSAGES.pickOne;

  const openToOtherStages = typeof body.openToOtherStages === "boolean" ? body.openToOtherStages : null;
  if (openToOtherStages === null) errors.openToOtherStages = SIGNUP_MESSAGES.pickOne;

  const phone = normalizeUsPhone(str(body.phone));
  if (!str(body.phone).trim()) errors.phone = SIGNUP_MESSAGES.phoneMissing;
  else if (!phone) errors.phone = SIGNUP_MESSAGES.phoneInvalid;

  const birth = checkBirthDate(body.birthDate, today);
  if (!birth.ok) errors.birthDate = birth.error;

  const meet = str(body.meet);
  if (!isMeet(meet)) errors.meet = "pick who you want to meet";

  const neighborhood = str(body.neighborhood);
  if (!isNeighborhood(neighborhood)) errors.neighborhood = "pick your neighborhood";

  const gender = oneOf(genderOptions, body.gender);
  if (!gender) errors.gender = SIGNUP_MESSAGES.pickOne;
  const pronouns = oneOf(pronounOptions, body.pronouns);
  if (!pronouns) errors.pronouns = SIGNUP_MESSAGES.pickOne;

  const travel = oneOf(travelOptions, body.travel);
  if (!travel) errors.travel = SIGNUP_MESSAGES.pickOne;
  const tenure = oneOf(tenureOptions, body.tenure);
  if (!tenure) errors.tenure = SIGNUP_MESSAGES.pickOne;
  const hangSize = oneOf(hangSizeOptions, body.hangSize);
  if (!hangSize) errors.hangSize = SIGNUP_MESSAGES.pickOne;
  const socialBattery = oneOf(socialBatteryOptions, body.socialBattery);
  if (!socialBattery) errors.socialBattery = SIGNUP_MESSAGES.pickOne;

  // Optional: an empty list means "nothing new".
  const lifeNow = body.lifeNow === undefined ? [] : someOf(lifeNowOptions, body.lifeNow);
  if (!lifeNow) errors.lifeNow = SIGNUP_MESSAGES.pickFromList;

  const availability = someOf(availabilityOptions, body.availability);
  if (!availability || availability.length === 0) errors.availability = "pick when you're usually free";

  const ages = checkAgeRange(body.ageMin, body.ageMax);
  if (!ages.ok) errors.ageMin = ages.error;

  const interests = checkInterests(body.interests);
  if (!interests.ok) errors.interests = interests.error;

  const icebreaker = checkIcebreaker(body.icebreaker);
  if (!icebreaker.ok) errors.icebreaker = icebreaker.error;

  const rawTypes = Array.isArray(body.bestieTypes) ? body.bestieTypes : null;
  const types: BestieType[] = [];
  if (!rawTypes) {
    errors.bestieTypes = "pick at least one kind of bestie";
  } else {
    for (const t of rawTypes) {
      if (typeof t !== "string" || !isBestieType(t)) {
        errors.bestieTypes = SIGNUP_MESSAGES.pickFromList;
        break;
      }
      if (!types.includes(t)) types.push(t);
    }
    if (!errors.bestieTypes) {
      if (types.length === 0) errors.bestieTypes = "pick at least one kind of bestie";
      else if (types.length > LIMITS.bestieTypesMax)
        errors.bestieTypes = `pick up to ${LIMITS.bestieTypesMax}`;
    }
  }

  if (body.saturday !== undefined && typeof body.saturday !== "string") {
    errors.saturday = "that doesn't look like text";
  }
  const saturday = cleanText(str(body.saturday), { multiline: true });
  if (charLength(saturday) > LIMITS.saturdayMax)
    errors.saturday = `keep it under ${LIMITS.saturdayMax} characters`;

  if (body.smsConsent !== true) errors.smsConsent = SIGNUP_MESSAGES.smsConsent;

  // Bad attribution never blocks a signup (same as /api/enroll): it is dropped. A stale
  // localStorage value would otherwise lock that browser out, since a refresh keeps it.
  const attribution = parseAttribution(body.attribution) ?? {};

  if (
    Object.keys(errors).length > 0 ||
    !name.ok ||
    !emailCheck.ok ||
    !lifeStage ||
    openToOtherStages === null ||
    !phone ||
    !birth.ok ||
    !gender ||
    !pronouns ||
    !isMeet(meet) ||
    !isNeighborhood(neighborhood) ||
    !travel ||
    !tenure ||
    !lifeNow ||
    !ages.ok ||
    !interests.ok ||
    !hangSize ||
    !socialBattery ||
    !availability ||
    !icebreaker.ok
  ) {
    return { ok: false, errors };
  }

  const data: SignupData = {
    firstName: name.value,
    email: emailCheck.email,
    emailKind: emailCheck.kind,
    lifeStage,
    openToOtherStages,
    phone,
    birthDate: birth.value,
    gender,
    pronouns,
    meet,
    neighborhood,
    travel,
    tenure,
    lifeNow,
    ageMin: ages.value.min,
    ageMax: ages.value.max,
    bestieTypes: types,
    interests: interests.value,
    saturday,
    hangSize,
    socialBattery,
    availability,
    icebreaker: icebreaker.value,
    ageConfirmed: true,
    smsConsent: true,
  };
  if (Object.keys(attribution).length > 0) data.attribution = attribution;
  return { ok: true, data };
}
