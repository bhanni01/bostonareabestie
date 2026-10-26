import { howItWorks } from "@/content/landing";
import { SectionHeading } from "./section-heading";

const tilts = ["-rotate-6", "rotate-3", "-rotate-2"] as const;

export function HowItWorks() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="scroll-mt-20 bg-bestie-bg-deep/50 px-4 py-20 sm:px-6 sm:py-28"
    >
      <SectionHeading id="how-it-works-heading">{howItWorks.heading}</SectionHeading>

      <ol
        role="list"
        className="mx-auto mt-12 grid max-w-5xl gap-12 sm:mt-16 md:grid-cols-3 md:gap-8 lg:gap-12"
      >
        {howItWorks.steps.map((step, i) => (
          <li key={step.title} className="flex flex-col items-center text-center">
            {/* Sticker numeral. The <ol> already announces position, so this is decorative. */}
            <div
              aria-hidden="true"
              className={`relative grid size-24 place-items-center rounded-full bg-bestie-accent shadow-[0_10px_20px_-10px_rgb(46_26_79/0.5)] sm:size-28 ${tilts[i % tilts.length]}`}
            >
              <span className="absolute inset-1.5 rounded-full border-2 border-dashed border-bestie-paper/80" />
              <span className="font-display text-5xl leading-none font-bold text-bestie-ink sm:text-6xl">
                {i + 1}
              </span>
            </div>
            <h3 className="mt-6 max-w-xs font-display text-xl leading-snug font-semibold text-balance text-bestie-ink lowercase sm:text-2xl">
              {step.title}
            </h3>
            <p className="mt-3 max-w-xs text-base leading-relaxed text-pretty text-bestie-ink-soft">
              {step.body}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}
