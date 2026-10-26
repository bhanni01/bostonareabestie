// Email policy shared by the client form and the API routes.
// Mirrors the observed "work" policy: any valid address except consumer inboxes.

export const EMAIL_PATTERN = /^[\w\-.+]+@([\w-]+\.)+[\w-]{2,}$/;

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

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function checkWorkEmail(raw: string): EmailCheck {
  const email = normalizeEmail(raw);
  if (!email) return { ok: false, reason: "empty" };
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return { ok: false, reason: "malformed" };
  }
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
