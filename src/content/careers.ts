import { site } from "@/config/site";

// Open roles on /careers. Written for this team, shaped like early startup postings: what the job is,
// what you'd do, who fits, how to apply. Keep every claim true to how the company works today.

export type Role = {
  slug: string;
  title: string;
  location: string;
  type: string;
  summary: string;
  sections: ReadonlyArray<{ heading: string; items: readonly string[] }>;
};

export const careersCopy = {
  heading: "come build boston's friend-maker.",
  intro:
    "we're a small team in boston helping adults make real friends: one intro every thursday, free. it's early, so whoever joins now shapes what this becomes.",
  rolesHeading: "open roles",
  applyHeading: "how to apply",
  apply: `email ${site.legal.email} with the role in the subject line. send a few lines about you, links to things you've built or grown, and why this problem matters to you. no cover letter needed.`,
  applyCta: "apply by email",
  pay: "we share pay and the details of the offer on the first call.",
  equal:
    "we hire people of every background, identity and age, and we don't discriminate on any basis the law protects. if you need an accommodation to apply or interview, tell us in your email.",
  homeLabel: "back home",
  allRoles: "all open roles",
} as const;

export const roles: readonly Role[] = [
  {
    slug: "growth",
    title: "growth",
    location: "boston, in person",
    type: "full time",
    summary:
      "own how boston finds us. you'll take a product people already sign up for and figure out how the next ten thousand hear about it, then build the loops that keep them coming back on thursdays.",
    sections: [
      {
        heading: "what you'll do",
        items: [
          "own signups end to end: channels, landing page, the signup chat and email confirmation rates.",
          "run campus and neighborhood launches across boston, cambridge and somerville: student groups, run clubs, offices, events.",
          "test fast and keep score: pick the number, ship the experiment, read the result, keep what works.",
          "build referral and word-of-mouth loops that don't feel like spam.",
          "talk to members every week and turn what they say into what we build next.",
          "find partners who already gather people: coffee shops, gyms, alumni groups, employers.",
        ],
      },
      {
        heading: "you might be a fit if",
        items: [
          "you've grown a consumer product, community or club from close to zero, and can show the numbers.",
          "you're comfortable with analytics and simple sql, and you like being proven wrong by data.",
          "you write well. short, warm, lowercase-friendly copy is half this job.",
          "you know boston, or you want to know every corner of it.",
          "you're happy working with small budgets and doing things that don't scale.",
        ],
      },
      {
        heading: "nice to have",
        items: [
          "experience with campus ambassador programs, events or community building.",
          "you've done paid social or creator partnerships on a tight budget.",
        ],
      },
    ],
  },
  {
    slug: "member-of-technical-staff",
    title: "member of technical staff",
    location: "boston, in person",
    type: "full time",
    summary:
      "build the whole product with us: the signup flow, the matching engine, the tools that send every thursday's intros, and whatever we need next. small team, real users, your code ships the week you write it.",
    sections: [
      {
        heading: "what you'll do",
        items: [
          "ship features across the stack: next.js and react on the front, typescript and postgres on the back.",
          "improve the matching algorithm and the data behind it, and measure whether intros turn into friendships.",
          "own reliability and privacy for personal data: email verification, consent, retention and security reviews.",
          "build the internal tools we run the service with, like the round review and send pages.",
          "set the engineering habits the next hires inherit: tests, reviews, small pull requests, clear docs.",
          "help hire the people who come after you.",
        ],
      },
      {
        heading: "you might be a fit if",
        items: [
          "you've shipped production web apps end to end, and you're happy owning a feature from idea to inbox.",
          "you're strong in typescript and sql, and you care about getting the details right.",
          "you treat people's personal data with care by default.",
          "you'd rather talk to a member than guess what they want.",
          "you've been an early engineer at a startup, or you want to be one.",
        ],
      },
      {
        heading: "nice to have",
        items: [
          "experience with supabase, vercel, transactional email or recommendation systems.",
          "a product or design eye: you notice when a page looks generic.",
        ],
      },
    ],
  },
];
