"use client";

import { useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};

/** false in the server HTML and during hydration, true once React owns the DOM. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}
