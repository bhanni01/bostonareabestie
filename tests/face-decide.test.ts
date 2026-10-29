import { describe, expect, it } from "vitest";
import { MAX_SELFIE_ATTEMPTS } from "@/lib/face-check";
import { PASS_AT, RETAKE_BELOW } from "@/lib/server/face/bands";
import { decideAttempt } from "@/lib/server/face/decide";

describe("decideAttempt", () => {
  it("passes a clean attempt at or above PASS_AT", () => {
    expect(decideAttempt(0, null, PASS_AT)).toEqual({
      result: "passed",
      status: "passed",
      reviewReason: null,
      retakeReason: null,
      attempts: 1,
    });
  });

  it("sends the grey zone to review straight away, on the first try or the retake", () => {
    for (const attemptsSoFar of [0, 1]) {
      expect(decideAttempt(attemptsSoFar, null, RETAKE_BELOW)).toMatchObject({
        result: "needs_review",
        status: "needs_review",
        reviewReason: "grey_zone",
        attempts: attemptsSoFar + 1,
      });
    }
  });

  it("gives a low score one retake, then review", () => {
    expect(decideAttempt(0, null, RETAKE_BELOW - 0.01)).toMatchObject({
      result: "retake",
      status: "open",
      retakeReason: "low_score",
      attempts: 1,
    });
    expect(decideAttempt(MAX_SELFIE_ATTEMPTS - 1, null, RETAKE_BELOW - 0.01)).toMatchObject({
      result: "needs_review",
      status: "needs_review",
      reviewReason: "retakes_used",
      retakeReason: "low_score",
      attempts: MAX_SELFIE_ATTEMPTS,
    });
  });

  it("treats a liveness issue as a retake even with a passing score", () => {
    expect(decideAttempt(0, "pose", 0.9)).toMatchObject({ result: "retake", retakeReason: "pose" });
    expect(decideAttempt(1, "different_person", 0.9)).toMatchObject({
      result: "needs_review",
      reviewReason: "retakes_used",
      retakeReason: "different_person",
    });
  });

  it("treats a missing score as a low score", () => {
    expect(decideAttempt(0, null, null)).toMatchObject({ result: "retake", retakeReason: "low_score" });
  });

  it("never auto-rejects", () => {
    for (let so = 0; so < 5; so++) {
      for (const score of [-1, 0, 0.29, 0.3, 0.49, 0.5, 1, null]) {
        expect(["passed", "needs_review", "retake"]).toContain(decideAttempt(so, null, score).result);
      }
    }
  });
});
