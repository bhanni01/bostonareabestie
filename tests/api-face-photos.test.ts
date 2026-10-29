import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Face } from "@/lib/server/face/geometry";
import type { FaceCheckStore } from "@/lib/server/face-check";
import { captureLogs, freshIp, jsonRequest, rawRequest } from "./helpers";

// The face models are mocked: the route's job is the gate, slots, consent and storage. Real model
// accuracy is `npm run face:eval`. Image decoding, resizing and EXIF stripping run for real.
const holder = vi.hoisted(() => ({ store: null as FaceCheckStore | null }));
vi.mock("@/lib/server/face-check", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/server/face-check")>();
  return { ...mod, getFaceCheckStore: () => holder.store };
});
vi.mock("@/lib/server/face/models", () => ({ loadFaceModels: vi.fn(async () => ({})) }));
vi.mock("@/lib/server/face/pipeline", async (importOriginal) => {
  const mod = await importOriginal<typeof import("@/lib/server/face/pipeline")>();
  return { ...mod, detectFaces: vi.fn() };
});

const route = await import("@/app/api/face-check/photos/route");
const { POST } = route;
const { createMemoryFaceCheckStore } = await import("@/lib/server/face-check");
const { detectFaces } = await import("@/lib/server/face/pipeline");
const { loadFaceModels } = await import("@/lib/server/face/models");
const { generateToken } = await import("@/lib/server/verification");
const { StoreWriteError } = await import("@/lib/server/store");
const { FACE_CHECK_TTL_HOURS, MAX_UPLOAD_BYTES } = await import("@/lib/face-check");

const URL = "http://localhost/api/face-check/photos";
const detectMock = vi.mocked(detectFaces);
let clock = 1_700_000_000_000;
let store: FaceCheckStore;
let logs: ReturnType<typeof captureLogs>;

function face(width: number, x = 100): Face {
  return {
    box: [x, 100, width, width],
    landmarks: [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0]],
    score: 0.95,
  };
}

async function photo(width = 3000, height = 2000) {
  const buf = await sharp({ create: { width, height, channels: 3, background: "#c98a6b" } })
    .jpeg()
    .withExif({ IFD0: { Copyright: "exif-secret-123" } })
    .toBuffer();
  return buf.toString("base64");
}

/** A fresh open check in the store; returns its raw token. */
async function newCheck() {
  const { token, tokenHash } = generateToken();
  await store.createFaceCheck(generateToken().tokenHash, tokenHash);
  return { token, tokenHash };
}

async function call(req: Request) {
  const res = await POST(req);
  return { res, body: (await res.json()) as Record<string, unknown> };
}

beforeEach(() => {
  clock = 1_700_000_000_000;
  store = createMemoryFaceCheckStore(() => clock);
  holder.store = store;
  detectMock.mockReset();
  detectMock.mockResolvedValue([face(300)]);
  logs = captureLogs();
});
afterEach(() => {
  logs.restore();
  vi.unstubAllEnvs();
});

describe("POST /api/face-check/photos", () => {
  it("stores a shrunk, EXIF-free JPEG in slot 1 and records consent first", async () => {
    const { token, tokenHash } = await newCheck();
    const { res, body } = await call(jsonRequest(URL, { token, slot: 1, consent: true, photo: await photo() }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(body).toEqual({ ok: true, slots: [1] });

    const check = await store.getFaceCheck(tokenHash);
    expect(check).toMatchObject({ consented: true, photoSlots: [1] });
    const stored = await store.getFaceFile(`${check?.id}/photo-1.jpg`);
    if (!stored) throw new Error("expected a stored photo");
    const meta = await sharp(stored).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 1600, 1067]);
    expect(meta.exif).toBeUndefined();
    expect(Buffer.from(stored).includes("exif-secret-123")).toBe(false);

    expect(logs.text()).toContain('"slot":1');
    expect(logs.text()).not.toContain(token);
    expect(logs.text()).not.toContain(tokenHash);
  });

  it("applies EXIF rotation before storing", async () => {
    const { token, tokenHash } = await newCheck();
    const rotated = await sharp({ create: { width: 800, height: 400, channels: 3, background: "#888" } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    await call(jsonRequest(URL, { token, slot: 1, consent: true, photo: rotated.toString("base64") }));
    const id = (await store.getFaceCheck(tokenHash))?.id;
    const stored = await store.getFaceFile(`${id}/photo-1.jpg`);
    if (!stored) throw new Error("expected a stored photo");
    const meta = await sharp(stored).metadata();
    expect([meta.width, meta.height]).toEqual([400, 800]);
  });

  it("fills slots in order, and slot 1 starts over and deletes the old photos", async () => {
    const { token, tokenHash } = await newCheck();
    const img = await photo(400, 400);
    expect((await call(jsonRequest(URL, { token, slot: 2, consent: true, photo: img }))).body).toEqual({
      ok: false,
      reason: "bad_slot",
    });
    expect((await call(jsonRequest(URL, { token, slot: 1, consent: true, photo: img }))).body.slots).toEqual([1]);
    expect((await call(jsonRequest(URL, { token, slot: 2, photo: img }))).body.slots).toEqual([1, 2]);
    expect((await call(jsonRequest(URL, { token, slot: 3, photo: img }))).body.slots).toEqual([1, 2, 3]);

    const id = (await store.getFaceCheck(tokenHash))?.id;
    expect((await call(jsonRequest(URL, { token, slot: 1, photo: img }))).body.slots).toEqual([1]);
    await expect(store.getFaceFile(`${id}/photo-1.jpg`)).resolves.not.toBeNull();
    await expect(store.getFaceFile(`${id}/photo-2.jpg`)).resolves.toBeNull();
    await expect(store.getFaceFile(`${id}/photo-3.jpg`)).resolves.toBeNull();
  });

  it.each([0, 4, 1.5, "1", null])("400 bad_slot for slot %j", async (slot) => {
    const { token } = await newCheck();
    const { res, body } = await call(jsonRequest(URL, { token, slot, consent: true, photo: await photo(64, 64) }));
    expect(res.status).toBe(400);
    expect(body).toEqual({ ok: false, reason: "bad_slot" });
  });

  it("400 no_consent until consent is given, and never runs the models without it", async () => {
    const { token, tokenHash } = await newCheck();
    for (const consent of [undefined, false, "yes"]) {
      const { res, body } = await call(jsonRequest(URL, { token, slot: 1, consent, photo: await photo(64, 64) }));
      expect(res.status).toBe(400);
      expect(body).toEqual({ ok: false, reason: "no_consent" });
    }
    expect(detectMock).not.toHaveBeenCalled();
    expect((await store.getFaceCheck(tokenHash))?.consented).toBe(false);
  });

  it.each([
    ["not base64", "%%%%"],
    ["a data URL", "data:image/jpeg;base64,AAAA"],
    ["empty", ""],
    ["a number", 42],
    ["text, not an image", Buffer.from("hello there, not a jpeg").toString("base64")],
  ])("400 not_an_image for %s", async (_label, value) => {
    const { token } = await newCheck();
    const { res, body } = await call(jsonRequest(URL, { token, slot: 1, consent: true, photo: value }));
    expect(res.status).toBe(400);
    expect(body).toEqual({ ok: false, reason: "not_an_image" });
  });

  it.each([
    ["no_face", []],
    ["many_faces", [face(300), face(300, 900)]],
    ["face_too_small", [face(60)]],
  ] as const)("422 %s, storing nothing", async (reason, faces) => {
    detectMock.mockResolvedValueOnce([...faces]);
    const { token, tokenHash } = await newCheck();
    const { res, body } = await call(jsonRequest(URL, { token, slot: 1, consent: true, photo: await photo(400, 400) }));
    expect(res.status).toBe(422);
    expect(body).toEqual({ ok: false, reason });
    const check = await store.getFaceCheck(tokenHash);
    expect(check?.photoSlots).toEqual([]);
    await expect(store.getFaceFile(`${check?.id}/photo-1.jpg`)).resolves.toBeNull();
  });

  it("401 for a badly shaped, unknown or expired token", async () => {
    const img = await photo(64, 64);
    for (const token of [undefined, "short", 123, generateToken().token]) {
      const { res, body } = await call(jsonRequest(URL, { token, slot: 1, consent: true, photo: img }));
      expect(res.status).toBe(401);
      expect(body).toEqual({ ok: false, reason: "invalid_token" });
    }
    const { token } = await newCheck();
    clock += FACE_CHECK_TTL_HOURS * 3_600_000;
    const { res, body } = await call(jsonRequest(URL, { token, slot: 1, consent: true, photo: img }));
    expect(res.status).toBe(401);
    expect(body).toEqual({ ok: false, reason: "expired" });
  });

  it("409 closed, with the check's status, once the check is decided", async () => {
    const { token, tokenHash } = await newCheck();
    const id = (await store.getFaceCheck(tokenHash))?.id ?? 0;
    await store.saveFaceResult(id, { expectedAttempts: 0, attempts: 1, status: "needs_review", score: 0.4, reviewReason: "grey_zone" });
    const { res, body } = await call(jsonRequest(URL, { token, slot: 1, consent: true, photo: await photo(64, 64) }));
    expect(res.status).toBe(409);
    expect(body).toEqual({ ok: false, reason: "closed", status: "needs_review" });
  });

  it("429 after 30 requests an hour on one token, from any IP", async () => {
    const { token } = await newCheck();
    for (let i = 0; i < 30; i++) {
      expect((await call(jsonRequest(URL, { token, slot: 0 }))).res.status).toBe(400);
    }
    const { res, body } = await call(jsonRequest(URL, { token, slot: 0 }));
    expect(res.status).toBe(429);
    expect(body).toEqual({ ok: false, reason: "rate_limited" });
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
  });

  it("429 after 20 requests a minute from one IP, junk tokens included", async () => {
    const ip = freshIp();
    for (let i = 0; i < 20; i++) {
      expect((await call(jsonRequest(URL, { token: "junk" }, { ip }))).res.status).toBe(401);
    }
    expect((await call(jsonRequest(URL, { token: "junk" }, { ip }))).res.status).toBe(429);
  });

  it("503 without a store or when it is unreachable, 500 when the models fail", async () => {
    const { token } = await newCheck();
    holder.store = null;
    const a = await call(jsonRequest(URL, { token, slot: 1 }));
    expect(a.res.status).toBe(503);
    expect(a.res.headers.get("retry-after")).toBe("30");

    holder.store = { ...store, getFaceCheck: async () => Promise.reject(new StoreWriteError("supabase", undefined, "network")) };
    expect((await call(jsonRequest(URL, { token, slot: 1 }))).res.status).toBe(503);

    holder.store = store;
    vi.mocked(loadFaceModels).mockRejectedValueOnce(new Error("Library not loaded: libonnxruntime"));
    const c = await call(jsonRequest(URL, { token, slot: 1, consent: true, photo: await photo(64, 64) }));
    expect(c.res.status).toBe(500);
    expect(c.body).toEqual({ ok: false, reason: "server_error" });
    expect(logs.text()).toContain("face_models_failed");
    expect(logs.text()).not.toContain("libonnxruntime");
  });

  it("415 for non-JSON, 400 for bad JSON, 413 over the cap", async () => {
    expect((await call(rawRequest(URL, "x", { contentType: "multipart/form-data; boundary=x" }))).res.status).toBe(415);
    expect((await call(rawRequest(URL, "{"))).res.status).toBe(400);
    expect((await call(rawRequest(URL, "[]"))).res.status).toBe(400);
    const huge = await call(jsonRequest(URL, { token: "x", photo: "A".repeat(MAX_UPLOAD_BYTES) }));
    expect(huge.res.status).toBe(413);
  });

  it.each(["GET", "HEAD", "PUT", "PATCH", "DELETE"] as const)("%s is a JSON 405", async (method) => {
    const res = route[method](new Request(URL, { method }));
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });
});
