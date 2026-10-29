"use client";

import { isFaceCheckStatus } from "@/lib/face-check";
import type { SessionProblem } from "./session-notice";

// One POST helper for /api/face-check/*, so both pages read failures the same way. Session
// problems (no token, expired, already decided) replace the page; "rejected" reasons belong to the
// page (a photo with no face, a bad challenge); everything else is a retryable banner.

export type FaceApiResult =
  | { kind: "ok"; body: Record<string, unknown> }
  | { kind: "session"; problem: SessionProblem }
  | { kind: "rejected"; reason: string }
  | { kind: "failed"; message: "rateLimited" | "unavailable" | "server" | "network" };

export async function postFaceCheck(path: string, payload: Record<string, unknown>): Promise<FaceApiResult> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      referrerPolicy: "no-referrer",
    });
  } catch {
    return { kind: "failed", message: "network" };
  }
  const parsed: unknown = await res.json().catch(() => null);
  const body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  if (res.ok && body.ok === true) return { kind: "ok", body };

  const reason = typeof body.reason === "string" ? body.reason : "";
  if (reason === "invalid_token") return { kind: "session", problem: { kind: "missing" } };
  if (reason === "expired") return { kind: "session", problem: { kind: "expired" } };
  if (reason === "closed") {
    // No status means the check closed mid-request, which only a finished selfie does.
    const status = isFaceCheckStatus(body.status) && body.status !== "open" ? body.status : "needs_review";
    return { kind: "session", problem: { kind: "closed", status } };
  }
  if (res.status === 429) return { kind: "failed", message: "rateLimited" };
  if (res.status === 503) return { kind: "failed", message: "unavailable" };
  if ((res.status === 400 || res.status === 422) && reason) return { kind: "rejected", reason };
  return { kind: "failed", message: "server" };
}
