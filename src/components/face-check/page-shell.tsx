import Link from "next/link";
import type { ReactNode } from "react";
import { hanken } from "@/app/fonts";
import { site } from "@/config/site";
import { chatCopy } from "@/content/signup";

/**
 * The page around /photos and /selfie, matching the /signup chat: the panel is a phone-sized card
 * (full screen on phones), with the wordmark beside it on wide screens.
 */
export function FaceCheckShell({ children }: { children: ReactNode }) {
  return (
    <main id="main" className={`${hanken.variable} sm:flex sm:min-h-dvh sm:items-center sm:justify-center sm:p-6`}>
      <Link
        href="/"
        className="absolute top-8 left-10 hidden rounded-md font-display text-2xl font-semibold tracking-tight text-bestie-ink lowercase focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-bestie-ink lg:block"
        style={{ fontVariationSettings: '"SOFT" 100, "WONK" 1' }}
      >
        {site.name}
      </Link>
      <p className="absolute top-9 right-10 hidden text-sm font-semibold text-bestie-ink-soft lg:block">
        {chatCopy.desktopTagline}
      </p>
      {children}
    </main>
  );
}
