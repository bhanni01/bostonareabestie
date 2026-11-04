// Copy and answer options for the chat-style /signup (src/app/signup/chat-signup.tsx), which
// asks one question per screen.
// Option `value`s are what we store. They must match the CHECKs in
// docs/migrations/003_chat_signup.sql. Labels can change freely.

import { VERIFY_TTL_MINUTES } from "@/lib/verify";

/** Matches the "who do you want to meet" values (women / men / nonbinary), so intros can be mutual. */
export const genderOptions = [
  { value: "woman", label: "woman" },
  { value: "man", label: "man" },
  { value: "nonbinary", label: "nonbinary" },
] as const;

/** How bestie refers to them in intros. */
export const pronounOptions = [
  { value: "she_her", label: "she/her" },
  { value: "he_him", label: "he/him" },
  { value: "they_them", label: "they/them" },
  { value: "she_they", label: "she/they" },
  { value: "he_they", label: "he/they" },
  { value: "name_only", label: "just use my name" },
] as const;

/**
 * Asked for school (.edu) and personal emails. A work email means "professional", so those
 * people skip it. A .edu inbox can be a student's or staff's, so it only gets the first two
 * (lifeStageOptionsFor in src/lib/signup-schema.ts). Values match
 * docs/migrations/006_life_stage.sql.
 */
export const lifeStageOptions = [
  { value: "student", label: "in college or grad school" },
  { value: "professional", label: "working professional" },
  { value: "other", label: "something else, like a break or retired" },
] as const;

/** Stored as a boolean in signups.open_to_other_stages: "yes" is true. */
export const openToOtherStagesOptions = [
  { value: "yes", label: "yes, i'm open to anyone" },
  { value: "no", label: "i'd rather meet people like me" },
] as const;

export const travelOptions = [
  { value: "neighborhood", label: "my neighborhood only" },
  { value: "transit", label: "anywhere on the T" },
  { value: "anywhere", label: "anywhere, i'll uber" },
] as const;

export const tenureOptions = [
  { value: "new", label: "just moved here" },
  { value: "under_2", label: "under 2 years" },
  { value: "2_to_5", label: "2–5 years" },
  { value: "over_5", label: "5+ years" },
  { value: "local", label: "born and raised" },
] as const;

export const lifeNowOptions = [
  { value: "new_job", label: "new job" },
  { value: "new_grad", label: "new grad" },
  { value: "remote", label: "working from home" },
  { value: "new_parent", label: "new parent" },
  { value: "recently_single", label: "recently single" },
  { value: "career_change", label: "career change" },
] as const;

export const hangSizeOptions = [
  { value: "one_on_one", label: "one-on-one" },
  { value: "small_group", label: "small group" },
  { value: "either", label: "either works" },
] as const;

export const socialBatteryOptions = [
  { value: "low", label: "low-key, quiet hangs" },
  { value: "middle", label: "somewhere in the middle" },
  { value: "high", label: "always down to go out" },
] as const;

export const availabilityOptions = [
  { value: "weekday_mornings", label: "weekday mornings" },
  { value: "weekday_evenings", label: "weekday evenings" },
  { value: "weekend_mornings", label: "weekend mornings" },
  { value: "weekend_afternoons", label: "weekend afternoons" },
  { value: "weekend_nights", label: "weekend nights" },
  { value: "varies", label: "it changes week to week" },
] as const;

/** Stored as the text itself in signups.saturday (free text, up to 280 characters). */
export const saturdayOptions = [
  "farmers market, then the esplanade",
  "sunrise hike at middlesex fells",
  "brunch & thrifting in cambridge",
  "sleep in, café hop, read",
  "ferry out to the harbor islands",
  "climbing gym, then ramen",
] as const;

/** Starter interests. People can add their own (stored lowercase, up to 32 characters). */
export const interestOptions = [
  "startups & ai",
  "running the esplanade",
  "red sox",
  "celtics",
  "photography",
  "thrifting",
  "live music",
  "trivia nights",
  "dogs",
  "brunch",
  "board games",
  "pottery",
  "volunteering",
  "book club",
  "hiking",
  "cooking",
] as const;

export const agePresets = [
  { label: "20s", min: 20, max: 29 },
  { label: "30s", min: 30, max: 39 },
  { label: "any age", min: 18, max: 60 },
] as const;

export const chatCopy = {
  title: "sign up",
  botName: "bestie",
  botSub: "boston area bestie",
  homeLabel: "back to home",
  backLabel: "go back a question",
  privacyLabel: "privacy policy (opens in a new tab)",
  typing: "bestie is typing",
  typingComposer: "bestie is typing…",
  progressLabel: "signup progress",
  desktopTagline: "free · 18+ · friends only",
  chapters: {
    you: "about you",
    spot: "your spot",
    people: "your people",
    vibe: "your vibe",
    plans: "making plans",
    last: "last bits",
    done: "all done",
  },
  timeLeft: (seconds: number) =>
    seconds <= 0
      ? "you're in"
      : seconds < 60
        ? "under a minute left"
        : `about ${Math.round(seconds / 60)} min left`,
  send: "send",
  pickMore: (n: number) => `pick ${n} more`,
  pickedOf: (n: number, max: number) => `${n} of ${max}`,
  picked: (n: number) => `${n} picked`,
  /** Header count beside the progress bar. */
  stepOf: (n: number, total: number) => `${n} of ${total}`,
  /** Each screen's heading, read out when focus moves to it. */
  screens: {
    question: (n: number, total: number) => `question ${n} of ${total}`,
    sending: "sending your answers",
  },

  lines: {
    greeting: [
      "hey! i'm bestie",
      "every thursday i email you an intro to someone in boston who'd make a great friend",
    ],
    email: ["a few quick q's first, mostly taps", "what's your email? work or school works best, it helps me match you"],
    firstNameFirst: ["a few quick q's first, mostly taps. what should i call you?"],
    firstNameAfterEmail: ["got it. and what should i call you?"],
    birthday: (name: string) => [
      `nice to meet you, ${name}`,
      "when's your birthday? only your age shows, never the date",
    ],
    gender: ["how do you identify? it helps us make intros mutual"],
    pronouns: ["and what pronouns should i use when i introduce you?"],
    lifeStage: {
      school: ["that's a school email. are you a student there, or do you work there?"],
      personal: ["what's your day-to-day like right now?"],
    },
    neighborhood: ["and where do you live?"],
    travel: (neighborhood: string) => [
      neighborhood === "not in boston yet" ? "no stress, i'll hold your spot" : `${neighborhood}, nice`,
      "how far would you go to hang?",
    ],
    tenure: ["how long have you been in boston?"],
    lifeNow: (justMoved: boolean) => [
      justMoved ? "welcome to boston!" : "got it",
      "anything new in your life lately? totally optional",
    ],
    meet: ["ok, now the fun part", "who do you want to meet?"],
    ageRange: ["intros are always mutual, so they'll pick you too", "what ages should they be?"],
    openToOtherStages: {
      student: ["would you also meet people who aren't in college?"],
      professional: ["would you also meet people who aren't working professionals, like students?"],
      other: ["would you meet students and working professionals too?"],
    },
    bestieTypes: ["what kind of bestie are you after? pick up to 5"],
    interests: ["and what are you into? pick at least 3"],
    saturday: ["love that", "describe your perfect saturday"],
    hangSize: ["one-on-one or a group hang?"],
    socialBattery: ["and your social battery?"],
    availability: ["ok, logistics", "when are you usually free? pick all that work"],
    phone: [
      "perfect",
      "almost done. what's your number? your matches get it with your intro",
    ],
    icebreaker: [
      "last one, and it's optional",
      "what's one question you'd want your new bestie to ask you? i'll add it to your intro so you both skip the small talk",
    ],
    done: (name: string, email: string) => [
      `that's everything, ${name}!`,
      `i just emailed a link to ${email}. tap it within ${VERIFY_TTL_MINUTES} minutes to confirm it's you`,
      "then you're in. your first intro lands on a thursday",
    ],
  },

  answers: {
    lifeNowNone: "nothing new lately",
    saturdaySkip: "i'll skip this one",
    icebreakerSkip: "i'll skip that one",
    ages: (min: number, max: string) => `${min} to ${max}`,
  },

  fields: {
    email: { label: "your email", placeholder: "you@email.com" },
    firstName: { label: "your first name", placeholder: "first name" },
    birthday: { label: "your birthday", placeholder: "MM / DD / YYYY" },
    phone: { label: "mobile number", placeholder: "(617) 555-0123" },
    icebreaker: { label: "your question", placeholder: "e.g. what's the best thing you ate this week?" },
    ownInterest: { label: "don't see yours?", placeholder: "add your own, e.g. pickleball", add: "add interest" },
  },

  skip: {
    lifeNow: "nothing new",
    saturday: "skip this one",
    icebreaker: "skip this one",
  },

  groups: {
    gender: "gender",
    pronouns: "pronouns",
    lifeStage: "your day-to-day",
    openToOtherStages: "open to other stages",
    neighborhood: "neighborhoods",
    travel: "how far you'd go",
    tenure: "time in boston",
    lifeNow: "what's new",
    meet: "who to meet",
    bestieTypes: "kinds of bestie",
    interests: "interests",
    saturday: "perfect saturday",
    hangSize: "hang size",
    socialBattery: "social battery",
    availability: "when you're free",
  },

  ages: {
    groupLabel: "age range",
    youngest: "youngest",
    oldest: "oldest",
    lowerYoungest: "lower youngest age",
    raiseYoungest: "raise youngest age",
    lowerOldest: "lower oldest age",
    raiseOldest: "raise oldest age",
    sliderYoungest: "youngest age",
    sliderOldest: "oldest age",
    presetsLabel: "quick picks",
  },

  // Clickwrap assent: shown with the last question, whose send and skip both submit.
  assent: {
    before: "by tapping send or skip you agree to our",
    terms: "terms of service",
    middle: ", including binding arbitration, and our",
    privacy: "privacy policy",
    // Shown above the assent line: what an intro email shares (terms 4, privacy 3).
    sharing: "your matches will see your first name, age, pronouns, neighborhood, email, phone and intro question.",
  },

  done: { cta: "see what happens next" },
  retry: "try again",
  failed: "hmm, that didn't go through.",
} as const;
