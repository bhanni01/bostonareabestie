// Copy for transactional email (src/lib/server/email.ts). Lowercase, short, no tracking.

import { VERIFY_TTL_MINUTES } from "@/lib/verify";

export const verifyEmailCopy = {
  subject: "confirm your email for boston area bestie",
  preheader: `tap the button to confirm your email. the link expires in ${VERIFY_TTL_MINUTES} minutes.`,
  heading: "confirm your email",
  body: "tap the button to confirm this is your work or school email. it's how we keep everyone here real.",
  button: "confirm my email",
  expiry: `the link expires in ${VERIFY_TTL_MINUTES} minutes and works once.`,
  fallback: "button not working? copy this link into your browser:",
  ignore: "didn't sign up? ignore this email and nothing happens.",
  signoff: "boston area bestie",
} as const;
