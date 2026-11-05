import type { Metadata, Viewport } from "next";
import { site } from "@/config/site";
import { a11yCopy } from "@/content/landing";
import { fraunces, hanken } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: `${site.name}: find your bestie in boston`,
  description: site.description,
  applicationName: site.name,
  // Canonical and og:url live on each page; set here they would leak into every route,
  // including the 404.
  openGraph: {
    type: "website",
    siteName: site.name,
    title: `${site.name}: find your bestie in boston`,
    description: site.description,
  },
  // No title/description here: X falls back to og:title / og:description, which pages set.
  twitter: { card: "summary_large_image" },
  // Google Search Console's HTML-tag check. Read at build time; left out when unset.
  ...(process.env.GOOGLE_SITE_VERIFICATION?.trim()
    ? { verification: { google: process.env.GOOGLE_SITE_VERIFICATION.trim() } }
    : {}),
};

export const viewport: Viewport = {
  themeColor: site.themeColor,
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // data-scroll-behavior: globals.css scrolls smoothly for in-page links; this tells Next to
    // jump, not glide, to the top on route changes (like /verify to /all-set).
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${fraunces.variable} ${hanken.variable} antialiased`}
    >
      <body className="min-h-dvh">
        <a
          href="#main"
          className="sr-only rounded-md bg-bestie-ink px-5 py-2 font-semibold text-bestie-paper focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong"
        >
          {a11yCopy.skipLink}
        </a>
        {children}
      </body>
    </html>
  );
}
