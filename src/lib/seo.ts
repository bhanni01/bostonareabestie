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
