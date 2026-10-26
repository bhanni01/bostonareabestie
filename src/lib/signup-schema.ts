// Signup payload validation shared by the /signup form and POST /api/signup.
// Hand-written on purpose (no schema library). Safe to import on the client.

import { bestieTypes, emailFormCopy, neighborhoods } from "@/content/landing";
import { checkWorkEmail } from "@/lib/email";
import { charLength, cleanText } from "@/lib/text";

export const MEET_OPTIONS = [
  { value: "women", label: "women" },
  { value: "men", label: "men" },
  { value: "nonbinary", label: "nonbinary folks" },
  { value: "everyone", label: "everyone" },
] as const;

export type Meet = (typeof MEET_OPTIONS)[number]["value"];
export type Neighborhood = (typeof neighborhoods)[number];
export type BestieType = (typeof bestieTypes.items)[number];

// Lengths are Unicode code points (see charLength in src/lib/text.ts), matching the
// char_length() CHECKs in docs/DATABASE.md exactly.
export const LIMITS = {
  firstNameMax: 40,
  saturdayMax: 280,
  bestieTypesMax: 5,
  attributionKeysMax: 20,
  attributionValueMax: 200,
  attributionKeyMax: 64,
} as const;

export type SignupData = {
  firstName: string;
  email: string;
  phone: string; // E.164, e.g. +16175550123
  meet: Meet;
  neighborhood: Neighborhood;
  bestieTypes: BestieType[];
  saturday: string;
  ageConfirmed: true;
  smsConsent: true;
  attribution?: Record<string, string>;
};

export type SignupField = keyof SignupData;

export type SignupErrors = Partial<Record<SignupField, string>>;

export type SignupResult =
  | { ok: true; data: SignupData }
  | { ok: false; errors: SignupErrors };

/** Field order, used to focus the first invalid field. */
export const SIGNUP_FIELDS: readonly SignupField[] = [
  "email",
  "firstName",
  "phone",
  "meet",
  "neighborhood",
  "bestieTypes",
  "saturday",
  "ageConfirmed",
  "smsConsent",
  "attribution",
];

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

// RegExp constructor because \p{...} needs ES2018 and tsconfig targets ES2017.
const HAS_LETTER_OR_DIGIT = new RegExp("[\\p{L}\\p{N}]", "u");

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function validateSignup(input: unknown): SignupResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, errors: { email: "something went wrong, please try again" } };
  }
  const body = input as Record<string, unknown>;
  const errors: SignupErrors = {};

  const firstName = cleanText(str(body.firstName)).replace(/\s+/g, " ");
  // A name needs at least one letter or digit: "   ", "\u200b" or "..." don't count.
  if (!HAS_LETTER_OR_DIGIT.test(firstName)) errors.firstName = "tell us your first name";
  else if (charLength(firstName) > LIMITS.firstNameMax)
    errors.firstName = `keep it under ${LIMITS.firstNameMax} characters`;

  const emailCheck = checkWorkEmail(str(body.email));
  if (!emailCheck.ok) {
    errors.email =
      emailCheck.reason === "consumer_domain" ? emailFormCopy.nonWorkError : emailFormCopy.malformedError;
  }

  const phone = normalizeUsPhone(str(body.phone));
  if (!str(body.phone).trim()) errors.phone = "add your mobile number so we can text you intros";
  else if (!phone) errors.phone = "enter a 10-digit us mobile number";

  const meet = str(body.meet);
  if (!isMeet(meet)) errors.meet = "pick who you want to meet";

  const neighborhood = str(body.neighborhood);
  if (!isNeighborhood(neighborhood)) errors.neighborhood = "pick your neighborhood";

  const rawTypes = Array.isArray(body.bestieTypes) ? body.bestieTypes : null;
  const types: BestieType[] = [];
  if (!rawTypes) {
    errors.bestieTypes = "pick at least one kind of bestie";
  } else {
    for (const t of rawTypes) {
      if (typeof t !== "string" || !isBestieType(t)) {
        errors.bestieTypes = "pick from the options shown";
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

  if (body.ageConfirmed !== true) errors.ageConfirmed = "you need to be 18 or older to join";
  if (body.smsConsent !== true) errors.smsConsent = "we need your ok to text you intros";

  // Bad attribution never blocks a signup (same as /api/enroll): it is dropped. A stale
  // localStorage value would otherwise lock that browser out, since a refresh keeps it.
  const attribution = parseAttribution(body.attribution) ?? {};

  if (Object.keys(errors).length > 0 || !emailCheck.ok || !phone || !isMeet(meet) || !isNeighborhood(neighborhood)) {
    return { ok: false, errors };
  }

  const data: SignupData = {
    firstName,
    email: emailCheck.email,
    phone,
    meet,
    neighborhood,
    bestieTypes: types,
    saturday,
    ageConfirmed: true,
    smsConsent: true,
  };
  if (Object.keys(attribution).length > 0) data.attribution = attribution;
  return { ok: true, data };
}
