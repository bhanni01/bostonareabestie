import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { postFaceCheck } from "@/components/face-check/api";
import { faceSession, photosPage, selfiePage } from "@/content/face-check";
import { CHALLENGE_STEPS, FACE_CHECK_STATUSES } from "@/lib/face-check";
import { RETAKE_REASONS } from "@/lib/server/face/decide";

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("postFaceCheck", () => {
  it("posts JSON without a referrer and returns the body on success", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ ok: true, slots: [1] }));
    await expect(postFaceCheck("/api/face-check/photos", { token: "t", slot: 1 })).resolves.toEqual({
      kind: "ok",
      body: { ok: true, slots: [1] },
    });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("/api/face-check/photos");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
    expect(init?.referrerPolicy).toBe("no-referrer");
    expect(JSON.parse(String(init?.body))).toEqual({ token: "t", slot: 1 });
  });

  it.each([
    [401, { ok: false, reason: "invalid_token" }, { kind: "session", problem: { kind: "missing" } }],
    [401, { ok: false, reason: "expired" }, { kind: "session", problem: { kind: "expired" } }],
    [409, { ok: false, reason: "closed", status: "passed" }, { kind: "session", problem: { kind: "closed", status: "passed" } }],
    [409, { ok: false, reason: "closed" }, { kind: "session", problem: { kind: "closed", status: "needs_review" } }],
    [409, { ok: false, reason: "closed", status: "open" }, { kind: "session", problem: { kind: "closed", status: "needs_review" } }],
    [422, { ok: false, reason: "no_face" }, { kind: "rejected", reason: "no_face" }],
    [400, { ok: false, reason: "bad_challenge" }, { kind: "rejected", reason: "bad_challenge" }],
    [429, { ok: false, reason: "rate_limited" }, { kind: "failed", message: "rateLimited" }],
    [503, { ok: false, reason: "unavailable" }, { kind: "failed", message: "unavailable" }],
    [500, { ok: false, reason: "server_error" }, { kind: "failed", message: "server" }],
    [413, { ok: false, reason: "too_large" }, { kind: "failed", message: "server" }],
    [400, "not json", { kind: "failed", message: "server" }],
  ] as const)("maps %i %j", async (status, body, expected) => {
    fetchMock.mockResolvedValueOnce(
      typeof body === "string" ? new Response(body, { status }) : Response.json(body, { status }),
    );
    await expect(postFaceCheck("/x", {})).resolves.toEqual(expected);
  });

  it("reports a network failure", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(postFaceCheck("/x", {})).resolves.toEqual({ kind: "failed", message: "network" });
  });
});

describe("face check copy", () => {
  it("has a message for every photo reason the server sends", () => {
    for (const reason of ["no_face", "many_faces", "face_too_small", "not_an_image"]) {
      expect(photosPage.photoErrors).toHaveProperty(reason);
    }
  });

  it("has a retake message for every retake reason, and an instruction for every step", () => {
    for (const reason of RETAKE_REASONS) expect(selfiePage.again).toHaveProperty(reason);
    for (const step of CHALLENGE_STEPS) expect(selfiePage.steps).toHaveProperty(step);
  });

  it("has a notice for every closed status", () => {
    for (const status of FACE_CHECK_STATUSES.filter((s) => s !== "open")) expect(faceSession.closed).toHaveProperty(status);
  });
});
