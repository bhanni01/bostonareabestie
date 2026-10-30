import { describe, expect, it } from "vitest";
import { checkEmail, detectSchool, emailKind, normalizeEmail, PERSONAL_DOMAINS } from "@/lib/email";

describe("checkEmail", () => {
  it.each([...PERSONAL_DOMAINS])("accepts personal domain %s as personal", (domain) => {
    expect(checkEmail(`alex@${domain}`)).toEqual({ ok: true, email: `alex@${domain}`, domain, kind: "personal" });
  });

  it("recognizes personal domains regardless of case", () => {
    expect(checkEmail("Alex@GMAIL.com")).toEqual({
      ok: true,
      email: "alex@gmail.com",
      domain: "gmail.com",
      kind: "personal",
    });
  });

  it.each(["", "   ", "\t\n"])("returns empty for %j", (raw) => {
    expect(checkEmail(raw)).toEqual({ ok: false, reason: "empty" });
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
    expect(checkEmail(raw)).toEqual({ ok: false, reason: "malformed" });
  });

  it("trims and lowercases before validating", () => {
    expect(checkEmail("  Alex.Smith@Acme.IO \n")).toEqual({
      ok: true,
      email: "alex.smith@acme.io",
      domain: "acme.io",
      kind: "work",
    });
    expect(normalizeEmail("  A@B.CO ")).toBe("a@b.co");
  });

  // 64-char local part + "@" + 189-char domain (labels of 60, 60, 60, "abc" and "io") = 254.
  const at254 = `${"a".repeat(64)}@${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.abc.io`;

  it("rejects addresses longer than 254 chars", () => {
    expect(at254).toHaveLength(254);
    expect(checkEmail(at254).ok).toBe(true);
    const at255 = at254.replace("@", "@b");
    expect(at255).toHaveLength(255);
    expect(checkEmail(at255)).toEqual({ ok: false, reason: "malformed" });
  });

  it("measures length after trimming", () => {
    expect(checkEmail(`   ${at254}   `).ok).toBe(true);
  });

  it("caps the local part at 64 chars", () => {
    expect(checkEmail(`${"a".repeat(64)}@acme.io`).ok).toBe(true);
    expect(checkEmail(`${"a".repeat(65)}@acme.io`)).toEqual({ ok: false, reason: "malformed" });
  });

  it("folds full-width forms with NFKC", () => {
    expect(checkEmail("ａｌｅｘ＠ａｃｍｅ．ｉｏ")).toEqual({
      ok: true,
      email: "alex@acme.io",
      domain: "acme.io",
      kind: "work",
    });
    // A full-width gmail is still recognized as a personal inbox.
    expect(checkEmail("alex@ｇｍａｉｌ.com")).toEqual({
      ok: true,
      email: "alex@gmail.com",
      domain: "gmail.com",
      kind: "personal",
    });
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
    expect(checkEmail(raw)).toEqual({ ok: false, reason: "malformed" });
  });

  it.each([
    ["o'brien@acme.io", "acme.io"],
    ["alex@xn--bcher-kva.de", "xn--bcher-kva.de"],
    ["alex@shop.xn--p1ai", "shop.xn--p1ai"],
    ["a@b.co", "b.co"],
  ])("accepts %s", (raw, domain) => {
    expect(checkEmail(raw)).toEqual({ ok: true, email: raw, domain, kind: "work" });
  });

  it.each([
    ["alex@acme.io", "acme.io", "work"],
    ["sam@bu.edu", "bu.edu", "school"],
    ["ada@cs.mit.edu", "cs.mit.edu", "school"],
    ["first.last+tag@sub.company.co.uk", "sub.company.co.uk", "work"],
    ["dev_ops-1@my-startup.com", "my-startup.com", "work"],
    ["x@gmail.company.com", "gmail.company.com", "work"],
    ["x@mail.gmail.com", "mail.gmail.com", "work"],
  ] as const)("accepts %s (%s, %s)", (raw, domain, kind) => {
    expect(checkEmail(raw)).toEqual({ ok: true, email: raw, domain, kind });
  });
});

describe("emailKind", () => {
  it.each([
    ["mit.edu", "school"],
    ["cs.mit.edu", "school"],
    ["a.b.bu.edu", "school"],
    ["gmail.com", "personal"],
    ["icloud.com", "personal"],
    ["acme.io", "work"],
    ["mit.edu.evil.com", "work"],
    ["edu.com", "work"],
  ] as const)("%s is %s", (domain, kind) => {
    expect(emailKind(domain)).toBe(kind);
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
