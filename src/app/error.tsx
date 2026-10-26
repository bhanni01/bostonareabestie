"use client"; // Error boundaries must be Client Components.

import Link from "next/link";
import { useEffect } from "react";
import { errorPage } from "@/content/landing";

export default function ErrorBoundary({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    // Production server errors only carry a digest; it matches the server log line.
    const digest = error instanceof Error && "digest" in error ? String(error.digest) : undefined;
    console.error("app_error", digest ?? "");
  }, [error]);

  return (
    <main id="main" className="grid min-h-dvh place-items-center px-4 py-16 sm:px-6">
      <div className="max-w-md text-center">
        <p className="font-hand text-2xl text-bestie-accent-strong">{errorPage.kicker}</p>
        <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight text-balance text-bestie-ink lowercase sm:text-5xl">
          {errorPage.heading}
        </h1>
        <p className="mt-4 leading-relaxed text-pretty text-bestie-ink-soft">{errorPage.body}</p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => retry()}
            className="inline-flex h-[46px] items-center rounded-full bg-bestie-ink px-6 font-bold text-bestie-paper hover:bg-bestie-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong"
          >
            {errorPage.retryLabel}
          </button>
          <Link
            href="/"
            className="inline-flex h-[46px] items-center rounded-full px-6 font-bold text-bestie-ink underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong"
          >
            {errorPage.homeLabel}
          </Link>
        </div>
      </div>
    </main>
  );
}
