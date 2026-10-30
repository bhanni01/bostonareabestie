// Email verification constants and shapes shared by the /verify page, the forms and the
// API routes. Nothing secret here: token generation and hashing live in
// src/lib/server/verification.ts.

/** Link lifetime. public.create_email_verification hardcodes the same value: change both. */
export const VERIFY_TTL_MINUTES = 30;

/** Links per email per rolling hour. public.create_email_verification hardcodes it too. */
export const VERIFY_MAX_PER_HOUR = 3;

/** Links per rolling hour across every email (email-bombing cap). Hardcoded in migration 007 too. */
export const VERIFY_GLOBAL_MAX_PER_HOUR = 300;

/** 32 random bytes in base64url without padding is exactly 43 characters. */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function isTokenShape(value: unknown): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}

/** What POST /api/verify reports. Mirrors public.consume_email_verification. */
export const VERIFY_STATUSES = ["verified", "expired", "used", "invalid"] as const;
export type VerifyStatus = (typeof VERIFY_STATUSES)[number];

export function isVerifyStatus(value: unknown): value is VerifyStatus {
  return typeof value === "string" && (VERIFY_STATUSES as readonly string[]).includes(value);
}

// The signup form keeps the address in sessionStorage so /welcome and /verify can offer
// "resend" without putting the email in a URL. Tab-scoped, cleared when the tab closes.
const STORAGE_KEY = "bestie_verify_email";

export function rememberVerifyEmail(email: string): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, email);
  } catch {
    // Storage blocked (private mode, policy): the resend form asks for the email instead.
  }
}

export function readVerifyEmail(): string | null {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

// POST /api/signup answers with a "handle": a random secret that lets this tab ask for a new
// link for the answers it just sent (migration 007 finds the submission by its hash). Resends
// never go by email alone, so nobody can get a link for someone else's answers.
const HANDLE_KEY = "bestie_verify_handle";

export function rememberVerifyHandle(handle: string): void {
  try {
    window.sessionStorage.setItem(HANDLE_KEY, handle);
  } catch {
    // Storage blocked: resend falls back to the email, which works for older signups only.
  }
}

export function readVerifyHandle(): string | null {
  try {
    const v = window.sessionStorage.getItem(HANDLE_KEY);
    return isTokenShape(v) ? v : null;
  } catch {
    return null;
  }
}
