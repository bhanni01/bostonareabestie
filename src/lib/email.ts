// Email policy shared by the client form and the API routes.
// Mirrors the observed "work" policy: any valid address except consumer inboxes.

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

export const CONSUMER_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "mail.com",
  "yandex.com",
  "zoho.com",
]);

export type EmailCheck =
  | { ok: true; email: string; domain: string }
  | { ok: false; reason: "empty" | "malformed" | "consumer_domain" };

/**
 * NFKC folds full-width and compatibility forms to ASCII ("ａｌｅｘ＠ａｃｍｅ．ｉｏ"
 * becomes "alex@acme.io"), so the same person can't sign up twice with look-alike
 * spellings and "ｇｍａｉｌ.com" can't slip past the consumer list.
 */
export function normalizeEmail(raw: string): string {
  return raw.normalize("NFKC").trim().toLowerCase();
}

export function checkWorkEmail(raw: string): EmailCheck {
  // Cheap cap before normalizing or running the regex on attacker-sized input.
  if (raw.length > 4 * MAX_EMAIL) return { ok: false, reason: "malformed" };
  const email = normalizeEmail(raw);
  if (!email) return { ok: false, reason: "empty" };
  if (email.length > MAX_EMAIL || !EMAIL_PATTERN.test(email)) {
    return { ok: false, reason: "malformed" };
  }
  if (email.indexOf("@") > MAX_LOCAL) return { ok: false, reason: "malformed" };
  const domain = email.slice(email.indexOf("@") + 1);
  if (CONSUMER_DOMAINS.has(domain)) return { ok: false, reason: "consumer_domain" };
  return { ok: true, email, domain };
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
