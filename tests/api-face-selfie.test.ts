import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Face, Landmarks, RgbImage } from "@/lib/server/face/geometry";
import type { FaceCheckStore } from "@/lib/server/face-check";
import { captureLogs, jsonRequest } from "./helpers";

// The face models are mocked by color: each test image is one solid color, and the fake detector
// reads it. Red picks the pose (or no face), green picks the person. That lets these tests drive
// liveness and scores exactly while the routes, decoding and storage run for real.
const holder = vi.hoisted(() => ({ store: null as FaceCheckStore | null }));
vi.mock("@/lib/server/face-check", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/server/face-check")>();
  return { ...mod, getFaceCheckStore: () => holder.store };
});
vi.mock("@/lib/server/face/models", () => ({ loadFaceModels: vi.fn(async () => ({})) }));
vi.mock("@/lib/server/face/pipeline", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/server/face/pipeline")>();
  return { ...mod, detectFaces: vi.fn(), embedFace: vi.fn() };
});

const challengeRoute = await import("@/app/api/face-check/challenge/route");
const selfieRoute = await import("@/app/api/face-check/selfie/route");
const { createMemoryFaceCheckStore, facePhotoPath } = await import("@/lib/server/face-check");
const { detectFaces, embedFace } = await import("@/lib/server/face/pipeline");
const { loadFaceModels } = await import("@/lib/server/face/models");
const { l2Normalize } = await import("@/lib/server/face/geometry");
const { generateToken, hashToken } = await import("@/lib/server/verification");
const { CHALLENGE_TTL_SECONDS } = await import("@/lib/face-check");

type Pose = "straight" | "left" | "right" | "none";
type Person = "sam" | "lookalike" | "stranger";

const POSE_RED: Record<Pose, number> = { none: 0, straight: 80, left: 160, right: 240 };
const PERSON_GREEN: Record<Person, number> = { sam: 40, lookalike: 130, stranger: 220 };
// Cosine with sam: 1, 0.4 (grey zone), 0.1 (retake).
const VECTORS: Record<Person, Float32Array> = {
  sam: l2Normalize([1, 0, 0]),
  lookalike: l2Normalize([0.4, Math.sqrt(1 - 0.16), 0]),
  stranger: l2Normalize([0.1, 0, Math.sqrt(1 - 0.01)]),
};

function nearest<K extends string>(value: number, table: Record<K, number>): K {
  const keys = Object.keys(table) as K[];
  return keys.reduce((best, k) => (Math.abs(table[k] - value) < Math.abs(table[best] - value) ? k : best));
}

function landmarks(pose: Pose): Landmarks {
  // Eyes 60 px apart; the nose moves 15 px (yaw ratio 0.25) toward image right for a left turn.
  const dx = pose === "left" ? 15 : pose === "right" ? -15 : 0;
  return [[100, 100], [160, 100], [130 + dx, 130], [110, 160], [150, 160]];
}

function readColor(image: RgbImage): { pose: Pose; person: Person } {
  return { pose: nearest(image.data[0], POSE_RED), person: nearest(image.data[1], PERSON_GREEN) };
}

async function picture(pose: Pose, person: Person) {
  const buf = await sharp({
    create: { width: 320, height: 320, channels: 3, background: { r: POSE_RED[pose], g: PERSON_GREEN[person], b: 128 } },
  })
    .jpeg({ quality: 95 })
    .toBuffer();
  return new Uint8Array(buf);
}
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

const CHALLENGE_URL = "http://localhost/api/face-check/challenge";
const SELFIE_URL = "http://localhost/api/face-check/selfie";
let clock = 1_700_000_000_000;
let store: FaceCheckStore;
let logs: ReturnType<typeof captureLogs>;

beforeEach(() => {
  clock = 1_700_000_000_000;
  store = createMemoryFaceCheckStore(() => clock);
  holder.store = store;
  vi.mocked(detectFaces).mockReset();
  vi.mocked(detectFaces).mockImplementation(async (_models, image) => {
    const { pose } = readColor(image);
    if (pose === "none") return [];
    const face: Face = { box: [40, 40, 240, 240], landmarks: landmarks(pose), score: 0.95 };
    return [face];
  });
  vi.mocked(embedFace).mockReset();
  vi.mocked(embedFace).mockImplementation(async (_models, image) => VECTORS[readColor(image).person]);
  logs = captureLogs();
});
afterEach(() => {
  logs.restore();
});

/** An open check with photos of the given people in slots 1..n. */
async function checkWithPhotos(people: Person[] = ["sam"]) {
  const { token, tokenHash } = generateToken();
  await store.createFaceCheck(generateToken().tokenHash, tokenHash);
  const check = await store.getFaceCheck(tokenHash);
  if (!check) throw new Error("no check");
  for (const [i, person] of people.entries()) {
    await store.putFaceFile(facePhotoPath(check.id, i + 1), await picture("straight", person));
    await store.setFacePhoto(check.id, i + 1);
  }
  return { token, tokenHash, id: check.id };
}

async function post(handler: (r: Request) => Promise<Response>, url: string, body: unknown) {
  const res = await handler(jsonRequest(url, body));
  return { res, body: (await res.json()) as Record<string, unknown> };
}

async function getChallenge(token: string) {
  const { body } = await post(challengeRoute.POST, CHALLENGE_URL, { token });
  if (typeof body.challenge !== "string" || !Array.isArray(body.steps)) throw new Error(`no challenge: ${JSON.stringify(body)}`);
  return { challenge: body.challenge, steps: body.steps as Pose[] };
}

/** Frames for each step: by default the pose asked for, by sam. Override per step. */
async function frames(steps: Pose[], override: Partial<Record<Pose, { pose: Pose; person: Person }>> = {}) {
  return Promise.all(
    steps.map(async (step) => {
      const f = override[step] ?? { pose: step, person: "sam" as Person };
      return { step, image: b64(await picture(f.pose, f.person)) };
    }),
  );
}

async function selfie(token: string, override: Parameters<typeof frames>[1] = {}) {
  const { challenge, steps } = await getChallenge(token);
  return post(selfieRoute.POST, SELFIE_URL, { token, challenge, frames: await frames(steps, override) });
}

async function selfieFiles(id: number) {
  const found: string[] = [];
  for (const attempt of [1, 2]) {
    for (const step of ["straight", "left", "right"] as const) {
      const path = `${id}/selfie-${attempt}-${step}.jpg`;
      if (await store.getFaceFile(path)) found.push(path);
    }
  }
  return found;
}

describe("POST /api/face-check/challenge", () => {
  it("400 no_photos before any photo is stored", async () => {
    const { token } = await checkWithPhotos([]);
    const { res, body } = await post(challengeRoute.POST, CHALLENGE_URL, { token });
    expect(res.status).toBe(400);
    expect(body).toEqual({ ok: false, reason: "no_photos" });
  });

  it("issues straight first, then both turns in random order, storing only the challenge hash", async () => {
    const { token, id } = await checkWithPhotos();
    const orders = new Set<string>();
    // 25 tries, under the per-token cap of 30. Both orders show up unless very unlucky (2 in 2^25).
    for (let i = 0; i < 25; i++) {
      const { res, body } = await post(challengeRoute.POST, CHALLENGE_URL, { token });
      expect(res.status).toBe(200);
      expect(body.expiresIn).toBe(CHALLENGE_TTL_SECONDS);
      const steps = body.steps as string[];
      expect(steps[0]).toBe("straight");
      expect([...steps].sort()).toEqual(["left", "right", "straight"]);
      orders.add(steps.join(","));
      if (i === 24) {
        await expect(store.consumeFaceChallenge(id, hashToken(String(body.challenge)))).resolves.toEqual(steps);
      }
    }
    expect(orders.size).toBe(2);
    expect(logs.text()).not.toContain(token);
  });

  it("goes through the shared gate", async () => {
    const { res, body } = await post(challengeRoute.POST, CHALLENGE_URL, { token: generateToken().token });
    expect(res.status).toBe(401);
    expect(body).toEqual({ ok: false, reason: "invalid_token" });
  });
});

describe("POST /api/face-check/selfie", () => {
  it("passes a live selfie that matches the photos, and keeps no selfie frames", async () => {
    const { token, tokenHash, id } = await checkWithPhotos(["sam", "sam"]);
    const { res, body } = await selfie(token);
    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true, result: "passed", retakesLeft: 0 });
    expect(await store.getFaceCheck(tokenHash)).toMatchObject({ status: "passed", selfieAttempts: 1 });
    expect(await selfieFiles(id)).toEqual([]);
    expect(logs.text()).toContain('"result":"passed"');
    expect(logs.text()).not.toContain(token);
  });

  it("sends a grey-zone match to review and keeps its frames for the reviewer", async () => {
    const { token, tokenHash, id } = await checkWithPhotos();
    const lookalike = { pose: "straight" as Pose, person: "lookalike" as Person };
    const { body } = await selfie(token, {
      straight: lookalike,
      left: { pose: "left", person: "lookalike" },
      right: { pose: "right", person: "lookalike" },
    });
    expect(body).toEqual({ ok: true, result: "needs_review", retakesLeft: 0 });
    expect(await store.getFaceCheck(tokenHash)).toMatchObject({ status: "needs_review", selfieAttempts: 1 });
    expect(await selfieFiles(id)).toEqual([`${id}/selfie-1-straight.jpg`, `${id}/selfie-1-left.jpg`, `${id}/selfie-1-right.jpg`]);
  });

  it("a low score gets one retake, then goes to review with the second attempt's frames", async () => {
    const { token, tokenHash, id } = await checkWithPhotos();
    const stranger = {
      straight: { pose: "straight" as Pose, person: "stranger" as Person },
      left: { pose: "left" as Pose, person: "stranger" as Person },
      right: { pose: "right" as Pose, person: "stranger" as Person },
    };
    const first = await selfie(token, stranger);
    expect(first.body).toEqual({ ok: true, result: "retake", retakeReason: "low_score", retakesLeft: 1 });
    expect(await selfieFiles(id)).toEqual([]);
    expect(await store.getFaceCheck(tokenHash)).toMatchObject({ status: "open", selfieAttempts: 1 });

    const second = await selfie(token, stranger);
    expect(second.body).toEqual({ ok: true, result: "needs_review", retakeReason: "low_score", retakesLeft: 0 });
    expect(await store.getFaceCheck(tokenHash)).toMatchObject({ status: "needs_review", selfieAttempts: 2 });
    expect(await selfieFiles(id)).toHaveLength(3);
    expect((await selfieFiles(id))[0]).toBe(`${id}/selfie-2-straight.jpg`);
  });

  it("scores against every photo: one photo of someone else means a retake", async () => {
    const { token } = await checkWithPhotos(["sam", "stranger"]);
    const { body } = await selfie(token);
    expect(body).toMatchObject({ result: "retake", retakeReason: "low_score" });
  });

  it.each([
    ["pose", { left: { pose: "straight", person: "sam" } }],
    ["pose", { straight: { pose: "right", person: "sam" } }],
    ["no_face", { right: { pose: "none", person: "sam" } }],
    ["no_face", { straight: { pose: "none", person: "sam" } }],
    ["different_person", { right: { pose: "right", person: "stranger" } }],
  ] as const)("a failed liveness step (%s) is a retake", async (reason, override) => {
    const { token } = await checkWithPhotos();
    const { body } = await selfie(token, override);
    expect(body).toEqual({ ok: true, result: "retake", retakeReason: reason, retakesLeft: 1 });
  });

  it("noCamera sends the photos to review without a selfie, then the check is closed", async () => {
    const { token, tokenHash } = await checkWithPhotos();
    const { body } = await post(selfieRoute.POST, SELFIE_URL, { token, noCamera: true });
    expect(body).toEqual({ ok: true, result: "needs_review", retakesLeft: 0 });
    expect(await store.getFaceCheck(tokenHash)).toMatchObject({ status: "needs_review", selfieAttempts: 0 });

    const again = await post(challengeRoute.POST, CHALLENGE_URL, { token });
    expect(again.res.status).toBe(409);
    expect(again.body).toEqual({ ok: false, reason: "closed", status: "needs_review" });
  });

  it("400 no_photos before any photo is stored", async () => {
    const { token } = await checkWithPhotos([]);
    const { res, body } = await post(selfieRoute.POST, SELFIE_URL, { token, noCamera: true });
    expect(res.status).toBe(400);
    expect(body).toEqual({ ok: false, reason: "no_photos" });
  });

  it("a challenge works once, and not after it expires", async () => {
    const { token } = await checkWithPhotos();
    const { challenge, steps } = await getChallenge(token);
    const payload = { token, challenge, frames: await frames(steps) };
    // Unknown challenge first: must not affect the real one.
    const unknown = await post(selfieRoute.POST, SELFIE_URL, { ...payload, challenge: generateToken().token });
    expect(unknown.body).toEqual({ ok: false, reason: "bad_challenge" });

    expect((await post(selfieRoute.POST, SELFIE_URL, payload)).body.result).toBe("passed");
    const reused = await post(selfieRoute.POST, SELFIE_URL, payload);
    // The check is closed now, so the gate answers first.
    expect(reused.res.status).toBe(409);

    const other = await checkWithPhotos();
    const late = await getChallenge(other.token);
    clock += CHALLENGE_TTL_SECONDS * 1000;
    const expired = await post(selfieRoute.POST, SELFIE_URL, {
      token: other.token,
      challenge: late.challenge,
      frames: await frames(late.steps),
    });
    expect(expired.res.status).toBe(400);
    expect(expired.body).toEqual({ ok: false, reason: "bad_challenge" });
  });

  it("a malformed body doesn't burn the challenge; frames out of order do", async () => {
    const { token } = await checkWithPhotos();
    const { challenge, steps } = await getChallenge(token);
    const good = await frames(steps);
    for (const bad of [good.slice(0, 2), [...good, good[0]], [{ step: "straight", image: "%%%" }, good[1], good[2]], "nope"]) {
      const r = await post(selfieRoute.POST, SELFIE_URL, { token, challenge, frames: bad });
      expect(r.res.status).toBe(400);
      expect(r.body).toEqual({ ok: false, reason: "bad_frames" });
    }
    const swapped = await post(selfieRoute.POST, SELFIE_URL, { token, challenge, frames: [good[0], good[2], good[1]] });
    expect(swapped.body).toEqual({ ok: false, reason: "bad_frames" });
    // That consumed it.
    const after = await post(selfieRoute.POST, SELFIE_URL, { token, challenge, frames: good });
    expect(after.body).toEqual({ ok: false, reason: "bad_challenge" });
  });

  it("a malformed challenge id is bad_challenge without a store call", async () => {
    const { token } = await checkWithPhotos();
    const spy = vi.spyOn(store, "consumeFaceChallenge");
    const r = await post(selfieRoute.POST, SELFIE_URL, { token, challenge: "short", frames: [] });
    expect(r.body).toEqual({ ok: false, reason: "bad_challenge" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("500 when the models fail, without spending an attempt", async () => {
    const { token, tokenHash } = await checkWithPhotos();
    vi.mocked(loadFaceModels).mockRejectedValueOnce(new Error("boom"));
    const { res, body } = await selfie(token);
    expect(res.status).toBe(500);
    expect(body).toEqual({ ok: false, reason: "server_error" });
    expect((await store.getFaceCheck(tokenHash))?.selfieAttempts).toBe(0);
  });

  it("never logs the score, the token or the challenge", async () => {
    const { token } = await checkWithPhotos();
    const { challenge, steps } = await getChallenge(token);
    await post(selfieRoute.POST, SELFIE_URL, { token, challenge, frames: await frames(steps) });
    const text = logs.text();
    expect(text).not.toContain(token);
    expect(text).not.toContain(challenge);
    expect(text).not.toMatch(/score/i);
  });

  it.each(["GET", "HEAD", "PUT", "PATCH", "DELETE"] as const)("%s is a JSON 405 on both routes", async (method) => {
    for (const r of [challengeRoute, selfieRoute]) {
      const res = r[method](new Request(SELFIE_URL, { method }));
      expect(res.status).toBe(405);
    }
  });
});
