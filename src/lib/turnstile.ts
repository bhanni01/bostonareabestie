// Cloudflare Turnstile constants shared by the forms and the API routes. Nothing secret here:
// the secret key and the siteverify call live in src/lib/server/turnstile.ts.

/** Tagged on each token by the widget and checked by the server. Max 32 chars: letters, digits, _ and -. */
export const TURNSTILE_ACTIONS = ["signup", "resend"] as const;
export type TurnstileAction = (typeof TURNSTILE_ACTIONS)[number];

/** Cloudflare's documented maximum token length. */
export const TURNSTILE_TOKEN_MAX = 2048;

/** Must be loaded from this exact URL: Cloudflare doesn't support proxying or self-hosting it. */
export const TURNSTILE_SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/**
 * Public site key, inlined into the browser bundle at build time (so changing it needs a redeploy).
 * Blank means Turnstile is off: the forms send no token and the server skips the check.
 */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";
