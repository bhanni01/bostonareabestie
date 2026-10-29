import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { bandFor, type Band } from "@/lib/server/face/bands";
import { cosine } from "@/lib/server/face/geometry";
import { loadFaceModels } from "@/lib/server/face/models";
import { decodeImage, detectFaces, embedFace } from "@/lib/server/face/pipeline";

// Accuracy check on real photos: `npm run face:eval` (after `bash scripts/fetch-face-eval.sh`).
// Skipped in plain `npm test`, which has neither the env flag nor the photos.

const DIR = path.join(process.cwd(), ".data", "face-eval");
const PAIRS = path.join(DIR, "pairs.csv");
const enabled = process.env.FACE_EVAL === "1" && existsSync(PAIRS);

describe.skipIf(!enabled)("face eval on labeled pairs", () => {
  it("never auto-passes different people and auto-passes nearly every same-person pair", async () => {
    const models = await loadFaceModels();
    const pairs = readFileSync(PAIRS, "utf8")
      .trim()
      .split("\n")
      .slice(1)
      .map((line) => line.split(","))
      .map(([x, y, decision]) => ({ x, y, same: decision === "Yes" }));

    const vectors = new Map<string, Float32Array>();
    for (const name of new Set(pairs.flatMap((p) => [p.x, p.y]))) {
      const image = await decodeImage(readFileSync(path.join(DIR, name)));
      const faces = await detectFaces(models, image);
      expect(faces.length, `no face found in ${name}`).toBeGreaterThan(0);
      const largest = faces.reduce((big, f) => (f.box[2] * f.box[3] > big.box[2] * big.box[3] ? f : big));
      vectors.set(name, await embedFace(models, image, largest));
    }

    const count = (same: boolean) => {
      const bands: Record<Band, number> = { passed: 0, needs_review: 0, retake: 0 };
      for (const p of pairs.filter((p) => p.same === same)) {
        const a = vectors.get(p.x);
        const b = vectors.get(p.y);
        if (a && b) bands[bandFor(cosine(a, b))]++;
      }
      return bands;
    };
    const same = count(true);
    const different = count(false);
    console.log("face eval", JSON.stringify({ same, different }));

    expect(same.passed + same.needs_review + same.retake).toBe(38);
    expect(different.passed).toBe(0);
    expect(same.passed).toBeGreaterThanOrEqual(36);
  }, 120_000);
});
