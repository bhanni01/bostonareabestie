"use client";

// Captures ad click ids and UTM params from the landing URL so they survive
// the hop to /signup. Click ids are first-touch; UTMs are last-touch.

import { useEffect } from "react";

const STORAGE_KEY = "bestie_attribution";

const CLICK_IDS = ["gclid", "gbraid", "wbraid", "fbclid", "sccid", "ttclid"] as const;
const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;

function readStored(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string") out[k] = v;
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
      next[key] = value;
      changed = true;
    }
  }
  for (const key of UTM_KEYS) {
    const value = params.get(key);
    if (value && stored[key] !== value) {
      next[key] = value;
      changed = true;
    }
  }

  if (!changed) return;
  next.capturedAt = new Date().toISOString();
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
