/** Retry-After in whole seconds (delta-seconds or HTTP date), or null if absent or junk. */
export function retryAfterSeconds(header: string | null): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  const seconds = /^\d+$/.test(trimmed)
    ? Number(trimmed)
    : (Date.parse(trimmed) - Date.now()) / 1000;
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.min(Math.ceil(seconds), 3600);
}
