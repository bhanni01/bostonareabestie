import Link from "next/link";
import type { ReactNode } from "react";
import { site } from "@/config/site";

/** Header and main column shared by /photos and /selfie, matching /verify. */
export function FaceCheckShell({ children }: { children: ReactNode }) {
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
        {children}
      </main>
    </>
  );
}
