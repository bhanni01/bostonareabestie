import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHALLENGE_TTL_SECONDS, FACE_CHECK_TTL_HOURS } from "@/lib/face-check";
import {
  createMemoryFaceCheckStore,
  facePhotoPath,
  faceSelfiePath,
  faceFilePaths,
  getFaceCheckStore,
  purgeFaceFiles,
  startFaceCheck,
} from "@/lib/server/face-check";
import { getSupabaseStore, StoreWriteError } from "@/lib/server/store";
import { hashToken } from "@/lib/server/verification";
import { isTokenShape } from "@/lib/verify";
import { captureLogs } from "./helpers";

const VERIFY_HASH = "a".repeat(64);
const FACE_HASH = "b".repeat(64);
const CHALLENGE_HASH = "c".repeat(64);
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  for (const n of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SIGNUP_WEBHOOK_URL"]) vi.stubEnv(n, "");
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function clock(start = 1_700_000_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe("paths", () => {
  it("keep every file under the check id", () => {
    expect(facePhotoPath(42, 2)).toBe("42/photo-2.jpg");
    expect(faceSelfiePath(42, 1, "left")).toBe("42/selfie-1-left.jpg");
  });
});

describe("memory face-check store", () => {
  it("starts an open check once per verify link and reads it back without the email", async () => {
    const store = createMemoryFaceCheckStore();
    await expect(store.createFaceCheck(VERIFY_HASH, FACE_HASH)).resolves.toBe("created");
    await expect(store.createFaceCheck(VERIFY_HASH, "d".repeat(64))).resolves.toBe("exists");
    await expect(store.getFaceCheck(FACE_HASH)).resolves.toEqual({
      id: 1,
      status: "open",
      expired: false,
      consented: false,
      photoSlots: [],
      selfieAttempts: 0,
    });
    await expect(store.getFaceCheck("e".repeat(64))).resolves.toBeNull();
  });

  it("expires the token after FACE_CHECK_TTL_HOURS", async () => {
    const c = clock();
    const store = createMemoryFaceCheckStore(c.now);
    await store.createFaceCheck(VERIFY_HASH, FACE_HASH);
    c.advance(FACE_CHECK_TTL_HOURS * 3_600_000 - 1);
    expect((await store.getFaceCheck(FACE_HASH))?.expired).toBe(false);
    c.advance(1);
    expect((await store.getFaceCheck(FACE_HASH))?.expired).toBe(true);
  });

  it("records consent and keeps photo slots, with slot 1 starting over", async () => {
    const store = createMemoryFaceCheckStore();
    await store.createFaceCheck(VERIFY_HASH, FACE_HASH);
    await store.recordFaceConsent(1);
    expect((await store.getFaceCheck(FACE_HASH))?.consented).toBe(true);

    await expect(store.setFacePhoto(1, 1)).resolves.toEqual([1]);
    await expect(store.setFacePhoto(1, 2)).resolves.toEqual([1, 2]);
    await expect(store.setFacePhoto(1, 2)).resolves.toEqual([1, 2]);
    await expect(store.setFacePhoto(1, 3)).resolves.toEqual([1, 2, 3]);
    await expect(store.setFacePhoto(1, 1)).resolves.toEqual([1]);
  });

  it("hands out a challenge's steps once, and not after it expires", async () => {
    const c = clock();
    const store = createMemoryFaceCheckStore(c.now);
    await store.createFaceCheck(VERIFY_HASH, FACE_HASH);
    await expect(store.startFaceChallenge(1, CHALLENGE_HASH, ["straight", "right", "left"])).resolves.toBe(true);
    await expect(store.consumeFaceChallenge(1, "f".repeat(64))).resolves.toBeNull();
    await expect(store.consumeFaceChallenge(1, CHALLENGE_HASH)).resolves.toEqual(["straight", "right", "left"]);
    await expect(store.consumeFaceChallenge(1, CHALLENGE_HASH)).resolves.toBeNull();

    await store.startFaceChallenge(1, CHALLENGE_HASH, ["straight", "left", "right"]);
    c.advance(CHALLENGE_TTL_SECONDS * 1000);
    await expect(store.consumeFaceChallenge(1, CHALLENGE_HASH)).resolves.toBeNull();
  });

  it("saves a result only against the expected attempt count, and only while open", async () => {
    const store = createMemoryFaceCheckStore();
    await store.createFaceCheck(VERIFY_HASH, FACE_HASH);
    const retake = { expectedAttempts: 0, attempts: 1, status: "open", score: 0.21, reviewReason: null } as const;
    await expect(store.saveFaceResult(1, retake)).resolves.toBe(true);
    // A double submit read attempts = 0 too: it must not count twice.
    await expect(store.saveFaceResult(1, retake)).resolves.toBe(false);

    const pass = { expectedAttempts: 1, attempts: 2, status: "passed", score: 0.71, reviewReason: null } as const;
    await expect(store.saveFaceResult(1, pass)).resolves.toBe(true);
    expect(await store.getFaceCheck(FACE_HASH)).toMatchObject({ status: "passed", selfieAttempts: 2 });

    // Closed: no more photos, challenges or results.
    await expect(store.setFacePhoto(1, 1)).resolves.toBeNull();
    await expect(store.startFaceChallenge(1, CHALLENGE_HASH, ["straight", "left", "right"])).resolves.toBe(false);
    await expect(store.saveFaceResult(1, { ...pass, expectedAttempts: 2, attempts: 3 })).resolves.toBe(false);
  });

  it("stores, returns and deletes files as copies", async () => {
    const store = createMemoryFaceCheckStore();
    const bytes = new Uint8Array([1, 2, 3]);
    await store.putFaceFile("1/photo-1.jpg", bytes);
    bytes[0] = 9;
    await expect(store.getFaceFile("1/photo-1.jpg")).resolves.toEqual(new Uint8Array([1, 2, 3]));
    await store.deleteFaceFiles(["1/photo-1.jpg", "1/missing.jpg"]);
    await expect(store.getFaceFile("1/photo-1.jpg")).resolves.toBeNull();
  });
});

describe("getFaceCheckStore", () => {
  it("uses Supabase when configured, memory in development, nothing for the webhook or production", () => {
    expect(getFaceCheckStore()?.kind).toBe("memory");

    vi.stubEnv("SIGNUP_WEBHOOK_URL", "https://hooks.example.com/x");
    expect(getFaceCheckStore()).toBeNull();

    vi.stubEnv("SUPABASE_URL", "https://proj.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    expect(getFaceCheckStore()?.kind).toBe("supabase");

    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SIGNUP_WEBHOOK_URL", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(getFaceCheckStore()).toBeNull();
  });
});

describe("purgeFaceFiles", () => {
  it("lists every possible file per scope", () => {
    expect(faceFilePaths(3, "selfies")).toHaveLength(6);
    expect(faceFilePaths(3, "all")).toEqual(["3/photo-1.jpg", "3/photo-2.jpg", "3/photo-3.jpg", ...faceFilePaths(3, "selfies")]);
  });

  it("deletes in chunks of 100 paths and marks each scope after its deletes", async () => {
    const events: string[] = [];
    const store = {
      faceFilesDue: async () => Array.from({ length: 20 }, (_, i) => ({ id: i + 1, scope: "all" as const })),
      deleteFaceFiles: async (paths: readonly string[]) => void events.push(`delete ${paths.length}`),
      markFaceFilesDeleted: async (ids: readonly number[], scope: string) => {
        events.push(`mark ${ids.length} ${scope}`);
        return ids.length;
      },
    };
    await expect(purgeFaceFiles(store)).resolves.toEqual({ checks: 20, paths: 180 });
    expect(events).toEqual(["delete 100", "delete 80", "mark 20 all"]);
  });

  it("does nothing when nothing is due", async () => {
    const store = {
      faceFilesDue: async () => [],
      deleteFaceFiles: vi.fn(async () => undefined),
      markFaceFilesDeleted: vi.fn(async () => 0),
    };
    await expect(purgeFaceFiles(store)).resolves.toEqual({ checks: 0, paths: 0 });
    expect(store.deleteFaceFiles).not.toHaveBeenCalled();
    expect(store.markFaceFilesDeleted).not.toHaveBeenCalled();
  });
});

describe("startFaceCheck", () => {
  it("returns a fresh token in development and stores only its hash", async () => {
    const logs = captureLogs();
    const token = await startFaceCheck("1".repeat(64));
    logs.restore();
    if (!isTokenShape(token)) throw new Error("expected a token");
    const check = await getFaceCheckStore()?.getFaceCheck(hashToken(token));
    expect(check?.status).toBe("open");
    expect(logs.text()).toContain("face_check_started");
    expect(logs.text()).not.toContain(token);
  });

  it("returns null without a store", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const logs = captureLogs();
    await expect(startFaceCheck("2".repeat(64))).resolves.toBeNull();
    logs.restore();
    expect(logs.text()).toContain("face_check_store_unsupported");
  });
});

describe("supabase face-check adapter", () => {
  beforeEach(() => {
    vi.stubEnv("SUPABASE_URL", "https://proj.supabase.co/rest/v1/");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key-123");
  });

  function sb() {
    const store = getSupabaseStore();
    if (!store) throw new Error("expected supabase");
    return store;
  }

  function call(i = -1) {
    const c = fetchMock.mock.calls.at(i);
    if (!c) throw new Error("fetch not called");
    const [url, init] = c;
    return { url: String(url), init: init ?? {}, headers: new Headers(init?.headers) };
  }

  it("create_face_check gets both hashes and nothing else", async () => {
    fetchMock.mockResolvedValueOnce(Response.json("created"));
    await expect(sb().createFaceCheck(VERIFY_HASH, FACE_HASH)).resolves.toBe("created");
    const { url, init, headers } = call();
    expect(url).toBe("https://proj.supabase.co/rest/v1/rpc/create_face_check");
    expect(JSON.parse(String(init.body))).toEqual({ p_verify_token_hash: VERIFY_HASH, p_face_token_hash: FACE_HASH });
    expect(headers.get("authorization")).toBe("Bearer service-key-123");
  });

  it("create_face_check is never retried and rejects unknown results", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(sb().createFaceCheck(VERIFY_HASH, FACE_HASH)).rejects.toBeInstanceOf(StoreWriteError);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce(Response.json("surprise"));
    await expect(sb().createFaceCheck(VERIFY_HASH, FACE_HASH)).rejects.toMatchObject({ providerCode: "unexpected_result" });
  });

  it("get_face_check parses the row, maps null to null and rejects odd shapes", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ id: 7, status: "open", expired: false, consented: true, photo_slots: [1, 2], selfie_attempts: 1 }),
    );
    await expect(sb().getFaceCheck(FACE_HASH)).resolves.toEqual({
      id: 7,
      status: "open",
      expired: false,
      consented: true,
      photoSlots: [1, 2],
      selfieAttempts: 1,
    });
    expect(JSON.parse(String(call().init.body))).toEqual({ p_token_hash: FACE_HASH });

    fetchMock.mockResolvedValueOnce(Response.json(null));
    await expect(sb().getFaceCheck(FACE_HASH)).resolves.toBeNull();

    fetchMock.mockResolvedValueOnce(Response.json({ id: 7, status: "weird" }));
    await expect(sb().getFaceCheck(FACE_HASH)).rejects.toBeInstanceOf(StoreWriteError);
  });

  it("calls the photo, challenge and result functions with snake_case args", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await sb().recordFaceConsent(7);
    expect(call().url).toMatch(/\/rpc\/consent_face_check$/);
    expect(JSON.parse(String(call().init.body))).toEqual({ p_id: 7 });

    fetchMock.mockResolvedValueOnce(Response.json([1, 2]));
    await expect(sb().setFacePhoto(7, 2)).resolves.toEqual([1, 2]);
    expect(JSON.parse(String(call().init.body))).toEqual({ p_id: 7, p_slot: 2 });

    fetchMock.mockResolvedValueOnce(Response.json(null));
    await expect(sb().setFacePhoto(7, 1)).resolves.toBeNull();

    fetchMock.mockResolvedValueOnce(Response.json(true));
    await expect(sb().startFaceChallenge(7, CHALLENGE_HASH, ["straight", "left", "right"])).resolves.toBe(true);
    expect(JSON.parse(String(call().init.body))).toEqual({
      p_id: 7,
      p_challenge_hash: CHALLENGE_HASH,
      p_steps: ["straight", "left", "right"],
    });

    fetchMock.mockResolvedValueOnce(Response.json(["straight", "right", "left"]));
    await expect(sb().consumeFaceChallenge(7, CHALLENGE_HASH)).resolves.toEqual(["straight", "right", "left"]);
    fetchMock.mockResolvedValueOnce(Response.json(["straight", "sideways"]));
    await expect(sb().consumeFaceChallenge(7, CHALLENGE_HASH)).rejects.toBeInstanceOf(StoreWriteError);

    fetchMock.mockResolvedValueOnce(Response.json(false));
    await expect(
      sb().saveFaceResult(7, { expectedAttempts: 1, attempts: 2, status: "needs_review", score: 0.41, reviewReason: "grey_zone" }),
    ).resolves.toBe(false);
    expect(call().url).toMatch(/\/rpc\/save_face_result$/);
    expect(JSON.parse(String(call().init.body))).toEqual({
      p_id: 7,
      p_expected_attempts: 1,
      p_attempts: 2,
      p_status: "needs_review",
      p_score: 0.41,
      p_review_reason: "grey_zone",
    });
  });

  it("uploads JPEGs to the private bucket with upsert", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ Key: "face-checks/7/photo-1.jpg" }));
    await sb().putFaceFile("7/photo-1.jpg", new Uint8Array([255, 216, 255]));
    const { url, init, headers } = call();
    expect(url).toBe("https://proj.supabase.co/storage/v1/object/face-checks/7/photo-1.jpg");
    expect(init.method).toBe("POST");
    expect(headers.get("content-type")).toBe("image/jpeg");
    expect(headers.get("x-upsert")).toBe("true");
    expect(init.body).toEqual(new Uint8Array([255, 216, 255]));

    fetchMock.mockResolvedValueOnce(Response.json({ statusCode: "413", error: "Payload too large" }, { status: 413 }));
    await expect(sb().putFaceFile("7/photo-1.jpg", new Uint8Array([1]))).rejects.toMatchObject({ status: 413 });
  });

  it("downloads files, treating both missing-object answers as null", async () => {
    fetchMock.mockResolvedValueOnce(new Response(new Uint8Array([4, 5, 6])));
    await expect(sb().getFaceFile("7/photo-2.jpg")).resolves.toEqual(new Uint8Array([4, 5, 6]));
    expect(call().url).toBe("https://proj.supabase.co/storage/v1/object/face-checks/7/photo-2.jpg");
    expect(call().init.method).toBe("GET");

    fetchMock.mockResolvedValueOnce(Response.json({ statusCode: "404", error: "not_found" }, { status: 400 }));
    await expect(sb().getFaceFile("7/photo-3.jpg")).resolves.toBeNull();
    fetchMock.mockResolvedValueOnce(Response.json({ error: "not_found" }, { status: 404 }));
    await expect(sb().getFaceFile("7/photo-3.jpg")).resolves.toBeNull();

    fetchMock.mockResolvedValueOnce(Response.json({ statusCode: "403" }, { status: 400 }));
    await expect(sb().getFaceFile("7/photo-3.jpg")).rejects.toBeInstanceOf(StoreWriteError);
  });

  it("deletes files in one call, and skips the call when there is nothing to delete", async () => {
    fetchMock.mockResolvedValueOnce(Response.json([]));
    await sb().deleteFaceFiles(["7/selfie-1-straight.jpg", "7/selfie-1-left.jpg"]);
    const { url, init } = call();
    expect(url).toBe("https://proj.supabase.co/storage/v1/object/face-checks");
    expect(init.method).toBe("DELETE");
    expect(JSON.parse(String(init.body))).toEqual({ prefixes: ["7/selfie-1-straight.jpg", "7/selfie-1-left.jpg"] });

    fetchMock.mockClear();
    await sb().deleteFaceFiles([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
