"use client";

import { useSyncExternalStore } from "react";
import { allSetPage as copy } from "@/content/landing";
import { isoDay, monthDayLabel, nextThursday, parseIsoDay } from "@/lib/next-thursday";

const noopSubscribe = () => () => {};

// A string, so React sees the same snapshot on every read (until the day changes).
const comingThursday = () => isoDay(nextThursday(new Date()));

/**
 * The date of the coming Thursday, Boston time. The page is static, so the server can't know
 * the visitor's "today": the server HTML and the first browser render both say "this thursday",
 * and the date fills in right after hydration.
 */
export function NextThursday() {
  const iso = useSyncExternalStore(noopSubscribe, comingThursday, () => null);
  const day = iso === null ? null : parseIsoDay(iso);
  if (!iso || !day) return <span>{copy.datePending}</span>;
  return <time dateTime={iso}>{copy.dateLabel(monthDayLabel(day))}</time>;
}
