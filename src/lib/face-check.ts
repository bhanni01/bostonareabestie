// Face check constants and shapes shared by /photos, /selfie and the API routes. Nothing secret here:
// tokens, scoring and storage live in src/lib/server/face/ and src/lib/server/face-check.ts.

/** How long a face-check token works after the email is verified. public.create_face_check hardcodes it too. */
export const FACE_CHECK_TTL_HOURS = 24;

/** Photos per check, stored in slots 1 to 3. The photo_slots check in migration 004 matches. */
export const MAX_PHOTOS = 3;

/** A selfie challenge works this long after it is issued. public.start_face_challenge hardcodes it too. */
export const CHALLENGE_TTL_SECONDS = 120;

/** Selfie tries before a low score goes to a human instead: the first try plus one retake. */
export const MAX_SELFIE_ATTEMPTS = 2;

// Vercel refuses request bodies over 4.5 MB, so the browser shrinks images before sending them,
// one photo per request, and the server caps every face-check body at MAX_UPLOAD_BYTES.
/** Longest side of a stored photo, in pixels. The browser resizes to this, the server enforces it. */
export const PHOTO_MAX_SIDE = 1600;
/** Longest side of a selfie frame, in pixels. */
export const SELFIE_MAX_SIDE = 720;
/** Byte cap for any face-check request body (JSON with base64 images). */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

export const CHALLENGE_STEPS = ["straight", "left", "right"] as const;
export type ChallengeStep = (typeof CHALLENGE_STEPS)[number];

export function isChallengeStep(value: unknown): value is ChallengeStep {
  return typeof value === "string" && (CHALLENGE_STEPS as readonly string[]).includes(value);
}

/** public.face_checks.status. "failed" is only ever set by a human reviewer. */
export const FACE_CHECK_STATUSES = ["open", "passed", "needs_review", "failed"] as const;
export type FaceCheckStatus = (typeof FACE_CHECK_STATUSES)[number];

export function isFaceCheckStatus(value: unknown): value is FaceCheckStatus {
  return typeof value === "string" && (FACE_CHECK_STATUSES as readonly string[]).includes(value);
}

/** Why a check is waiting for a human. public.face_checks.review_reason. */
export const REVIEW_REASONS = ["grey_zone", "retakes_used", "no_camera"] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

export function isReviewReason(value: unknown): value is ReviewReason {
  return typeof value === "string" && (REVIEW_REASONS as readonly string[]).includes(value);
}

// POST /api/verify hands the face-check token to the browser, which keeps it in sessionStorage for
// /photos and /selfie. Tab-scoped and cleared when the tab closes, and never put in a URL, so it
// stays out of history, Referer headers and server logs.
const TOKEN_KEY = "bestie_face_token";

export function rememberFaceToken(token: string): void {
  try {
    window.sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Storage blocked (private mode, policy): /photos explains how to start again.
  }
}

export function readFaceToken(): string | null {
  try {
    return window.sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function forgetFaceToken(): void {
  try {
    window.sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Nothing to clean up.
  }
}
