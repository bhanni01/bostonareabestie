import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/seo/breadcrumbs";
import { site } from "@/config/site";
import { pageMetadata } from "@/lib/seo";
import { legalDocs, type LegalBlock, type LegalSlug } from "@/content/legal";
import { breadcrumbCopy } from "@/content/landing";

const isDocSlug = (value: string): value is LegalSlug => Object.hasOwn(legalDocs, value);

type Props = { params: Promise<{ doc: string }> };

const otherDocs: { slug: LegalSlug; href: string }[] = [
  { slug: "terms", href: site.links.terms },
  { slug: "privacy", href: site.links.privacy },
  { slug: "cookies", href: site.links.cookies },
];

const linkClass =
  "rounded-sm font-medium text-bestie-accent-strong underline underline-offset-4 hover:text-bestie-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong";

export function generateStaticParams(): { doc: LegalSlug }[] {
  return (Object.keys(legalDocs) as LegalSlug[]).map((doc) => ({ doc }));
}

// Cache Components is on, so `dynamicParams = false` is not allowed.
// Unknown slugs render on request and hit notFound() instead.

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { doc } = await params;
  if (!isDocSlug(doc)) return {};
  const { title, summary } = legalDocs[doc];
  return pageMetadata({ title: `${title} | ${site.name}`, description: summary, path: `/legal/${doc}`, type: "article" });
}

// Blocking on purpose: unknown slugs must answer with a real 404 status, which needs
// notFound() before any HTML streams. Known slugs are fully prerendered (generateStaticParams),
// so navigations to them are instant anyway. Without this, partialPrefetching flags the
// params read outside <Suspense> in dev. See route-segment-config/instant.md.
export const instant = false;

function Block({ block }: { block: LegalBlock }) {
  if (typeof block === "string") {
    return <p className="mt-3 leading-relaxed text-pretty text-bestie-ink-soft">{block}</p>;
  }
  return (
    <ul className="mt-3 list-disc space-y-2 pl-5 leading-relaxed text-bestie-ink-soft marker:text-bestie-accent-strong">
      {block.list.map((item) => (
        <li key={item} className="text-pretty">
          {item}
        </li>
      ))}
    </ul>
  );
}

export default async function LegalPage({ params }: Props) {
  const { doc } = await params;
  if (!isDocSlug(doc)) notFound();
  const { title, summary, intro, sections } = legalDocs[doc];

  return (
    <div className="px-4 py-10 sm:px-6 sm:py-16">
      <header className="mx-auto max-w-3xl">
        <Link
          href="/"
          className="rounded-sm font-display text-xl font-semibold text-bestie-ink lowercase underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong"
        >
          ← {site.brand}
        </Link>
      </header>

      <main
        id="main"
        className="mx-auto mt-10 max-w-3xl rounded-3xl bg-bestie-paper px-5 py-10 shadow-sm sm:px-10 sm:py-14"
      >
        <article>
          <Breadcrumbs
            className="mb-6"
            crumbs={[
              { name: breadcrumbCopy.home, path: "/" },
              { name: title, path: `/legal/${doc}` },
            ]}
          />
          <h1 className="font-display text-4xl font-semibold tracking-tight text-bestie-ink lowercase sm:text-5xl">
            {title}
          </h1>
          <p className="mt-3 text-bestie-ink-soft">{summary}</p>
          <p className="mt-2 text-sm font-medium text-bestie-ink">
            Effective {site.legal.effectiveDate} · {site.legal.entity}
          </p>

          {intro.map((block, i) => (
            <Block key={i} block={block} />
          ))}

          <nav
            aria-labelledby="toc-heading"
            className="mt-8 rounded-2xl bg-bestie-bg/60 px-5 py-4 sm:px-6"
          >
            <h2 id="toc-heading" className="text-sm font-semibold tracking-wide text-bestie-ink lowercase">
              on this page
            </h2>
            <ol className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              {sections.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className={linkClass}>
                    {s.heading}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          {sections.map((section) => (
            <section key={section.id} id={section.id} aria-labelledby={`${section.id}-heading`} className="mt-10 scroll-mt-6">
              <h2
                id={`${section.id}-heading`}
                className="font-display text-2xl font-semibold text-bestie-ink lowercase"
              >
                {section.heading}
              </h2>
              {section.blocks.map((block, i) => (
                <Block key={i} block={block} />
              ))}
            </section>
          ))}

          <footer className="mt-12 border-t border-bestie-ink/10 pt-6 text-sm text-bestie-ink-soft">
            <p>
              Contact:{" "}
              <a href={`mailto:${site.legal.email}`} className={linkClass}>
                {site.legal.email}
              </a>
            </p>
            <p className="mt-2">
              Also see:{" "}
              {otherDocs
                .filter((d) => d.slug !== doc)
                .map((d, i) => (
                  <span key={d.slug}>
                    {i > 0 && " · "}
                    <Link href={d.href} className={linkClass}>
                      {legalDocs[d.slug].title}
                    </Link>
                  </span>
                ))}
            </p>
          </footer>
        </article>
      </main>
    </div>
  );
}
