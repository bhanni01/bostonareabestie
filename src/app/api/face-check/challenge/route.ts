import { randomInt } from "node:crypto";
import { CHALLENGE_TTL_SECONDS, type ChallengeStep } from "@/lib/face-check";
import { openFaceRequest, type FaceGateReason } from "@/lib/server/face-check-request";
import { methodNotAllowed, reply as jsonReply } from "@/lib/server/http";
import { logServer, storeErrorFields, storeFailureStatus } from "@/lib/server/store";
import { generateToken } from "@/lib/server/verification";

// POST /api/face-check/challenge  {token}
// Issues the head-turn challenge for one selfie attempt: "straight" first, then "left" and "right"
// in random order, so a recorded video can't know what comes next. The challenge id works once and
// expires after CHALLENGE_TTL_SECONDS. Only its hash is stored. A new challenge replaces the last.
//
// 200 {ok:true, challenge, steps, expiresIn}. 400 no_photos until at least one photo is stored.

type Reason = FaceGateReason | "no_photos";
type Body =
  | { ok: true; challenge: string; steps: ChallengeStep[]; expiresIn: number }
  | { ok: false; reason: Reason };

function reply(status: number, body: Body, headers?: HeadersInit) {
  return jsonReply(status, body, headers);
}

export async function POST(request: Request) {
  const gate = await openFaceRequest(request, "face_challenge");
  if (!gate.ok) return gate.response;
  const { store, check } = gate;
  if (check.photoSlots.length === 0) return reply(400, { ok: false, reason: "no_photos" });

  const turns: ChallengeStep[] = randomInt(2) === 0 ? ["left", "right"] : ["right", "left"];
  const steps: ChallengeStep[] = ["straight", ...turns];
  const { token: challenge, tokenHash } = generateToken();

  let started: boolean;
  try {
    started = await store.startFaceChallenge(check.id, tokenHash, steps);
  } catch (err) {
    logServer("error", "face_challenge_failed", storeErrorFields(err));
    return storeFailureStatus(err) === 503
      ? reply(503, { ok: false, reason: "unavailable" }, { "Retry-After": "30" })
      : reply(500, { ok: false, reason: "server_error" });
  }
  if (!started) return reply(409, { ok: false, reason: "closed" });

  logServer("info", "face_challenge_started");
  return reply(200, { ok: true, challenge, steps, expiresIn: CHALLENGE_TTL_SECONDS });
}

const notAllowed = methodNotAllowed("POST");
export const GET = notAllowed;
export const HEAD = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
