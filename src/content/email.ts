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
  /** AlmaData LLC's mailing address (Arizona filing). US anti-spam law wants one in these emails. */
  postalAddress: `${site.legal.address.street}, ${site.legal.address.city}, ${site.legal.address.region} ${site.legal.address.postalCode}`,
} as const;

export const introEmailCopy = {
  subject: {
    pair: "meet your boston area bestie",
    group: "meet your boston area besties",
  },
  preheader: "your intro for this week. reply all to say hi.",
  heading: { pair: "meet your new bestie", group: "meet your new besties" },
  intro: {
    pair: "we think you two will get along. reply all to say hi and pick a time to meet.",
    group: "we think you'll all get along. reply all to say hi and pick a time to meet.",
  },
  percent: (p: number) => `${p}% match`,
  whyHeading: "why we think you'll click",
  labels: {
    age: "age",
    pronouns: "pronouns",
    neighborhood: "lives in",
    email: "email",
    icebreaker: "ask me about",
  },
  safety: "first time meeting? pick a public place, like a cafe or a park, and tell a friend where you'll be.",
  signoff: "boston area bestie",
} as const;

export const shareConsentEmailCopy = {
  subject: "boston area bestie intros now share your email",
  preheader: "one tap and you're in for thursday intros.",
  heading: (firstName: string) => (firstName ? `hi ${firstName}, can we include you?` : "can we include you?"),
  body: [
    "we're starting weekly intros by email. when we match you with someone, you both get one email with each other's first name, age, pronouns, neighborhood and email address, so you can plan a time to meet.",
    "you signed up before intros included email addresses, so we need your ok first.",
  ],
  button: "yes, include me in intros",
  later: "if you don't tap it, we won't share anything or match you.",
  policy: "the updated terms and privacy policy are on our site.",
  expiry: `the link works once and expires in ${SHARE_TOKEN_TTL_DAYS} days.`,
  fallback: "button not working? copy this link into your browser:",
  signoff: "boston area bestie",
} as const;

// ---- Finish your profile (early signups) ----------------------------------------------------
// For people who signed up before email confirmation and the newer questions existed. Same look
// as the landing page: serif type, one pink button, one motion-blurred photo at the bottom.
export const finishProfileCopy = {
  subject: "your first boston match is almost ready",
  preheader: "a few new questions, then you're in for thursday.",
  /** One photo per email, picked by who the person wants to meet (src/lib/email-photo.ts). */
  photos: {
    walk: { file: "bostonareabestie-walk.jpg", alt: "two people walking down a lit-up street, blurred with motion" },
    friends: { file: "bostonareabestie-friends.jpg", alt: "two friends laughing outdoors, blurred with motion" },
    roadTrip: { file: "bostonareabestie-road-trip.jpg", alt: "two friends on a sunny drive, blurred with motion" },
  },
  heading: (firstName: string) => (firstName ? `hi ${firstName}, one last step` : "one last step"),
  body: [
    "you signed up for boston area bestie last week. thanks for being one of the first.",
    "since then we added a few questions we need for matching: your birthday, how you identify, and who you'd like to meet.",
    "answer them and you're in the pool for this thursday's intros.",
  ],
  button: "finish my profile",
  time: "it takes about two minutes. most answers are one tap.",
  ignore: "if this wasn't you, or you've changed your mind, ignore this email and we won't write again.",
  signoff: "see you thursday, boston area bestie",
} as const;

// ---- Finish signing up (leads) ----------------------------------------------------------------
// For people who typed their email on the home page but never answered the questions. We only
// have their email, so no name. Same look and photos as finishProfileCopy.
export const finishSignupCopy = {
  subject: "finish signing up for this thursday's intros",
  preheader: "a few questions, about two minutes, and you're in.",
  heading: () => "you're almost signed up",
  body: [
    "you started signing up for boston area bestie but didn't get to the questions.",
    "answer them before thursday and you're in the pool for this week's intros. we email you someone new in boston, sometimes a small group.",
  ],
  button: "finish signing up",
  time: "it takes about two minutes. most answers are one tap.",
  ignore: `don't want emails from us? reply to this email or write to ${helloEmail} and we'll stop. otherwise this is the only reminder we send.`,
  signoff: "boston area bestie",
  photos: finishProfileCopy.photos,
} as const;

// ---- We found you a match (members who haven't said yes to sharing yet) -------------------
// Same layout as the finish-your-profile email. The button is their single-use /share-ok link:
// saying yes there is what lets the intro go out. Nothing about the match is in this email.
export const matchFoundCopy = {
  subject: "we found you a boston bestie",
  preheader: "one tap to see who.",
  heading: (firstName: string) => (firstName ? `hi ${firstName}, we found you a match` : "we found you a match"),
  body: [
    "we matched you with someone in boston this week.",
    "to see who, tap the button. that says yes to sharing your first name, age, pronouns, neighborhood and email with your match. your phone number stays private.",
    "once your match says yes too, we email you both an intro so you can plan a time to meet.",
  ],
  button: "see my match",
  time: `the link works once and expires in ${SHARE_TOKEN_TTL_DAYS} days.`,
  ignore: "if you'd rather not, ignore this email. we won't share anything about you.",
  signoff: "boston area bestie",
  photos: finishProfileCopy.photos,
} as const;

// ---- No match this week ---------------------------------------------------------------------
// For members the week's round left out. Same layout as the finish-your-profile email. Two
// versions: a complete profile gets the referral ask, an unfinished one gets the finish link.
/** The link friends get, tagged so signups from it show up as referrals. */
export const noMatchShareUrl = `${site.url}/?utm_source=referral&utm_medium=email&utm_campaign=no_match`;

/** A ready-to-send "tell a friend" email, opened in their own mail app. */
export const noMatchShareHref =
  "mailto:?subject=" +
  encodeURIComponent("this boston friend-matching thing") +
  "&body=" +
  encodeURIComponent(`i signed up for this. you answer a few questions and they email you someone in boston to be friends with. free.\n\n${noMatchShareUrl}`);

export const noMatchCopy = {
  subject: "no match for you this week",
  preheader: "you're still in for next thursday.",
  heading: (firstName: string) => (firstName ? `hi ${firstName}, no match this week` : "no match this week"),
  body: [
    "we went through everyone who signed up and couldn't find someone who fits what you asked for. we'd rather wait than send you a so-so intro.",
    "you're still in, and we'll look again next thursday.",
    "the thing that helps most is more people. if you know someone in boston who'd want a new friend, send them our way.",
  ],
  button: "tell a friend",
  time: `or share this link: ${site.domain}`,
  ignore: `a wider age range or a few more interests gives us more to work with. reply with any changes and we'll update your profile.`,
  signoff: "boston area bestie",
  photos: finishProfileCopy.photos,
} as const;

export const noMatchFinishCopy = {
  subject: "we couldn't match you this week",
  preheader: "a few answers are missing. two minutes and you're in.",
  heading: (firstName: string) => (firstName ? `hi ${firstName}, we need a bit more` : "we need a bit more"),
  body: [
    "we couldn't match you this week. your profile is missing a few answers we need: your birthday, how you identify and who you'd like to meet.",
    "finish it and you're in for next thursday's intros.",
  ],
  button: "finish my profile",
  time: "it takes about two minutes. most answers are one tap.",
  ignore: `know someone in boston who'd want a new friend? send them ${site.domain}. more people means better matches for you.`,
  signoff: "boston area bestie",
  photos: finishProfileCopy.photos,
} as const;
