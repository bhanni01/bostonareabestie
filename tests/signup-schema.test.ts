import { describe, expect, it } from "vitest";
import { bestieTypes, neighborhoods } from "@/content/landing";
import {
  LIMITS,
  normalizeUsPhone,
  parseAttribution,
  validateSignup,
  type SignupErrors,
} from "@/lib/signup-schema";

const valid = () => ({
  firstName: "  Alex   Kim ",
  email: " Alex@Acme.IO ",
  phone: "(617) 555-0100",
  meet: "everyone",
  neighborhood: neighborhoods[0],
  bestieTypes: [bestieTypes.items[0]],
  saturday: "  farmers market then a long walk  ",
  ageConfirmed: true,
  smsConsent: true,
});

function errorsFor(input: unknown): SignupErrors {
  const r = validateSignup(input);
  if (r.ok) throw new Error("expected validation to fail");
  return r.errors;
}

describe("normalizeUsPhone", () => {
  it.each([
    "(617) 555-0100",
    "617-555-0100",
    "617.555.0100",
    "6175550100",
    "+1 617 555 0100",
    "+1 (617) 555-0100",
    "1-617-555-0100",
    "16175550100",
  ])("normalizes %j to E.164", (raw) => {
    expect(normalizeUsPhone(raw)).toBe("+16175550100");
  });

  it.each([
    "",
    "555-0100",
    "617-555-010",
    "617-555-01000",
    "2-617-555-0100",
    "617-555-CALL",
    "abcdefghij",
    "(017) 555-0100",
    "(117) 555-0100",
    "(617) 055-0100",
    "(617) 155-0100",
  ])("rejects %j", (raw) => {
    expect(normalizeUsPhone(raw)).toBeNull();
  });
});

describe("validateSignup", () => {
  it("accepts a valid payload and normalizes it", () => {
    const r = validateSignup(valid());
    expect(r).toEqual({
      ok: true,
      data: {
        firstName: "Alex Kim",
        email: "alex@acme.io",
        phone: "+16175550100",
        meet: "everyone",
        neighborhood: neighborhoods[0],
        bestieTypes: [bestieTypes.items[0]],
        saturday: "farmers market then a long walk",
        ageConfirmed: true,
        smsConsent: true,
      },
    });
  });

  it.each([null, undefined, "x", 42, [], [valid()]])("rejects non-object input %j", (input) => {
    expect(validateSignup(input).ok).toBe(false);
  });

  it("reports every field when the body is empty", () => {
    const errors = errorsFor({});
    expect(Object.keys(errors).sort()).toEqual(
      ["ageConfirmed", "bestieTypes", "email", "firstName", "meet", "neighborhood", "phone", "smsConsent"].sort(),
    );
  });

  describe("firstName", () => {
    it.each(["", "   ", 42, null, "\u200b\u200b", "\u0000", " \t\n ", "...", "😀"])("requires a name (%j)", (firstName) => {
      expect(errorsFor({ ...valid(), firstName }).firstName).toBeDefined();
    });
    it("caps length", () => {
      expect(errorsFor({ ...valid(), firstName: "a".repeat(LIMITS.firstNameMax + 1) }).firstName).toMatch(/under/);
      expect(validateSignup({ ...valid(), firstName: "a".repeat(LIMITS.firstNameMax) }).ok).toBe(true);
    });
    it("counts code points like Postgres char_length (40 accented letters fit)", () => {
      // "é" as e + combining accent is 2 code points; NFC makes it 1.
      const r = validateSignup({ ...valid(), firstName: "e\u0301".repeat(LIMITS.firstNameMax) });
      expect(r.ok && r.data.firstName).toBe("\u00e9".repeat(LIMITS.firstNameMax));
    });
    it("strips control characters and collapses whitespace", () => {
      const r = validateSignup({ ...valid(), firstName: " Zoë\u0000\n  Ana " });
      expect(r.ok && r.data.firstName).toBe("Zoë Ana");
    });
    it.each(["José", "Nguyễn", "李", "O'Brien", "Anne-Marie", "Siobhán"])("accepts %s", (firstName) => {
      expect(validateSignup({ ...valid(), firstName }).ok).toBe(true);
    });
  });

  describe("email", () => {
    it("rejects consumer inboxes with the work-email message", () => {
      expect(errorsFor({ ...valid(), email: "alex@gmail.com" }).email).toMatch(/work or school/);
    });
    it.each(["", "nope@", 7])("rejects %j", (email) => {
      expect(errorsFor({ ...valid(), email }).email).toBe("enter a valid work or school email");
    });
  });

  describe("phone", () => {
    it.each(["+1 617 555 0100", "1-617-555-0100", "617.555.0100", "+1 (617) 555-0100", "６１７５５５０１００", " 617 555 0100\t"])("accepts %j", (phone) => {
      const r = validateSignup({ ...valid(), phone });
      expect(r.ok && r.data.phone).toBe("+16175550100");
    });
    it.each(["", "  ", undefined, 6175550100])("requires a phone (%j)", (phone) => {
      expect(errorsFor({ ...valid(), phone }).phone).toMatch(/add your mobile/);
    });
    it.each([
      "555-0100",
      "617-555-CALL",
      "letters only",
      "617-555-0100 ext 12", // extensions can't receive texts
      "+44 20 7946 0958",
      "+1 017 555 0100", // area code can't start with 0/1
      "617 155 0100", // exchange can't start with 0/1
      "6".repeat(41),
    ])("rejects invalid %j", (phone) => {
      expect(errorsFor({ ...valid(), phone }).phone).toMatch(/10-digit/);
    });
  });

  describe("meet", () => {
    it.each(["women", "men", "nonbinary", "everyone"])("accepts %s", (meet) => {
      expect(validateSignup({ ...valid(), meet }).ok).toBe(true);
    });
    it.each(["", "Everyone", "dogs", 1])("rejects %j", (meet) => {
      expect(errorsFor({ ...valid(), meet }).meet).toBeDefined();
    });
  });

  describe("neighborhood", () => {
    it.each([...neighborhoods])("accepts %s", (neighborhood) => {
      expect(validateSignup({ ...valid(), neighborhood }).ok).toBe(true);
    });
    it.each(["", "Back Bay", "manhattan", null])("rejects %j", (neighborhood) => {
      expect(errorsFor({ ...valid(), neighborhood }).neighborhood).toBeDefined();
    });
  });

  describe("bestieTypes", () => {
    const items = bestieTypes.items;
    it("rejects zero", () => {
      expect(errorsFor({ ...valid(), bestieTypes: [] }).bestieTypes).toMatch(/at least one/);
    });
    it("rejects missing or non-array", () => {
      expect(errorsFor({ ...valid(), bestieTypes: undefined }).bestieTypes).toMatch(/at least one/);
      expect(errorsFor({ ...valid(), bestieTypes: items[0] }).bestieTypes).toMatch(/at least one/);
    });
    it("accepts one and five", () => {
      expect(validateSignup({ ...valid(), bestieTypes: items.slice(0, 1) }).ok).toBe(true);
      const r = validateSignup({ ...valid(), bestieTypes: items.slice(0, 5) });
      expect(r.ok && r.data.bestieTypes).toEqual(items.slice(0, 5));
    });
    it("rejects six", () => {
      expect(errorsFor({ ...valid(), bestieTypes: items.slice(0, 6) }).bestieTypes).toMatch(/up to 5/);
    });
    it("dedupes before counting", () => {
      const r = validateSignup({ ...valid(), bestieTypes: [items[0], items[0], items[1]] });
      expect(r.ok && r.data.bestieTypes).toEqual([items[0], items[1]]);
    });
    it.each([["skydiving"], [items[0], "nope"], [42]])("rejects unknown values %j", (...bad) => {
      expect(errorsFor({ ...valid(), bestieTypes: bad }).bestieTypes).toBe("pick from the options shown");
    });
  });

  describe("saturday", () => {
    it("is optional", () => {
      const { saturday: _omit, ...rest } = valid();
      void _omit;
      const r = validateSignup(rest);
      expect(r.ok && r.data.saturday).toBe("");
    });
    it("allows exactly the max and rejects one more", () => {
      expect(validateSignup({ ...valid(), saturday: "a".repeat(LIMITS.saturdayMax) }).ok).toBe(true);
      expect(errorsFor({ ...valid(), saturday: "a".repeat(LIMITS.saturdayMax + 1) }).saturday).toMatch(/under 280/);
    });
    it("rejects non-strings", () => {
      expect(errorsFor({ ...valid(), saturday: 42 }).saturday).toBeDefined();
    });
  });

  describe("consents", () => {
    it.each([false, "true", 1, undefined])("ageConfirmed must be true, not %j", (ageConfirmed) => {
      expect(errorsFor({ ...valid(), ageConfirmed }).ageConfirmed).toBeDefined();
    });
    it.each([false, "true", 1, undefined])("smsConsent must be true, not %j", (smsConsent) => {
      expect(errorsFor({ ...valid(), smsConsent }).smsConsent).toBeDefined();
    });
  });

  describe("attribution", () => {
    it("keeps string values", () => {
      const r = validateSignup({ ...valid(), attribution: { utm_source: "x", referrer: "https://a.b" } });
      expect(r.ok && r.data.attribution).toEqual({ utm_source: "x", referrer: "https://a.b" });
    });
    it("omits empty attribution from the data", () => {
      const r = validateSignup({ ...valid(), attribution: {} });
      expect(r.ok && "attribution" in r.data).toBe(false);
    });
    it.each([
      ["non-string value", { utm_source: 1 }],
      ["nested object", { utm_source: { a: "b" } }],
      ["array", ["x"]],
      ["string", "utm_source=x"],
      ["too many keys", Object.fromEntries(Array.from({ length: LIMITS.attributionKeysMax + 1 }, (_, i) => [`k${i}`, "v"]))],
      ["value too long", { utm_source: "a".repeat(LIMITS.attributionValueMax + 1) }],
      ["key too long", { ["k".repeat(LIMITS.attributionKeyMax + 1)]: "v" }],
    ])("drops %s without blocking the signup", (_name, attribution) => {
      const r = validateSignup({ ...valid(), attribution });
      expect(r.ok).toBe(true);
      expect(r.ok && "attribution" in r.data).toBe(false);
    });
    it("accepts the limits exactly", () => {
      const max = Object.fromEntries(
        Array.from({ length: LIMITS.attributionKeysMax }, (_, i) => [`k${i}`, "a".repeat(LIMITS.attributionValueMax)]),
      );
      expect(validateSignup({ ...valid(), attribution: max }).ok).toBe(true);
    });
  });
});

describe("parseAttribution", () => {
  it("treats null and undefined as empty", () => {
    expect(parseAttribution(undefined)).toEqual({});
    expect(parseAttribution(null)).toEqual({});
  });
  it("returns null on bad shapes", () => {
    expect(parseAttribution({ a: 1 })).toBeNull();
    expect(parseAttribution([])).toBeNull();
    expect(parseAttribution("x")).toBeNull();
  });
});
