import { afterEach, describe, expect, it, vi } from "vitest";
import { contact } from "./admin-fakes";

const mail = await import("@/lib/server/intro-email");

afterEach(() => vi.unstubAllEnvs());

const intro = { id: 5, kind: "pair" as const, percent: 87, reasons: [{ kind: "interest" as const, text: "you both run" }] };

describe("intro email", () => {
  it("has each person's name, age, pronouns, neighborhood, email, phone, icebreaker, percent, reasons and the footer", () => {
    const people = [contact(1, { firstName: "Ana", icebreaker: "best dumplings in town?" }), contact(2, { firstName: "Bea", pronouns: "name_only" })];
    const text = mail.introText(intro, people);
    for (const s of ["Ana", "Bea", "age: 28", "pronouns: she/her", "lives in: somerville", people[0]?.email ?? "", "(617) 555-1001", "best dumplings", "87% match", "you both run", "public place", "pause or stop intros", "hello@bostonareabestie.com", "AlmaData LLC"]) {
      expect(text).toContain(s);
    }
    // "just use my name" means no pronouns line for Bea.
    expect(text.split("Bea")[1]).not.toContain("pronouns:");
  });

  it("caps and cleans icebreakers", () => {
    const text = mail.introText(intro, [contact(1, { icebreaker: "a\u0000b\n" + "x".repeat(500) }), contact(2)]);
    expect(text).not.toContain("\u0000");
    expect(text).not.toContain("x".repeat(141));
  });

  it("refuses bad or duplicate recipient addresses", () => {
    expect(mail.introRecipients([contact(1, { email: "Bob <bob@example.com>" }), contact(2)])).toBeNull();
    expect(mail.introRecipients([contact(1), contact(1)])).toBeNull();
    expect(mail.introRecipients([contact(1), contact(2)])).toEqual([contact(1).email, contact(2).email]);
  });

  it("uses MATCH_FROM_EMAIL only on our domain", () => {
    expect(mail.matchFrom()).toEqual({ from: "Boston Area Bestie <bestie@bostonareabestie.com>", problem: false });
    vi.stubEnv("MATCH_FROM_EMAIL", "intros@bostonareabestie.com");
    expect(mail.matchFrom().from).toBe("Boston Area Bestie <intros@bostonareabestie.com>");
    vi.stubEnv("MATCH_FROM_EMAIL", "intros@bostonareabestie.com.evil.io");
    expect(mail.matchFrom()).toEqual({ from: "Boston Area Bestie <bestie@bostonareabestie.com>", problem: true });
  });

  it("reads RESEND_DAILY_CAP with a default of 100", () => {
    expect(mail.dailyCap()).toBe(100);
    vi.stubEnv("RESEND_DAILY_CAP", "250");
    expect(mail.dailyCap()).toBe(250);
    vi.stubEnv("RESEND_DAILY_CAP", "lots");
    expect(mail.dailyCap()).toBe(100);
  });

  it("keeps tap-to-call and mailto links readable by phones and mail apps", () => {
    // Regression: tel:%2B1... doesn't dial in some apps, mailto:a%40b.com doesn't open in some.
    expect(mail.telHref("+1 (617) 555-0101")).toBe("tel:+16175550101");
    expect(mail.telHref('+1617"><script>')).toBe("tel:+1617");
    expect(mail.mailtoHref("ana+bestie@example.com")).toBe("mailto:ana+bestie@example.com");
    expect(mail.mailtoHref('a"b?c@example.com')).toBe("mailto:a%22b%3Fc@example.com");
    const html = mail.introHtml(intro, [contact(1), contact(2)]);
    expect(html).toContain(`href="mailto:${contact(1).email}"`);
    expect(html).toContain(`href="tel:${contact(1).phone}"`);
  });

  it("puts the share token in the fragment, never the query", () => {
    const url = mail.shareOkUrl("A".repeat(43));
    expect(url).toMatch(/\/share-ok#token=A{43}$/);
    expect(new URL(url).search).toBe("");
  });
});
