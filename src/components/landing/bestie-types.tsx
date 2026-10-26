import { bestieTypes } from "@/content/landing";
import { SectionHeading } from "./section-heading";

const chipClass =
  "inline-flex items-center whitespace-nowrap rounded-full border border-bestie-ink/10 bg-bestie-paper px-4 py-2 text-sm font-medium text-bestie-ink shadow-[0_6px_14px_-8px_rgb(74_22_34/0.35)] sm:px-5 sm:py-2.5 sm:text-base";

// Keyframes live with the only component that uses them. React 19 hoists and dedupes this.
const marqueeCss = `@keyframes bestie-marquee{from{transform:translateX(0)}to{transform:translateX(-50%)}}`;

export function BestieTypes() {
  const items = bestieTypes.items;

  return (
    <section aria-labelledby="bestie-types-heading" className="px-4 py-20 sm:px-6 sm:py-28">
      <style href="bestie-marquee" precedence="default">
        {marqueeCss}
      </style>

      <SectionHeading id="bestie-types-heading">{bestieTypes.heading}</SectionHeading>

      {/*
        The real list. Always in the accessibility tree. Visible on small screens and for
        anyone who prefers reduced motion; visually replaced by the marquee on wide screens.
      */}
      <ul
        role="list"
        className="mx-auto mt-10 flex max-w-4xl flex-wrap justify-center gap-3 sm:mt-12 motion-safe:lg:sr-only"
      >
        {items.map((item) => (
          <li key={item} className={chipClass}>
            {item}
          </li>
        ))}
      </ul>

      {/* Decorative marquee: wide screens + motion allowed only. Hidden from assistive tech. */}
      <div
        aria-hidden="true"
        className="mt-12 hidden overflow-hidden py-3 [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)] motion-safe:lg:block"
      >
        <div className="flex w-max animate-[bestie-marquee_70s_linear_infinite] hover:[animation-play-state:paused]">
          {[0, 1].map((copy) => (
            <ul key={copy} className="flex shrink-0 gap-3 pr-3">
              {items.map((item, i) => (
                <li
                  key={item}
                  className={`${chipClass} ${i % 2 === 0 ? "-rotate-1" : "rotate-1"}`}
                >
                  {item}
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>
    </section>
  );
}
