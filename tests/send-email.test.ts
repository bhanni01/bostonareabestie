import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureLogs } from "./helpers";
import { site } from "@/config/site";

const { idempotencyKey, sendVerificationEmail, verificationHtml, verificationText } = await import(
  "@/lib/server/email"
);

const TO = "jordan.secretname@acme-corp.io";
const TOKEN = "A".repeat(20) + "secret_token_part" + "Z".repeat(6);
const URL_ = `https://bostonareabestie.com/verify?token=${TOKEN}`;
const KEY = "re_test_key_never_logged";

const fetchMock = vi.fn<typeof fetch>();
let logs: ReturnType<typeof captureLogs>;

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", KEY);
  vi.stubEnv("NODE_ENV", "production");
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(Response.json({ id: "email_123" }));
  vi.stubGlobal("fetch", fetchMock);
  logs = captureLogs();
});
afterEach(() => {
  logs.restore();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function expectNothingSensitiveLogged() {
  for (const s of [TO, "jordan.secretname", TOKEN, KEY]) expect(logs.text()).not.toContain(s);
}

describe("sendVerificationEmail", () => {
  it("POSTs to Resend with auth, idempotency key, from/reply-to, subject, text and html", async () => {
    await expect(sendVerificationEmail({ to: TO, url: URL_ })).resolves.toEqual({ sent: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe("https://api.resend.com/emails");
    expect(init?.method).toBe("POST");
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("idempotency-key")).toBe(idempotencyKey(URL_));
    expect(init?.signal).toBeInstanceOf(AbortSignal);

    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      from: "Boston Area Bestie <verify@bostonareabestie.com>",
      to: [TO],
      reply_to: "hello@bostonareabestie.com",
      subject: "confirm your email for boston area bestie",
    });
    expect(body.text).toContain(URL_);
    expect(body.text).toContain("expires in 30 minutes");
    expect(body.text).toContain("didn't sign up? ignore this email");
    expect(body.html).toContain(`href="${URL_}"`);
    expect(Object.keys(body).sort()).toEqual(["from", "html", "reply_to", "subject", "text", "to"]);

    expect(logs.text()).toContain("verify_email_sent");
    expect(logs.text()).toContain('"kind":"work"');
    expect(logs.text()).not.toContain("acme-corp.io");
    expectNothingSensitiveLogged();
  });

  it("idempotency key is stable per link and carries neither token nor address", () => {
    const k = idempotencyKey(URL_);
    expect(k).toBe(idempotencyKey(URL_));
    expect(k).not.toBe(idempotencyKey(URL_ + "x"));
    expect(k).not.toContain(TOKEN);
    expect(k.length).toBeLessThanOrEqual(256);
  });

  it("html has no images or tracking pixels and escapes the link", () => {
    const html = verificationHtml('https://x.test/verify?token=a"b<c');
    expect(html).not.toMatch(/<img/i);
    expect(html).toContain("a&quot;b&lt;c");
    expect(html).toContain(site.colors.bg); // brand background
    expect(verificationText(URL_)).toContain("confirm my email");
  });

  it("logs status and email kind only when Resend rejects the send", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ name: "validation_error", message: `Invalid to: ${TO}` }, { status: 422 }),
    );
    await expect(sendVerificationEmail({ to: TO, url: URL_ })).resolves.toEqual({ sent: false, reason: "rejected" });
    const line = logs.lines.find((l) => l.includes("verify_email_failed")) ?? "";
    expect(JSON.parse(line)).toMatchObject({ kind: "work", status: 422 });
    expect(line).not.toContain("acme-corp.io");
    expectNothingSensitiveLogged();
  });

  it.each([
    [new DOMException("timed out", "TimeoutError"), "timeout"],
    [new TypeError("fetch failed"), "network"],
  ] as const)("never throws on %s", async (err, reason) => {
    fetchMock.mockRejectedValueOnce(err);
    await expect(sendVerificationEmail({ to: TO, url: URL_ })).resolves.toEqual({ sent: false, reason });
    expectNothingSensitiveLogged();
  });

  it("production without RESEND_API_KEY logs verify_email_unconfigured and sends nothing", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    await expect(sendVerificationEmail({ to: TO, url: URL_ })).resolves.toEqual({
      sent: false,
      reason: "unconfigured",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logs.text()).toContain("verify_email_unconfigured");
    expectNothingSensitiveLogged();
  });

  it("development without RESEND_API_KEY prints the link to the console instead", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("NODE_ENV", "development");
    await expect(sendVerificationEmail({ to: TO, url: URL_ })).resolves.toEqual({
      sent: false,
      reason: "dev_logged",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(logs.text()).toContain(URL_);
    expect(logs.text()).not.toContain(TO);
  });
});
