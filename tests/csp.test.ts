import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

async function headerFor(source: string, key: string): Promise<string> {
  const rules = (await nextConfig.headers?.()) ?? [];
  const value = rules.find((r) => r.source === source)?.headers.find((h) => h.key === key)?.value;
  if (!value) throw new Error(`no ${key} for ${source}`);
  return value;
}

function directives(csp: string): Map<string, string[]> {
  return new Map(
    csp.split(";").map((d) => {
      const [name = "", ...sources] = d.trim().split(/\s+/);
      return [name, sources];
    }),
  );
}

describe("Content-Security-Policy", () => {
  it("allows Cloudflare Turnstile's script and iframe, and nothing else from outside", async () => {
    const csp = directives(await headerFor("/:path*", "Content-Security-Policy"));
    expect(csp.get("script-src")).toContain("https://challenges.cloudflare.com");
    expect(csp.get("frame-src")).toEqual(["https://challenges.cloudflare.com"]);
    expect(csp.get("default-src")).toEqual(["'self'"]);
    expect(csp.get("connect-src")?.filter((s) => s.startsWith("http"))).toEqual([]);
    expect(csp.get("frame-ancestors")).toEqual(["'none'"]);
    // No other third-party origin anywhere.
    const outside = [...csp.values()].flat().filter((s) => /^https?:/.test(s));
    expect(new Set(outside)).toEqual(new Set(["https://challenges.cloudflare.com"]));
  });
});
