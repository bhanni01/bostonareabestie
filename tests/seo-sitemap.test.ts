import { describe, expect, it, vi } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { roles } from "@/content/careers";

// next/font only works inside a Next build; the layout's metadata doesn't need it.
vi.mock("@/app/fonts", () => ({ fraunces: { variable: "" }, hanken: { variable: "" } }));

const PRIVATE = ["/signup", "/welcome", "/verify", "/all-set", "/share-ok", "/admin", "/api"];

describe("sitemap.xml", () => {
  const urls = sitemap().map((e) => new URL(e.url).pathname);

  it("lists home, careers, every role and the legal pages", () => {
    expect(urls).toContain("/");
    expect(urls).toContain("/careers");
    for (const r of roles) expect(urls).toContain(`/careers/${r.slug}`);
    for (const d of ["terms", "privacy", "cookies"]) expect(urls).toContain(`/legal/${d}`);
  });

  it("never lists a private page, and every URL is absolute on the live domain", () => {
    for (const e of sitemap()) {
      expect(e.url.startsWith("https://bostonareabestie.com/")).toBe(true);
      expect(PRIVATE.some((p) => new URL(e.url).pathname.startsWith(p))).toBe(false);
    }
  });

  it("is deterministic and has a YYYY-MM-DD lastModified on every entry", () => {
    expect(sitemap()).toEqual(sitemap());
    for (const e of sitemap()) expect(String(e.lastModified)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("robots.txt", () => {
  const r = robots();
  const rules = Array.isArray(r.rules) ? r.rules[0]! : r.rules;
  const disallow = [rules.disallow ?? []].flat();

  it("lets crawlers in, points at the sitemap, and keeps the private pages out", () => {
    expect(rules.userAgent).toBe("*");
    expect(rules.allow).toBe("/");
    expect(r.sitemap).toBe("https://bostonareabestie.com/sitemap.xml");
    for (const p of ["/api/", "/admin", "/signup", "/welcome", "/verify", "/all-set", "/share-ok"]) expect(disallow).toContain(p);
  });

  it("never blocks the whole site, /_next or images", () => {
    for (const d of disallow) {
      expect(d).not.toBe("/");
      expect(d.startsWith("/_next")).toBe(false);
      expect(d.startsWith("/photos")).toBe(false);
    }
  });
});

describe("Search Console verification tag", () => {
  it("is added from GOOGLE_SITE_VERIFICATION and left out when unset", async () => {
    vi.resetModules();
    vi.stubEnv("GOOGLE_SITE_VERIFICATION", " abc123 ");
    expect((await import("@/app/layout")).metadata.verification).toEqual({ google: "abc123" });
    vi.resetModules();
    vi.stubEnv("GOOGLE_SITE_VERIFICATION", "");
    expect((await import("@/app/layout")).metadata.verification).toBeUndefined();
    vi.unstubAllEnvs();
  });
});
