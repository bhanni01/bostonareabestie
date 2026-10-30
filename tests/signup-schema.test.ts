import { describe, expect, it } from "vitest";
import { bestieTypes, emailFormCopy, neighborhoods } from "@/content/landing";
import {
  availabilityOptions,
  hangSizeOptions,
  lifeNowOptions,
  socialBatteryOptions,
  tenureOptions,
  travelOptions,
} from "@/content/signup";
import {
  checkBirthDate,
  LIMITS,
  normalizeInterest,
  normalizeUsPhone,
  parseAttribution,
  validateSignup,
  type SignupErrors,
} from "@/lib/signup-schema";
import { chatAnswers } from "./helpers";

// A fixed "today" so the age checks never drift: 2026-10-29 (UTC).
const TODAY = new Date(Date.UTC(2026, 9, 29, 12));

const valid = () => ({
  firstName: "  Alex   Kim ",
  email: " Alex@Acme.IO ",
  phone: "(617) 555-0100",
  meet: "everyone",
  neighborhood: neighborhoods[0],
  bestieTypes: [bestieTypes.items[0]],
  saturday: "  farmers market then a long walk  ",
  ...chatAnswers(),
  smsConsent: true,
});

function check(input: unknown) {
  return validateSignup(input, TODAY);
}

function errorsFor(input: unknown): SignupErrors {
  const r = check(input);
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
    const r = check(valid());
    expect(r).toEqual({
      ok: true,
      data: {
        firstName: "Alex Kim",
        email: "alex@acme.io",
        emailKind: "work",
        lifeStage: "professional",
        openToOtherStages: true,
        phone: "+16175550100",
        birthDate: "1996-04-12",
        gender: "woman",
        pronouns: "she_her",
        meet: "everyone",
        neighborhood: neighborhoods[0],
        travel: "transit",
        tenure: "2_to_5",
        lifeNow: ["new_job"],
        ageMin: 24,
        ageMax: 34,
        bestieTypes: [bestieTypes.items[0]],
        interests: ["red sox", "live music", "dogs"],
        saturday: "farmers market then a long walk",
        hangSize: "small_group",
        socialBattery: "middle",
        availability: ["weekday_evenings", "weekend_mornings"],
        icebreaker: "",
        ageConfirmed: true,
        smsConsent: true,
      },
    });
  });

  it.each([null, undefined, "x", 42, [], [valid()]])("rejects non-object input %j", (input) => {
    expect(check(input).ok).toBe(false);
  });

  it("reports every required field when the body is empty", () => {
    const errors = errorsFor({});
    expect(Object.keys(errors).sort()).toEqual(
      [
        "ageMin",
        "availability",
        "bestieTypes",
        "birthDate",
        "email",
        "firstName",
        "gender",
        "hangSize",
        "interests",
        "meet",
        "neighborhood",
        "openToOtherStages",
        "phone",
        "pronouns",
        "smsConsent",
        "socialBattery",
        "tenure",
        "travel",
      ].sort(),
    );
  });

  it("ignores a client-sent ageConfirmed: the birthday decides", () => {
    const r = check({ ...valid(), ageConfirmed: false });
    expect(r.ok && r.data.ageConfirmed).toBe(true);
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
    it("accepts a personal inbox", () => {
      const r = check({ ...valid(), email: "alex@gmail.com" });
      expect(r.ok && [r.data.email, r.data.emailKind]).toEqual(["alex@gmail.com", "personal"]);
    });
    it.each(["", "nope@", 7])("rejects %j", (email) => {
      expect(errorsFor({ ...valid(), email }).email).toBe(emailFormCopy.malformedError);
    });
  });

  describe("lifeStage", () => {
    it.each(["student", "professional", "other", undefined, "", "boss"])(
      "a work email is always professional, whatever the client sends (%j)",
      (lifeStage) => {
        const r = check({ ...valid(), email: "alex@acme.io", lifeStage });
        expect(r.ok && [r.data.emailKind, r.data.lifeStage]).toEqual(["work", "professional"]);
      },
    );
    it.each(["student", "professional"])("a school email takes %s", (lifeStage) => {
      const r = check({ ...valid(), email: "alex@cs.mit.edu", lifeStage });
      expect(r.ok && [r.data.emailKind, r.data.lifeStage]).toEqual(["school", lifeStage]);
    });
    it.each(["other", undefined, "", "boss", 1])("a school email rejects %j", (lifeStage) => {
      expect(errorsFor({ ...valid(), email: "alex@bu.edu", lifeStage }).lifeStage).toBeDefined();
    });
    it.each(["student", "professional", "other"])("a personal email takes %s", (lifeStage) => {
      const r = check({ ...valid(), email: "alex@gmail.com", lifeStage });
      expect(r.ok && [r.data.emailKind, r.data.lifeStage]).toEqual(["personal", lifeStage]);
    });
    it.each([undefined, "", "retired", null, true])("a personal email requires one (%j)", (lifeStage) => {
      expect(errorsFor({ ...valid(), email: "alex@gmail.com", lifeStage }).lifeStage).toBeDefined();
    });
    it("a bad email doesn't also blame the life stage", () => {
      expect(errorsFor({ ...valid(), email: "nope@", lifeStage: undefined }).lifeStage).toBeUndefined();
    });
  });

  describe("openToOtherStages", () => {
    it.each([true, false])("keeps %j", (openToOtherStages) => {
      const r = check({ ...valid(), openToOtherStages });
      expect(r.ok && r.data.openToOtherStages).toBe(openToOtherStages);
    });
    it.each([undefined, null, "true", "yes", 1, 0])("requires a boolean, not %j", (openToOtherStages) => {
      expect(errorsFor({ ...valid(), openToOtherStages }).openToOtherStages).toBeDefined();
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

  describe("smsConsent", () => {
    it.each([false, "true", 1, undefined])("must be true, not %j", (smsConsent) => {
      expect(errorsFor({ ...valid(), smsConsent }).smsConsent).toBeDefined();
    });
  });

  describe("birthDate", () => {
    it("accepts someone turning 18 today", () => {
      expect(check({ ...valid(), birthDate: "2008-10-29" }).ok).toBe(true);
    });
    it("rejects someone turning 18 tomorrow", () => {
      expect(errorsFor({ ...valid(), birthDate: "2008-10-30" }).birthDate).toBe("you need to be 18 or older to join");
    });
    it.each(["1996-02-30", "1996-13-01", "1899-12-31", "2027-01-01", "1890-01-01"])("rejects impossible %s", (birthDate) => {
      expect(errorsFor({ ...valid(), birthDate }).birthDate).toMatch(/doesn't exist/);
    });
    it.each(["", "04/12/1996", "1996-4-12", "19960412", 19960412, null])("rejects the wrong shape %j", (birthDate) => {
      expect(errorsFor({ ...valid(), birthDate }).birthDate).toMatch(/MM \/ DD \/ YYYY/);
    });
    it("accepts a leap day", () => {
      expect(check({ ...valid(), birthDate: "2000-02-29" }).ok).toBe(true);
    });
  });

  describe("one-of answers", () => {
    it.each([
      ["travel", travelOptions],
      ["tenure", tenureOptions],
      ["hangSize", hangSizeOptions],
      ["socialBattery", socialBatteryOptions],
    ] as const)("%s accepts every stored value and rejects labels", (field, options) => {
      for (const o of options) expect(check({ ...valid(), [field]: o.value }).ok).toBe(true);
      expect(errorsFor({ ...valid(), [field]: options[0].label })[field]).toBeDefined();
      expect(errorsFor({ ...valid(), [field]: undefined })[field]).toBeDefined();
    });
  });

  describe("lifeNow", () => {
    it("is optional and defaults to empty", () => {
      const { lifeNow: _omit, ...rest } = valid();
      void _omit;
      const r = check(rest);
      expect(r.ok && r.data.lifeNow).toEqual([]);
    });
    it("accepts every value, deduped", () => {
      const all = lifeNowOptions.map((o) => o.value);
      const r = check({ ...valid(), lifeNow: [...all, all[0]] });
      expect(r.ok && r.data.lifeNow).toEqual(all);
    });
    it.each([["astronaut"], "new_job", [1]])("rejects %j", (lifeNow) => {
      expect(errorsFor({ ...valid(), lifeNow }).lifeNow).toBeDefined();
    });
  });

  describe("availability", () => {
    it("needs at least one", () => {
      expect(errorsFor({ ...valid(), availability: [] }).availability).toBeDefined();
      expect(errorsFor({ ...valid(), availability: undefined }).availability).toBeDefined();
    });
    it("accepts every value", () => {
      const all = availabilityOptions.map((o) => o.value);
      expect(check({ ...valid(), availability: all }).ok).toBe(true);
    });
    it("rejects unknown values", () => {
      expect(errorsFor({ ...valid(), availability: ["sundays"] }).availability).toBeDefined();
    });
  });

  describe("age range", () => {
    it.each([
      [18, 60],
      [18, 19],
      [59, 60],
    ])("accepts %i to %i", (ageMin, ageMax) => {
      expect(check({ ...valid(), ageMin, ageMax }).ok).toBe(true);
    });
    it.each([
      [17, 30],
      [25, 61],
      [30, 30],
      [40, 30],
      [24.5, 34],
      ["24", 34],
      [undefined, 34],
    ])("rejects %j to %j", (ageMin, ageMax) => {
      expect(errorsFor({ ...valid(), ageMin, ageMax }).ageMin).toMatch(/18 to 60/);
    });
  });

  describe("interests", () => {
    it("lowercases, trims and dedupes, keeping custom answers", () => {
      const r = check({ ...valid(), interests: ["Red Sox", "  red   sox ", "Pickleball", "dogs"] });
      expect(r.ok && r.data.interests).toEqual(["red sox", "pickleball", "dogs"]);
    });
    it("needs at least 3 after dedupe", () => {
      expect(errorsFor({ ...valid(), interests: ["dogs", "Dogs", "cats"] }).interests).toMatch(/at least 3/);
    });
    it("caps the count at 20", () => {
      const many = Array.from({ length: 21 }, (_, i) => `thing ${i}`);
      expect(errorsFor({ ...valid(), interests: many }).interests).toMatch(/up to 20/);
      expect(check({ ...valid(), interests: many.slice(0, 20) }).ok).toBe(true);
    });
    it("caps each one at 32 code points (emoji count as one)", () => {
      expect(check({ ...valid(), interests: ["a", "b", `c${"😀".repeat(31)}`] }).ok).toBe(true);
      expect(errorsFor({ ...valid(), interests: ["a", "b", `c${"😀".repeat(32)}`] }).interests).toMatch(/up to 32/);
    });
    it("needs a letter or digit, so emoji alone don't count", () => {
      expect(errorsFor({ ...valid(), interests: ["a", "b", "🎸"] }).interests).toMatch(/a word or two/);
    });
    it.each([["a", "b", ""], ["a", "b", "..."], ["a", "b", 3], "dogs"])("rejects %j", (interests) => {
      expect(errorsFor({ ...valid(), interests }).interests).toBeDefined();
    });
  });

  describe("icebreaker", () => {
    it("is optional", () => {
      const { icebreaker: _omit, ...rest } = valid();
      void _omit;
      const r = check(rest);
      expect(r.ok && r.data.icebreaker).toBe("");
    });
    it("cleans and collapses whitespace", () => {
      const r = check({ ...valid(), icebreaker: "  what's\u0000 your\n\n go-to   order? " });
      expect(r.ok && r.data.icebreaker).toBe("what's your go-to order?");
    });
    it("allows 140 code points and rejects 141", () => {
      expect(check({ ...valid(), icebreaker: "😀".repeat(140) }).ok).toBe(true);
      expect(errorsFor({ ...valid(), icebreaker: "😀".repeat(141) }).icebreaker).toMatch(/under 140/);
    });
    it("rejects non-strings", () => {
      expect(errorsFor({ ...valid(), icebreaker: 42 }).icebreaker).toBeDefined();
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

describe("checkBirthDate", () => {
  it("returns the age on the given day", () => {
    expect(checkBirthDate("1996-10-29", TODAY)).toMatchObject({ ok: true, age: 30 });
    expect(checkBirthDate("1996-10-30", TODAY)).toMatchObject({ ok: true, age: 29 });
  });
  it("rejects anyone over 120", () => {
    expect(checkBirthDate("1905-01-01", TODAY).ok).toBe(false);
  });
});

describe("normalizeInterest", () => {
  it.each([
    ["  Live   Music ", "live music"],
    ["PICKLEBALL", "pickleball"],
    ["café", "café"],
  ])("%j -> %j", (raw, out) => {
    expect(normalizeInterest(raw)).toBe(out);
  });
  it.each(["", "   ", "!!!", "x".repeat(33)])("rejects %j", (raw) => {
    expect(normalizeInterest(raw)).toBeNull();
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
