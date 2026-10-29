import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { VerifyPanel } from "@/components/verify/verify-panel";
import { site } from "@/config/site";
import { verifyPage } from "@/content/landing";
import { isTokenShape } from "@/lib/verify";

// GET /verify?token=… only renders a button. It never touches the token store: mail
// scanners (Outlook Safe Links and friends) fetch every link in an email, and a GET that
// consumed the token would verify, or burn, the link before the person saw it. The button
// POSTs to /api/verify. Referrer-Policy: no-referrer for this path is set in next.config.ts.

export const metadata: Metadata = {
  title: `${verifyPage.title} · ${site.name}`,
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  alternates: { canonical: "/verify" },
};

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

export default function VerifyPage({ searchParams }: { searchParams: SearchParams }) {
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
        {/* searchParams is request-time data, so it streams behind a fallback. */}
        <Suspense fallback={<PanelSkeleton />}>
          <VerifyGate searchParams={searchParams} />
        </Suspense>
      </main>
    </>
  );
}

/** Passes only "is there a well-formed token" to the client, never the token itself. */
async function VerifyGate({ searchParams }: { searchParams: SearchParams }) {
  const raw = (await searchParams).token;
  const token = Array.isArray(raw) ? raw[0] : raw;
  return <VerifyPanel hasToken={isTokenShape(token)} />;
}

function PanelSkeleton() {
  return (
    <div aria-hidden="true">
      <p className="text-center font-hand text-2xl leading-none text-bestie-accent-strong sm:text-3xl">
        {verifyPage.kicker}
      </p>
      <div className="mx-auto mt-3 h-[clamp(2.5rem,9vw,4.25rem)] w-3/4 animate-pulse rounded-[16px] bg-black/5 motion-reduce:animate-none" />
      <div className="glass-card mt-8 rounded-[32px] p-5 sm:p-7">
        <div className="h-[52px] animate-pulse rounded-[16px] bg-black/5 motion-reduce:animate-none" />
      </div>
    </div>
  );
}
