import { describe, expect, it } from "vitest";
import { signupHref, tokenFromLocation, withoutParam } from "@/lib/link-handoff";

const T = "A".repeat(43);

describe("signupHref", () => {
  it("keeps utm values and defaults, never an email", () => {
    const href = signupHref("/signup", "https://b.test", "?utm_source=ig&email=x%40y.io&gclid=1", { utm_source: "web", utm_medium: "site" });
    expect(href).toBe("/signup?utm_source=ig&utm_medium=site");
    expect(href).not.toContain("email");
  });

  it("is absolute for another origin", () => {
    expect(signupHref("https://app.other.test/join", "https://b.test", "", {})).toBe("https://app.other.test/join");
  });
});

describe("withoutParam", () => {
  it("drops one param and keeps the rest", () => {
    expect(withoutParam("/signup", "?email=a%40b.io&utm_source=ig", "", "email")).toBe("/signup?utm_source=ig");
    expect(withoutParam("/signup", "?email=a%40b.io", "#x", "email")).toBe("/signup#x");
  });
});

describe("tokenFromLocation", () => {
  it("reads the fragment first, then the old query form", () => {
    expect(tokenFromLocation("", `#token=${T}`)).toBe(T);
    expect(tokenFromLocation(`?token=${T}`, "")).toBe(T);
    expect(tokenFromLocation(`?token=${"B".repeat(43)}`, `#token=${T}`)).toBe(T);
  });

  it("ignores anything not token-shaped", () => {
    expect(tokenFromLocation("?token=short", "#token=<script>")).toBeNull();
    expect(tokenFromLocation("", "")).toBeNull();
  });
});
