import "server-only";

import type { ChallengeStep } from "@/lib/face-check";
import { poseMatches, SAME_SESSION_MIN } from "@/lib/server/face/bands";
import type { FrameIssue } from "@/lib/server/face/decide";
import { cosine, yawRatio, type RgbImage } from "@/lib/server/face/geometry";
import type { FaceModels } from "@/lib/server/face/models";
import { detectFaces, embedFace, soleFace } from "@/lib/server/face/pipeline";

// Liveness and match for one selfie attempt. Each frame must show exactly one face in the pose its
// step asked for, and every frame must be the same person as the straight one (so nobody swaps
// faces between steps). The score compares the straight frame with every stored photo and keeps
// the lowest: each photo has to look like the person on camera. Embeddings never leave this function.

export type SelfieFrame = { step: ChallengeStep; image: RgbImage };

/** `issue` is the first liveness problem, in frame order. `score` is null when there is no straight face. */
export type SelfieAssessment = { issue: FrameIssue | null; score: number | null };

export class PhotoUnreadableError extends Error {
  name = "PhotoUnreadableError";
}

export async function assessSelfie(
  models: FaceModels,
  frames: readonly SelfieFrame[],
  photos: readonly RgbImage[],
): Promise<SelfieAssessment> {
  let issue: FrameIssue | null = null;
  const vectors: (Float32Array | null)[] = [];
  for (const frame of frames) {
    const sole = soleFace(await detectFaces(models, frame.image));
    if (!sole.ok) {
      issue ??= sole.reason;
      vectors.push(null);
      continue;
    }
    if (!poseMatches(frame.step, yawRatio(sole.face.landmarks))) issue ??= "pose";
    vectors.push(await embedFace(models, frame.image, sole.face));
  }

  const straightAt = frames.findIndex((f) => f.step === "straight");
  const straight = straightAt === -1 ? null : vectors[straightAt];
  if (!straight) return { issue: issue ?? "no_face", score: null };

  for (const v of vectors) {
    if (v && cosine(straight, v) < SAME_SESSION_MIN) issue ??= "different_person";
  }

  let score = Infinity;
  for (const photo of photos) {
    const sole = soleFace(await detectFaces(models, photo));
    // Photos were checked for exactly one face when stored, so this means a model or storage bug.
    if (!sole.ok) throw new PhotoUnreadableError(sole.reason);
    score = Math.min(score, cosine(straight, await embedFace(models, photo, sole.face)));
  }
  return { issue, score: Number.isFinite(score) ? score : null };
}
