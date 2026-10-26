import type { Metadata } from "next";
import Link from "next/link";
import { site } from "@/config/site";
import { notFoundPage } from "@/content/landing";

export const metadata: Metadata = {
  // Next already adds <meta name="robots" content="noindex"> to 404 responses.
  title: `${notFoundPage.title} · ${site.name}`,
};

export default function NotFound() {
  return (
    <main id="main" className="grid min-h-dvh place-items-center px-4 py-16 sm:px-6">
      <div className="max-w-md text-center">
        <p
          aria-hidden="true"
          className="mx-auto grid size-28 -rotate-6 place-items-center rounded-full bg-bestie-accent font-display text-4xl font-bold text-bestie-ink shadow-[0_10px_20px_-10px_rgb(74_22_34/0.5)]"
        >
          {notFoundPage.badge}
        </p>
        <h1 className="mt-8 font-display text-4xl font-semibold tracking-tight text-balance text-bestie-ink lowercase sm:text-5xl">
          {notFoundPage.heading}
        </h1>
        <p className="mt-4 font-hand text-2xl text-bestie-ink-soft">
          {notFoundPage.body}
        </p>
        <Link
          href="/"
          className="mt-8 inline-flex rounded-full bg-bestie-ink px-6 py-3 font-semibold text-bestie-paper hover:bg-bestie-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong"
        >
          {notFoundPage.homeLabel}
        </Link>
      </div>
    </main>
  );
}
