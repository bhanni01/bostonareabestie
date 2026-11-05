import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter } from "@/components/landing/site-footer";
import { SiteHeader } from "@/components/landing/site-header";
import { Breadcrumbs } from "@/components/seo/breadcrumbs";
import { site } from "@/config/site";
import { pageMetadata } from "@/lib/seo";
import { careersCopy, roles } from "@/content/careers";
import { breadcrumbCopy } from "@/content/landing";
import { sourceSerif } from "../fonts";

export const metadata: Metadata = pageMetadata({
  title: `careers | ${site.name}`,
  description: `Open roles at ${site.name} in Boston: growth and member of technical staff.`,
  path: "/careers",
});

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong";

// Just the list. Each role's full description lives on /careers/[role].
export default function CareersPage() {
  return (
    <div className={`${sourceSerif.className} flex min-h-dvh flex-col bg-bestie-paper`}>
      <SiteHeader />
      <main id="main" className="mx-auto w-full max-w-[46rem] flex-1 px-4 py-12 sm:px-6 sm:py-16">
        <Breadcrumbs
          className="mb-6"
          crumbs={[
            { name: breadcrumbCopy.home, path: "/" },
            { name: careersCopy.breadcrumb, path: "/careers" },
          ]}
        />
        <h1 className="text-[2.5rem] leading-[1.05] font-semibold tracking-[-0.02em] text-balance text-bestie-ink sm:text-5xl">
          {careersCopy.heading}
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-pretty text-bestie-ink-soft">{careersCopy.intro}</p>

        <h2 className="mt-12 text-2xl font-semibold text-bestie-ink">{careersCopy.rolesHeading}</h2>
        <ul role="list" className="mt-4 border-t border-bestie-ink/15">
          {roles.map((role) => (
            <li key={role.slug} className="border-b border-bestie-ink/15">
              <Link
                href={`/careers/${role.slug}`}
                className={`group flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-sm py-4 ${focusRing}`}
              >
                <span className="text-xl font-medium text-bestie-ink underline-offset-4 group-hover:underline">{role.title}</span>
                <span className="text-bestie-ink-soft">
                  {role.location} · {role.type}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </main>
      <SiteFooter />
    </div>
  );
}
