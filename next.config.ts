import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

// No nonces: they force every page to render per request, which would throw away the
// static shell that cacheComponents prerenders. 'unsafe-inline' for scripts covers Next's
// inline bootstrap scripts and the FAQ JSON-LD. See
// node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md#without-nonces
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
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

// Every page denies these browser features. /selfie alone gets the camera back (headers() below).
const permissions = "microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()";

// The face-check routes that run the ONNX models. Next traces onnxruntime-node's small binding
// file but not the shared library it loads, so without these includes the deployed function
// crashes with "Library not loaded: libonnxruntime". The narrow file names keep out the CUDA
// libraries that onnxruntime-node's install script can download into the same folder.
const faceModelFiles = [
  "./models/face/*.onnx",
  `./node_modules/onnxruntime-node/bin/napi-v6/${process.platform}/${process.arch}/{onnxruntime_binding.node,libonnxruntime.*}`,
];

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  // No popups or OAuth windows on this site, so nothing needs a cross-origin opener.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: `camera=(), ${permissions}` },
  // Browsers ignore HSTS on plain http (localhost), so it is safe to always send.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  outputFileTracingIncludes: {
    "/api/face-check/photos": faceModelFiles,
    "/api/face-check/selfie": faceModelFiles,
  },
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
      // The live selfie needs the camera, from this origin only. Every other page keeps camera=().
      // The policy sticks to the document that was loaded, so /selfie must be reached by a full
      // page load (the photos panel uses window.location.assign), never a client-side navigation.
      { source: "/selfie", headers: [{ key: "Permissions-Policy", value: `camera=(self), ${permissions}` }] },
    ];
  },
};

export default nextConfig;
