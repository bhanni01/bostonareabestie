"use client";

// Whole header is a client component: it is tiny, and the join button needs
// a click handler. Keeps us inside the files this feature owns.

import Link from "next/link";
import { site } from "@/config/site";

const HERO_INPUT_ID = "hero-email";

function focusHeroEmail() {
  const input = document.getElementById(HERO_INPUT_ID);
  if (!(input instanceof HTMLInputElement)) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  input.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
  input.focus({ preventScroll: true });
}

export function SiteHeader() {
  return (
    <header className="relative">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:h-20 sm:px-6">
        <Link
          href="/"
          aria-label={`${site.name} home`}
          className="rounded-md font-display text-2xl font-semibold tracking-tight text-bestie-ink lowercase focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-bestie-ink sm:text-3xl"
          style={{ fontVariationSettings: '"SOFT" 100, "WONK" 1' }}
        >
          {site.brand}
        </Link>
        <button
          type="button"
          onClick={focusHeroEmail}
          aria-controls={HERO_INPUT_ID}
          className="rounded-full bg-bestie-ink px-5 py-2 text-sm font-bold text-bestie-paper shadow-sm transition hover:bg-bestie-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-ink active:scale-95 motion-reduce:transition-none sm:px-6 sm:text-base"
        >
          join
        </button>
      </div>
    </header>
  );
}
