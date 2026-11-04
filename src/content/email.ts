// Copy for transactional email (src/lib/server/email.ts). Lowercase, short, no tracking.

import { site } from "@/config/site";
import { SHARE_TOKEN_TTL_DAYS } from "@/lib/share-ok";
import { VERIFY_TTL_MINUTES } from "@/lib/verify";

export const verifyEmailCopy = {
  subject: "confirm your email for boston area bestie",
  preheader: `tap the button to confirm your email. the link expires in ${VERIFY_TTL_MINUTES} minutes.`,
  heading: "confirm your email",
  body: "tap the button to confirm this is your email. it's how we keep everyone here real.",
  button: "confirm my email",
  expiry: `the link expires in ${VERIFY_TTL_MINUTES} minutes and works once.`,
  fallback: "button not working? copy this link into your browser:",
  ignore: "didn't sign up? ignore this email and nothing happens.",
  signoff: "boston area bestie",
} as const;

// ---- Match intros and the policy update (src/lib/server/intro-email.ts) ----------------------
// Sent from bestie@ (MATCH_FROM_EMAIL) with no reply_to, so reply-all reaches the match.

const helloEmail = site.legal.email;

/** Every intro and policy email ends with these lines. */
export const matchEmailFooter = {
  pause: `pause or stop intros: reply to this email or email ${helloEmail}`,
  company: site.legal.entity,
  /**
   * Postal address for the footer. Empty until the owner adds one; /admin lists it as a setup
   * problem while it is empty.
   */
  postalAddress: "",
} as const;

export const introEmailCopy = {
  subject: {
    pair: "meet your boston area bestie",
    group: "meet your boston area besties",
  },
  preheader: "your intro for this week is here. say hi!",
  heading: { pair: "meet your new bestie", group: "meet your new besties" },
  intro: {
    pair: "you two said yes to the same kind of friendship, so here you are. reply all to say hi and pick a time.",
    group: "you all said yes to the same kind of friendship, so here you are. reply all to say hi and pick a time.",
  },
  percent: (p: number) => `${p}% match`,
  whyHeading: "why we think you'll click",
  labels: {
    age: "age",
    pronouns: "pronouns",
    neighborhood: "lives in",
    email: "email",
    phone: "phone",
    icebreaker: "ask me about",
  },
  safety: "first time meeting? pick a public place, like a cafe or a park, and tell a friend where you'll be.",
  signoff: "have fun! boston area bestie",
} as const;

export const shareConsentEmailCopy = {
  subject: "boston area bestie intros now share your email and phone",
  preheader: "tap once to say yes and start getting intros.",
  heading: (firstName: string) => (firstName ? `hi ${firstName}, one quick yes` : "one quick yes"),
  body: [
    "we're starting weekly intros by email. when we match you with someone, you'll both get one email with each other's first name, age, pronouns, neighborhood, email address and phone number, so you can plan a hang.",
    "you signed up before we shared contact details, so we won't introduce you until you say yes.",
  ],
  button: "yes, include me in intros",
  later: "not now? do nothing and we won't share anything or match you.",
  policy: "the updated terms and privacy policy are on our site.",
  expiry: `the link works once and expires in ${SHARE_TOKEN_TTL_DAYS} days.`,
  fallback: "button not working? copy this link into your browser:",
  signoff: "boston area bestie",
} as const;
