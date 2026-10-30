import { describe, expect, it } from "vitest";
import { bestieTypes } from "@/content/landing";
import { chatCopy } from "@/content/signup";
import {
  ageLabel,
  answerSummary,
  birthDigitsFrom,
  birthDigitsToIso,
  birthdayWords,
  botLines,
  chapterOf,
  doneLines,
  formatBirthDigits,
  formatPhoneDigits,
  listWords,
  phoneDigitsFrom,
  STEP_IDS,
  stepForField,
  stepsFor,
  toPayload,
  type Answers,
} from "@/lib/signup-chat";
import { SIGNUP_FIELDS, validateSignup } from "@/lib/signup-schema";

const TODAY = new Date(Date.UTC(2026, 9, 29, 12));

const full = (): Answers => ({
  email: "sam@acme.io",
  firstName: "sam",
  birthDigits: "04121996",
  gender: "man",
  pronouns: "he_they",
  neighborhood: "cambridge",
  travel: "transit",
  tenure: "2_to_5",
  lifeNow: ["new_job"],
  meet: "everyone",
  ageMin: 24,
  ageMax: 34,
  bestieTypes: [bestieTypes.items[0], bestieTypes.items[6]],
  interests: ["red sox", "live music", "pickleball"],
  saturday: "sunrise hike at middlesex fells",
  hangSize: "small_group",
  socialBattery: "middle",
  availability: ["weekday_evenings", "weekend_mornings"],
  frequency: "biweekly",
  planner: "plus_one",
  phoneDigits: "6175550123",
  smsConsent: true,
  icebreaker: "what's the best thing you ate this week?",
});

describe("steps", () => {
  it("asks for email only when the landing form didn't hand one over", () => {
    expect(stepsFor(false)).toEqual(STEP_IDS);
    expect(stepsFor(false)[0]).toBe("email");
    expect(stepsFor(true)).not.toContain("email");
    expect(stepsFor(true)[0]).toBe("firstName");
    expect(stepsFor(true)).toHaveLength(STEP_IDS.length - 1);
  });

  it("ends with the optional question, which carries the terms assent", () => {
    expect(STEP_IDS.at(-1)).toBe("icebreaker");
  });

  it("every step belongs to a chapter", () => {
    const chapters = new Set<string>(Object.values(chatCopy.chapters));
    for (const s of STEP_IDS) expect(chapters.has(chapterOf(s))).toBe(true);
  });

  it("every signup field the server can reject maps to a question (attribution excepted)", () => {
    for (const f of SIGNUP_FIELDS) {
      if (f === "attribution") expect(stepForField(f)).toBeNull();
      else expect(STEP_IDS).toContain(stepForField(f));
    }
  });

  it.each([
    ["birthDate", "birthday"],
    ["ageConfirmed", "birthday"],
    ["ageMax", "ageRange"],
    ["smsConsent", "phone"],
  ])("server error on %s reopens %s", (field, step) => {
    expect(stepForField(field)).toBe(step);
  });

  it.each(["", "nope", "__proto__", "toString", "constructor"])("unknown field %j maps to nothing", (field) => {
    expect(stepForField(field)).toBeNull();
  });
});

describe("birthday mask", () => {
  it.each([
    ["04/12/1996", "04121996"],
    ["04 / 12 / 1996", "04121996"],
    ["0412199612345", "04121996"],
    ["1996-04-12", "04121996"], // browser autofill hands over ISO dates
    ["０４１２１９９６", "04121996"],
  ])("parses %j", (raw, digits) => {
    expect(birthDigitsFrom(raw)).toBe(digits);
  });

  it.each([
    ["", ""],
    ["0", "0"],
    ["04", "04"],
    ["041", "04 / 1"],
    ["04121", "04 / 12 / 1"],
    ["04121996", "04 / 12 / 1996"],
  ])("shows %j as %j", (digits, shown) => {
    expect(formatBirthDigits(digits)).toBe(shown);
  });

  it("only makes an ISO date from all 8 digits", () => {
    expect(birthDigitsToIso("04121996")).toBe("1996-04-12");
    expect(birthDigitsToIso("0412199")).toBeNull();
  });

  it("reads back in words", () => {
    expect(birthdayWords("04121996")).toBe("apr 12, 1996");
    expect(birthdayWords("12011990")).toBe("dec 1, 1990");
  });
});

describe("phone mask", () => {
  it.each([
    ["(617) 555-0123", "6175550123"],
    ["+1 617 555 0123", "6175550123"],
    ["1-617-555-0123", "6175550123"],
    ["617555012345", "6175550123"],
  ])("parses %j", (raw, digits) => {
    expect(phoneDigitsFrom(raw)).toBe(digits);
  });

  it.each([
    ["", ""],
    ["6", "(6"],
    ["617", "(617"],
    ["6175", "(617) 5"],
    ["6175550", "(617) 555-0"],
    ["6175550123", "(617) 555-0123"],
  ])("shows %j as %j", (digits, shown) => {
    expect(formatPhoneDigits(digits)).toBe(shown);
  });
});

describe("words", () => {
  it.each([
    [[], ""],
    [["a"], "a"],
    [["a", "b"], "a and b"],
    [["a", "b", "c"], "a, b and c"],
  ])("listWords(%j)", (items, out) => {
    expect(listWords(items)).toBe(out);
  });

  it("shows the top age as 60+", () => {
    expect(ageLabel(59)).toBe("59");
    expect(ageLabel(60)).toBe("60+");
  });
});

describe("botLines", () => {
  it("greets on the first question only", () => {
    const greeting = chatCopy.lines.greeting[0];
    expect(botLines("email", {}, true)[0]).toBe(greeting);
    expect(botLines("firstName", {}, true)[0]).toBe(greeting);
    expect(botLines("firstName", {}, false)).not.toContain(greeting);
  });

  it("uses the person's name", () => {
    expect(botLines("birthday", { firstName: "sam" }, false)[0]).toBe("nice to meet you, sam");
    expect(doneLines({ firstName: "sam" })[0]).toBe("that's everything, sam!");
  });

  it("says where the confirm link went, so a typo shows", () => {
    expect(doneLines({ firstName: "sam", email: "sam@acme.io" })[1]).toMatch(/link to sam@acme\.io/);
  });

  it("reacts to the neighborhood", () => {
    expect(botLines("travel", { neighborhood: "cambridge" }, false)[0]).toBe("cambridge, nice");
    expect(botLines("travel", { neighborhood: "not in boston yet" }, false)[0]).toMatch(/hold your spot/);
  });

  it("welcomes people who just moved", () => {
    expect(botLines("lifeNow", { tenure: "new" }, false)[0]).toBe("welcome to boston!");
    expect(botLines("lifeNow", { tenure: "local" }, false)[0]).toBe("got it");
  });

  it.each([
    ["planner", /always say yes/],
    ["plus_one", /pair you with a planner/],
    ["both", /flexible/],
  ] as const)("answers a %s before asking for the number", (planner, line) => {
    expect(botLines("phone", { planner }, false)[0]).toMatch(line);
  });

  it("every question ends on something to answer", () => {
    for (const s of STEP_IDS) {
      const lines = botLines(s, full(), false);
      expect(lines.length).toBeGreaterThan(0);
      for (const l of lines) expect(l.trim()).not.toBe("");
    }
  });
});

describe("answerSummary", () => {
  it("reads every full answer back as a non-empty bubble", () => {
    for (const s of STEP_IDS) expect(answerSummary(s, full()).trim()).not.toBe("");
  });

  it.each([
    ["birthday", "apr 12, 1996"],
    ["gender", "man"],
    ["pronouns", "he/they"],
    ["travel", "anywhere on the T"],
    ["tenure", "2–5 years"],
    ["lifeNow", "new job"],
    ["meet", "everyone"],
    ["ageRange", "24 to 34"],
    ["interests", "red sox, live music and pickleball"],
    ["availability", "weekday evenings and weekend mornings"],
    ["planner", "plus-one, i'll show up"],
    ["phone", "(617) 555-0123"],
  ] as const)("%s reads %j", (step, text) => {
    expect(answerSummary(step, full())).toBe(text);
  });

  it("says when something was skipped", () => {
    const a = { ...full(), lifeNow: [], saturday: "", icebreaker: "" };
    expect(answerSummary("lifeNow", a)).toBe(chatCopy.answers.lifeNowNone);
    expect(answerSummary("saturday", a)).toBe(chatCopy.answers.saturdaySkip);
    expect(answerSummary("icebreaker", a)).toBe(chatCopy.answers.icebreakerSkip);
  });

  it("shows an open-ended top age as 60+", () => {
    expect(answerSummary("ageRange", { ageMin: 30, ageMax: 60 })).toBe("30 to 60+");
  });
});

describe("toPayload", () => {
  it("turns a finished chat into a payload the server accepts", () => {
    const r = validateSignup(toPayload(full()), TODAY);
    expect(r.ok).toBe(true);
    expect(r.ok && r.data).toMatchObject({
      email: "sam@acme.io",
      phone: "+16175550123",
      birthDate: "1996-04-12",
      gender: "man",
      pronouns: "he_they",
      ageConfirmed: true,
      smsConsent: true,
      interests: ["red sox", "live music", "pickleball"],
      icebreaker: "what's the best thing you ate this week?",
    });
  });

  it("sends skipped answers as empty, which the server accepts", () => {
    const r = validateSignup(toPayload({ ...full(), lifeNow: [], saturday: "", icebreaker: "" }), TODAY);
    expect(r.ok && [r.data.lifeNow, r.data.saturday, r.data.icebreaker]).toEqual([[], "", ""]);
  });

  it("an unfinished chat fails validation instead of sending blanks", () => {
    const { planner: _omit, ...rest } = full();
    void _omit;
    const r = validateSignup(toPayload(rest), TODAY);
    expect(r.ok).toBe(false);
    expect(!r.ok && Object.keys(r.errors)).toEqual(["planner"]);
  });

  it("never sends consent it didn't get", () => {
    expect(toPayload({ ...full(), smsConsent: undefined }).smsConsent).toBe(false);
  });
});
