import { describe, expect, it } from "vitest";
import { getClientIp, rateLimitAddress } from "@/lib/server/client-ip";

const h = (init: Record<string, string>) => new Headers(init);

describe("getClientIp on Vercel", () => {
  it("prefers x-vercel-forwarded-for, then x-real-ip, then the first x-forwarded-for hop", () => {
    const all = { "x-vercel-forwarded-for": "198.51.100.1", "x-real-ip": "198.51.100.2", "x-forwarded-for": "198.51.100.3, 10.0.0.1" };
    expect(getClientIp(h(all), true)).toBe("198.51.100.1");
    expect(getClientIp(h({ "x-real-ip": "198.51.100.2", "x-forwarded-for": "198.51.100.3" }), true)).toBe("198.51.100.2");
    expect(getClientIp(h({ "x-forwarded-for": "198.51.100.3, 10.0.0.1" }), true)).toBe("198.51.100.3");
  });

  it("skips garbage and falls through to the next header", () => {
    expect(getClientIp(h({ "x-vercel-forwarded-for": "not-an-ip", "x-real-ip": "198.51.100.2" }), true)).toBe("198.51.100.2");
  });

  it("returns unknown with no usable header", () => {
    expect(getClientIp(h({}), true)).toBe("unknown");
  });
});

describe("getClientIp self-hosted", () => {
  it("ignores x-vercel-forwarded-for, which any client can send off Vercel", () => {
    expect(getClientIp(h({ "x-vercel-forwarded-for": "1.1.1.1", "x-real-ip": "198.51.100.2" }), false)).toBe("198.51.100.2");
  });

  it("uses the last x-forwarded-for hop (appended by our proxy), not the client-supplied first", () => {
    expect(getClientIp(h({ "x-forwarded-for": "6.6.6.6, 198.51.100.9" }), false)).toBe("198.51.100.9");
  });
});

describe("rateLimitAddress", () => {
  it.each([
    ["203.0.113.7", "203.0.113.7"],
    [" 203.0.113.7 ", "203.0.113.7"],
    ["203.0.113.7:8080", "203.0.113.7"],
    ["::ffff:203.0.113.7", "203.0.113.7"],
    ["2001:db8:abcd:12:1:2:3:4", "2001:db8:abcd:12::/64"],
    ["2001:DB8:ABCD:0012::9", "2001:db8:abcd:12::/64"],
    ["[2001:db8::1]:443", "2001:db8:0:0::/64"],
    ["fe80::1%en0", "fe80:0:0:0::/64"],
    ["::1", "0:0:0:0::/64"],
  ])("%j -> %j", (raw, key) => {
    expect(rateLimitAddress(raw)).toBe(key);
  });

  it("puts every address in one IPv6 /64 in the same bucket", () => {
    expect(rateLimitAddress("2001:db8:1:2:aaaa::1")).toBe(rateLimitAddress("2001:db8:1:2:bbbb:cccc:dddd:eeee"));
    expect(rateLimitAddress("2001:db8:1:2::1")).not.toBe(rateLimitAddress("2001:db8:1:3::1"));
  });

  it.each(["", "unknown", "999.1.1.1", "1.2.3", "1:2:3", "1::2::3", "x".repeat(100), "1:2:3:4:5:6:7:8:9"])(
    "rejects %j",
    (raw) => {
      expect(rateLimitAddress(raw)).toBeNull();
    },
  );
});
