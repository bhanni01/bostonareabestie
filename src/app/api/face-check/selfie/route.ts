import {
  CHALLENGE_STEPS,
  isChallengeStep,
  MAX_SELFIE_ATTEMPTS,
  SELFIE_MAX_SIDE,
  type ChallengeStep,
} from "@/lib/face-check";
import { decideAttempt, type AttemptOutcome, type RetakeReason } from "@/lib/server/face/decide";
import type { RgbImage } from "@/lib/server/face/geometry";
import { loadFaceModels } from "@/lib/server/face/models";
import { decodeImage, NotAnImageError, prepareImage } from "@/lib/server/face/pipeline";
import { assessSelfie, type SelfieFrame } from "@/lib/server/face/selfie";
import { facePhotoPath, faceSelfiePath } from "@/lib/server/face-check";
import { openFaceRequest, readBase64, type FaceGateReason } from "@/lib/server/face-check-request";
import { methodNotAllowed, reply as jsonReply } from "@/lib/server/http";
import { logServer, storeErrorFields, storeFailureStatus } from "@/lib/server/store";
import { hashToken } from "@/lib/server/verification";
import { isTokenShape } from "@/lib/verify";

// POST /api/face-check/selfie
//   {token, challenge, frames: [{step, image}, ...]}  one frame per challenge step, in order
//   {token, noCamera: true}                            no camera: a human reviews the photos
//
// 200 {ok:true, result: "passed" | "needs_review" | "retake", retakeReason?, retakesLeft}
// 400 no_photos | bad_challenge (unknown, used or expired: ask for a new one) | bad_frames
//
// Nothing is auto-rejected (src/lib/server/face/decide.ts). Selfie frames are stored only when
// the result is needs_review, for the human who reviews it. The score is never sent back.

type Reason = FaceGateReason | "no_photos" | "bad_challenge" | "bad_frames";
type Body =
  | { ok: true; result: AttemptOutcome["result"]; retakeReason?: RetakeReason; retakesLeft: number }
  | { ok: false; reason: Reason };

function reply(status: number, body: Body, headers?: HeadersInit) {
  return jsonReply(status, body, headers);
}

type RawFrame = { step: ChallengeStep; bytes: Uint8Array };

function readFrames(value: unknown): RawFrame[] | null {
  if (!Array.isArray(value) || value.length !== CHALLENGE_STEPS.length) return null;
  const frames: RawFrame[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const { step, image } = item as Record<string, unknown>;
    const bytes = readBase64(image);
    if (!isChallengeStep(step) || !bytes) return null;
    frames.push({ step, bytes });
  }
  return frames;
}

export async function POST(request: Request) {
  const gate = await openFaceRequest(request, "face_selfie");
  if (!gate.ok) return gate.response;
  const { body, store, check } = gate;
  if (check.photoSlots.length === 0) return reply(400, { ok: false, reason: "no_photos" });

  if (body.noCamera === true) {
    try {
      const saved = await store.saveFaceResult(check.id, {
        expectedAttempts: check.selfieAttempts,
        attempts: check.selfieAttempts,
        status: "needs_review",
        score: null,
        reviewReason: "no_camera",
      });
      if (!saved) return reply(409, { ok: false, reason: "closed" });
    } catch (err) {
      return storeFailed(err, "face_selfie_store_failed");
    }
    logServer("info", "face_selfie_result", { result: "needs_review", review: "no_camera" });
    return reply(200, { ok: true, result: "needs_review", retakesLeft: 0 });
  }

  // Shape first, so a malformed body doesn't burn the challenge.
  const challenge = body.challenge;
  if (!isTokenShape(challenge)) return reply(400, { ok: false, reason: "bad_challenge" });
  const raw = readFrames(body.frames);
  if (!raw) return reply(400, { ok: false, reason: "bad_frames" });

  let steps: ChallengeStep[] | null;
  try {
    steps = await store.consumeFaceChallenge(check.id, hashToken(challenge));
  } catch (err) {
    return storeFailed(err, "face_selfie_store_failed");
  }
  if (!steps) return reply(400, { ok: false, reason: "bad_challenge" });
  if (steps.length !== raw.length || raw.some((f, i) => f.step !== steps[i])) {
    return reply(400, { ok: false, reason: "bad_frames" });
  }

  const frames: (SelfieFrame & { jpeg: Uint8Array })[] = [];
  try {
    for (const f of raw) {
      const { image, jpeg } = await prepareImage(f.bytes, SELFIE_MAX_SIDE);
      frames.push({ step: f.step, image, jpeg });
    }
  } catch (err) {
    if (err instanceof NotAnImageError) return reply(400, { ok: false, reason: "bad_frames" });
    logServer("error", "face_selfie_prepare_failed", { error: err instanceof Error ? err.name : "unknown" });
    return reply(500, { ok: false, reason: "server_error" });
  }

  const photos: RgbImage[] = [];
  try {
    for (const slot of check.photoSlots) {
      const bytes = await store.getFaceFile(facePhotoPath(check.id, slot));
      if (!bytes) throw new Error("stored photo missing");
      photos.push(await decodeImage(bytes));
    }
  } catch (err) {
    return storeFailed(err, "face_selfie_photo_failed");
  }

  let outcome: AttemptOutcome;
  let score: number | null;
  try {
    const assessment = await assessSelfie(await loadFaceModels(), frames, photos);
    score = assessment.score;
    outcome = decideAttempt(check.selfieAttempts, assessment.issue, score);
  } catch (err) {
    logServer("error", "face_models_failed", { error: err instanceof Error ? err.name : "unknown" });
    return reply(500, { ok: false, reason: "server_error" });
  }

  // Frames go to storage only for a human to review. Passed and retake attempts keep nothing.
  const kept = outcome.status === "needs_review" ? frames.map((f) => faceSelfiePath(check.id, outcome.attempts, f.step)) : [];
  try {
    for (const [i, path] of kept.entries()) await store.putFaceFile(path, frames[i].jpeg);
    const saved = await store.saveFaceResult(check.id, {
      expectedAttempts: check.selfieAttempts,
      attempts: outcome.attempts,
      status: outcome.status,
      score,
      reviewReason: outcome.reviewReason,
    });
    if (!saved) {
      await store.deleteFaceFiles(kept).catch(() => undefined);
      return reply(409, { ok: false, reason: "closed" });
    }
  } catch (err) {
    await store.deleteFaceFiles(kept).catch(() => undefined);
    return storeFailed(err, "face_selfie_store_failed");
  }

  logServer("info", "face_selfie_result", {
    result: outcome.result,
    retake: outcome.retakeReason,
    review: outcome.reviewReason,
    attempts: outcome.attempts,
  });
  const retakesLeft = outcome.result === "retake" ? MAX_SELFIE_ATTEMPTS - outcome.attempts : 0;
  return reply(200, {
    ok: true,
    result: outcome.result,
    ...(outcome.retakeReason ? { retakeReason: outcome.retakeReason } : {}),
    retakesLeft,
  });
}

function storeFailed(err: unknown, event: string) {
  logServer("error", event, storeErrorFields(err));
  return storeFailureStatus(err) === 503
    ? reply(503, { ok: false, reason: "unavailable" }, { "Retry-After": "30" })
    : reply(500, { ok: false, reason: "server_error" });
}

const notAllowed = methodNotAllowed("POST");
export const GET = notAllowed;
export const HEAD = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
