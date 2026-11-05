import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sitemap from "@/app/sitemap";
import { aboutCopy } from "@/content/about";
import { DESCRIPTION_MAX } from "@/lib/seo";

vi.mock("@/app/fonts", () => ({ sourceSerif: { className: "" }, fraunces: { variable: "" }, hanken: { variable: "" } }));
vi.mock("@/components/landing/site-footer", () => ({ SiteFooter: () => null }));
vi.mock("@/components/landing/site-header", () => ({ SiteHeader: () => null }));

const page = await import("@/app/about/page");

describe("/about", () => {
  const html = renderToStaticMarkup(createElement(page.default));

  it("has one h1, a breadcrumb, the company and its address, and links the privacy policy", () => {
    expect(html.match(/<h1\b/g)?.length).toBe(1);
    expect(html).toContain('aria-label="breadcrumb"');
    expect(html).toContain("AlmaData LLC, 4539 N 22nd St, STE N, Phoenix, AZ 85016");
    expect(html).toContain('href="/legal/privacy"');
  });

  it("shows no founder section while the bio is empty", () => {
    expect(aboutCopy.founder.name).toBe("");
    expect(html).not.toContain(aboutCopy.founder.heading);
  });

  it("says the phone number is never shared", () => {
    expect(html).toContain("never your phone number");
  });

  it("has its own canonical and a short description, and is in the sitemap", () => {
    expect(page.metadata.alternates?.canonical).toBe("/about");
    expect(page.metadata.description!.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    expect(sitemap().map((e) => new URL(e.url).pathname)).toContain("/about");
  });
});
