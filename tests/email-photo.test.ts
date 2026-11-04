import { describe, expect, it } from "vitest";
import { emailPhotoFor } from "@/lib/email-photo";

describe("emailPhotoFor", () => {
  it("shows the walking photo to anyone 35 or older, whoever they want to meet", () => {
    expect(emailPhotoFor({ age: 35, gender: "woman", meet: "women" })).toBe("walk");
    expect(emailPhotoFor({ age: 48, gender: "man", meet: "men" })).toBe("walk");
  });
  it("shows the walking photo to anyone who wants to meet everyone", () => {
    expect(emailPhotoFor({ age: 24, gender: "woman", meet: "everyone" })).toBe("walk");
    expect(emailPhotoFor({ age: null, gender: null, meet: "everyone" })).toBe("walk");
  });
  it("shows the two friends to women who want to meet women", () => {
    expect(emailPhotoFor({ age: 26, gender: "woman", meet: "women" })).toBe("friends");
  });
  it("shows the road trip to men who want to meet men", () => {
    expect(emailPhotoFor({ age: 29, gender: "man", meet: "men" })).toBe("roadTrip");
  });
  it("goes by who they want to meet when gender and age are unknown (early signups)", () => {
    expect(emailPhotoFor({ age: null, gender: null, meet: "women" })).toBe("friends");
    expect(emailPhotoFor({ age: null, gender: null, meet: "men" })).toBe("roadTrip");
  });
  it("falls back to the walking photo for every other combination", () => {
    expect(emailPhotoFor({ age: 25, gender: "man", meet: "women" })).toBe("walk");
    expect(emailPhotoFor({ age: 25, gender: "nonbinary", meet: "nonbinary" })).toBe("walk");
    expect(emailPhotoFor({ age: null, gender: null, meet: null })).toBe("walk");
  });
});

describe("leadPhotoFor", () => {
  it("takes turns through the three photos by lead id", async () => {
    const { leadPhotoFor } = await import("@/lib/email-photo");
    expect([0, 1, 2, 3].map(leadPhotoFor)).toEqual(["walk", "friends", "roadTrip", "walk"]);
  });
});
