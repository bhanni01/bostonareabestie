// Keeping emails and verify tokens out of addresses, where they would end up in server logs,
// browser history, shared links and Referer headers. Pure helpers plus the sessionStorage
// handoff, shared by the landing form, /signup and /verify. Safe on the client.

import { checkEmail } from "@/lib/email";
import { isTokenShape } from "@/lib/verify";

/**
 * The /signup address the landing form goes to: the page's utm_* values plus our defaults,
 * never the email (that goes through sessionStorage, see rememberSignupEmail).
 */
export function signupHref(
  signupPath: string,
  origin: string,
  currentSearch: string,
  utmDefaults: Record<string, string>,
): string {
  const url = new URL(signupPath, origin);
  const current = new URLSearchParams(currentSearch);
  for (const [key, value] of current) {
    if (key.startsWith("utm_") && value) url.searchParams.set(key, value);
  }
  for (const [key, value] of Object.entries(utmDefaults)) {
    if (!current.get(key)) url.searchParams.set(key, value);
  }
  return url.origin === origin ? `${url.pathname}${url.search}${url.hash}` : url.toString();
}

/** The same address with `name` removed (path, other params and hash kept). */
export function withoutParam(path: string, search: string, hash: string, name: string): string {
  const params = new URLSearchParams(search);
  params.delete(name);
  const query = params.toString();
  return `${path}${query ? `?${query}` : ""}${hash}`;
}

/**
 * The verify token from a link. New links carry it in the fragment (`/verify#token=…`), which
 * browsers never send to the server, so it stays out of server logs and the page HTML. Links
 * emailed before that change carry `?token=`; both work.
 */
export function tokenFromLocation(search: string, hash: string): string | null {
  const fromHash = new URLSearchParams(hash.replace(/^#/, "")).get("token");
  if (isTokenShape(fromHash)) return fromHash;
  const fromQuery = new URLSearchParams(search).get("token");
  return isTokenShape(fromQuery) ? fromQuery : null;
}

// The landing form hands the email to /signup through sessionStorage: tab-scoped, gone when
// the tab closes, never in a URL.
const SIGNUP_EMAIL_KEY = "bestie_signup_email";

export function rememberSignupEmail(email: string): void {
  try {
    window.sessionStorage.setItem(SIGNUP_EMAIL_KEY, email);
  } catch {
    // Storage blocked: /signup asks for the email in the chat instead.
  }
}

/** The handed-over email if it is still valid, else "". */
export function readSignupEmail(): string {
  try {
    const check = checkEmail(window.sessionStorage.getItem(SIGNUP_EMAIL_KEY) ?? "");
    return check.ok ? check.email : "";
  } catch {
    return "";
  }
}
