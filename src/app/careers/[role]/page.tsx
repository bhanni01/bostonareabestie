import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteFooter } from "@/components/landing/site-footer";
import { SiteHeader } from "@/components/landing/site-header";
import { Breadcrumbs } from "@/components/seo/breadcrumbs";
import { site } from "@/config/site";
import { pageMetadata } from "@/lib/seo";
import { careersCopy, roles } from "@/content/careers";
import { breadcrumbCopy } from "@/content/landing";
import { sourceSerif } from "../../fonts";

type Props = { params: Promise<{ role: string }> };

const findRole = (slug: string) => roles.find((r) => r.slug === slug);

export function generateStaticParams(): { role: string }[] {
  return roles.map((r) => ({ role: r.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const role = findRole((await params).role);
  if (!role) return {};
  const title = `${role.title} | careers | ${site.name}`;
  return pageMetadata({ title, description: role.summary, path: `/careers/${role.slug}`, type: "article" });
}

// Same as /legal/[doc]: unknown roles need a real 404 before any HTML streams. Known roles are
// prerendered by generateStaticParams.
export const instant = false;

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong";

export default async function RolePage({ params }: Props) {
  const role = findRole((await params).role);
  if (!role) notFound();

  return (
    <div className={`${sourceSerif.className} flex min-h-dvh flex-col bg-bestie-paper`}>
      <SiteHeader />
      <main id="main" className="mx-auto w-full max-w-[46rem] flex-1 px-4 py-12 sm:px-6 sm:py-16">
        <Breadcrumbs
          crumbs={[
            { name: breadcrumbCopy.home, path: "/" },
            { name: careersCopy.breadcrumb, path: "/careers" },
            { name: role.title, path: `/careers/${role.slug}` },
          ]}
        />
        <h1 className="mt-6 text-[2.5rem] leading-[1.05] font-semibold tracking-[-0.02em] text-balance text-bestie-ink sm:text-5xl">
          {role.title}
        </h1>
        <p className="mt-2 text-bestie-ink-soft">
          {role.location} · {role.type}
        </p>
        <p className="mt-6 text-lg leading-relaxed text-pretty text-bestie-ink">{role.summary}</p>

        {role.sections.map((s) => (
          <section key={s.heading} className="mt-10">
            <h2 className="text-xl font-semibold text-bestie-ink">{s.heading}</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 leading-relaxed text-bestie-ink-soft marker:text-bestie-ink/40">
              {s.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </section>
        ))}

        <section aria-labelledby="apply-heading" className="mt-12 border-t border-bestie-ink/15 pt-10">
          <h2 id="apply-heading" className="text-xl font-semibold text-bestie-ink">
            {careersCopy.applyHeading}
          </h2>
          <p className="mt-3 leading-relaxed text-bestie-ink-soft">{careersCopy.apply}</p>
          <p className="mt-3 leading-relaxed text-bestie-ink-soft">{careersCopy.pay}</p>
          <a
            href={`mailto:${site.legal.email}?subject=${encodeURIComponent(`application: ${role.title}`)}`}
            className={`mt-6 inline-flex rounded-[6px] bg-bestie-accent-strong px-5 py-3 font-semibold text-white hover:bg-bestie-accent-strong/90 ${focusRing}`}
          >
            {careersCopy.applyCta}
          </a>
          <p className="mt-8 text-sm leading-relaxed text-bestie-ink-soft">{careersCopy.equal}</p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
