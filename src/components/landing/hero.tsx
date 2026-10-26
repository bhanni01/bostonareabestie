import { hero } from "@/content/landing";
import { AttributionCapture } from "@/lib/attribution";
import { EmailForm } from "./email-form";
import { ZakimBridge } from "./zakim-bridge";

export function Hero() {
  return (
    // On desktop the hero fills the first screen (minus the sm:h-20 header) and the bridge takes
    // whatever height is left, scaling down to fit, so it is fully visible on load. Phones and
    // tablets have the room already, so there the bridge just follows the form at its natural size.
    <section
      aria-labelledby="hero-heading"
      className="relative flex flex-col overflow-x-clip lg:min-h-[calc(100svh-5rem)]"
    >
      <AttributionCapture />
      <div className="relative mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 pb-6 pt-8 sm:px-6 sm:pt-10 lg:pb-8 short:pt-4 sm:short:pt-5">
        {/*
          No z-index here on purpose: a z-index would make this a stacking context and trap the
          email form's lifted z-index under the keyboard overlay (which is portaled to <body>).
        */}
        <div className="relative mx-auto flex max-w-[600px] flex-col items-center text-center lg:max-w-[640px] xl:max-w-[760px]">
          <p className="font-hand text-2xl leading-none text-bestie-accent-strong sm:text-3xl">
            {hero.kicker}
          </p>
          <h1
            id="hero-heading"
            className="mt-3 font-display text-[clamp(2.75rem,min(10vw,10svh),5.5rem)] font-semibold leading-[0.92] tracking-[-0.03em] text-balance text-bestie-ink lowercase"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 1' }}
          >
            {hero.headline}
          </h1>
          <p className="mt-5 max-w-[34rem] short:mt-3 text-base leading-relaxed text-pretty text-bestie-ink-soft sm:text-lg">
            {hero.pitch}
          </p>

          <div className="mt-7 w-full short:mt-4">
            <EmailForm placement="hero" />
          </div>
          <p className="mt-3 text-sm font-medium tracking-wide text-bestie-ink-soft">
            {hero.microcopy}
          </p>
        </div>

        <div className="relative mx-auto mt-8 aspect-[600/170] w-full max-w-5xl sm:mt-10 short:mt-4 sm:short:mt-5 lg:aspect-auto lg:min-h-[110px] lg:flex-1">
          <ZakimBridge className="absolute inset-0 h-full w-full text-bestie-ink/60" />
        </div>
      </div>
    </section>
  );
}
