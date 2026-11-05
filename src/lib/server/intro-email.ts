import "server-only";

import { createHash } from "node:crypto";
import { site } from "@/config/site";
import {
  finishProfileCopy,
  finishSignupCopy,
  introEmailCopy,
  matchEmailFooter,
  matchFoundCopy,
  noMatchCopy,
  noMatchFinishCopy,
  noMatchShareHref,
  noMatchShareUrl,
  shareConsentEmailCopy,
} from "@/content/email";
import { pronounOptions } from "@/content/signup";
import { checkEmail } from "@/lib/email";
import type { EmailPhoto } from "@/lib/email-photo";
import type { Reason } from "@/lib/matching/types";
import { emailBrandHeader, escapeHtml } from "@/lib/server/email";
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
  // No phone number: matches get first name, age, pronouns, neighborhood, email and intro question.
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
${emailBrandHeader(col.accentStrong)}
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
${emailBrandHeader(col.accentStrong)}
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

// ---- Finish your profile (early signups) --------------------------------------------------

/** The page early signups finish on. No email in the address: the chat asks for it first. */
export function finishProfileUrl(): string {
  return new URL("/signup", site.url).toString();
}

/** The photo for this person (src/lib/email-photo.ts), served from the live site. */
export function finishProfilePhotoUrl(photo: EmailPhoto = "walk"): string {
  return new URL(`/photos/${finishProfileCopy.photos[photo].file}`, site.url).toString();
}

/** The two "come back and finish" emails share one layout; only the words differ. */
type NudgeCopy =
  | typeof finishProfileCopy
  | typeof finishSignupCopy
  | typeof matchFoundCopy
  | typeof noMatchCopy
  | typeof noMatchFinishCopy;

export function finishProfileText(firstName: string, url = finishProfileUrl(), c: NudgeCopy = finishProfileCopy): string {
  const footer = c === finishSignupCopy ? footerLines().slice(1) : footerLines();
  return [c.heading(cleanLine(firstName, 50)), "", ...c.body.flatMap((l) => [l, ""]), `${c.button}: ${url}`, c.time, "", c.ignore, "", c.signoff, "", ...footer].join("\n");
}

/** Landing-page look: serif type, white, one pink button, and one motion-blurred photo at the bottom. Images may be off; the email still reads. */
export function finishProfileHtml(
  firstName: string,
  photo: EmailPhoto = "walk",
  url = finishProfileUrl(),
  photoUrl = finishProfilePhotoUrl(photo),
  c: NudgeCopy = finishProfileCopy,
): string {
  const col = site.colors;
  const href = escapeHtml(url);
  const serif = "'Source Serif 4','Source Serif Pro',Georgia,'Times New Roman',serif";
  const body = c.body
    .map((l) => `<p style="margin:0 0 14px;font-size:17px;line-height:1.55;color:${col.inkSoft};">${escapeHtml(l)}</p>`)
    .join("");
  // Leads aren't members yet, so their footer skips the "pause intros" line; their opt-out is in the body.
  const lines = c === finishSignupCopy ? footerLines().slice(1) : footerLines();
  const footer = lines
    .map((l) => `<p style="margin:6px 0 0;font-size:12px;line-height:1.5;color:${col.inkSoft};">${escapeHtml(l)}</p>`)
    .join("");
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(c.subject)}</title></head>
<body style="margin:0;padding:0;background:#ffffff;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(c.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;">
<tr><td align="center" style="padding:24px 16px 32px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">
<tr><td style="font-family:${serif};color:${col.ink};">
${emailBrandHeader(col.inkSoft, 15, "0 0 10px")}
<h1 style="margin:0 0 18px;font-size:30px;line-height:1.1;font-weight:600;color:${col.ink};">${escapeHtml(c.heading(cleanLine(firstName, 50)))}</h1>
${body}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 0;"><tr><td style="border-radius:6px;background:${col.accentStrong};">
<a href="${href}" style="display:inline-block;padding:14px 26px;font-family:${serif};font-size:17px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:6px;">${escapeHtml(c.button)}</a>
</td></tr></table>
<p style="margin:12px 0 0;font-size:14px;line-height:1.5;color:${col.inkSoft};">${escapeHtml(c.time)}</p>
<p style="margin:28px 0 0;font-size:14px;line-height:1.5;color:${col.inkSoft};">${escapeHtml(c.ignore)}</p>
<p style="margin:16px 0 0;font-size:16px;line-height:1.5;color:${col.ink};">${escapeHtml(c.signoff)}</p>
<img src="${escapeHtml(photoUrl)}" width="520" alt="${escapeHtml(c.photos[photo].alt)}" style="display:block;width:100%;max-width:520px;height:auto;border:0;border-radius:6px;margin:24px 0 0;">
<div style="margin:28px 0 0;padding:14px 0 0;border-top:1px solid #e6ecef;">${footer}</div>
</td></tr></table>
</td></tr></table>
</body>
</html>`;
}

// ---- Sending ------------------------------------------------------------------------------

type Payload = {
  to: string[];
  subject: string;
  text: string;
  html: string;
  reply_to?: string;
  /** ISO 8601 with offset: Resend holds the email until then. */
  scheduled_at?: string;
};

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
 * `scheduledAt` hands it to Resend now to deliver later; our send-only key can't cancel it, so
 * a scheduled intro is cancelled from the Resend dashboard.
 */
export async function sendIntroEmail(
  intro: IntroForEmail,
  contacts: Contact[],
  scheduledAt?: string,
): Promise<EmailSend> {
  const members = contacts;
  const to = introRecipients(members);
  if (!to || to.length < 2) {
    logServer("error", "intro_email_failed", { introId: intro.id, code: "bad_address" });
    return { ok: false, code: "bad_address" };
  }
  return postEmail(
    {
      to,
      subject: introSubject(intro),
      text: introText(intro, members),
      html: introHtml(intro, members),
      ...(scheduledAt ? { scheduled_at: scheduledAt } : {}),
    },
    `intro-${intro.id}`,
    "intro_email",
    { introId: intro.id, recipients: to.length },
  );
}

/**
 * One "finish your profile" email to one early signup, with the photo their answers pick. Key
 * `finish-<signup id>`: a retry within 24h never sends twice (the database claim covers later).
 */
export async function sendFinishProfileEmail(
  member: { id: number; email: string; firstName: string },
  photo: EmailPhoto,
): Promise<EmailSend> {
  const check = checkEmail(member.email);
  if (!check.ok) {
    logServer("error", "finish_email_failed", { signupId: member.id, code: "bad_address" });
    return { ok: false, code: "bad_address" };
  }
  return postEmail(
    {
      to: [check.email],
      subject: finishProfileCopy.subject,
      text: finishProfileText(member.firstName),
      html: finishProfileHtml(member.firstName, photo),
    },
    `finish-${member.id}`,
    "finish_email",
    { signupId: member.id, photo },
  );
}

/** One "finish signing up" email to one lead. Key `lead-<lead id>`: a retry within 24h never sends twice. */
export async function sendFinishSignupEmail(lead: { id: number; email: string }, photo: EmailPhoto): Promise<EmailSend> {
  const check = checkEmail(lead.email);
  if (!check.ok) {
    logServer("error", "lead_email_failed", { leadId: lead.id, code: "bad_address" });
    return { ok: false, code: "bad_address" };
  }
  return postEmail(
    {
      to: [check.email],
      subject: finishSignupCopy.subject,
      text: finishProfileText("", finishProfileUrl(), finishSignupCopy),
      html: finishProfileHtml("", photo, finishProfileUrl(), finishProfilePhotoUrl(photo), finishSignupCopy),
      // Opt-out replies go to a person, not to the intro inbox.
      reply_to: site.legal.email,
    },
    `lead-${lead.id}`,
    "lead_email",
    { leadId: lead.id, photo },
  );
}

/**
 * "We found you a match" to a member in a draft intro who hasn't said yes to sharing yet. The
 * button is their single-use /share-ok link; the email says nothing about who the match is. Key
 * `matchfound-<round>-<signup>`, so one round never emails a member twice.
 */
export async function sendMatchFoundEmail(
  member: { id: number; email: string; firstName: string },
  roundId: number,
  url: string,
  photo: EmailPhoto,
  scheduledAt?: string,
): Promise<EmailSend> {
  const check = checkEmail(member.email);
  if (!check.ok) {
    logServer("error", "matchfound_email_failed", { signupId: member.id, code: "bad_address" });
    return { ok: false, code: "bad_address" };
  }
  if (!process.env.RESEND_API_KEY?.trim() && process.env.NODE_ENV !== "production") {
    console.info(`[dev] share-ok link for signup ${member.id}: ${url}`);
  }
  return postEmail(
    {
      to: [check.email],
      subject: matchFoundCopy.subject,
      text: finishProfileText(member.firstName, url, matchFoundCopy),
      html: finishProfileHtml(member.firstName, photo, url, finishProfilePhotoUrl(photo), matchFoundCopy),
      ...(scheduledAt ? { scheduled_at: scheduledAt } : {}),
    },
    `matchfound-${roundId}-${member.id}`,
    "matchfound_email",
    { signupId: member.id, roundId, photo },
  );
}

/**
 * "No match this week" to a member the round left out. `complete` picks the version: a full
 * profile gets the "tell a friend" button, an unfinished one the finish link. Replies go to a
 * person (profile changes). Key `nomatch-<round>-<signup>`: one per member per round.
 */
export async function sendNoMatchEmail(
  member: { id: number; email: string; firstName: string },
  roundId: number,
  complete: boolean,
  photo: EmailPhoto,
  scheduledAt?: string,
): Promise<EmailSend> {
  const check = checkEmail(member.email);
  if (!check.ok) {
    logServer("error", "nomatch_email_failed", { signupId: member.id, code: "bad_address" });
    return { ok: false, code: "bad_address" };
  }
  const c = complete ? noMatchCopy : noMatchFinishCopy;
  const url = complete ? noMatchShareHref : finishProfileUrl();
  return postEmail(
    {
      to: [check.email],
      subject: c.subject,
      // Plain text can't open a mail app, so it carries the link itself.
      text: finishProfileText(member.firstName, complete ? noMatchShareUrl : url, c),
      html: finishProfileHtml(member.firstName, photo, url, finishProfilePhotoUrl(photo), c),
      reply_to: site.legal.email,
      ...(scheduledAt ? { scheduled_at: scheduledAt } : {}),
    },
    `nomatch-${roundId}-${member.id}`,
    "nomatch_email",
    { signupId: member.id, roundId, complete, photo },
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
