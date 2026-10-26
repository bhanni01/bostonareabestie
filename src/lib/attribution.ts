"use client";

// Captures ad click ids and UTM params from the landing URL so they survive
// the hop to /signup.
//   - Click ids are first-touch: the first gclid we see is kept.
//   - UTMs are last-touch as a set: if the URL has any utm_* key, every stored
//     utm_* key is replaced, so two campaigns never get mixed in one record.
//   - firstCapturedAt is set once; capturedAt updates on every change.
// Only known keys are stored, each value capped, so a 2KB fbclid can't make the
// server's parseAttribution reject the signup.

import { useEffect } from "react";

const STORAGE_KEY = "bestie_attribution";

/**
 * Same as LIMITS.attributionValueMax in src/lib/signup-schema.ts (a test keeps them
 * equal). Not imported, so the landing bundle doesn't pull in the signup schema.
 */
export const ATTRIBUTION_VALUE_MAX = 200;

const CLICK_IDS = ["gclid", "gbraid", "wbraid", "fbclid", "sccid", "ttclid"] as const;
const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;
const TIME_KEYS = ["capturedAt", "firstCapturedAt"] as const;
const KNOWN_KEYS: ReadonlySet<string> = new Set<string>([...CLICK_IDS, ...UTM_KEYS, ...TIME_KEYS]);

function cap(value: string): string {
  // Code-point safe cut, so a trailing emoji is never split in half.
  return Array.from(value).slice(0, ATTRIBUTION_VALUE_MAX).join("");
}

function readStored(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      // Older versions stored uncapped values and any key; clean them on read.
      if (KNOWN_KEYS.has(k) && typeof v === "string" && v) out[k] = cap(v);
    }
    return out;
  } catch {
    return {};
  }
}

export function captureAttribution(): void {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  const stored = readStored();
  const next: Record<string, string> = { ...stored };
  let changed = false;

  for (const key of CLICK_IDS) {
    const value = params.get(key);
    if (value && !stored[key]) {
      next[key] = cap(value);
      changed = true;
    }
  }

  const utms = UTM_KEYS.flatMap((key) => {
    const value = params.get(key);
    return value ? [[key, cap(value)] as const] : [];
  });
  if (utms.length > 0) {
    const same =
      utms.length === UTM_KEYS.filter((k) => stored[k]).length &&
      utms.every(([k, v]) => stored[k] === v);
    if (!same) {
      for (const key of UTM_KEYS) delete next[key];
      for (const [k, v] of utms) next[k] = v;
      changed = true;
    }
  }

  if (!changed) return;
  const now = new Date().toISOString();
  next.capturedAt = now;
  if (!next.firstCapturedAt) next.firstCapturedAt = now;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage blocked (private mode, quota). Attribution is best-effort.
  }
}

export function getAttribution(): Record<string, string> {
  if (typeof window === "undefined") return {};
  return readStored();
}

export function AttributionCapture(): null {
  useEffect(() => {
    captureAttribution();
  }, []);
  return null;
}
