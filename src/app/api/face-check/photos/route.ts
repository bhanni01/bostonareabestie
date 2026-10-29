import { MAX_PHOTOS, PHOTO_MAX_SIDE } from "@/lib/face-check";
import { loadFaceModels } from "@/lib/server/face/models";
import { detectFaces, NotAnImageError, prepareImage, soleFace } from "@/lib/server/face/pipeline";
import { facePhotoPath } from "@/lib/server/face-check";
import { openFaceRequest, readBase64, type FaceGateReason } from "@/lib/server/face-check-request";
import { methodNotAllowed, reply as jsonReply } from "@/lib/server/http";
import { logServer, storeErrorFields, storeFailureStatus } from "@/lib/server/store";

// POST /api/face-check/photos  {token, slot, consent, photo}
// Stores one photo of the member in slot 1 to 3. `photo` is base64 JPEG/PNG/WebP/HEIF, already
// shrunk by the browser. Slot 1 starts the set over, and slot n needs slot n-1, so uploading
// photos 1..n always leaves exactly those n. Consent is recorded before any face processing.
//
// 200 {ok:true, slots}. Errors carry a fixed `reason` (plus the gate's, see face-check-request.ts):
//   400 bad_slot | no_consent | not_an_image   422 no_face | many_faces | face_too_small
// The server re-encodes every photo (max 1600 px, no EXIF) and stores only that.

type Reason = FaceGateReason | "bad_slot" | "no_consent" | "not_an_image" | "no_face" | "many_faces" | "face_too_small";
type Body = { ok: true; slots: number[] } | { ok: false; reason: Reason };

function reply(status: number, body: Body, headers?: HeadersInit) {
  return jsonReply(status, body, headers);
}

export async function POST(request: Request) {
  const gate = await openFaceRequest(request, "face_photo");
  if (!gate.ok) return gate.response;
  const { body, store, check } = gate;

  const slot = body.slot;
  if (
    typeof slot !== "number" ||
    !Number.isInteger(slot) ||
    slot < 1 ||
    slot > MAX_PHOTOS ||
    (slot > 1 && !check.photoSlots.includes(slot - 1))
  ) {
    return reply(400, { ok: false, reason: "bad_slot" });
  }
  if (!check.consented && body.consent !== true) return reply(400, { ok: false, reason: "no_consent" });

  const bytes = readBase64(body.photo);
  if (!bytes) return reply(400, { ok: false, reason: "not_an_image" });

  try {
    if (!check.consented) await store.recordFaceConsent(check.id);
  } catch (err) {
    return storeFailed(err, "face_photo_consent_failed");
  }

  let prepared: Awaited<ReturnType<typeof prepareImage>>;
  try {
    prepared = await prepareImage(bytes, PHOTO_MAX_SIDE);
  } catch (err) {
    if (err instanceof NotAnImageError) return reply(400, { ok: false, reason: "not_an_image" });
    logServer("error", "face_photo_prepare_failed", { error: err instanceof Error ? err.name : "unknown" });
    return reply(500, { ok: false, reason: "server_error" });
  }

  let sole: ReturnType<typeof soleFace>;
  try {
    sole = soleFace(await detectFaces(await loadFaceModels(), prepared.image));
  } catch (err) {
    logServer("error", "face_models_failed", { error: err instanceof Error ? err.name : "unknown" });
    return reply(500, { ok: false, reason: "server_error" });
  }
  if (!sole.ok) {
    logServer("info", "face_photo_rejected", { reason: sole.reason });
    return reply(422, { ok: false, reason: sole.reason });
  }

  const path = facePhotoPath(check.id, slot);
  let slots: number[] | null;
  try {
    await store.putFaceFile(path, prepared.jpeg);
    slots = await store.setFacePhoto(check.id, slot);
  } catch (err) {
    return storeFailed(err, "face_photo_store_failed");
  }
  if (!slots) {
    // The check closed between the gate and now. Don't leave the file behind.
    await store.deleteFaceFiles([path]).catch(() => undefined);
    return reply(409, { ok: false, reason: "closed" });
  }
  if (slot === 1) {
    // Starting over: photos from an earlier round no longer count, so don't keep them.
    const stale = Array.from({ length: MAX_PHOTOS - 1 }, (_, i) => facePhotoPath(check.id, i + 2));
    await store.deleteFaceFiles(stale).catch((err: unknown) => {
      logServer("warn", "face_photo_cleanup_failed", storeErrorFields(err));
    });
  }

  logServer("info", "face_photo_stored", { slot, photos: slots.length });
  return reply(200, { ok: true, slots });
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
