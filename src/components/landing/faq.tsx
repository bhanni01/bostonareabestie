import { faq } from "@/content/landing";
import { SectionHeading } from "./section-heading";

function faqJsonLd(): string {
  const data = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.items.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
  // Escape "<" so no string can close the script tag early.
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function Faq() {
  return (
    <section
      id="faq"
      aria-labelledby="faq-heading"
      className="scroll-mt-20 px-4 py-20 sm:px-6 sm:py-28"
    >
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: faqJsonLd() }} />

      <SectionHeading id="faq-heading">{faq.heading}</SectionHeading>

      <div className="mx-auto mt-10 flex max-w-2xl flex-col gap-3 sm:mt-12">
        {faq.items.map((item) => (
          <details
            key={item.q}
            className="group rounded-2xl border border-bestie-ink/10 bg-bestie-paper/80 shadow-[0_6px_16px_-12px_rgb(74_22_34/0.4)] open:bg-bestie-paper"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-2xl px-5 py-4 text-left font-display text-lg font-semibold text-bestie-ink lowercase focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong sm:px-6 sm:py-5 sm:text-xl [&::-webkit-details-marker]:hidden">
              <span>{item.q}</span>
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="size-5 shrink-0 text-bestie-ink-soft motion-safe:transition-transform motion-safe:duration-200 group-open:rotate-180"
              >
                <path d="M5 7.5 10 12.5 15 7.5" />
              </svg>
            </summary>
            <p className="px-5 pb-5 text-base leading-relaxed text-pretty text-bestie-ink-soft sm:px-6">
              {item.a}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}
