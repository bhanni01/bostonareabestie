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
  lifeStageOf,
  listWords,
  phoneDigitsFrom,
  STEP_IDS,
  stepForField,
  stepsFor,
  toPayload,
  withAnswer,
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
  lifeStage: "professional", // a work email skips the question; set so every step reads back
  neighborhood: "cambridge",
  travel: "transit",
  tenure: "2_to_5",
  lifeNow: ["new_job"],
  meet: "everyone",
  ageMin: 24,
  ageMax: 34,
  openToOtherStages: true,
  bestieTypes: [bestieTypes.items[0], bestieTypes.items[6]],
  interests: ["red sox", "live music", "pickleball"],
  saturday: "sunrise hike at middlesex fells",
  hangSize: "small_group",
  socialBattery: "middle",
  availability: ["weekday_evenings", "weekend_mornings"],
  phoneDigits: "6175550123",
  smsConsent: true,
  icebreaker: "what's the best thing you ate this week?",
});

describe("steps", () => {
  it("asks for email only when the landing form didn't hand one over", () => {
    expect(stepsFor(false)).toEqual(STEP_IDS);
    expect(stepsFor(false)[0]).toBe("email");
    expect(stepsFor(true, "sam@gmail.com")).not.toContain("email");
    expect(stepsFor(true, "sam@gmail.com")[0]).toBe("firstName");
    expect(stepsFor(true, "sam@gmail.com")).toHaveLength(STEP_IDS.length - 1);
  });

  it.each([
    ["sam@acme.io", false],
    ["sam@gmail.com", true],
    ["sam@bu.edu", true],
    ["sam@cs.mit.edu", true],
    [undefined, true], // no email yet: count it in so progress never runs back
    ["nope@", true],
  ])("with %j the life stage question is asked: %s", (email, asked) => {
    expect(stepsFor(false, email).includes("lifeStage")).toBe(asked);
    expect(stepsFor(true, email).includes("lifeStage")).toBe(asked);
  });

  it("asks the life stage right after pronouns and openness right after the age range", () => {
    const s = stepsFor(true, "sam@gmail.com");
    expect(s[s.indexOf("pronouns") + 1]).toBe("lifeStage");
    expect(s[s.indexOf("ageRange") + 1]).toBe("openToOtherStages");
    expect(stepsFor(true, "sam@acme.io")).toContain("openToOtherStages");
  });

  it("the list follows an email typed in the chat, without moving earlier steps", () => {
    const before = stepsFor(false, "sam@gmail.com");
    const after = stepsFor(false, "sam@acme.io");
    expect(after).toHaveLength(before.length - 1);
    expect(after.slice(0, after.indexOf("pronouns") + 1)).toEqual(before.slice(0, before.indexOf("pronouns") + 1));
  });

  it("life stage and openness reopen their own questions", () => {
    expect(stepForField("lifeStage")).toBe("lifeStage");
    expect(stepForField("openToOtherStages")).toBe("openToOtherStages");
    expect(stepForField("emailKind")).toBe("email");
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

  it("asks a school email whether they study or work there", () => {
    expect(botLines("lifeStage", { email: "sam@bu.edu" }, false)).toEqual(chatCopy.lines.lifeStage.school);
    expect(botLines("lifeStage", { email: "sam@gmail.com" }, false)).toEqual([
      "what's your day-to-day like right now?",
    ]);
  });

  it.each([
    [{ email: "sam@acme.io" }, "would you also meet people who aren't working professionals, like students?"],
    [{ email: "sam@acme.io", lifeStage: "student" }, "would you also meet people who aren't working professionals, like students?"],
    [{ email: "sam@bu.edu", lifeStage: "student" }, "would you also meet people who aren't in college?"],
    [{ email: "sam@bu.edu", lifeStage: "professional" }, "would you also meet people who aren't working professionals, like students?"],
    [{ email: "sam@bu.edu", lifeStage: "other" }, "would you meet students and working professionals too?"],
    [{ email: "sam@gmail.com", lifeStage: "student" }, "would you also meet people who aren't in college?"],
    [{ email: "sam@gmail.com", lifeStage: "other" }, "would you meet students and working professionals too?"],
  ] as const)("words openness by stage for %j", (a, line) => {
    expect(botLines("openToOtherStages", a, false)).toEqual([line]);
  });

  it("every question ends on something to answer", () => {
    for (const s of STEP_IDS) {
      const lines = botLines(s, full(), false);
      expect(lines.length).toBeGreaterThan(0);
      for (const l of lines) expect(l.trim()).not.toBe("");
    }
  });
});

describe("lifeStageOf", () => {
  it.each([
    [{ email: "sam@acme.io", lifeStage: "other" }, "professional"],
    [{ email: "sam@bu.edu", lifeStage: "student" }, "student"],
    [{ email: "sam@bu.edu", lifeStage: "other" }, null], // not a choice for .edu
    [{ email: "sam@gmail.com", lifeStage: "other" }, "other"],
    [{ email: "sam@gmail.com" }, null],
    [{}, null],
  ] as const)("%j is %j", (a, stage) => {
    expect(lifeStageOf(a)).toBe(stage);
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
    ["lifeStage", "working professional"],
    ["meet", "everyone"],
    ["openToOtherStages", "yes, i'm open to anyone"],
    ["ageRange", "24 to 34"],
    ["interests", "red sox, live music and pickleball"],
    ["availability", "weekday evenings and weekend mornings"],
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
    const { hangSize: _omit, ...rest } = full();
    void _omit;
    const r = validateSignup(toPayload(rest), TODAY);
    expect(r.ok).toBe(false);
    expect(!r.ok && Object.keys(r.errors)).toEqual(["hangSize"]);
  });

  it("round-trips the life stage and openness for each email kind", () => {
    const cases = [
      [{ email: "sam@acme.io", lifeStage: undefined, openToOtherStages: false }, "work", "professional"],
      [{ email: "sam@acme.io", lifeStage: "student", openToOtherStages: false }, "work", "professional"],
      [{ email: "sam@bu.edu", lifeStage: "student", openToOtherStages: false }, "school", "student"],
      [{ email: "sam@bu.edu", lifeStage: "professional", openToOtherStages: false }, "school", "professional"],
      [{ email: "sam@gmail.com", lifeStage: "other", openToOtherStages: false }, "personal", "other"],
    ] as const;
    for (const [patch, kind, stage] of cases) {
      const r = validateSignup(toPayload({ ...full(), ...patch }), TODAY);
      expect(r.ok && [r.data.emailKind, r.data.lifeStage, r.data.openToOtherStages]).toEqual([kind, stage, false]);
    }
  });

  it("a personal or school email without a life stage reopens that question", () => {
    for (const email of ["sam@gmail.com", "sam@bu.edu"]) {
      const r = validateSignup(toPayload({ ...full(), email, lifeStage: undefined }), TODAY);
      expect(!r.ok && Object.keys(r.errors)).toEqual(["lifeStage"]);
    }
  });

  it("never sends an openness answer it didn't get", () => {
    expect(toPayload({ ...full(), openToOtherStages: undefined }).openToOtherStages).toBeNull();
  });

  it("never sends consent it didn't get", () => {
    expect(toPayload({ ...full(), smsConsent: undefined }).smsConsent).toBe(false);
  });
});

describe("withAnswer (going back and changing an answer)", () => {
  it("adds the answer without touching the input", () => {
    const a = full();
    const next = withAnswer(a, { gender: "woman" });
    expect(next).toEqual({ ...full(), gender: "woman" });
    expect(a.gender).toBe("man");
  });

  it("keeps every later answer when an earlier one changes", () => {
    const next = withAnswer(full(), { firstName: "alex", neighborhood: "somerville", tenure: "new" });
    const r = validateSignup(toPayload(next), TODAY);
    expect(r.ok && [r.data.firstName, r.data.neighborhood, r.data.tenure, r.data.interests]).toEqual([
      "alex",
      "somerville",
      "new",
      ["red sox", "live music", "pickleball"],
    ]);
  });

  it.each([
    ["sam@gmail.com", "other", "sam@bu.edu", undefined], // a .edu has no "something else"
    ["sam@gmail.com", "student", "sam@bu.edu", "student"],
    ["sam@bu.edu", "professional", "sam@gmail.com", "professional"],
    ["sam@gmail.com", "student", "sam@acme.io", undefined], // a work email answers it
    ["sam@gmail.com", "professional", "sam@acme.io", "professional"], // same as what the work email says
  ] as const)("%s + %s, then email %s, keeps life stage %j", (from, stage, to, kept) => {
    const a: Answers = { ...full(), email: from, lifeStage: stage };
    expect(withAnswer(a, { email: to }).lifeStage).toBe(kept);
  });

  it("a dropped life stage is asked again on the way forward", () => {
    const next = withAnswer({ ...full(), email: "sam@gmail.com", lifeStage: "other" }, { email: "sam@bu.edu" });
    expect(stepsFor(false, next.email)).toContain("lifeStage");
    const r = validateSignup(toPayload(next), TODAY);
    expect(!r.ok && Object.keys(r.errors)).toEqual(["lifeStage"]);
    expect(stepForField("lifeStage")).toBe("lifeStage");
  });

  it("switching to a work email drops the question and still sends a valid payload", () => {
    const next = withAnswer({ ...full(), email: "sam@gmail.com", lifeStage: "student" }, { email: "sam@acme.io" });
    expect(stepsFor(false, next.email)).not.toContain("lifeStage");
    const r = validateSignup(toPayload(next), TODAY);
    expect(r.ok && [r.data.emailKind, r.data.lifeStage]).toEqual(["work", "professional"]);
  });

  it("changing a skipped answer to a real one, and back, round-trips", () => {
    const skipped = withAnswer(full(), { saturday: "", lifeNow: [], icebreaker: "" });
    const answered = withAnswer(skipped, { saturday: "climbing gym, then ramen", lifeNow: ["remote"] });
    const r1 = validateSignup(toPayload(skipped), TODAY);
    const r2 = validateSignup(toPayload(answered), TODAY);
    expect(r1.ok && [r1.data.saturday, r1.data.lifeNow]).toEqual(["", []]);
    expect(r2.ok && [r2.data.saturday, r2.data.lifeNow]).toEqual(["climbing gym, then ramen", ["remote"]]);
  });

  it("leaves the life stage alone while there is no valid email", () => {
    expect(withAnswer({ lifeStage: "other" }, { firstName: "sam" }).lifeStage).toBe("other");
  });
});
