import Link from "next/link";
import { cacheLife } from "next/cache";
import { site } from "@/config/site";

const isExternal = (href: string) => /^https?:\/\//.test(href);

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong";

const resources = [
  { label: "careers", href: site.links.careers },
  { label: "terms", href: site.links.terms },
  { label: "privacy", href: site.links.privacy },
  { label: "cookies", href: site.links.cookies },
] as const;

// Cache Components forbids `new Date()` in the prerendered shell; a cached scope is allowed.
async function CurrentYear() {
  "use cache";
  cacheLife("days");
  return <>{new Date().getFullYear()}</>;
}

function FooterLink({ href, children }: { href: string; children: string }) {
  const className = `rounded-sm text-bestie-ink-soft hover:text-bestie-ink hover:underline underline-offset-4 ${focusRing}`;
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
    <footer className="border-t border-bestie-ink/10 px-4 pt-16 pb-10 sm:px-6">
      <div className="mx-auto grid max-w-5xl gap-10 sm:grid-cols-[1fr_auto_auto] sm:gap-16">
        <div>
          <p className="font-display text-3xl font-semibold text-bestie-ink lowercase">{site.brand}</p>
          <p className="mt-1 font-hand text-xl text-bestie-ink-soft">{site.tagline}</p>
        </div>

        <nav aria-labelledby="footer-resources">
          <h2 id="footer-resources" className="text-sm font-semibold tracking-wide text-bestie-ink lowercase">
            resources
          </h2>
          <ul role="list" className="mt-3 space-y-2 text-sm">
            {resources.map((r) => (
              <li key={r.label}>
                <FooterLink href={r.href}>{r.label}</FooterLink>
              </li>
            ))}
          </ul>
        </nav>

        <div>
          <h2 className="text-sm font-semibold tracking-wide text-bestie-ink lowercase">contact</h2>
          <p className="mt-3 text-sm">
            <a
              href={`mailto:${site.legal.email}`}
              className={`rounded-sm text-bestie-ink-soft hover:text-bestie-ink hover:underline underline-offset-4 ${focusRing}`}
            >
              {site.legal.email}
            </a>
          </p>
        </div>
      </div>

      <p className="mx-auto mt-12 max-w-5xl text-xs text-bestie-ink-soft">
        © <CurrentYear /> {site.legal.entity}. {site.name} is operated by {site.legal.entity}.
      </p>
    </footer>
  );
}
