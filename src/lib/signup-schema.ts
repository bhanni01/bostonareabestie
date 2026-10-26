// Signup payload validation shared by the /signup form and POST /api/signup.
// Hand-written on purpose (no schema library). Safe to import on the client.

import { bestieTypes, neighborhoods } from "@/content/landing";
import { checkWorkEmail } from "@/lib/email";

export const MEET_OPTIONS = [
  { value: "women", label: "women" },
  { value: "men", label: "men" },
  { value: "nonbinary", label: "nonbinary folks" },
  { value: "everyone", label: "everyone" },
] as const;

export type Meet = (typeof MEET_OPTIONS)[number]["value"];
export type Neighborhood = (typeof neighborhoods)[number];
export type BestieType = (typeof bestieTypes.items)[number];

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
  let digits = raw.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  if (digits.length !== 10) return null;
  // NANP: area code and exchange can't start with 0 or 1.
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return null;
  return `+1${digits}`;
}

/**
 * Keeps only string values, at most 20 keys, each key/value length-capped.
 * Returns null when the input is present but not a usable record.
 */
export function parseAttribution(input: unknown): Record<string, string> | null {
  if (input === undefined || input === null) return {};
  if (typeof input !== "object" || Array.isArray(input)) return null;
  const entries = Object.entries(input as Record<string, unknown>);
  if (entries.length > LIMITS.attributionKeysMax) return null;
  const out: Record<string, string> = {};
  for (const [key, value] of entries) {
    if (typeof value !== "string") return null;
    if (!key || key.length > LIMITS.attributionKeyMax) return null;
    if (value.length > LIMITS.attributionValueMax) return null;
    out[key] = value;
  }
  return out;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function validateSignup(input: unknown): SignupResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, errors: { email: "something went wrong, please try again" } };
  }
  const body = input as Record<string, unknown>;
  const errors: SignupErrors = {};

  const firstName = str(body.firstName).trim().replace(/\s+/g, " ");
  if (!firstName) errors.firstName = "tell us your first name";
  else if (firstName.length > LIMITS.firstNameMax)
    errors.firstName = `keep it under ${LIMITS.firstNameMax} characters`;

  const emailCheck = checkWorkEmail(str(body.email));
  if (!emailCheck.ok) {
    errors.email =
      emailCheck.reason === "consumer_domain"
        ? "use your work or school email (we never email your coworkers)"
        : "enter a valid work or school email";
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
  const saturday = str(body.saturday).trim();
  if (saturday.length > LIMITS.saturdayMax)
    errors.saturday = `keep it under ${LIMITS.saturdayMax} characters`;

  if (body.ageConfirmed !== true) errors.ageConfirmed = "you need to be 18 or older to join";
  if (body.smsConsent !== true) errors.smsConsent = "we need your ok to text you intros";

  const attribution = parseAttribution(body.attribution);
  if (attribution === null) errors.attribution = "something went wrong, please refresh and try again";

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
  if (attribution && Object.keys(attribution).length > 0) data.attribution = attribution;
  return { ok: true, data };
}
