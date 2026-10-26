import type { ReactNode } from "react";
import { hero } from "@/content/landing";
import { AttributionCapture } from "@/lib/attribution";
import { EmailForm } from "./email-form";
import { CannoliScene, EsplanadeScene, Polaroid } from "./polaroid";
import { ZakimBridge } from "./zakim-bridge";

// Illustrated scenes stand in for photos (no real people). Matched by position.
const scenes: Array<(label: string) => ReactNode> = [
  (label) => <CannoliScene label={label} />,
  (label) => <EsplanadeScene label={label} />,
];

// Mobile: a small side-by-side pair above the kicker (no overlap, or the right frame
// covers the left caption). Desktop: flanking the headline,
// hanging into the page margin like the reference.
const placement = [
  "lg:absolute lg:left-2 lg:top-16 xl:-left-6 xl:top-12",
  "mt-5 lg:absolute lg:right-2 lg:top-40 lg:mt-0 xl:-right-6 xl:top-36",
];

export function Hero() {
  return (
    <section aria-labelledby="hero-heading" className="relative overflow-x-clip">
      <AttributionCapture />
      <div className="relative mx-auto max-w-6xl px-4 pb-12 pt-4 sm:px-6 sm:pt-8 lg:pb-20 lg:pt-14">
        <div className="mb-6 flex items-start justify-center gap-3 sm:mb-8 sm:gap-6 lg:contents">
          {hero.polaroids.map((p, i) => (
            <Polaroid
              key={p.caption}
              caption={p.caption}
              tilt={p.tilt}
              className={`relative w-[142px] shrink-0 sm:w-[160px] lg:w-[150px] xl:w-[220px] ${placement[i] ?? ""}`}
            >
              {scenes[i]?.(p.caption)}
            </Polaroid>
          ))}
        </div>

        {/*
          No z-index here on purpose: a z-index would make this a stacking context and trap the
          email form's lifted z-index under the keyboard overlay (which is portaled to <body>).
          Positioned and later in the DOM, it already paints above the polaroids.
        */}
        <div className="relative mx-auto flex max-w-[600px] flex-col items-center text-center lg:max-w-[640px] xl:max-w-[760px]">
          <p className="font-hand text-2xl leading-none text-bestie-accent-strong sm:text-3xl">
            {hero.kicker}
          </p>
          <h1
            id="hero-heading"
            className="mt-3 font-display text-[clamp(2.75rem,10vw,5.5rem)] font-semibold leading-[0.92] tracking-[-0.03em] text-balance text-bestie-ink lowercase"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 1' }}
          >
            {hero.headline}
          </h1>
          <p className="mt-5 max-w-[34rem] text-base leading-relaxed text-pretty text-bestie-ink-soft sm:text-lg">
            {hero.pitch}
          </p>

          <div className="mt-7 w-full">
            <EmailForm placement="hero" />
          </div>
          <p className="mt-3 text-sm font-medium tracking-wide text-bestie-ink-soft">
            {hero.microcopy}
          </p>
        </div>

        <ZakimBridge className="mx-auto mt-10 max-w-3xl text-bestie-ink/60 sm:mt-12" />
      </div>
    </section>
  );
}
