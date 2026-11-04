import { describe, expect, it } from "vitest";
import { emailFormCopy, hero } from "@/content/landing";

const shown = [
  hero.headline,
  hero.pitch,
  hero.microcopy,
  emailFormCopy.hint,
];

describe("landing copy", () => {
  it("keeps emoji out of what the landing shows", () => {
    for (const line of shown) expect(line).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("stays lowercase and free of em dashes", () => {
    for (const line of shown) {
      expect(line).toBe(line.toLowerCase());
      expect(line).not.toContain("—");
    }
  });

  it("says what it is: one thursday intro, free", () => {
    expect(hero.pitch).toMatch(/thursday/);
    expect(hero.pitch).toMatch(/free/);
  });

});
