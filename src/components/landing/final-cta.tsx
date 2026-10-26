import { finalCta, hero } from "@/content/landing";
import { EmailForm } from "./email-form";
import { SectionHeading } from "./section-heading";

export function FinalCta() {
  return (
    <section
      aria-labelledby="final-cta-heading"
      className="bg-bestie-bg-deep/50 px-4 py-20 sm:px-6 sm:py-28"
    >
      <SectionHeading id="final-cta-heading">{finalCta.heading}</SectionHeading>
      <div className="mx-auto mt-10 w-full max-w-md">
        <EmailForm placement="bottom" />
        <p className="mt-4 text-center text-sm text-bestie-ink-soft">{hero.microcopy}</p>
      </div>
    </section>
  );
}
