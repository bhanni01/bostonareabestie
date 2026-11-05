import { jsonLdString } from "@/lib/seo";

/** One structured data block. Invisible; search engines read it. */
export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(data) }} />;
}
