// The "yes, share my contact details" link from the policy update email: shapes shared by the
// /share-ok page, POST /api/share-ok and the email sender. Nothing secret here.

/** Link lifetime. share_consent_tokens.expires_at in docs/migrations/008_matching.sql uses the same value: change both. */
export const SHARE_TOKEN_TTL_DAYS = 7;

/** What POST /api/share-ok reports. Mirrors MatchingStore.consumeShareToken. */
export const SHARE_OK_STATUSES = ["ok", "expired", "used", "invalid"] as const;
export type ShareOkStatus = (typeof SHARE_OK_STATUSES)[number];

export function isShareOkStatus(value: unknown): value is ShareOkStatus {
  return typeof value === "string" && (SHARE_OK_STATUSES as readonly string[]).includes(value);
}

export const SHARE_OK_PATH = "/share-ok";
