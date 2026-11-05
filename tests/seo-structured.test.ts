import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Breadcrumbs } from "@/components/seo/breadcrumbs";
import { matchEmailFooter } from "@/content/email";
import { breadcrumbLd, jsonLdString, organizationLd, websiteLd } from "@/lib/seo";

describe("structured data", () => {
  it("Organization names the site, its logo, email and the company behind it", () => {
    const o = organizationLd();
    expect(o["@type"]).toBe("Organization");
    expect(o.url).toBe("https://bostonareabestie.com/");
    expect(o.logo).toBe("https://bostonareabestie.com/email/logo.png");
    expect(o.email).toBe("hello@bostonareabestie.com");
    expect(o.parentOrganization.name).toBe("AlmaData LLC");
    expect(o.parentOrganization.address.postalCode).toBe("85016");
    // Nothing invented: no ratings, reviews or counts.
    expect(JSON.stringify(o)).not.toMatch(/aggregateRating|review|numberOf|founder/i);
  });

  it("the email footer address still reads the same", () => {
    expect(matchEmailFooter.postalAddress).toBe("4539 N 22nd St, STE N, Phoenix, AZ 85016");
  });

  it("WebSite points at the Organization", () => {
    expect(websiteLd().publisher["@id"]).toBe(organizationLd()["@id"]);
  });

  it("BreadcrumbList numbers absolute URLs from 1", () => {
    const b = breadcrumbLd([{ name: "home", path: "/" }, { name: "careers", path: "/careers" }]);
    expect(b.itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "home", item: "https://bostonareabestie.com/" },
      { "@type": "ListItem", position: 2, name: "careers", item: "https://bostonareabestie.com/careers" },
    ]);
  });

  it("escapes < so page text can't close the script tag", () => {
    const s = jsonLdString({ name: "</script><script>alert(1)</script>" });
    expect(s).not.toContain("<");
    expect(JSON.parse(s).name).toBe("</script><script>alert(1)</script>");
  });

  it("the visible trail and its data say the same thing", () => {
    const crumbs = [
      { name: "home", path: "/" },
      { name: "careers", path: "/careers" },
      { name: "growth", path: "/careers/growth" },
    ];
    const html = renderToStaticMarkup(createElement(Breadcrumbs, { crumbs }));
    expect(html).toContain('aria-label="breadcrumb"');
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/careers"');
    expect(html).toContain('<span aria-current="page"');
    expect(html).not.toContain('href="/careers/growth"');
    const ld = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(html)![1]!);
    expect(ld.itemListElement.map((i: { name: string }) => i.name)).toEqual(["home", "careers", "growth"]);
  });
});
