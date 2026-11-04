import "server-only";

import { createHash } from "node:crypto";
import { site } from "@/config/site";
import { introEmailCopy, matchEmailFooter, shareConsentEmailCopy } from "@/content/email";
import { pronounOptions } from "@/content/signup";
import { checkEmail } from "@/lib/email";
import type { Reason } from "@/lib/matching/types";
import { escapeHtml } from "@/lib/server/email";
import type { Contact } from "@/lib/server/matching-store";
import { logServer } from "@/lib/server/store";
import { cleanText, truncate } from "@/lib/text";

// Match intro and policy update emails through Resend's REST API, one POST /emails per email.
// https://resend.com/docs/api-reference/emails/send-email
//
// - From MATCH_FROM_EMAIL (must be on @bostonareabestie.com), default bestie@. No reply_to, so a
//   reply-all on an intro reaches the match (and bestie@, which the owner forwards to a person).
// - `to` holds only the bare stored addresses, checked again with checkEmail. Fixed subjects.
// - Every member field is escaped; mailto: and tel: values are encoded; icebreakers are cleaned
//   and capped.
// - Logs carry intro or signup ids and Resend's status code. Never an address, phone, name, link
//   or Resend's error body.

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const TIMEOUT_MS = 10_000;
const ICEBREAKER_MAX = 140;
const DEFAULT_FROM_ADDRESS = "bestie@bostonareabestie.com";
const FROM_DOMAIN = "@bostonareabestie.com";
const DEFAULT_DAILY_CAP = 100;

export type IntroForEmail = { id: number; kind: "pair" | "group"; percent: number; reasons: Reason[] };

export type EmailSend = { ok: true; resendId: string | null } | { ok: false; code: string };

/** The From header, and whether MATCH_FROM_EMAIL was refused (shown on /admin). */
export function matchFrom(): { from: string; problem: boolean } {
  const raw = process.env.MATCH_FROM_EMAIL?.trim();
  const fallback = { from: `${site.name} <${DEFAULT_FROM_ADDRESS}>`, problem: false };
  if (!raw) return fallback;
  const check = checkEmail(raw);
  if (!check.ok || !check.email.endsWith(FROM_DOMAIN)) return { ...fallback, problem: true };
  return { from: `${site.name} <${check.email}>`, problem: false };
}

/** RESEND_DAILY_CAP, default 100 (Resend's free plan). Emails per recipient per day. */
export function dailyCap(): number {
  const raw = process.env.RESEND_DAILY_CAP?.trim();
  if (!raw || !/^\d{1,6}$/.test(raw)) return DEFAULT_DAILY_CAP;
  const n = Number(raw);
  return n > 0 ? n : DEFAULT_DAILY_CAP;
}

export function resendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

// ---- Fields -------------------------------------------------------------------------------

function pronounLabel(value: string): string | null {
  if (value === "name_only") return null;
  const opt = pronounOptions.find((o) => o.value === value);
  return opt ? opt.label : null;
}

/** "+16175550123" -> "(617) 555-0123". Anything else is shown cleaned, as stored. */
export function phoneLabel(phone: string): string {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(phone);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : cleanText(phone);
}

// Only + and digits survive, and both are safe in a URI as they are. Encoding the + as %2B
// breaks the tap-to-call link in some phone dialers.
export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^+\d]/g, "")}`;
}

// Encoded, but @ and + stay as they are: some mail apps don't decode %40 or %2B in a mailto:
// link, and plus addresses (ana+bestie@) are common.
export function mailtoHref(email: string): string {
  return `mailto:${encodeURIComponent(email).replace(/%40/g, "@").replace(/%2B/g, "+")}`;
}

function icebreakerOf(c: Contact): string | null {
  if (!c.icebreaker) return null;
  const s = truncate(cleanText(c.icebreaker), ICEBREAKER_MAX);
  return s || null;
}

function cleanLine(s: string, max = 80): string {
  return truncate(cleanText(s), max);
}

/** Contacts in the intro's member order, or null if one is missing. */
export function orderContacts(memberIds: number[], contacts: Contact[]): Contact[] | null {
  const byId = new Map(contacts.map((c) => [c.id, c]));
  const out: Contact[] = [];
  for (const id of memberIds) {
    const c = byId.get(id);
    if (!c) return null;
    out.push(c);
  }
  return out;
}

/** The bare, re-checked addresses for `to`, or null if any fails the check. */
export function introRecipients(contacts: Contact[]): string[] | null {
  const out: string[] = [];
  for (const c of contacts) {
    const check = checkEmail(c.email);
    if (!check.ok) return null;
    out.push(check.email);
  }
  return new Set(out).size === out.length ? out : null;
}

type PersonLines = { name: string; rows: Array<[label: string, value: string, href?: string]> };

function personLines(c: Contact): PersonLines {
  const L = introEmailCopy.labels;
  const rows: PersonLines["rows"] = [[L.age, String(c.age)]];
  const pronouns = pronounLabel(c.pronouns);
  if (pronouns) rows.push([L.pronouns, pronouns]);
  rows.push([L.neighborhood, cleanLine(c.neighborhood)]);
  const email = checkEmail(c.email);
  if (email.ok) rows.push([L.email, email.email, mailtoHref(email.email)]);
  if (c.phone) rows.push([L.phone, phoneLabel(c.phone), telHref(c.phone)]);
  const ice = icebreakerOf(c);
  if (ice) rows.push([L.icebreaker, ice]);
  return { name: cleanLine(c.firstName, 50), rows };
}

function footerLines(): string[] {
  const f = matchEmailFooter;
  return [f.pause, [f.company, f.postalAddress].filter(Boolean).join(", ")];
}

// ---- Intro email --------------------------------------------------------------------------

export function introSubject(intro: Pick<IntroForEmail, "kind">): string {
  return introEmailCopy.subject[intro.kind];
}

export function introText(intro: IntroForEmail, contacts: Contact[]): string {
  const c = introEmailCopy;
  const out: string[] = [c.heading[intro.kind], "", c.intro[intro.kind], ""];
  for (const person of contacts.map(personLines)) {
    out.push(person.name);
    for (const [label, value] of person.rows) out.push(`  ${label}: ${value}`);
    out.push("");
  }
  out.push(c.percent(intro.percent), c.whyHeading);
  for (const r of intro.reasons) out.push(`  - ${cleanLine(r.text, 160)}`);
  out.push("", c.safety, "", c.signoff, "", ...footerLines());
  return out.join("\n");
}

/** Table layout and inline styles only: most mail clients drop <style>. No images, no tracking. */
export function introHtml(intro: IntroForEmail, contacts: Contact[]): string {
  const c = introEmailCopy;
  const col = site.colors;
  const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
  const people = contacts
    .map(personLines)
    .map((p) => {
      const rows = p.rows
        .map(([label, value, href]) => {
          const v = href
            ? `<a href="${escapeHtml(href)}" style="color:${col.accentStrong};">${escapeHtml(value)}</a>`
            : escapeHtml(value);
          return `<tr><td style="padding:2px 12px 2px 0;font-size:14px;color:${col.inkSoft};white-space:nowrap;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:2px 0;font-size:15px;color:${col.ink};word-break:break-word;">${v}</td></tr>`;
        })
        .join("");
      return `<h2 style="margin:24px 0 8px;font-size:20px;color:${col.ink};">${escapeHtml(p.name)}</h2>
<table role="presentation" cellpadding="0" cellspacing="0">${rows}</table>`;
    })
    .join("\n");
  const reasons = intro.reasons
    .map((r) => `<li style="margin:4px 0;">${escapeHtml(cleanLine(r.text, 160))}</li>`)
    .join("");
  const footer = footerLines()
    .map((l) => `<p style="margin:8px 0 0;font-size:12px;line-height:1.5;color:${col.inkSoft};">${escapeHtml(l)}</p>`)
    .join("");
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(introSubject(intro))}</title></head>
<body style="margin:0;padding:0;background:${col.bg};">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(c.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${col.bg};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:${col.paper};border-radius:24px;">
<tr><td style="padding:32px 28px;font-family:${font};color:${col.ink};">
<p style="margin:0 0 8px;font-size:14px;color:${col.accentStrong};">${escapeHtml(site.name.toLowerCase())}</p>
<h1 style="margin:0 0 12px;font-size:28px;line-height:1.1;color:${col.ink};">${escapeHtml(c.heading[intro.kind])}</h1>
<p style="margin:0;font-size:16px;line-height:1.5;color:${col.inkSoft};">${escapeHtml(c.intro[intro.kind])}</p>
${people}
<p style="margin:28px 0 4px;font-size:18px;font-weight:700;color:${col.ink};">${escapeHtml(c.percent(intro.percent))}</p>
<p style="margin:0;font-size:14px;color:${col.inkSoft};">${escapeHtml(c.whyHeading)}</p>
<ul style="margin:8px 0 0;padding-left:20px;font-size:15px;line-height:1.5;color:${col.ink};">${reasons}</ul>
<p style="margin:24px 0 0;font-size:14px;line-height:1.5;color:${col.inkSoft};">${escapeHtml(c.safety)}</p>
<p style="margin:16px 0 0;font-size:14px;color:${col.ink};">${escapeHtml(c.signoff)}</p>
${footer}
</td></tr></table>
</td></tr></table>
</body>
</html>`;
}

// ---- Policy update (share consent) email --------------------------------------------------

export function shareConsentText(firstName: string, url: string): string {
  const c = shareConsentEmailCopy;
  return [
    c.heading(cleanLine(firstName, 50)),
    "",
    ...c.body.flatMap((p) => [p, ""]),
    `${c.button}: ${url}`,
    "",
    c.expiry,
    c.later,
    c.policy,
    "",
    c.signoff,
    "",
    ...footerLines(),
  ].join("\n");
}

export function shareConsentHtml(firstName: string, url: string): string {
  const c = shareConsentEmailCopy;
  const col = site.colors;
  const href = escapeHtml(url);
  const body = c.body
    .map((p) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.5;color:${col.inkSoft};">${escapeHtml(p)}</p>`)
    .join("");
  const footer = footerLines()
    .map((l) => `<p style="margin:8px 0 0;font-size:12px;line-height:1.5;color:${col.inkSoft};">${escapeHtml(l)}</p>`)
    .join("");
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(c.subject)}</title></head>
<body style="margin:0;padding:0;background:${col.bg};">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(c.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${col.bg};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:${col.paper};border-radius:24px;">
<tr><td style="padding:32px 28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:${col.ink};">
<p style="margin:0 0 8px;font-size:14px;color:${col.accentStrong};">${escapeHtml(site.name.toLowerCase())}</p>
<h1 style="margin:0 0 16px;font-size:26px;line-height:1.15;color:${col.ink};">${escapeHtml(c.heading(cleanLine(firstName, 50)))}</h1>
${body}
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:999px;background:${col.ink};">
<a href="${href}" style="display:inline-block;padding:14px 28px;font-size:16px;font-weight:700;color:${col.paper};text-decoration:none;border-radius:999px;">${escapeHtml(c.button)}</a>
</td></tr></table>
<p style="margin:24px 0 0;font-size:14px;line-height:1.5;color:${col.inkSoft};">${escapeHtml(c.expiry)} ${escapeHtml(c.later)}</p>
<p style="margin:12px 0 0;font-size:14px;line-height:1.5;color:${col.inkSoft};">${escapeHtml(c.policy)}</p>
<p style="margin:16px 0 0;font-size:13px;line-height:1.5;color:${col.inkSoft};">${escapeHtml(c.fallback)}<br><a href="${href}" style="color:${col.accentStrong};word-break:break-all;">${href}</a></p>
${footer}
</td></tr></table>
</td></tr></table>
</body>
</html>`;
}

// ---- Sending ------------------------------------------------------------------------------

type Payload = { to: string[]; subject: string; text: string; html: string };

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const RESEND_ID = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * One POST /emails. Retries once on 429 (Resend's per-second limit) with the same idempotency
 * key, which makes the retry safe. Never throws. `logEvent` and `logFields` say what is sent
 * (an intro id or signup id), never who.
 */
async function postEmail(
  payload: Payload,
  key: string,
  logEvent: string,
  logFields: Record<string, unknown>,
): Promise<EmailSend> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    if (process.env.NODE_ENV !== "production") {
      logServer("info", `${logEvent}_dev`, { ...logFields, note: "RESEND_API_KEY unset, nothing sent" });
      return { ok: true, resendId: null };
    }
    logServer("error", `${logEvent}_unconfigured`, logFields);
    return { ok: false, code: "unconfigured" };
  }

  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(RESEND_ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify({ from: matchFrom().from, ...payload }),
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      const code = name === "TimeoutError" || name === "AbortError" ? "timeout" : "network";
      logServer("error", `${logEvent}_failed`, { ...logFields, code });
      return { ok: false, code };
    }

    if (res.status === 429 && attempt === 0) {
      await res.body?.cancel().catch(() => {});
      const wait = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(wait) && wait > 0 ? Math.min(wait, 2) * 1000 : 1000);
      continue;
    }

    if (!res.ok) {
      // Resend's error body can quote the address: never read it into the logs.
      await res.body?.cancel().catch(() => {});
      logServer("error", `${logEvent}_failed`, { ...logFields, status: res.status });
      return { ok: false, code: `http_${res.status}` };
    }

    const body: unknown = await res.json().catch(() => null);
    const id =
      body && typeof body === "object" && "id" in body && typeof body.id === "string" && RESEND_ID.test(body.id)
        ? body.id
        : null;
    logServer("info", `${logEvent}_sent`, { ...logFields, status: res.status });
    return { ok: true, resendId: id };
  }
}

/**
 * Sends one intro: every member in `to`, so reply-all reaches everyone. `contacts` must be fresh
 * rows loaded at send time. Idempotency key `intro-<id>`: a retry within 24h never sends twice.
 */
export async function sendIntroEmail(intro: IntroForEmail, contacts: Contact[]): Promise<EmailSend> {
  const members = contacts;
  const to = introRecipients(members);
  if (!to || to.length < 2) {
    logServer("error", "intro_email_failed", { introId: intro.id, code: "bad_address" });
    return { ok: false, code: "bad_address" };
  }
  return postEmail(
    { to, subject: introSubject(intro), text: introText(intro, members), html: introHtml(intro, members) },
    `intro-${intro.id}`,
    "intro_email",
    { introId: intro.id, recipients: to.length },
  );
}

/** The single-use /share-ok link for the policy update email. */
export function shareOkUrl(token: string): string {
  return new URL(`/share-ok#token=${token}`, site.url).toString();
}

/** One policy update email to one member, with their single-use /share-ok link. */
export async function sendShareConsentEmail(
  member: { id: number; email: string; firstName: string },
  url: string,
): Promise<EmailSend> {
  const check = checkEmail(member.email);
  if (!check.ok) {
    logServer("error", "share_email_failed", { signupId: member.id, code: "bad_address" });
    return { ok: false, code: "bad_address" };
  }
  if (!process.env.RESEND_API_KEY?.trim() && process.env.NODE_ENV !== "production") {
    // Development only, so /share-ok can be tested without Resend.
    console.info(`[dev] share-ok link for signup ${member.id}: ${url}`);
  }
  const key = `share-${createHash("sha256").update(url).digest("hex").slice(0, 48)}`;
  return postEmail(
    {
      to: [check.email],
      subject: shareConsentEmailCopy.subject,
      text: shareConsentText(member.firstName, url),
      html: shareConsentHtml(member.firstName, url),
    },
    key,
    "share_email",
    { signupId: member.id },
  );
}
