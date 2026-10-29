import "server-only";

import type { ChallengeStep } from "@/lib/face-check";

// Every number the face check decides with, in one place.
//
// The score bands come from a spike on 300 labeled pairs of celebrity photos (SFace int8): same person
// scored 0.47 to 0.88, different people -0.11 to 0.33. Real selfies (bad light, phone angles) will score
// lower than press photos. Recalibrate PASS_AT and RETAKE_BELOW on about 20 real selfie pairs before
// trusting them, and again whenever the model changes.

/** Lowest selfie-to-photo score that auto-passes. */
export const PASS_AT = 0.5;
/** Below this the person retakes once, then a human reviews. Between the two, a human reviews. */
export const RETAKE_BELOW = 0.3;
/** Every challenge frame must match the straight frame at least this well (same person, same session). */
export const SAME_SESSION_MIN = 0.6;
/** YuNet confidence for a face to count. */
export const DETECT_MIN_SCORE = 0.8;
/** Narrowest face we accept, in pixels of the resized image. SFace works on 112x112 crops. */
export const MIN_FACE_PX = 80;

// Head turn, as yawRatio() (nose offset in eye distances). A 20 degree turn is roughly 0.15; facing the
// camera stays under about 0.05. Confirm on real phones.
/** A turn frame must reach at least this far. */
export const YAW_TURN_MIN = 0.15;
/** The straight frame must stay within this. */
export const YAW_STRAIGHT_MAX = 0.08;
/**
 * Sign of yawRatio() when the person turns to their own left, on the raw (unmirrored) camera frame.
 * Flip to -1 if real phones show turns being read backwards.
 */
export const LEFT_TURN_SIGN = 1;

export type Band = "passed" | "needs_review" | "retake";

export function bandFor(score: number): Band {
  if (score >= PASS_AT) return "passed";
  if (score >= RETAKE_BELOW) return "needs_review";
  return "retake";
}

/** Whether a frame's yawRatio() shows the pose that step asked for. */
export function poseMatches(step: ChallengeStep, ratio: number): boolean {
  if (step === "straight") return Math.abs(ratio) <= YAW_STRAIGHT_MAX;
  const towardLeft = ratio * LEFT_TURN_SIGN;
  return step === "left" ? towardLeft >= YAW_TURN_MIN : towardLeft <= -YAW_TURN_MIN;
}
