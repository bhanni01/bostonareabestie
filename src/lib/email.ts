// Email policy shared by the client forms and the API routes.
// Any valid address is accepted. The domain tells us what kind of email it is: a school
// (.edu), a personal inbox (gmail and friends) or, for everything else, work. The signup chat
// uses the kind to skip the "college or working?" question when the email already answers it.

// Runs on the normalized (NFKC, trimmed, lowercased) address, so it is ASCII only.
// Local part: letters, digits and _ + - ' in dot-separated runs (no leading,
// trailing or double dots). Domain: hostname labels that don't start or end with
// a hyphen, ending in a TLD of 2+ chars that starts with a letter (punycode
// TLDs like xn--p1ai pass). Unicode domains are rejected rather than converted
// to punycode, which also rules out look-alike (homoglyph) domains.
export const EMAIL_PATTERN =
  /^[a-z0-9_+'-]+(?:\.[a-z0-9_+'-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])$/;

const MAX_EMAIL = 254;
const MAX_LOCAL = 64;

/** Personal inboxes. A domain here is "personal", .edu is "school", anything else is "work". */
export const PERSONAL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "ymail.com",
  "rocketmail.com",
  "yahoo.co.uk",
  "outlook.com",
  "outlook.co.uk",
  "hotmail.com",
  "hotmail.co.uk",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "proton.ch",
  "pm.me",
  "gmx.com",
  "mail.com",
  "yandex.com",
  "zoho.com",
  "fastmail.com",
  "hey.com",
  "tutanota.com",
  "tuta.io",
  "duck.com",
  "comcast.net",
  "verizon.net",
  "att.net",
  "sbcglobal.net",
]);

export const EMAIL_KINDS = ["school", "work", "personal"] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];

/** "school" for .edu (any subdomain), "personal" for a known personal inbox, else "work". */
export function emailKind(domain: string): EmailKind {
  if (domain.endsWith(".edu")) return "school";
  if (PERSONAL_DOMAINS.has(domain)) return "personal";
  return "work";
}

export type EmailCheck =
  | { ok: true; email: string; domain: string; kind: EmailKind }
  | { ok: false; reason: "empty" | "malformed" };

/**
 * NFKC folds full-width and compatibility forms to ASCII ("ａｌｅｘ＠ａｃｍｅ．ｉｏ"
 * becomes "alex@acme.io"), so the same person can't sign up twice with look-alike
 * spellings, and "ｇｍａｉｌ.com" is still recognized as a personal inbox.
 */
export function normalizeEmail(raw: string): string {
  return raw.normalize("NFKC").trim().toLowerCase();
}

export function checkEmail(raw: string): EmailCheck {
  // Cheap cap before normalizing or running the regex on attacker-sized input.
  if (raw.length > 4 * MAX_EMAIL) return { ok: false, reason: "malformed" };
  const email = normalizeEmail(raw);
  if (!email) return { ok: false, reason: "empty" };
  if (email.length > MAX_EMAIL || !EMAIL_PATTERN.test(email)) {
    return { ok: false, reason: "malformed" };
  }
  if (email.indexOf("@") > MAX_LOCAL) return { ok: false, reason: "malformed" };
  const domain = email.slice(email.indexOf("@") + 1);
  return { ok: true, email, domain, kind: emailKind(domain) };
}

// Boston-area schools, used only to label analytics events.
const SCHOOLS: Record<string, string> = {
  "harvard.edu": "Harvard",
  "mit.edu": "MIT",
  "bu.edu": "BU",
  "northeastern.edu": "Northeastern",
  "bc.edu": "Boston College",
  "tufts.edu": "Tufts",
  "brandeis.edu": "Brandeis",
  "emerson.edu": "Emerson",
  "suffolk.edu": "Suffolk",
  "berklee.edu": "Berklee",
  "umb.edu": "UMass Boston",
  "wellesley.edu": "Wellesley",
  "babson.edu": "Babson",
  "bentley.edu": "Bentley",
  "simmons.edu": "Simmons",
  "wit.edu": "Wentworth",
  "massart.edu": "MassArt",
};

export function detectSchool(domain: string): string | null {
  if (!domain.endsWith(".edu")) return null;
  const root = domain.split(".").slice(-2).join(".");
  return SCHOOLS[root] ?? null;
}
