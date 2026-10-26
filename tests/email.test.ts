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

  it("rejects addresses longer than 254 chars", () => {
    const domain = "@acme.io";
    const at254 = `${"a".repeat(254 - domain.length)}${domain}`;
    expect(at254).toHaveLength(254);
    expect(checkWorkEmail(at254).ok).toBe(true);
    expect(checkWorkEmail(`a${at254}`)).toEqual({ ok: false, reason: "malformed" });
  });

  it("measures length after trimming", () => {
    const domain = "@acme.io";
    const at254 = `${"a".repeat(254 - domain.length)}${domain}`;
    expect(checkWorkEmail(`   ${at254}   `).ok).toBe(true);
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
