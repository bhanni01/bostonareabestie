import Link from "next/link";
import { breadcrumbLd, type Crumb } from "@/lib/seo";
import { JsonLd } from "./json-ld";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong";

/** The trail above a page's heading (home › careers › growth), plus the same trail as BreadcrumbList data. */
export function Breadcrumbs({ crumbs, className = "" }: { crumbs: readonly Crumb[]; className?: string }) {
  return (
    <>
      <nav aria-label="breadcrumb" className={className}>
        <ol role="list" className="flex flex-wrap items-center gap-x-2 text-sm text-bestie-ink-soft lowercase">
          {crumbs.map((c, i) => {
            const last = i === crumbs.length - 1;
            return (
              <li key={c.path} className="flex items-center gap-x-2">
                {last ? (
                  <span aria-current="page" className="text-bestie-ink">
                    {c.name}
                  </span>
                ) : (
                  <>
                    <Link href={c.path} className={`rounded-sm underline-offset-4 hover:text-bestie-ink hover:underline ${focusRing}`}>
                      {c.name}
                    </Link>
                    <span aria-hidden="true">›</span>
                  </>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      <JsonLd data={breadcrumbLd(crumbs)} />
    </>
  );
}
