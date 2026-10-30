import { describe, expect, it } from "vitest";
import { GET, securityTxt } from "@/app/.well-known/security.txt/route";

describe("/.well-known/security.txt", () => {
  it("has a contact and an Expires a year out (RFC 9116)", () => {
    const body = securityTxt(new Date("2026-10-30T00:00:00Z"));
    expect(body).toMatch(/^Contact: mailto:\S+@\S+$/m);
    expect(body).toContain("Expires: 2027-10-30T00:00:00.000Z");
    expect(body).toMatch(/^Canonical: https:\/\/.+\/\.well-known\/security\.txt$/m);
  });

  it("is served as plain text", async () => {
    const res = GET();
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await res.text()).toContain("Contact:");
  });
});
