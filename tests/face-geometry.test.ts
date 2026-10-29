import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { bandFor, LEFT_TURN_SIGN, PASS_AT, poseMatches, RETAKE_BELOW, YAW_STRAIGHT_MAX, YAW_TURN_MIN } from "@/lib/server/face/bands";
import {
  alignCrop,
  ALIGN_SIZE,
  ALIGN_TEMPLATE,
  applySimilarity,
  cosine,
  decodeYunet,
  iou,
  l2Normalize,
  nonMaxSuppression,
  similarityTransform,
  yawRatio,
  type Face,
  type Landmarks,
  type Point,
} from "@/lib/server/face/geometry";
import { decodeImage, NotAnImageError } from "@/lib/server/face/pipeline";

function mapLandmarks(points: Landmarks, f: (p: Point) => Point): Landmarks {
  return [f(points[0]), f(points[1]), f(points[2]), f(points[3]), f(points[4])];
}

describe("similarityTransform", () => {
  it("maps the template onto itself with the identity", () => {
    const t = similarityTransform(ALIGN_TEMPLATE, ALIGN_TEMPLATE);
    expect(t.a).toBeCloseTo(1, 9);
    expect(t.b).toBeCloseTo(0, 9);
    expect(t.tx).toBeCloseTo(0, 9);
    expect(t.ty).toBeCloseTo(0, 9);
  });

  it("recovers a rotated, scaled, shifted face exactly", () => {
    const angle = 0.4;
    const scale = 3.2;
    const moved = mapLandmarks(ALIGN_TEMPLATE, ([x, y]) => [
      scale * (Math.cos(angle) * x - Math.sin(angle) * y) + 410,
      scale * (Math.sin(angle) * x + Math.cos(angle) * y) + 95,
    ]);
    const t = similarityTransform(moved, ALIGN_TEMPLATE);
    moved.forEach((p, i) => {
      const [x, y] = applySimilarity(t, p);
      expect(x).toBeCloseTo(ALIGN_TEMPLATE[i][0], 6);
      expect(y).toBeCloseTo(ALIGN_TEMPLATE[i][1], 6);
    });
  });
});

describe("alignCrop", () => {
  it("samples the source where the template says, as RGB channels first", () => {
    // Source pixel (x, y) is colored [x, y, 7]. Landmarks at twice the template, so output (x, y)
    // must read source (2x, 2y).
    const width = 240;
    const height = 240;
    const data = new Uint8Array(width * height * 3);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) data.set([x, y, 7], (y * width + x) * 3);
    }
    const doubled = mapLandmarks(ALIGN_TEMPLATE, ([x, y]) => [2 * x, 2 * y]);
    const out = alignCrop({ data, width, height }, doubled);
    const plane = ALIGN_SIZE * ALIGN_SIZE;
    expect(out).toHaveLength(3 * plane);
    for (const [x, y] of [[0, 0], [10, 50], [56, 56], [111, 111]] as const) {
      expect(out[y * ALIGN_SIZE + x]).toBeCloseTo(2 * x, 3);
      expect(out[plane + y * ALIGN_SIZE + x]).toBeCloseTo(2 * y, 3);
      expect(out[2 * plane + y * ALIGN_SIZE + x]).toBeCloseTo(7, 3);
    }
  });

  it("reads outside the image as black", () => {
    // Identity transform on a 4x4 image: output (0, 0) is inside it, output (111, 111) is not.
    const data = new Uint8Array(4 * 4 * 3).fill(200);
    const out = alignCrop({ data, width: 4, height: 4 }, ALIGN_TEMPLATE);
    expect(out[0]).toBeCloseTo(200, 3);
    expect(out[ALIGN_SIZE * ALIGN_SIZE - 1]).toBe(0);
  });
});

describe("cosine and l2Normalize", () => {
  it("scores identical, unrelated and opposite vectors as 1, 0 and -1", () => {
    const u = l2Normalize([3, 4, 0]);
    expect(cosine(u, l2Normalize([6, 8, 0]))).toBeCloseTo(1, 6);
    expect(cosine(u, l2Normalize([0, 0, 5]))).toBeCloseTo(0, 6);
    expect(cosine(u, l2Normalize([-3, -4, 0]))).toBeCloseTo(-1, 6);
  });

  it("leaves a zero vector at zero instead of NaN", () => {
    expect([...l2Normalize([0, 0, 0])]).toEqual([0, 0, 0]);
  });
});

describe("bandFor", () => {
  it("passes at PASS_AT, reviews down to RETAKE_BELOW, retakes under it", () => {
    expect(bandFor(0.88)).toBe("passed");
    expect(bandFor(PASS_AT)).toBe("passed");
    expect(bandFor(PASS_AT - 1e-6)).toBe("needs_review");
    expect(bandFor(RETAKE_BELOW)).toBe("needs_review");
    expect(bandFor(RETAKE_BELOW - 1e-6)).toBe("retake");
    expect(bandFor(-0.2)).toBe("retake");
  });
});

describe("yawRatio and poseMatches", () => {
  // Eyes 60 px apart, nose on the midline: facing the camera.
  const facing: Landmarks = [[100, 100], [160, 100], [130, 130], [110, 160], [150, 160]];
  const noseAt = (dx: number): Landmarks => [facing[0], facing[1], [130 + dx, 130], facing[3], facing[4]];

  it("is 0 facing the camera and counts the nose offset in eye distances", () => {
    expect(yawRatio(facing)).toBe(0);
    expect(yawRatio(noseAt(12))).toBeCloseTo(0.2, 9);
    expect(yawRatio(noseAt(-12))).toBeCloseTo(-0.2, 9);
  });

  it("reads the nose moving toward image right as the person's left turn", () => {
    const towardImageRight = yawRatio(noseAt(12));
    expect(LEFT_TURN_SIGN).toBe(1);
    expect(poseMatches("left", towardImageRight)).toBe(true);
    expect(poseMatches("right", towardImageRight)).toBe(false);
    expect(poseMatches("straight", towardImageRight)).toBe(false);
    expect(poseMatches("right", yawRatio(noseAt(-12)))).toBe(true);
  });

  it("needs YAW_TURN_MIN to count as a turn and YAW_STRAIGHT_MAX to count as straight", () => {
    expect(poseMatches("left", YAW_TURN_MIN)).toBe(true);
    expect(poseMatches("left", YAW_TURN_MIN - 0.01)).toBe(false);
    expect(poseMatches("straight", YAW_STRAIGHT_MAX)).toBe(true);
    expect(poseMatches("straight", -YAW_STRAIGHT_MAX - 0.01)).toBe(false);
  });

  it("is 0 when the eyes collapse onto one point", () => {
    expect(yawRatio([[5, 5], [5, 5], [9, 9], [1, 1], [2, 2]])).toBe(0);
  });
});

describe("decodeYunet and nonMaxSuppression", () => {
  function grid(stride: number, input: number) {
    const cells = (input / stride) ** 2;
    return {
      stride,
      cls: new Float32Array(cells),
      obj: new Float32Array(cells),
      bbox: new Float32Array(cells * 4),
      kps: new Float32Array(cells * 10),
    };
  }

  it("turns a confident cell into a box and landmarks in source pixels", () => {
    const input = 64;
    const s32 = grid(32, input);
    // Cell row 1, col 0 on a 2x2 grid: index 2.
    s32.cls[2] = 0.81;
    s32.obj[2] = 1;
    s32.bbox.set([0.5, 0.5, Math.log(2), Math.log(1)], 2 * 4);
    s32.kps.set([0.25, 0.25, 0.75, 0.25, 0.5, 0.5, 0.25, 0.75, 0.75, 0.75], 2 * 10);
    const faces = decodeYunet([grid(8, input), grid(16, input), s32], input, 0.5, 0.8);
    expect(faces).toHaveLength(1);
    const [face] = faces;
    expect(face.score).toBeCloseTo(0.9, 6);
    // Center (16, 48) and size 64x32 in input pixels, so top-left (-16, 32); / 0.5 back to source pixels.
    expect(face.box.map((v) => Math.round(v * 1000) / 1000)).toEqual([-32, 64, 128, 64]);
    expect(face.landmarks[0]).toEqual([16, 80]);
    expect(face.landmarks[2]).toEqual([32, 96]);
  });

  it("skips cells under the threshold and clamps scores to 0..1", () => {
    const s8 = grid(8, 32);
    s8.cls[0] = 2;
    s8.obj[0] = 0.5;
    const faces = decodeYunet([s8], 32, 1, 0.8);
    expect(faces).toHaveLength(0);
  });

  it("keeps the best of overlapping boxes and every separate one", () => {
    const at = (x: number, score: number): Face => ({
      box: [x, 0, 100, 100],
      landmarks: [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0]],
      score,
    });
    expect(iou(at(0, 1).box, at(0, 1).box)).toBe(1);
    expect(iou(at(0, 1).box, at(500, 1).box)).toBe(0);
    const kept = nonMaxSuppression([at(10, 0.85), at(0, 0.95), at(500, 0.9)], 0.3);
    expect(kept.map((f) => f.score)).toEqual([0.95, 0.9]);
  });
});

describe("decodeImage", () => {
  it("decodes to 3-channel RGB, even from grayscale or alpha input", async () => {
    const png = await sharp({ create: { width: 4, height: 2, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.5 } } })
      .png()
      .toBuffer();
    const rgb = await decodeImage(png);
    expect([rgb.width, rgb.height, rgb.data.length]).toEqual([4, 2, 24]);

    const gray = await sharp({ create: { width: 3, height: 3, channels: 3, background: "#808080" } }).toColourspace("b-w").jpeg().toBuffer();
    expect((await decodeImage(gray)).data).toHaveLength(27);
  });

  it("applies the EXIF rotation", async () => {
    const rotated = await sharp({ create: { width: 6, height: 2, channels: 3, background: "#fff" } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const rgb = await decodeImage(rotated);
    expect([rgb.width, rgb.height]).toEqual([2, 6]);
  });

  it("throws NotAnImageError for bytes that are not an image", async () => {
    await expect(decodeImage(new TextEncoder().encode("definitely not a jpeg"))).rejects.toBeInstanceOf(NotAnImageError);
  });
});
