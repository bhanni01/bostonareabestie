// Copy for /share-ok, where an existing member says yes to sharing contact details with their
// matches (the link in the policy update email). Lowercase, playful, short.

import { site } from "@/config/site";
import type { ShareOkStatus } from "@/lib/share-ok";

export const shareOkPage = {
  title: "share my contact details",
  kicker: "contact sharing",
  heading: "ready for intros?",
  intro:
    "when we match you, your match gets your first name, age, pronouns, neighborhood and email, and you get theirs. never your phone number. tap below if that's ok.",
  button: "yes, include me in intros",
  submitting: "saving…",
  results: {
    ok: {
      heading: "you're in",
      body: `once your match says yes too, you both get an intro email from bestie@${site.domain} with each other's details. to pause or stop, reply to any intro or email ${site.legal.email}.`,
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
