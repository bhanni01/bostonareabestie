// All landing-page copy. Components render this; they should not hardcode strings.

import { VERIFY_TTL_MINUTES } from "@/lib/verify";

export const hero = {
  kicker: "boston area bestie",
  headline: "find your bestie in boston",
  pitch:
    "our ai agent introduces you to verified friends every thursday. every email is verified, so everyone here is real.",
  microcopy: "free · 18+ · friends only",
} as const;

export const emailFormCopy = {
  placeholder: "you@work.com or you@school.edu",
  inputLabel: "your email",
  hint: "work or school email works best, it gives us more context to match you well. personal email works too.",
  submitLabel: "find my bestie",
  submittingLabel: "one sec…",
  malformedError: "enter a valid email",
} as const;

export const bestieTypes = {
  heading: "every kind of bestie",
  items: [
    "coffee & brunch ☕",
    "workout buddy 🏃‍♀️",
    "adventure buddy 🥾",
    "going-out bestie 🍸",
    "creative partner 🎨",
    "career & founder friend 💼",
    "deep-talk friend 🧠",
    "sox game buddy ⚾",
    "a whole group chat 👯",
  ],
} as const;

export const howItWorks = {
  heading: "how it works",
  steps: [
    {
      title: "sign up with your email",
      body: "any email works, work or school is best. confirm it from the one link we email you. that's it.",
    },
    {
      title: "tell us what kind of friend you want",
      body: "who you want to meet, which neighborhood you live in, how you spend a saturday.",
    },
    {
      title: "get introduced on bestie thursday",
      body: "we text you an intro to a verified friend who'd pick you too.",
    },
  ],
} as const;

export const faq = {
  heading: "faq",
  items: [
    {
      q: "who can join?",
      a: "everyone in greater boston who's 18+. women, men, nonbinary folks, all welcome.",
    },
    {
      q: "who will i meet?",
      a: "you pick: women, men, nonbinary folks or everyone. intros are mutual, so we only introduce you to people who'd pick you too.",
    },
    {
      q: "which email should i use?",
      a: "any email works, gmail included. a work or school email tells us a bit more about you, so your matches get better. either way we email you one link to confirm it's yours, and we never email your coworkers or classmates.",
    },
    {
      q: "is this a dating app?",
      a: "nope, friends only. boston area bestie profiles stay in boston area bestie.",
    },
    { q: "is it free?", a: "yep, totally free." },
    {
      q: "i'm not in boston. can i still join?",
      a: "join the list! sign up and pick “not in boston yet”. we'll let you know when we reach your city.",
    },
  ],
} as const;

export const finalCta = {
  heading: "ready to meet your bestie?",
} as const;

export const neighborhoods = [
  "allston / brighton",
  "back bay",
  "beacon hill",
  "brookline",
  "cambridge",
  "charlestown",
  "dorchester",
  "fenway / kenmore",
  "jamaica plain",
  "north end",
  "seaport",
  "somerville",
  "south boston",
  "south end",
  "elsewhere in greater boston",
  "not in boston yet",
] as const;

export const errorPage = {
  kicker: "oops",
  heading: "something went sideways",
  body: "a glitch on our end, not you. try again, and if it keeps happening, come back in a few minutes.",
  retryLabel: "try again",
  homeLabel: "back home",
  globalTitle: "something went wrong",
} as const;

export const notFoundPage = {
  title: "page not found",
  badge: "404",
  heading: "this page ghosted you",
  body: "we promise your next bestie won't.",
  homeLabel: "back home",
} as const;

export const careersPage = {
  kicker: "careers",
  heading: "we're not hiring right now",
  body: "we're a small team for now. when that changes, the openings will be listed here.",
  homeLabel: "back home",
} as const;

export const a11yCopy = {
  skipLink: "skip to content",
} as const;

export const signupPage = {
  title: "tell us about your kind of bestie",
  kicker: "step 2 of 2",
  heading: "tell us about your kind of bestie",
  intro: "takes about a minute. we use this to pick your thursday intros.",
  homeLabel: "home",
  form: {
    emailLabel: "your email",
    emailPlaceholder: "you@work.com or you@school.edu",
    changeEmail: "change",
    changeEmailSr: " email",
    firstNameLabel: "first name",
    phoneLabel: "mobile number",
    phonePlaceholder: "(617) 555-0123",
    phoneHint: "us numbers only. intros arrive by text.",
    meetLegend: "who do you want to meet?",
    neighborhoodLabel: "your neighborhood",
    neighborhoodPlaceholder: "pick one",
    typesLegend: "what kind of bestie?",
    typesPicked: "picked",
    saturdayLabel: "how do you spend a saturday?",
    saturdayPlaceholder: "farmers market in copley, then a long walk on the esplanade…",
    ageLabel: "i'm 18 or older",
    /** Bump when smsLabel's wording changes. Logged with each consent (sms_consent_log). */
    smsConsentVersion: "2026-10-30",
    smsLabel: (brand: string) =>
      `text me intros and account messages from ${brand}. message frequency varies; msg & data rates may apply. reply STOP to opt out, HELP for help.`,
    assentBefore: "by tapping “find my bestie” you agree to our",
    assentTerms: "terms of service",
    assentMiddle: ", including binding arbitration, and our",
    assentPrivacy: "privacy policy",
    submitLabel: "find my bestie",
    submittingLabel: "saving…",
    saturdayOver: (over: number) => `${over} over. trim it a little?`,
    errors: {
      rateLimited: (seconds: number | null) =>
        seconds === null
          ? "whoa, that's a lot of tries. take a breather and try again in a minute."
          : seconds < 60
            ? `whoa, that's a lot of tries. give it ${seconds} seconds, then try again.`
            : `whoa, that's a lot of tries. give it ${Math.ceil(seconds / 60)} min, then try again.`,
      unavailable: "we're having trouble saving right now. your answers are still here, try again in a minute.",
      server: "something broke on our end. your answers are still here, so give it another try.",
      network: "we couldn't reach the server. check your connection and try again.",
      tooLarge: "that's a lot of words. trim your saturday answer and try again.",
      check: "something in the form needs a look. check it and try again.",
      // 403 from the Turnstile bot check (src/lib/server/turnstile.ts).
      botCheck: "we couldn't confirm you're human. turn off blockers for this site, or try another browser, then try again.",
    },
  },
} as const;

export const welcomePage = {
  title: "check your inbox",
  heading: "check your inbox",
  intro: `we just emailed you a link to confirm your email. tap it within ${VERIFY_TTL_MINUTES} minutes and you're in.`,
  steps: [
    {
      title: "confirm your email",
      body: `open the email from boston area bestie and tap “confirm my email”. the link works once and expires in ${VERIFY_TTL_MINUTES} minutes.`,
    },
    {
      title: "bestie thursday",
      body: "intros go out by text on thursdays, to someone who'd pick you too.",
    },
  ],
  resendHeading: "didn't get it?",
  resendBody: "check spam or promotions first. still nothing? we'll send a new one.",
  homeLabel: "back home",
} as const;

// "send me a new link" form on /welcome and /verify (src/components/verify/resend-form.tsx).
export const resendCopy = {
  emailLabel: "your email",
  emailPlaceholder: "you@work.com or you@school.edu",
  storedNote: "we'll send it to the email you just signed up with.",
  linkNote: "we'll send it to the email this link was for.",
  submitLabel: "send me a new link",
  submittingLabel: "sending…",
  sentLabel: "sent",
  sent: "if that email is signed up and not confirmed yet, a new link is on its way. give it a minute.",
  errors: {
    rateLimited: (seconds: number | null) =>
      seconds === null || seconds >= 60
        ? "that's a lot of resends. give it a minute, then try again."
        : `that's a lot of resends. give it ${seconds} seconds, then try again.`,
    network: "we couldn't reach the server. check your connection and try again.",
    server: "something broke on our end. try again in a minute.",
    botCheck: "we couldn't confirm you're human. turn off blockers for this site, or try another browser.",
  },
} as const;

export const verifyPage = {
  title: "confirm your email",
  kicker: "almost there",
  kickerVerified: "all set",
  heading: "confirm your email",
  intro: "one tap and your email is confirmed.",
  button: "confirm my email",
  submitting: "confirming…",
  results: {
    // Shown only for the moment before the page moves on to /all-set.
    verified: {
      heading: "you're verified",
      body: "your email is confirmed. taking you to what happens next…",
    },
    expired: {
      heading: "this link expired",
      body: `links last ${VERIFY_TTL_MINUTES} minutes. we can send you a fresh one.`,
    },
    used: {
      heading: "this link was already used",
      body: "if you already confirmed, you're all set. if not, get a new link below.",
    },
    invalid: {
      heading: "this link doesn't work",
      body: "it may be missing a piece. open the link straight from the email, or get a new one below.",
    },
  },
  allSetLink: "see what happens next",
  resendHeading: "send me a new link",
  errors: {
    rateLimited: "whoa, that's a lot of taps. give it a minute, then try again.",
    unavailable: "we're having trouble right now. your link still works, try again in a minute.",
    server: "something broke on our end. your link still works, so give it another try.",
    network: "we couldn't reach the server. check your connection and try again.",
  },
} as const;

// /all-set: where /verify sends people once the link is confirmed. By then every question is
// answered and the email is confirmed, so the answers are a real profile (migration 007).
export const allSetPage = {
  title: "you're in",
  kicker: "you're in!",
  heading: "your first match lands this thursday",
  // The date pill. The server can't know the visitor's "today", so it says "this thursday"
  // until the browser works out the date (src/lib/next-thursday.ts).
  datePending: "this thursday",
  dateLabel: (monthDay: string) => `thursday, ${monthDay}`,
  messagesLabel: "a message from bestie",
  messages: ["email confirmed, answers saved", "now i go find your people"],
  nextHeading: "what happens next",
  // `icon` picks the step's icon in src/app/all-set/page.tsx. Bodies fit one line at 375px.
  nextSteps: [
    { icon: "text", title: "one intro, by text", body: "we text you one intro on thursday" },
    { icon: "mutual", title: "it's mutual", body: "they'd pick you too" },
    { icon: "hi", title: "say hi", body: "reply to the text to say hi" },
    { icon: "notify", title: "keep texts on", body: "intros only come by text" },
  ],
  homeLabel: "back home",
  homeAria: "back to home",
} as const;
