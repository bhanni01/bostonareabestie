import "server-only";

import { MAX_SELFIE_ATTEMPTS, type ReviewReason } from "@/lib/face-check";
import { bandFor } from "@/lib/server/face/bands";

// What one selfie attempt means for the check. Nothing is auto-rejected: a bad attempt gets one
// retake, and after that a human looks at it.

/**
 * Why a selfie attempt can't be scored or scored too low, as told to the member (src/content/face-check.ts,
 * selfiePage.again). "pose": a frame didn't show the pose its step asked for. "different_person": the
 * frames don't all show the same person. "low_score": the selfie doesn't look enough like the photos.
 */
export const RETAKE_REASONS = ["no_face", "many_faces", "face_too_small", "pose", "different_person", "low_score"] as const;
export type RetakeReason = (typeof RETAKE_REASONS)[number];

export type FrameIssue = Exclude<RetakeReason, "low_score">;

export type AttemptOutcome = {
  result: "passed" | "needs_review" | "retake";
  /** What face_checks.status becomes. A retake leaves the check open. */
  status: "open" | "passed" | "needs_review";
  reviewReason: ReviewReason | null;
  retakeReason: RetakeReason | null;
  /** face_checks.selfie_attempts after this attempt. */
  attempts: number;
};

/**
 * `issue` is the first liveness problem found, or null. `score` is the lowest selfie-to-photo
 * cosine, or null when the frames couldn't be scored.
 */
export function decideAttempt(attemptsSoFar: number, issue: FrameIssue | null, score: number | null): AttemptOutcome {
  const attempts = attemptsSoFar + 1;
  const band = score === null ? null : bandFor(score);
  const retakeReason: RetakeReason | null = issue ?? (band === "retake" || band === null ? "low_score" : null);

  if (retakeReason) {
    return attempts >= MAX_SELFIE_ATTEMPTS
      ? { result: "needs_review", status: "needs_review", reviewReason: "retakes_used", retakeReason, attempts }
      : { result: "retake", status: "open", reviewReason: null, retakeReason, attempts };
  }
  return band === "passed"
    ? { result: "passed", status: "passed", reviewReason: null, retakeReason: null, attempts }
    : { result: "needs_review", status: "needs_review", reviewReason: "grey_zone", retakeReason: null, attempts };
}
