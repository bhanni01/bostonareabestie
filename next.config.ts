import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

// No nonces: they force every page to render per request, which would throw away the
// static shell that cacheComponents prerenders. 'unsafe-inline' for scripts covers Next's
// inline bootstrap scripts. (The FAQ's JSON-LD is type="application/ld+json", which browsers
// don't run, so script-src doesn't apply to it.) See
// node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md#without-nonces
// Cloudflare Turnstile (the bot check on signup and resend) loads a script and an iframe from
// challenges.cloudflare.com. Cloudflare documents exactly these two directives.
const turnstileOrigin = "https://challenges.cloudflare.com";

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${turnstileOrigin}${isDev ? " 'unsafe-eval'" : ""}`,
  `frame-src ${turnstileOrigin}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  `connect-src 'self'${isDev ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  // Production only: on http://localhost it would rewrite asset URLs to https and break `next start`.
  ...(isDev || process.env.VERCEL !== "1" ? [] : ["upgrade-insecure-requests"]),
].join("; ");

// Every page denies these browser features.
const permissions = "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()";

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  // No popups or OAuth windows on this site, so nothing needs a cross-origin opener.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: permissions },
  // Browsers ignore HSTS on plain http (localhost), so it is safe to always send.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

// /admin's route files end in .local.ts. Only local builds know that extension, so on Vercel the
// admin routes are never compiled or deployed: /admin is a plain 404 there. (admin-auth.ts also
// refuses on Vercel, as a second lock.)
const pageExtensions = process.env.VERCEL
  ? ["tsx", "ts", "jsx", "js"]
  : ["local.ts", "tsx", "ts", "jsx", "js"];

const nextConfig: NextConfig = {
  pageExtensions,
  // `npm run admin` builds into its own folder, so it can run next to `npm run dev`.
  ...(process.env.ADMIN_LOCAL === "1" ? { distDir: ".next-admin" } : {}),
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The verify link carries a one-time token in its query string. no-referrer keeps it out
      // of Referer headers to anything the page loads or links to. Later entries win in Next.
      { source: "/verify", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
      // An old or no-JavaScript /signup?email= link: never send the full address to another site.
      { source: "/signup", headers: [{ key: "Referrer-Policy", value: "same-origin" }] },
      // The share-permission link carries a one-time code after #, same as /verify.
      { source: "/share-ok", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
      // /admin sets same-origin itself, but these config headers replace a route's own, so say it here too.
      { source: "/admin/:path*", headers: [{ key: "Referrer-Policy", value: "same-origin" }] },
    ];
  },
};

export default nextConfig;
