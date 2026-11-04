import type { Metadata } from "next";
import Link from "next/link";
import { SharePanel } from "@/components/share-ok/share-panel";
import { site } from "@/config/site";
import { shareOkPage } from "@/content/share-ok";

// GET /share-ok#token=… only renders a button. It never touches the token store: mail scanners
// fetch every link in an email, and a GET that consumed the token would say yes for the person.
// The button POSTs to /api/share-ok. The token sits in the URL fragment, which no server ever
// receives, so this page is fully static and the token can't end up in its HTML, a cache or
// request logs. Same pattern as /verify.

export const metadata: Metadata = {
  title: `${shareOkPage.title} · ${site.name}`,
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  alternates: { canonical: "/share-ok" },
};

export default function ShareOkPage() {
  return (
    <>
      <header className="mx-auto flex h-16 max-w-6xl items-center px-4 sm:h-20 sm:px-6">
        <Link
          href="/"
          aria-label={`${site.name} home`}
          className="rounded-md font-display text-2xl font-semibold tracking-tight text-bestie-ink lowercase focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-bestie-ink sm:text-3xl"
        >
          {site.brand}
        </Link>
      </header>
      <main id="main" className="mx-auto max-w-xl px-4 pb-20 pt-6 sm:px-6 sm:pt-12">
        <SharePanel />
      </main>
    </>
  );
}
