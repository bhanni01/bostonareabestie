import "server-only";

import { CHALLENGE_TTL_SECONDS, FACE_CHECK_TTL_HOURS, type ChallengeStep } from "@/lib/face-check";
import {
  getStore,
  getSupabaseStore,
  logServer,
  storeErrorFields,
  type CreateFaceCheckStatus,
  type FaceCheck,
  type FaceResult,
} from "@/lib/server/store";
import { generateToken } from "@/lib/server/verification";

// Photo + live selfie check, the step after email verification.
//
// POST /api/verify starts a check with a fresh token (same shape and hashing as verify tokens, see
// src/lib/server/verification.ts) and hands it to the browser, which keeps it in sessionStorage.
// /photos stores 1 to 3 photos, /selfie answers a head-turn challenge, and the server compares the
// selfie with every photo (src/lib/server/face/). Face embeddings stay in memory; only scores are
// stored. Schema and SQL functions: docs/migrations/004_face_check.sql.

export type FaceCheckStore = {
  kind: "supabase" | "memory";
  createFaceCheck(verifyTokenHash: string, faceTokenHash: string): Promise<CreateFaceCheckStatus>;
  getFaceCheck(tokenHash: string): Promise<FaceCheck | null>;
  recordFaceConsent(id: number): Promise<void>;
  setFacePhoto(id: number, slot: number): Promise<number[] | null>;
  startFaceChallenge(id: number, challengeHash: string, steps: readonly ChallengeStep[]): Promise<boolean>;
  consumeFaceChallenge(id: number, challengeHash: string): Promise<ChallengeStep[] | null>;
  saveFaceResult(id: number, result: FaceResult): Promise<boolean>;
  putFaceFile(path: string, bytes: Uint8Array): Promise<void>;
  getFaceFile(path: string): Promise<Uint8Array | null>;
  deleteFaceFiles(paths: readonly string[]): Promise<void>;
};

/** Bucket path of a stored photo. */
export function facePhotoPath(checkId: number, slot: number): string {
  return `${checkId}/photo-${slot}.jpg`;
}

/** Bucket path of one selfie frame. Kept only while a human reviews the check. */
export function faceSelfiePath(checkId: number, attempt: number, step: ChallengeStep): string {
  return `${checkId}/selfie-${attempt}-${step}.jpg`;
}

// ---- Development store ------------------------------------------------------
// In-memory stand-in for the SQL functions so `next dev` can run the whole flow with no Supabase.
// It trusts that the caller only starts a check right after a link was used, because the memory
// verification store keeps no email it could cross-check.

type MemoryRow = {
  id: number;
  expiresAt: number;
  consentAt: number | null;
  photoSlots: number[];
  selfieAttempts: number;
  challenge: { hash: string; steps: ChallengeStep[]; expiresAt: number } | null;
  status: FaceCheck["status"];
  score: number | null;
};

export function createMemoryFaceCheckStore(now: () => number = Date.now): FaceCheckStore {
  const byToken = new Map<string, MemoryRow>();
  const byId = new Map<number, MemoryRow>();
  const startedBy = new Set<string>();
  const files = new Map<string, Uint8Array>();
  let nextId = 1;

  return {
    kind: "memory",
    async createFaceCheck(verifyTokenHash, faceTokenHash) {
      if (startedBy.has(verifyTokenHash)) return "exists";
      startedBy.add(verifyTokenHash);
      const row: MemoryRow = {
        id: nextId++,
        expiresAt: now() + FACE_CHECK_TTL_HOURS * 3_600_000,
        consentAt: null,
        photoSlots: [],
        selfieAttempts: 0,
        challenge: null,
        status: "open",
        score: null,
      };
      byToken.set(faceTokenHash, row);
      byId.set(row.id, row);
      return "created";
    },
    async getFaceCheck(tokenHash) {
      const row = byToken.get(tokenHash);
      if (!row) return null;
      return {
        id: row.id,
        status: row.status,
        expired: row.expiresAt <= now(),
        consented: row.consentAt !== null,
        photoSlots: [...row.photoSlots],
        selfieAttempts: row.selfieAttempts,
      };
    },
    async recordFaceConsent(id) {
      const row = byId.get(id);
      if (row) row.consentAt ??= now();
    },
    async setFacePhoto(id, slot) {
      const row = byId.get(id);
      if (!row || row.status !== "open") return null;
      if (slot === 1) row.photoSlots = [1];
      else if (!row.photoSlots.includes(slot)) row.photoSlots.push(slot);
      return [...row.photoSlots];
    },
    async startFaceChallenge(id, challengeHash, steps) {
      const row = byId.get(id);
      if (!row || row.status !== "open") return false;
      row.challenge = { hash: challengeHash, steps: [...steps], expiresAt: now() + CHALLENGE_TTL_SECONDS * 1000 };
      return true;
    },
    async consumeFaceChallenge(id, challengeHash) {
      const row = byId.get(id);
      const challenge = row?.challenge;
      if (!row || row.status !== "open" || !challenge) return null;
      if (challenge.hash !== challengeHash || challenge.expiresAt <= now()) return null;
      row.challenge = null;
      return challenge.steps;
    },
    async saveFaceResult(id, result) {
      const row = byId.get(id);
      if (!row || row.status !== "open" || row.selfieAttempts !== result.expectedAttempts) return false;
      row.selfieAttempts = result.attempts;
      row.status = result.status;
      row.score = result.score;
      return true;
    },
    async putFaceFile(path, bytes) {
      files.set(path, new Uint8Array(bytes));
    },
    async getFaceFile(path) {
      const bytes = files.get(path);
      return bytes ? new Uint8Array(bytes) : null;
    },
    async deleteFaceFiles(paths) {
      for (const path of paths) files.delete(path);
    },
  };
}

let devStore: FaceCheckStore | null = null;

/**
 * Supabase when configured, the in-memory store in development, otherwise null (production
 * without Supabase, or the webhook adapter, which has nowhere to keep photos).
 */
export function getFaceCheckStore(): FaceCheckStore | null {
  const supabase = getSupabaseStore();
  if (supabase) return supabase;
  if (process.env.NODE_ENV === "production") return null;
  try {
    if (getStore().kind === "webhook") return null;
  } catch {
    return null;
  }
  devStore ??= createMemoryFaceCheckStore();
  return devStore;
}

/**
 * Starts a face check for the email behind a link that was just used, and returns the new token
 * for the browser. null when there is no store, the database says no, or the call fails: the email
 * is verified either way, so /api/verify still answers "verified". Never throws, never logs tokens.
 */
export async function startFaceCheck(verifyTokenHash: string): Promise<string | null> {
  const store = getFaceCheckStore();
  if (!store) {
    logServer("warn", "face_check_store_unsupported");
    return null;
  }
  const { token, tokenHash } = generateToken();
  let status: CreateFaceCheckStatus;
  try {
    status = await store.createFaceCheck(verifyTokenHash, tokenHash);
  } catch (err) {
    logServer("error", "face_check_create_failed", storeErrorFields(err));
    return null;
  }
  if (status !== "created") {
    logServer("warn", `face_check_skipped_${status}`);
    return null;
  }
  logServer("info", "face_check_started");
  return token;
}
