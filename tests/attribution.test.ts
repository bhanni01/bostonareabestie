import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ATTRIBUTION_VALUE_MAX, captureAttribution, getAttribution } from "@/lib/attribution";
import { LIMITS, validateSignup } from "@/lib/signup-schema";
import { chatAnswers } from "./helpers";

const KEY = "bestie_attribution";
let store: Map<string, string>;

function visit(search: string) {
  vi.stubGlobal("window", {
    location: { search },
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
  });
  captureAttribution();
}

beforeEach(() => {
  store = new Map();
});
afterEach(() => vi.unstubAllGlobals());

describe("captureAttribution", () => {
  it("caps at the same length the server validator allows", () => {
    expect(ATTRIBUTION_VALUE_MAX).toBe(LIMITS.attributionValueMax);
  });

  it("caps every value at the server limit, so a long fbclid can't block signup", () => {
    visit(`?fbclid=${"x".repeat(2000)}&utm_content=${"y".repeat(500)}`);
    const a = getAttribution();
    expect(a.fbclid).toHaveLength(LIMITS.attributionValueMax);
    expect(a.utm_content).toHaveLength(LIMITS.attributionValueMax);
  });

  it("replaces the whole utm set when a new campaign arrives", () => {
    visit("?utm_source=ig&utm_campaign=spring");
    visit("?utm_source=newsletter");
    const a = getAttribution();
    expect(a.utm_source).toBe("newsletter");
    expect(a.utm_campaign).toBeUndefined();
  });

  it("keeps click ids first-touch and sets firstCapturedAt once", () => {
    visit("?gclid=first");
    const firstAt = getAttribution().firstCapturedAt;
    expect(firstAt).toBeTruthy();
    visit("?gclid=second&utm_source=x");
    const a = getAttribution();
    expect(a.gclid).toBe("first");
    expect(a.firstCapturedAt).toBe(firstAt);
    expect(a.capturedAt).toBeTruthy();
  });

  it("cleans old stored data: unknown keys dropped, long values capped", () => {
    store.set(KEY, JSON.stringify({ fbclid: "z".repeat(900), evil: "x", __proto__x: "y", utm_source: 5 }));
    visit("");
    const a = getAttribution();
    expect(a).toEqual({ fbclid: "z".repeat(LIMITS.attributionValueMax) });
  });

  it("what it stores always passes the shared validator", () => {
    visit(`?gclid=${"g".repeat(999)}&utm_source=${"s".repeat(999)}&utm_medium=m&utm_campaign=c&utm_content=x&utm_term=t`);
    const r = validateSignup({
      firstName: "Alex",
      email: "alex@acme.io",
      phone: "6175550100",
      meet: "everyone",
      neighborhood: "back bay",
      bestieTypes: ["coffee & brunch ☕"],
      ...chatAnswers(),
      smsConsent: true,
      attribution: getAttribution(),
    });
    expect(r.ok && r.data.attribution?.gclid).toHaveLength(LIMITS.attributionValueMax);
  });
});
