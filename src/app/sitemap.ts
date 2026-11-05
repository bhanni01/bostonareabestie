import type { MetadataRoute } from "next";
import { site } from "@/config/site";
import { roles } from "@/content/careers";

// Every page meant to rank, and nothing private (the signup flow, /verify, /share-ok and /admin stay
// out and are disallowed in robots.ts). lastModified comes from fixed dates in config: `new Date()`
// here would make the route non-deterministic under cacheComponents. Links that point off-site (env
// overrides) are skipped.
export default function sitemap(): MetadataRoute.Sitemap {
  const internal = (href: string) => href.startsWith("/");
  const abs = (href: string) => new URL(href, site.url).toString();
  const updated = site.contentUpdated;

  const pages: MetadataRoute.Sitemap = [
    { url: abs("/"), lastModified: updated, changeFrequency: "weekly", priority: 1 },
  ];
  pages.push({ url: abs(site.links.about), lastModified: updated, changeFrequency: "monthly", priority: 0.6 });
  pages.push({ url: abs(site.links.faq), lastModified: updated, changeFrequency: "monthly", priority: 0.6 });
  if (internal(site.links.careers)) {
    pages.push({ url: abs(site.links.careers), lastModified: updated, changeFrequency: "monthly", priority: 0.5 });
    for (const role of roles) {
      pages.push({
        url: abs(`${site.links.careers}/${role.slug}`),
        lastModified: updated,
        changeFrequency: "monthly",
        priority: 0.4,
      });
    }
  }
  for (const href of [site.links.terms, site.links.privacy, site.links.cookies]) {
    if (internal(href)) {
      pages.push({ url: abs(href), lastModified: site.legal.effectiveDateIso, changeFrequency: "yearly", priority: 0.3 });
    }
  }
  return pages;
}
