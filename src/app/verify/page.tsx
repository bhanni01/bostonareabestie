import type { Metadata } from "next";
import Link from "next/link";
import { VerifyPanel } from "@/components/verify/verify-panel";
import { site } from "@/config/site";
import { verifyPage } from "@/content/landing";

// GET /verify#token=… only renders a button. It never touches the token store: mail
// scanners (Outlook Safe Links and friends) fetch every link in an email, and a GET that
// consumed the token would verify, or burn, the link before the person saw it. The button
// POSTs to /api/verify. The token sits in the URL fragment, which no server ever receives, so
// this page is fully static and the token can't end up in its HTML, a cache or request logs.
// Older `?token=` links still work: VerifyPanel reads both in the browser.
// Referrer-Policy: no-referrer for this path is set in next.config.ts.

export const metadata: Metadata = {
  title: `${verifyPage.title} · ${site.name}`,
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  alternates: { canonical: "/verify" },
};

export default function VerifyPage() {
  return (
    <>
      <header className="mx-auto flex h-16 max-w-6xl items-center px-4 sm:h-20 sm:px-6">
        <Link
          href="/"
          aria-label={`${site.name} home`}
          className="rounded-md font-display text-2xl font-semibold tracking-tight text-bestie-ink lowercase focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-bestie-ink sm:text-3xl"
          style={{ fontVariationSettings: '"SOFT" 100, "WONK" 1' }}
        >
          {site.brand}
        </Link>
      </header>
      <main id="main" className="mx-auto max-w-xl px-4 pb-20 pt-6 sm:px-6 sm:pt-12">
        <VerifyPanel />
      </main>
    </>
  );
}
