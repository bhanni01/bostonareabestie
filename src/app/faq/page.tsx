import type { Metadata } from "next";
import { SiteFooter } from "@/components/landing/site-footer";
import { SiteHeader } from "@/components/landing/site-header";
import { Breadcrumbs } from "@/components/seo/breadcrumbs";
import { JsonLd } from "@/components/seo/json-ld";
import { faqCopy } from "@/content/faq";
import { breadcrumbCopy } from "@/content/landing";
import { faqLd, pageMetadata } from "@/lib/seo";
import { sourceSerif } from "../fonts";

export const metadata: Metadata = pageMetadata({
  title: faqCopy.title,
  description: faqCopy.description,
  path: "/faq",
});

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong";

// Native <details>, no client JavaScript. Every answer is in the HTML, open or closed.
export default function FaqPage() {
  return (
    <div className={`${sourceSerif.className} flex min-h-dvh flex-col bg-bestie-paper`}>
      <SiteHeader />
      <main id="main" className="mx-auto w-full max-w-[46rem] flex-1 px-4 py-12 sm:px-6 sm:py-16">
        <Breadcrumbs
          className="mb-6"
          crumbs={[
            { name: breadcrumbCopy.home, path: "/" },
            { name: faqCopy.breadcrumb, path: "/faq" },
          ]}
        />
        <h1 className="text-[2.5rem] leading-[1.05] font-semibold tracking-[-0.02em] text-balance text-bestie-ink sm:text-5xl">
          {faqCopy.heading}
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-pretty text-bestie-ink-soft">{faqCopy.intro}</p>

        <div className="mt-10 border-t border-bestie-ink/15">
          {faqCopy.items.map((item) => (
            <details key={item.q} className="group border-b border-bestie-ink/15">
              <summary
                className={`flex cursor-pointer list-none items-baseline justify-between gap-4 rounded-sm py-4 text-xl font-medium text-bestie-ink [&::-webkit-details-marker]:hidden ${focusRing}`}
              >
                <h2 className="text-xl font-medium">{item.q}</h2>
                <span aria-hidden="true" className="text-bestie-ink-soft transition-transform group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="pb-5 leading-relaxed text-pretty text-bestie-ink-soft">{item.a}</p>
            </details>
          ))}
        </div>
      </main>
      <SiteFooter />
      <JsonLd data={faqLd(faqCopy.items)} />
    </div>
  );
}
