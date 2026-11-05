import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { SiteFooter } from "@/components/landing/site-footer";
import { SiteHeader } from "@/components/landing/site-header";
import { Breadcrumbs } from "@/components/seo/breadcrumbs";
import { aboutCopy } from "@/content/about";
import { breadcrumbCopy } from "@/content/landing";
import { pageMetadata } from "@/lib/seo";
import { sourceSerif } from "../fonts";

export const metadata: Metadata = pageMetadata({
  title: aboutCopy.title,
  description: aboutCopy.description,
  path: "/about",
});

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong";

function Founder() {
  const f: { heading: string; name: string; bio: string; photo: string; photoAlt: string } = aboutCopy.founder;
  if (!f.name.trim() || !f.bio.trim()) return null;
  return (
    <section className="mt-10">
      <h2 className="text-2xl font-semibold text-bestie-ink">{f.heading}</h2>
      <div className="mt-4 flex items-start gap-4">
        {f.photo ? (
          <Image src={f.photo} alt={f.photoAlt || f.name} width={80} height={80} className="size-20 shrink-0 rounded-full object-cover" />
        ) : null}
        <div>
          <p className="font-semibold text-bestie-ink">{f.name}</p>
          <p className="mt-1 leading-relaxed text-pretty text-bestie-ink-soft">{f.bio}</p>
        </div>
      </div>
    </section>
  );
}

export default function AboutPage() {
  return (
    <div className={`${sourceSerif.className} flex min-h-dvh flex-col bg-bestie-paper`}>
      <SiteHeader />
      <main id="main" className="mx-auto w-full max-w-[46rem] flex-1 px-4 py-12 sm:px-6 sm:py-16">
        <Breadcrumbs
          className="mb-6"
          crumbs={[
            { name: breadcrumbCopy.home, path: "/" },
            { name: aboutCopy.breadcrumb, path: "/about" },
          ]}
        />
        <h1 className="text-[2.5rem] leading-[1.05] font-semibold tracking-[-0.02em] text-balance text-bestie-ink sm:text-5xl">
          {aboutCopy.heading}
        </h1>
        {aboutCopy.sections.map((s) => (
          <section key={s.heading} className="mt-10">
            <h2 className="text-2xl font-semibold text-bestie-ink">{s.heading}</h2>
            {s.body.map((p) => (
              <p key={p} className="mt-3 text-lg leading-relaxed text-pretty text-bestie-ink-soft">
                {p}
              </p>
            ))}
            {"link" in s ? (
              <Link
                href={s.link.href}
                className={`mt-3 inline-block rounded-sm text-bestie-accent-strong underline underline-offset-4 ${focusRing}`}
              >
                {s.link.label}
              </Link>
            ) : null}
          </section>
        ))}
        <Founder />
      </main>
      <SiteFooter />
    </div>
  );
}
