// Copy for /admin, the owner-only page for face checks that need a human (src/app/admin/).

import type { ReviewReason } from "@/lib/face-check";

export const adminPage = {
  title: "face checks to review",
  empty: "nobody is waiting. nice.",
  waiting: (n: number) => (n === 1 ? "1 person waiting" : `${n} people waiting`),
  unconfigured: "Supabase isn't configured here, so there is nothing to review.",
  loadFailed: "couldn't load the list from Supabase. refresh to try again.",
  photos: "their photos",
  selfie: "live selfie (straight, left, right)",
  noSelfie: "no camera, so there is no selfie. judge the photos alone: one person, real, not a celebrity or stock photo.",
  approve: "approve",
  reject: "reject",
  confirmReject: "reject this person? they won't be matched.",
  score: (s: number | null) => (s === null ? "no score" : `match score ${s.toFixed(2)} (auto-pass is above 0.50)`),
  reasons: {
    grey_zone: "selfie looked somewhat like the photos",
    retakes_used: "two selfie tries didn't pass",
    no_camera: "no camera",
  } satisfies Record<ReviewReason, string>,
  results: {
    passed: "approved. they're verified for matching. text them the good news.",
    failed: "rejected.",
    not_waiting: "that check was already decided.",
    error: "saving failed. nothing changed, try again.",
  },
  reminder: "selfies are deleted 30 days after a check starts, so decide within a few days.",
} as const;

export type AdminResult = keyof typeof adminPage.results;

export function isAdminResult(value: unknown): value is AdminResult {
  return typeof value === "string" && Object.hasOwn(adminPage.results, value);
}
