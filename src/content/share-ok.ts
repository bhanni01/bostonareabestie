// Copy for /share-ok, where an existing member says yes to sharing contact details with their
// matches (the link in the policy update email). Lowercase, playful, short.

import { site } from "@/config/site";
import type { ShareOkStatus } from "@/lib/share-ok";

export const shareOkPage = {
  title: "share my contact details",
  kicker: "one quick yes",
  heading: "ready for intros?",
  intro:
    "when we match you, your match gets your first name, age, pronouns, neighborhood, email and phone, and you get theirs. tap below to say yes.",
  button: "yes, include me in intros",
  submitting: "saving…",
  results: {
    ok: {
      heading: "you're in",
      body: `look out for an intro email from bestie@${site.domain}. to pause or stop, reply to any intro or email ${site.legal.email}.`,
    },
    expired: {
      heading: "this link expired",
      body: `email ${site.legal.email} and we'll send you a fresh one.`,
    },
    used: {
      heading: "already done",
      body: "you already said yes with this link. nothing else to do.",
    },
    invalid: {
      heading: "this link doesn't work",
      body: `open the newest email from us and tap the button again, or email ${site.legal.email}.`,
    },
  } satisfies Record<ShareOkStatus, { heading: string; body: string }>,
  home: "back to the home page",
  errors: {
    rateLimited: "too many tries. wait a minute and tap again.",
    unavailable: "we're having trouble saving right now. try again in a minute.",
    server: "something went wrong on our side. try again in a minute.",
    network: "couldn't reach us. check your connection and tap again.",
  },
} as const;
