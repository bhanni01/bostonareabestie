// All landing-page copy. Components render this; they should not hardcode strings.

export const hero = {
  kicker: "boston area bestie",
  headline: "find your bestie in boston",
  pitch:
    "our ai agent introduces you to verified friends every wednesday. work or school email + selfie verified, so everyone here is real.",
  microcopy: "free · 18+ · friends only",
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
      body: "it's how we know you're real. then we text you a link for a quick live selfie check and you're in.",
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
      a: "signing up with your work email is how we keep everyone here real. we never email your coworkers. students can use their school email.",
    },
    {
      q: "what's the selfie check?",
      a: "after you sign up, we text you a link for a quick live selfie. our verification partner checks that you're a real, live person, and we only keep the result: passed or not. we never store the selfie or a face template.",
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
  intro: "takes about a minute. we use this to pick your wednesday intros.",
  homeLabel: "home",
  form: {
    emailLabel: "work or school email",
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
    },
  },
} as const;

export const welcomePage = {
  title: "you're in!",
  heading: "you're in!",
  intro: "thanks for signing up. here's what happens next.",
  steps: [
    {
      title: "watch for a text",
      body: "we'll send a link for your quick live selfie check. it takes about 30 seconds.",
    },
    {
      title: "bestie wednesday",
      body: "intros go out by text on wednesdays, to someone who'd pick you too.",
    },
    {
      title: "say hi",
      body: "reply to the intro and make a plan. coffee, a run, a sox game. your call.",
    },
  ],
  homeLabel: "back home",
} as const;
