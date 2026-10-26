import type { MetadataRoute } from "next";
import { site } from "@/config/site";

// No lastModified: `new Date()` here would make the route non-deterministic
// under cacheComponents. Links that point off-site (env overrides) are skipped.
export default function sitemap(): MetadataRoute.Sitemap {
  const internal = (href: string) => href.startsWith("/");
  const abs = (href: string) => new URL(href, site.url).toString();

  const pages: MetadataRoute.Sitemap = [
    { url: abs("/"), changeFrequency: "weekly", priority: 1 },
  ];
  const secondary = [site.links.careers, site.links.terms, site.links.privacy, site.links.cookies];
  for (const href of secondary) {
    if (internal(href)) pages.push({ url: abs(href), changeFrequency: "yearly", priority: 0.3 });
  }
  return pages;
}
