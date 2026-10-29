import type { Metadata } from "next";
import Link from "next/link";
import { ResendForm } from "@/components/verify/resend-form";
import { site } from "@/config/site";
import { welcomePage } from "@/content/landing";

export const metadata: Metadata = {
  title: `${welcomePage.title} · ${site.name}`,
  robots: { index: false, follow: false },
  alternates: { canonical: "/welcome" },
};

export default function WelcomePage() {
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-4 py-16 sm:px-6">
      <p className="text-center font-hand text-2xl leading-none text-bestie-accent-strong sm:text-3xl">
        {site.name.toLowerCase()}
      </p>
      <h1
        className="mt-3 text-center font-display text-[clamp(2.75rem,10vw,4.5rem)] font-semibold leading-[0.92] tracking-[-0.03em] text-bestie-ink lowercase"
        style={{ fontVariationSettings: '"SOFT" 100, "WONK" 1' }}
      >
        {welcomePage.heading}
      </h1>
      <p className="mx-auto mt-4 max-w-md text-center text-base leading-relaxed text-pretty text-bestie-ink-soft sm:text-lg">
        {welcomePage.intro}
      </p>

      <ol className="glass-card mt-8 flex flex-col gap-5 rounded-[32px] p-5 sm:p-7">
        {welcomePage.steps.map((step, i) => (
          <li key={step.title} className="flex gap-4">
            <span
              aria-hidden="true"
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-bestie-ink font-display text-lg font-semibold text-bestie-paper"
            >
              {i + 1}
            </span>
            <div>
              <h2 className="font-bold text-bestie-ink">{step.title}</h2>
              <p className="mt-1 leading-relaxed text-bestie-ink-soft">{step.body}</p>
            </div>
          </li>
        ))}
      </ol>

      <section aria-labelledby="resend-heading" className="glass-card mt-6 rounded-[32px] p-5 sm:p-7">
        <h2 id="resend-heading" className="font-bold text-bestie-ink">
          {welcomePage.resendHeading}
        </h2>
        <p className="mt-1 mb-4 leading-relaxed text-bestie-ink-soft">{welcomePage.resendBody}</p>
        <ResendForm />
      </section>

      <div className="mt-8 text-center">
        <Link
          href="/"
          className="inline-flex h-[46px] items-center rounded-full bg-bestie-ink px-6 font-bold text-bestie-paper transition hover:bg-bestie-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-ink motion-reduce:transition-none"
        >
          {welcomePage.homeLabel}
        </Link>
      </div>
    </main>
  );
}
