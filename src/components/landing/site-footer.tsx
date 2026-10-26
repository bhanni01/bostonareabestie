import Link from "next/link";
import { cacheLife } from "next/cache";
import type { ComponentType, SVGProps } from "react";
import { site } from "@/config/site";
import { InstagramIcon, TiktokIcon, XIcon } from "./social-icons";

const isExternal = (href: string) => /^https?:\/\//.test(href);

// No radius here: each caller sets its own (rounded-sm for text links, rounded-full for icons).
const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bestie-accent-strong";

const resources = [
  { label: "careers", href: site.links.careers },
  { label: "terms", href: site.links.terms },
  { label: "privacy", href: site.links.privacy },
  { label: "cookies", href: site.links.cookies },
] as const;

const socials: { label: string; href: string; Icon: ComponentType<SVGProps<SVGSVGElement>> }[] = [
  { label: "instagram", href: site.social.instagram, Icon: InstagramIcon },
  { label: "tiktok", href: site.social.tiktok, Icon: TiktokIcon },
  { label: "x", href: site.social.x, Icon: XIcon },
];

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
          <h2 className="text-sm font-semibold tracking-wide text-bestie-ink lowercase">follow</h2>
          <ul role="list" className="mt-3 flex gap-2">
            {socials.map(({ label, href, Icon }) => (
              <li key={label}>
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${site.name} on ${label === "x" ? "X" : label}`}
                  className={`grid size-11 place-items-center rounded-full bg-bestie-paper text-bestie-ink shadow-sm hover:bg-bestie-accent motion-safe:transition-colors ${focusRing}`}
                >
                  <Icon className="size-5" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <p className="mx-auto mt-12 max-w-5xl text-xs text-bestie-ink-soft">
        © {site.name} <CurrentYear />
      </p>
    </footer>
  );
}
