// Name of the hidden honeypot input in both forms and the key both API routes check.
// Not "company": Safari and password managers autofill organization fields, which
// made real people look like bots. Shared by client forms and server routes.
export const HONEYPOT_FIELD = "bestie_hp";

/** True when a bot filled the trap (any non-blank string). */
export function isHoneypotHit(body: Record<string, unknown>): boolean {
  const v = body[HONEYPOT_FIELD];
  return typeof v === "string" && v.trim() !== "";
}
