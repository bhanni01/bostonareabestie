import "server-only";

import { createHash } from "node:crypto";
import { site } from "@/config/site";
import { verifyEmailCopy as copy } from "@/content/email";
import { emailKind } from "@/lib/email";
import { logServer } from "@/lib/server/store";

// Transactional email through Resend's REST API (plain fetch, no SDK).
// https://resend.com/docs/api-reference/emails/send-email
//
// Logs carry the kind of address (school, work, personal) and Resend's HTTP status only. Never the address, the
// link or the token, and never Resend's error body (it can quote the address).

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const TIMEOUT_MS = 8000;

export type SendResult =
  | { sent: true }
  | { sent: false; reason: "unconfigured" | "dev_logged" | "rejected" | "timeout" | "network" };

function domainOf(email: string): string {
  return email.slice(email.indexOf("@") + 1);
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * The logo (two dots and a smile, from the apple icon) beside the brand name, for the top of
 * every email. A PNG on the live site, since Gmail drops SVG. With images off, the name still reads.
 */
export function emailBrandHeader(color: string, fontSize = 14, gap = "0 0 8px"): string {
  const logo = new URL("/email/logo.png", site.url).toString();
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:${gap};"><tr>
<td style="vertical-align:middle;padding:0 8px 0 0;"><img src="${escapeHtml(logo)}" width="36" height="36" alt="" style="display:block;border:0;width:36px;height:36px;"></td>
<td style="vertical-align:middle;font-size:${fontSize}px;color:${color};">${escapeHtml(site.name.toLowerCase())}</td>
</tr></table>`;
}

export function verificationText(url: string): string {
  return [
    copy.heading,
    "",
    copy.body,
    "",
    `${copy.button}: ${url}`,
    "",
    copy.expiry,
    copy.ignore,
    "",
    copy.signoff,
  ].join("\n");
}

/** Table layout and inline styles only: most mail clients drop <style> and flexbox. No images. */
export function verificationHtml(url: string): string {
  const c = site.colors;
  const href = escapeHtml(url);
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(copy.subject)}</title></head>
<body style="margin:0;padding:0;background:${c.bg};">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(copy.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${c.bg};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:${c.paper};border-radius:24px;">
<tr><td style="padding:32px 28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${c.ink};">
<p style="margin:0 0 8px;font-size:14px;color:${c.accentStrong};">${escapeHtml(site.name.toLowerCase())}</p>
<h1 style="margin:0 0 16px;font-size:28px;line-height:1.1;color:${c.ink};">${escapeHtml(copy.heading)}</h1>
<p style="margin:0 0 24px;font-size:16px;line-height:1.5;color:${c.inkSoft};">${escapeHtml(copy.body)}</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:999px;background:${c.ink};">
<a href="${href}" style="display:inline-block;padding:14px 28px;font-size:16px;font-weight:700;color:${c.paper};text-decoration:none;border-radius:999px;">${escapeHtml(copy.button)}</a>
</td></tr></table>
<p style="margin:24px 0 0;font-size:14px;line-height:1.5;color:${c.inkSoft};">${escapeHtml(copy.expiry)}</p>
<p style="margin:16px 0 0;font-size:13px;line-height:1.5;color:${c.inkSoft};">${escapeHtml(copy.fallback)}<br><a href="${href}" style="color:${c.accentStrong};word-break:break-all;">${href}</a></p>
<p style="margin:24px 0 0;font-size:13px;line-height:1.5;color:${c.inkSoft};">${escapeHtml(copy.ignore)}</p>
</td></tr></table>
</td></tr></table>
</body>
</html>`;
}

/**
 * Same link, same key: Resend drops a repeat within 24h instead of sending twice.
 * A hash of the URL, so the key carries neither the token nor the address.
 */
export function idempotencyKey(url: string): string {
  return `verify-${createHash("sha256").update(url).digest("hex").slice(0, 48)}`;
}

/**
 * Sends the verification email. Never throws: a failed send must not fail the signup,
 * and the person can ask for a new link from /welcome.
 */
export async function sendVerificationEmail({ to, url }: { to: string; url: string }): Promise<SendResult> {
  const domain = domainOf(to);
  const apiKey = process.env.RESEND_API_KEY?.trim();

  if (!apiKey) {
    if (process.env.NODE_ENV !== "production") {
      // Development only, so the flow can be tested without Resend. Never runs in production.
      console.info(`[dev] verification link for ${domain}: ${url}`);
      return { sent: false, reason: "dev_logged" };
    }
    logServer("error", "verify_email_unconfigured", {
      hint: "add RESEND_API_KEY in Vercel > Project > Settings > Environment Variables, then redeploy",
    });
    return { sent: false, reason: "unconfigured" };
  }

  let res: Response;
  try {
    res = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey(url),
      },
      body: JSON.stringify({
        from: site.email.verifyFrom,
        to: [to],
        reply_to: site.email.replyTo,
        subject: copy.subject,
        text: verificationText(url),
        html: verificationHtml(url),
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    const reason = name === "TimeoutError" || name === "AbortError" ? "timeout" : "network";
    logServer("error", "verify_email_failed", { kind: emailKind(domain), reason });
    return { sent: false, reason };
  }

  // Drain the body without reading it into the logs.
  await res.body?.cancel().catch(() => {});
  if (!res.ok) {
    logServer("error", "verify_email_failed", { kind: emailKind(domain), status: res.status });
    return { sent: false, reason: "rejected" };
  }
  logServer("info", "verify_email_sent", { kind: emailKind(domain), status: res.status });
  return { sent: true };
}
