import { describe, expect, it } from "vitest";
import { charLength, cleanText, toWellFormed, truncate } from "@/lib/text";

describe("charLength", () => {
  it("counts code points like Postgres char_length, not UTF-16 units", () => {
    expect("😀".length).toBe(2);
    expect(charLength("😀")).toBe(1);
    expect(charLength("a😀b")).toBe(3);
    // ZWJ family emoji: 7 code points in both JS and Postgres
    expect(charLength("👩‍👩‍👧‍👦")).toBe(7);
  });
});

describe("cleanText", () => {
  it("removes NUL and other control chars, keeps newlines and tabs in multiline", () => {
    expect(cleanText("a\u0000b\u0007c\r\nd\te\u007f", { multiline: true })).toBe("abc\nd\te");
  });
  it("single-line turns control chars (newlines too) into spaces and trims", () => {
    expect(cleanText("  a\nb\u0000c  ")).toBe("a b c");
  });
  it("repairs lone surrogates", () => {
    expect(toWellFormed("a\ud800b\udc00c")).toBe("a�b�c");
    expect(toWellFormed("😀")).toBe("😀");
    expect(cleanText("x\ud83d")).toBe("x�");
  });
  it("normalizes to NFC", () => {
    expect(cleanText("é")).toBe("é");
  });
});

describe("truncate", () => {
  it("never splits a surrogate pair", () => {
    const out = truncate("a😀😀", 2);
    expect(out).toBe("a😀");
    expect(toWellFormed(out)).toBe(out);
  });
  it("returns short strings unchanged", () => {
    expect(truncate("abc", 5)).toBe("abc");
  });
});
