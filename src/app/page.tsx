import type { Metadata } from "next";
import { Hero } from "@/components/landing/hero";
import { SiteFooter } from "@/components/landing/site-footer";
import { JsonLd } from "@/components/seo/json-ld";
import { site } from "@/config/site";
import { organizationLd, websiteLd } from "@/lib/seo";
import { sourceSerif } from "./fonts";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "/",
    siteName: site.name,
    title: `${site.name}: find your bestie in boston`,
    description: site.description,
  },
};

export default function Home() {
  return (
    // One font for the whole landing (docs/design/SIMPLE.md). Set here, not on <html>, so other
    // routes keep their own fonts and never preload this one.
    <div className={`${sourceSerif.className} bg-bestie-paper`}>
      <main id="main">
        <Hero />
      </main>
      <SiteFooter />
      <JsonLd data={organizationLd()} />
      <JsonLd data={websiteLd()} />
    </div>
  );
}
