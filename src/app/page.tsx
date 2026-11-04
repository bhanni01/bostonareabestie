import type { Metadata } from "next";
import { Hero } from "@/components/landing/hero";
import { SiteFooter } from "@/components/landing/site-footer";
import { site } from "@/config/site";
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
    <div className={`${sourceSerif.className} flex min-h-svh flex-col bg-bestie-paper`}>
      <main id="main" className="flex flex-1 flex-col">
        <Hero />
      </main>
      <SiteFooter />
    </div>
  );
}
