// Single source of truth for brand, URLs and tracking. Swap these to rebrand.

export const site = {
  name: "Boston Area Bestie",
  brand: "Bestie",
  domain: "bostonareabestie.com",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "https://bostonareabestie.com",
  city: "boston",
  tagline: "a friend that texts you new friends",
  description:
    "Meet verified friends in Boston. Sign up with your work or school email, tell us what kind of friend you want, and get an intro every Wednesday.",
  themeColor: "#f6dfe3",
  // Mirrors the --bestie-* tokens in src/app/globals.css for code that can't read CSS
  // variables (generated icons, OG image, favicon script). Change both together.
  colors: {
    bg: "#f6dfe3",
    ink: "#4a1622",
    inkSoft: "#7a4553",
    accentStrong: "#a8325b",
    paper: "#fffaf7",
  },
  links: {
    careers: process.env.NEXT_PUBLIC_CAREERS_URL ?? "/careers",
    terms: process.env.NEXT_PUBLIC_TERMS_URL ?? "/legal/terms",
    privacy: process.env.NEXT_PUBLIC_PRIVACY_URL ?? "/legal/privacy",
    cookies: process.env.NEXT_PUBLIC_COOKIES_URL ?? "/legal/cookies",
  },
  social: {
    instagram: process.env.NEXT_PUBLIC_INSTAGRAM_URL ?? "https://instagram.com",
    tiktok: process.env.NEXT_PUBLIC_TIKTOK_URL ?? "https://tiktok.com",
    x: process.env.NEXT_PUBLIC_X_URL ?? "https://x.com",
  },
  // Where the landing form hands off to. Defaults to our own /signup page.
  signupPath: process.env.NEXT_PUBLIC_SIGNUP_URL ?? "/signup",
  utmDefaults: {
    utm_source: "web",
    utm_medium: "organic",
    utm_campaign: "boston_bestie",
  },
  trackingDisabled: process.env.NEXT_PUBLIC_DISABLE_TRACKING === "true",
} as const;

export type Site = typeof site;
