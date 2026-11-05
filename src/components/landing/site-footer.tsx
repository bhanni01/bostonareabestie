import Link from "next/link";
import { cacheLife } from "next/cache";
import { site } from "@/config/site";

const isExternal = (href: string) => /^https?:\/\//.test(href);

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong";

const resources = [
  { label: "careers", href: site.links.careers },
  { label: "about", href: site.links.about },
  { label: "faq", href: site.links.faq },
  { label: "terms and conditions", href: site.links.terms },
] as const;

// Cache Components forbids `new Date()` in the prerendered shell; a cached scope is allowed.
async function CurrentYear() {
  "use cache";
  cacheLife("days");
  return <>{new Date().getFullYear()}</>;
}

function FooterLink({ href, children }: { href: string; children: string }) {
  const className = `inline-block rounded-sm py-0.5 text-bestie-ink-soft hover:text-bestie-ink hover:underline underline-offset-4 ${focusRing}`;
  if (isExternal(href)) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

export function SiteFooter() {
  return (
    // One small line: legal links and the operator. Nothing else.
    <footer className="border-t border-bestie-ink/12">
      <div className="flex w-full flex-col gap-2 px-4 py-4 text-sm text-bestie-ink-soft sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-12">
        <p>
          © <CurrentYear /> {site.legal.entity}
        </p>
        <nav aria-label="resources">
          <ul role="list" className="flex flex-wrap gap-x-4 gap-y-1">
            {resources.map((r) => (
              <li key={r.label}>
                <FooterLink href={r.href}>{r.label}</FooterLink>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}
