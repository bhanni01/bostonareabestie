// All landing-page copy. Components render this; they should not hardcode strings.

export const hero = {
  kicker: "boston area bestie",
  headline: "find your bestie in boston",
  pitch:
    "our ai agent introduces you to verified friends every wednesday. work or school email + selfie verified, so everyone here is real.",
  microcopy: "free · 18+ · friends only",
  polaroids: [
    { caption: "north end cannoli run", tilt: -6 },
    { caption: "esplanade sunset", tilt: 5 },
  ],
} as const;

export const emailFormCopy = {
  placeholder: "you@work.com or you@school.edu",
  inputLabel: "work or school email",
  submitLabel: "find my bestie",
  submittingLabel: "one sec…",
  nonWorkError: "use your work or school email (we never email your coworkers)",
  malformedError: "enter a valid work or school email",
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
      title: "sign up with your work or school email",
      body: "it's how we know you're real. then a quick live selfie check and you're in.",
    },
    {
      title: "tell us what kind of friend you want",
      body: "who you want to meet, which neighborhood you live in, how you spend a saturday.",
    },
    {
      title: "get introduced on bestie wednesday",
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
      q: "why do you need my work email?",
      a: "signing in with your work email is how we keep everyone here real. we never email your coworkers. students can use their school email.",
    },
    {
      q: "what's the selfie check?",
      a: "a quick live selfie that we check against your photos, so we know it's really you. we only keep the result. we never store a face template or the selfie itself.",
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
  "back bay",
  "beacon hill",
  "south end",
  "north end",
  "seaport",
  "south boston",
  "jamaica plain",
  "allston / brighton",
  "fenway / kenmore",
  "cambridge",
  "somerville",
  "brookline",
  "charlestown",
  "dorchester",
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
