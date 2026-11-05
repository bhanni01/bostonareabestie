import type { Metadata } from "next";
import { site } from "@/config/site";

// Shared <head> tags for every page that should rank: title, description, self-canonical, Open Graph
// and X cards. A page that sets `openGraph` replaces the root one, so the share image is repeated
// here or subpages would lose it.

/** Search results cut descriptions at about 155 characters. */
export const DESCRIPTION_MAX = 155;

/** `text` if it fits, else its whole sentences that fit, else a cut at a word with an ellipsis. */
export function metaDescription(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= DESCRIPTION_MAX) return t;
  const sentences = t.match(/[^.!?]+[.!?]+/g) ?? [];
  let out = "";
  for (const s of sentences) {
    if ((out + s).trim().length > DESCRIPTION_MAX) break;
    out += s;
  }
  if (out.trim()) return out.trim();
  return `${t.slice(0, DESCRIPTION_MAX - 1).replace(/\s+\S*$/, "")}…`;
}

const shareImage = {
  url: "/opengraph-image",
  width: 1200,
  height: 630,
  alt: `${site.name}: find your bestie in boston.`,
};

export function pageMetadata(p: {
  title: string;
  description: string;
  /** Path of this page, like "/careers". Becomes the canonical and og:url. */
  path: string;
  type?: "website" | "article";
}): Metadata {
  const description = metaDescription(p.description);
  return {
    title: p.title,
    description,
    alternates: { canonical: p.path },
    openGraph: {
      type: p.type ?? "website",
      url: p.path,
      siteName: site.name,
      title: p.title,
      description,
      images: [shareImage],
    },
    twitter: { card: "summary_large_image", title: p.title, description, images: [shareImage] },
  };
}

// ---- Structured data (JSON-LD) ------------------------------------------------------------------
// Only what the pages say. No ratings, reviews or counts.

const abs = (path: string) => new URL(path, site.url).toString();

export type Crumb = { name: string; path: string };

/** Who runs the site: the home page's Organization block. */
export function organizationLd() {
  const a = site.legal.address;
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": abs("/#organization"),
    name: site.name,
    url: abs("/"),
    logo: abs("/email/logo.png"),
    email: site.legal.email,
    description: site.description,
    areaServed: { "@type": "City", name: "Boston" },
    parentOrganization: {
      "@type": "Organization",
      name: site.legal.entity,
      address: {
        "@type": "PostalAddress",
        streetAddress: a.street,
        addressLocality: a.city,
        addressRegion: a.region,
        postalCode: a.postalCode,
        addressCountry: a.country,
      },
    },
  };
}

export function websiteLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": abs("/#website"),
    name: site.name,
    url: abs("/"),
    inLanguage: "en-US",
    publisher: { "@id": abs("/#organization") },
  };
}

/** Matches the visible breadcrumb trail. The last crumb is the current page. */
export function breadcrumbLd(crumbs: readonly Crumb[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: abs(c.path),
    })),
  };
}

/** JSON for a <script type="application/ld+json">, with `<` escaped so text can't close the tag. */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/** FAQPage data: the same questions and answers the page shows, word for word. */
export function faqLd(items: ReadonlyArray<{ q: string; a: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((i) => ({
      "@type": "Question",
      name: i.q,
      acceptedAnswer: { "@type": "Answer", text: i.a },
    })),
  };
}
