import Link from "next/link";
import { LogoMark } from "@/components/brand/logo-mark";
import { site } from "@/config/site";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-bestie-accent-strong";

export function SiteHeader() {
  return (
    <header className="site-header border-b border-bestie-ink/12 bg-bestie-paper">
      <div className="mx-auto flex h-16 max-w-[1296px] items-center px-4 sm:px-6 lg:px-12">
        <Link
          href="/"
          className={`flex items-center gap-2 rounded-sm text-xl font-semibold tracking-[-0.01em] text-bestie-ink lowercase ${focusRing}`}
        >
          <LogoMark size={26} />
          {site.name}
        </Link>
      </div>
    </header>
  );
}
