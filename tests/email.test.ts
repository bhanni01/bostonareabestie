import { describe, expect, it } from "vitest";
import { checkWorkEmail, CONSUMER_DOMAINS, detectSchool, normalizeEmail } from "@/lib/email";

describe("checkWorkEmail", () => {
  it.each([...CONSUMER_DOMAINS])("rejects consumer domain %s", (domain) => {
    expect(checkWorkEmail(`alex@${domain}`)).toEqual({ ok: false, reason: "consumer_domain" });
  });

  it("rejects consumer domains regardless of case", () => {
    expect(checkWorkEmail("Alex@GMAIL.com")).toEqual({ ok: false, reason: "consumer_domain" });
  });

  it.each(["", "   ", "\t\n"])("returns empty for %j", (raw) => {
    expect(checkWorkEmail(raw)).toEqual({ ok: false, reason: "empty" });
  });

  it.each([
    "nope",
    "nope@",
    "@acme.io",
    "alex@acme",
    "alex@acme.c",
    "alex acme@acme.io",
    "alex@@acme.io",
    "alex@acme..io",
    "alex@.acme.io",
    "alex@acme.io.",
    "<alex@acme.io>",
  ])("returns malformed for %j", (raw) => {
    expect(checkWorkEmail(raw)).toEqual({ ok: false, reason: "malformed" });
  });

  it("trims and lowercases before validating", () => {
    expect(checkWorkEmail("  Alex.Smith@Acme.IO \n")).toEqual({
      ok: true,
      email: "alex.smith@acme.io",
      domain: "acme.io",
    });
    expect(normalizeEmail("  A@B.CO ")).toBe("a@b.co");
  });

  // 64-char local part + "@" + 189-char domain (labels of 60, 60, 60, "abc" and "io") = 254.
  const at254 = `${"a".repeat(64)}@${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.abc.io`;

  it("rejects addresses longer than 254 chars", () => {
    expect(at254).toHaveLength(254);
    expect(checkWorkEmail(at254).ok).toBe(true);
    const at255 = at254.replace("@", "@b");
    expect(at255).toHaveLength(255);
    expect(checkWorkEmail(at255)).toEqual({ ok: false, reason: "malformed" });
  });

  it("measures length after trimming", () => {
    expect(checkWorkEmail(`   ${at254}   `).ok).toBe(true);
  });

  it("caps the local part at 64 chars", () => {
    expect(checkWorkEmail(`${"a".repeat(64)}@acme.io`).ok).toBe(true);
    expect(checkWorkEmail(`${"a".repeat(65)}@acme.io`)).toEqual({ ok: false, reason: "malformed" });
  });

  it("folds full-width forms with NFKC", () => {
    expect(checkWorkEmail("ａｌｅｘ＠ａｃｍｅ．ｉｏ")).toEqual({ ok: true, email: "alex@acme.io", domain: "acme.io" });
    // A full-width gmail can't slip past the consumer list.
    expect(checkWorkEmail("alex@ｇｍａｉｌ.com")).toEqual({ ok: false, reason: "consumer_domain" });
  });

  it.each([
    "alex@gmаil.com", // Cyrillic а
    "аlex@acme.io", // Cyrillic а in the local part
    "alex@bücher.de", // Unicode IDN: not converted to punycode
    "alex\u200b@acme.io", // zero-width space
    "alex\u0000@acme.io",
    ".alex@acme.io",
    "alex.@acme.io",
    "al..ex@acme.io",
    "alex@-acme.io",
    "alex@acme-.io",
    "alex@acme_corp.io",
    "alex@acme.123",
    "a".repeat(5000) + "@acme.io",
  ])("rejects look-alike or malformed %j", (raw) => {
    expect(checkWorkEmail(raw)).toEqual({ ok: false, reason: "malformed" });
  });

  it.each([
    ["o'brien@acme.io", "acme.io"],
    ["alex@xn--bcher-kva.de", "xn--bcher-kva.de"],
    ["alex@shop.xn--p1ai", "shop.xn--p1ai"],
    ["a@b.co", "b.co"],
  ])("accepts %s", (raw, domain) => {
    expect(checkWorkEmail(raw)).toEqual({ ok: true, email: raw, domain });
  });

  it.each([
    ["alex@acme.io", "acme.io"],
    ["sam@bu.edu", "bu.edu"],
    ["first.last+tag@sub.company.co.uk", "sub.company.co.uk"],
    ["dev_ops-1@my-startup.com", "my-startup.com"],
    ["x@gmail.company.com", "gmail.company.com"],
  ])("accepts work address %s", (raw, domain) => {
    expect(checkWorkEmail(raw)).toEqual({ ok: true, email: raw, domain });
  });
});

describe("detectSchool", () => {
  it.each([
    ["mit.edu", "MIT"],
    ["cs.mit.edu", "MIT"],
    ["seas.harvard.edu", "Harvard"],
    ["a.b.bu.edu", "BU"],
    ["northeastern.edu", "Northeastern"],
  ])("maps %s to %s", (domain, school) => {
    expect(detectSchool(domain)).toBe(school);
  });

  it.each(["unknown.edu", "stanford.edu", "notmit.edu", "mit.edu.evil.com", "acme.io", "mit.com"])(
    "returns null for %s",
    (domain) => {
      expect(detectSchool(domain)).toBeNull();
    },
  );
});
