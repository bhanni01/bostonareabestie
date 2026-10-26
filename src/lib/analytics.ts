// Thin analytics shim. Loads no vendor scripts; it only forwards to globals
// (gtag / dataLayer) if some other part of the app installed them.

import { site } from "@/config/site";

export type TrackProps = Record<string, string | number | boolean | null>;

type Gtag = (command: "event", eventName: string, params?: TrackProps) => void;

declare global {
  interface Window {
    gtag?: Gtag;
    dataLayer?: Array<Record<string, unknown>>;
  }
}

export function track(event: string, props: TrackProps = {}): void {
  if (typeof window === "undefined" || site.trackingDisabled) return;
  try {
    window.gtag?.("event", event, props);
    window.dataLayer?.push({ event, ...props });
  } catch {
    // Analytics must never break the page.
  }
}
