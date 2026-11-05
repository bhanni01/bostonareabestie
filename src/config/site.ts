// Single source of truth for brand, URLs and tracking. Swap these to rebrand.
// Env fallbacks use `||`, not `??`: a var copied from .env.example as `NAME=` is an empty
// string, and `new URL("")` (metadataBase) or an empty href would break the build or the funnel.

export const site = {
  name: "Boston Area Bestie",
  brand: "Bestie",
  domain: "bostonareabestie.com",
  url: process.env.NEXT_PUBLIC_SITE_URL || "https://bostonareabestie.com",
  city: "boston",
  tagline: "a friend that emails you new friends",
  description:
    "Meet verified friends in Boston. Sign up with any email (work or school works best), tell us what kind of friend you want, and get an intro every Thursday.",
  themeColor: "#fcffff",
  // Mirrors the --bestie-* tokens in src/app/globals.css for code that can't read CSS
  // variables (generated icons, OG image, favicon script). Change both together.
  colors: {
    bg: "#fcffff",
    ink: "#08283a",
    inkSoft: "#44606f",
    accentStrong: "#c42c84",
    paper: "#ffffff",
    sky: "#0593c6",
    skyDeep: "#03597c",
    pink: "#d83995",
  },
  links: {
    careers: process.env.NEXT_PUBLIC_CAREERS_URL || "/careers",
    faq: "/faq",
    about: "/about",
    terms: process.env.NEXT_PUBLIC_TERMS_URL || "/legal/terms",
    privacy: process.env.NEXT_PUBLIC_PRIVACY_URL || "/legal/privacy",
    cookies: process.env.NEXT_PUBLIC_COOKIES_URL || "/legal/cookies",
  },
  // The party users contract with in the terms. Used by every legal page.
  legal: {
    entity: "AlmaData LLC",
    /** AlmaData LLC's mailing address (Arizona filing): email footers and the Organization schema. */
    address: {
      street: "4539 N 22nd St, STE N",
      city: "Phoenix",
      region: "AZ",
      postalCode: "85016",
      country: "US",
    },
    email: "hello@bostonareabestie.com",
    governingState: "Massachusetts",
    venue: "Suffolk County, Massachusetts",
    effectiveDate: "November 3, 2026",
    /** The same date as YYYY-MM-DD, for the sitemap's lastmod. */
    effectiveDateIso: "2026-11-03",
  },
  /** When the home and careers pages last changed, YYYY-MM-DD, for the sitemap's lastmod. */
  contentUpdated: "2026-11-05",
  // Sender for transactional email (src/lib/server/email.ts). The domain must be verified in
  // Resend. Replies go to the human inbox, not the no-reply sender.
  email: {
    verifyFrom: "Boston Area Bestie <verify@bostonareabestie.com>",
    replyTo: "hello@bostonareabestie.com",
  },
  // Where the landing form hands off to. Defaults to our own /signup page.
  signupPath: process.env.NEXT_PUBLIC_SIGNUP_URL || "/signup",
  // Added to the hand-off URL when the landing URL carries none. Our own /signup does not read
  // them (it sends localStorage attribution instead); they matter when NEXT_PUBLIC_SIGNUP_URL
  // points at an external app that reads UTMs from its URL.
  utmDefaults: {
    utm_source: "web",
    utm_medium: "organic",
    utm_campaign: "boston_bestie",
  },
  trackingDisabled: process.env.NEXT_PUBLIC_DISABLE_TRACKING === "true",
} as const;

export type Site = typeof site;
