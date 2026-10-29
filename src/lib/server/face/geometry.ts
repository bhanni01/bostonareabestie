import "server-only";

// Pure math for the face check: decoding YuNet's output, aligning a face to the 112x112 template SFace
// was trained on, comparing embeddings, and estimating head turn. No models or I/O here, so all of it
// is unit-testable. It mirrors OpenCV's FaceDetectorYN and FaceRecognizerSF, which is what OpenCV's
// published SFace thresholds were measured with.

export type Point = readonly [number, number];

/**
 * YuNet's five landmarks, in its order: right eye, left eye, nose tip, right mouth corner, left mouth
 * corner. "Right" is the person's right, which sits on the image's left in an unmirrored photo.
 */
export type Landmarks = readonly [Point, Point, Point, Point, Point];

export type Face = {
  /** x, y, width, height in source image pixels. */
  box: readonly [number, number, number, number];
  landmarks: Landmarks;
  /** Detector confidence, 0 to 1. */
  score: number;
};

/** Decoded RGB pixels, 3 bytes per pixel, row-major. */
export type RgbImage = { data: Uint8Array; width: number; height: number };

/** YuNet output tensors for one stride, flattened. */
export type YunetStride = {
  stride: number;
  cls: ArrayLike<number>;
  obj: ArrayLike<number>;
  bbox: ArrayLike<number>;
  kps: ArrayLike<number>;
};

export const YUNET_STRIDES = [8, 16, 32] as const;

/** Where SFace expects the landmarks in its 112x112 input (the ArcFace template). */
export const ALIGN_SIZE = 112;
export const ALIGN_TEMPLATE: Landmarks = [
  [38.2946, 51.6963],
  [73.5318, 51.48],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
];

/**
 * Turns YuNet's grid predictions into faces. `inputSize` is the square the image was letterboxed into
 * (top-left aligned); `scale` maps source pixels to input pixels, so dividing by it maps back.
 */
export function decodeYunet(
  strides: readonly YunetStride[],
  inputSize: number,
  scale: number,
  scoreThreshold: number,
): Face[] {
  const faces: Face[] = [];
  for (const { stride, cls, obj, bbox, kps } of strides) {
    const cols = inputSize / stride;
    const rows = inputSize / stride;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const score = Math.sqrt(clamp01(cls[i]) * clamp01(obj[i]));
        if (score < scoreThreshold) continue;
        const cx = (c + bbox[i * 4]) * stride;
        const cy = (r + bbox[i * 4 + 1]) * stride;
        const w = Math.exp(bbox[i * 4 + 2]) * stride;
        const h = Math.exp(bbox[i * 4 + 3]) * stride;
        const point = (n: number): Point => [
          ((kps[i * 10 + 2 * n] + c) * stride) / scale,
          ((kps[i * 10 + 2 * n + 1] + r) * stride) / scale,
        ];
        faces.push({
          box: [(cx - w / 2) / scale, (cy - h / 2) / scale, w / scale, h / scale],
          landmarks: [point(0), point(1), point(2), point(3), point(4)],
          score,
        });
      }
    }
  }
  return faces;
}

/** Keeps the highest-scoring face from each cluster of overlapping boxes. */
export function nonMaxSuppression(faces: readonly Face[], iouThreshold: number): Face[] {
  const keep: Face[] = [];
  for (const face of [...faces].sort((a, b) => b.score - a.score)) {
    if (keep.every((kept) => iou(kept.box, face.box) <= iouThreshold)) keep.push(face);
  }
  return keep;
}

export function iou(a: Face["box"], b: Face["box"]): number {
  const x1 = Math.max(a[0], b[0]);
  const y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[0] + a[2], b[0] + b[2]);
  const y2 = Math.min(a[1] + a[3], b[1] + b[3]);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a[2] * a[3] + b[2] * b[3] - inter;
  return union > 0 ? inter / union : 0;
}

/** Rotation + uniform scale + shift: maps p to [a*x - b*y + tx, b*x + a*y + ty]. */
export type Similarity = { a: number; b: number; tx: number; ty: number };

/** Least-squares similarity transform taking `from` onto `to` (no reflection). */
export function similarityTransform(from: readonly Point[], to: readonly Point[]): Similarity {
  const n = from.length;
  let mfx = 0;
  let mfy = 0;
  let mtx = 0;
  let mty = 0;
  for (let i = 0; i < n; i++) {
    mfx += from[i][0] / n;
    mfy += from[i][1] / n;
    mtx += to[i][0] / n;
    mty += to[i][1] / n;
  }
  let dot = 0;
  let cross = 0;
  let norm = 0;
  for (let i = 0; i < n; i++) {
    const px = from[i][0] - mfx;
    const py = from[i][1] - mfy;
    const qx = to[i][0] - mtx;
    const qy = to[i][1] - mty;
    dot += px * qx + py * qy;
    cross += px * qy - py * qx;
    norm += px * px + py * py;
  }
  const a = dot / norm;
  const b = cross / norm;
  return { a, b, tx: mtx - (a * mfx - b * mfy), ty: mty - (b * mfx + a * mfy) };
}

export function applySimilarity(t: Similarity, [x, y]: Point): Point {
  return [t.a * x - t.b * y + t.tx, t.b * x + t.a * y + t.ty];
}

/**
 * Warps the face so its landmarks land on ALIGN_TEMPLATE, with bilinear sampling. Returns SFace's
 * input: RGB, 0 to 255, channels first (3 x 112 x 112).
 */
export function alignCrop(image: RgbImage, landmarks: Landmarks): Float32Array {
  const t = similarityTransform(landmarks, ALIGN_TEMPLATE);
  const inv = 1 / (t.a * t.a + t.b * t.b);
  const plane = ALIGN_SIZE * ALIGN_SIZE;
  const out = new Float32Array(3 * plane);
  for (let y = 0; y < ALIGN_SIZE; y++) {
    for (let x = 0; x < ALIGN_SIZE; x++) {
      const dx = x - t.tx;
      const dy = y - t.ty;
      const sx = inv * (t.a * dx + t.b * dy);
      const sy = inv * (-t.b * dx + t.a * dy);
      const o = y * ALIGN_SIZE + x;
      for (let ch = 0; ch < 3; ch++) out[ch * plane + o] = sampleBilinear(image, sx, sy, ch);
    }
  }
  return out;
}

export function l2Normalize(v: ArrayLike<number>): Float32Array {
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i] * v[i];
  const norm = Math.sqrt(sum) || 1;
  return Float32Array.from({ length: v.length }, (_, i) => v[i] / norm);
}

/** Cosine similarity of two L2-normalized vectors: 1 is identical, around 0 is unrelated. */
export function cosine(u: Float32Array, v: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < u.length; i++) dot += u[i] * v[i];
  return dot;
}

/**
 * How far the head is turned, from the nose's offset against the eye midpoint, in eye distances.
 * About 0 facing the camera. In an unmirrored frame the sign follows the image x axis, so a person
 * turning to their own left (nose toward image right) gives a positive ratio.
 */
export function yawRatio(landmarks: Landmarks): number {
  const [rightEye, leftEye, nose] = landmarks;
  const eyeDistance = Math.hypot(leftEye[0] - rightEye[0], leftEye[1] - rightEye[1]);
  if (eyeDistance === 0) return 0;
  return (nose[0] - (rightEye[0] + leftEye[0]) / 2) / eyeDistance;
}

function sampleBilinear(image: RgbImage, x: number, y: number, ch: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const at = (px: number, py: number) =>
    px < 0 || py < 0 || px >= image.width || py >= image.height ? 0 : image.data[(py * image.width + px) * 3 + ch];
  return (
    at(x0, y0) * (1 - fx) * (1 - fy) +
    at(x0 + 1, y0) * fx * (1 - fy) +
    at(x0, y0 + 1) * (1 - fx) * fy +
    at(x0 + 1, y0 + 1) * fx * fy
  );
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}
