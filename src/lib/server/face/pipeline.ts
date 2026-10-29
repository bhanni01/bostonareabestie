import "server-only";

import { Tensor } from "onnxruntime-node";
import sharp from "sharp";
import { DETECT_MIN_SCORE, MIN_FACE_PX } from "@/lib/server/face/bands";
import {
  alignCrop,
  ALIGN_SIZE,
  decodeYunet,
  l2Normalize,
  nonMaxSuppression,
  YUNET_STRIDES,
  type Face,
  type RgbImage,
} from "@/lib/server/face/geometry";
import type { FaceModels } from "@/lib/server/face/models";

// Image bytes in, faces and embeddings out. Embeddings live only in memory: callers compare them and
// store the score, never the vector (see the privacy policy's selfie section).

/** YuNet's fixed input: a 640x640 square. */
const DETECT_SIZE = 640;
const NMS_IOU = 0.3;
/** Refuse anything over 40 megapixels before decoding it (decompression bombs). */
const MAX_INPUT_PIXELS = 40_000_000;

export class NotAnImageError extends Error {
  name = "NotAnImageError";
}

/** Decodes JPEG, PNG, WebP, HEIF and friends to RGB, applying the EXIF rotation. */
export async function decodeImage(bytes: Uint8Array): Promise<RgbImage> {
  try {
    const { data, info } = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .removeAlpha()
      .toColourspace("srgb")
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (info.channels !== 3) throw new NotAnImageError("unexpected channel count");
    return { data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width: info.width, height: info.height };
  } catch (err) {
    if (err instanceof NotAnImageError) throw err;
    throw new NotAnImageError("could not decode image");
  }
}

/**
 * Decodes, shrinks to at most `maxSide` on the longest side, and re-encodes as JPEG. The JPEG is
 * built from raw pixels, so no EXIF (GPS, camera, timestamps) survives. Detect faces on `image`:
 * it is exactly what gets stored.
 */
export async function prepareImage(bytes: Uint8Array, maxSide: number): Promise<{ image: RgbImage; jpeg: Uint8Array }> {
  let image = await decodeImage(bytes);
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  if (scale < 1) {
    const { data, info } = await sharp(image.data, { raw: { width: image.width, height: image.height, channels: 3 } })
      .resize(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)))
      .raw()
      .toBuffer({ resolveWithObject: true });
    image = { data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width: info.width, height: info.height };
  }
  const jpeg = await sharp(image.data, { raw: { width: image.width, height: image.height, channels: 3 } })
    .jpeg({ quality: 85 })
    .toBuffer();
  return { image, jpeg: new Uint8Array(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength) };
}

export type SoleFace = { ok: true; face: Face } | { ok: false; reason: "no_face" | "many_faces" | "face_too_small" };

/** The one face a photo or selfie frame must have: exactly one, at least MIN_FACE_PX wide. */
export function soleFace(faces: readonly Face[]): SoleFace {
  if (faces.length === 0) return { ok: false, reason: "no_face" };
  if (faces.length > 1) return { ok: false, reason: "many_faces" };
  const [face] = faces;
  if (face.box[2] < MIN_FACE_PX) return { ok: false, reason: "face_too_small" };
  return { ok: true, face };
}

/** Every face YuNet finds with confidence at least DETECT_MIN_SCORE, best first. */
export async function detectFaces(models: FaceModels, image: RgbImage): Promise<Face[]> {
  const scale = Math.min(DETECT_SIZE / image.width, DETECT_SIZE / image.height);
  const w = Math.max(1, Math.round(image.width * scale));
  const h = Math.max(1, Math.round(image.height * scale));
  const letterboxed = await sharp(image.data, { raw: { width: image.width, height: image.height, channels: 3 } })
    .resize(w, h)
    .extend({ right: DETECT_SIZE - w, bottom: DETECT_SIZE - h, background: { r: 0, g: 0, b: 0 } })
    .raw()
    .toBuffer();

  // YuNet wants BGR, 0 to 255, channels first.
  const plane = DETECT_SIZE * DETECT_SIZE;
  const input = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    input[i] = letterboxed[i * 3 + 2];
    input[plane + i] = letterboxed[i * 3 + 1];
    input[2 * plane + i] = letterboxed[i * 3];
  }
  const out = await models.detector.run({ input: new Tensor("float32", input, [1, 3, DETECT_SIZE, DETECT_SIZE]) });
  const strides = YUNET_STRIDES.map((stride) => ({
    stride,
    cls: floats(out[`cls_${stride}`]),
    obj: floats(out[`obj_${stride}`]),
    bbox: floats(out[`bbox_${stride}`]),
    kps: floats(out[`kps_${stride}`]),
  }));
  return nonMaxSuppression(decodeYunet(strides, DETECT_SIZE, scale, DETECT_MIN_SCORE), NMS_IOU);
}

/** SFace embedding of one detected face, L2-normalized so cosine() is a plain dot product. */
export async function embedFace(models: FaceModels, image: RgbImage, face: Face): Promise<Float32Array> {
  const aligned = alignCrop(image, face.landmarks);
  const out = await models.recognizer.run({ data: new Tensor("float32", aligned, [1, 3, ALIGN_SIZE, ALIGN_SIZE]) });
  return l2Normalize(floats(out.fc1));
}

function floats(tensor: Tensor | undefined): Float32Array {
  if (!tensor || !(tensor.data instanceof Float32Array)) throw new Error("unexpected model output");
  return tensor.data;
}
