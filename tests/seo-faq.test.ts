import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sitemap from "@/app/sitemap";
import { faqCopy } from "@/content/faq";
import { DESCRIPTION_MAX, faqLd } from "@/lib/seo";

vi.mock("@/app/fonts", () => ({ sourceSerif: { className: "" }, fraunces: { variable: "" }, hanken: { variable: "" } }));
vi.mock("@/components/landing/site-footer", () => ({ SiteFooter: () => null }));
vi.mock("@/components/landing/site-header", () => ({ SiteHeader: () => null }));

const page = await import("@/app/faq/page");

describe("/faq", () => {
  const html = renderToStaticMarkup(createElement(page.default));

  it("shows every question and answer in the HTML, with one h1", () => {
    expect(html.match(/<h1\b/g)?.length).toBe(1);
    for (const item of faqCopy.items) {
      expect(html).toContain(renderToStaticMarkup(createElement("span", null, item.q)).slice(6, -7));
      expect(html).toContain(renderToStaticMarkup(createElement("span", null, item.a)).slice(6, -7));
    }
  });

  it("FAQPage data says exactly what the page shows", () => {
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]!));
    const faq = blocks.find((b) => b["@type"] === "FAQPage");
    expect(faq).toEqual(faqLd(faqCopy.items));
    expect(faq.mainEntity.map((q: { name: string }) => q.name)).toEqual(faqCopy.items.map((i) => i.q));
    expect(blocks.some((b) => b["@type"] === "BreadcrumbList")).toBe(true);
  });

  it("has its own canonical and a short description, and is in the sitemap", () => {
    expect(page.metadata.alternates?.canonical).toBe("/faq");
    expect(page.metadata.description!.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    expect(sitemap().map((e) => new URL(e.url).pathname)).toContain("/faq");
  });

  it("never promises the phone number is shared", () => {
    const what = faqCopy.items.find((i) => i.q.includes("match see"))!;
    expect(what.a).toContain("never your phone number");
  });
});

describe("footer", () => {
  it("links the faq next to terms and conditions", async () => {
    vi.doUnmock("@/components/landing/site-footer");
    vi.resetModules();
    const src = (await import("node:fs")).readFileSync("src/components/landing/site-footer.tsx", "utf8");
    const faq = src.indexOf('label: "faq"');
    const terms = src.indexOf('label: "terms and conditions"');
    expect(faq).toBeGreaterThan(-1);
    expect(terms - faq).toBeLessThan(80);
  });
});
