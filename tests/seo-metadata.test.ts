import { describe, expect, it, vi } from "vitest";
import type { Metadata } from "next";
import { roles } from "@/content/careers";
import { DESCRIPTION_MAX, metaDescription, pageMetadata } from "@/lib/seo";

vi.mock("@/app/fonts", () => ({ fraunces: { variable: "" }, hanken: { variable: "" } }));

const careers = await import("@/app/careers/page");
const role = await import("@/app/careers/[role]/page");
const legal = await import("@/app/legal/[doc]/page");

function expectComplete(m: Metadata, path: string) {
  expect(typeof m.title === "string" && m.title.length > 0).toBe(true);
  expect(m.description && m.description.length <= DESCRIPTION_MAX).toBe(true);
  expect(m.alternates?.canonical).toBe(path);
  const og = m.openGraph as { url?: string; title?: string; description?: string; images?: unknown[] } | undefined;
  expect(og?.url).toBe(path);
  expect(og?.title).toBe(m.title);
  expect(og?.description).toBe(m.description);
  expect(og?.images?.length).toBeGreaterThan(0);
  expect((m.twitter as { card?: string } | undefined)?.card).toBe("summary_large_image");
}

describe("metaDescription", () => {
  it("keeps short text", () => {
    expect(metaDescription("free friend intros in boston.")).toBe("free friend intros in boston.");
  });
  it("keeps whole sentences that fit", () => {
    const long = `${"a".repeat(100)}. ${"b".repeat(100)}.`;
    expect(metaDescription(long)).toBe(`${"a".repeat(100)}.`);
  });
  it("cuts one long sentence at a word, with an ellipsis", () => {
    const out = metaDescription("word ".repeat(60));
    expect(out.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    expect(out.endsWith("word…")).toBe(true);
  });
});

describe("page metadata", () => {
  it("careers", () => expectComplete(careers.metadata, "/careers"));

  it("every careers role", async () => {
    for (const r of roles) {
      expectComplete(await role.generateMetadata({ params: Promise.resolve({ role: r.slug }) } as never), `/careers/${r.slug}`);
    }
  });

  it("every legal page", async () => {
    for (const doc of ["terms", "privacy", "cookies"]) {
      expectComplete(await legal.generateMetadata({ params: Promise.resolve({ doc }) } as never), `/legal/${doc}`);
    }
  });

  it("titles and descriptions are unique", async () => {
    const all: Metadata[] = [
      careers.metadata,
      ...(await Promise.all(roles.map((r) => role.generateMetadata({ params: Promise.resolve({ role: r.slug }) } as never)))),
      ...(await Promise.all(["terms", "privacy", "cookies"].map((doc) => legal.generateMetadata({ params: Promise.resolve({ doc }) } as never)))),
    ];
    expect(new Set(all.map((m) => m.title)).size).toBe(all.length);
    expect(new Set(all.map((m) => m.description)).size).toBe(all.length);
  });

  it("pageMetadata uses the path for canonical and og:url", () => {
    expectComplete(pageMetadata({ title: "t", description: "d", path: "/x" }), "/x");
  });
});
