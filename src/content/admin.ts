// Copy for /admin, the owner-only page that makes, reviews and sends the weekly intros
// (src/app/admin/). Plain words, the owner is the only reader.

import { lifeStageOptions } from "@/content/signup";
import type { Unmatched } from "@/lib/matching/types";

export type AdminCounts = { n: number; f: number; left: number };

export const adminPage = {
  title: "bestie admin",
  setupHeading: "setup problems",
  setup: {
    noStore: "no matching store: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (and run migration 008).",
    memoryStore: "dev memory store: nothing here is saved, and nothing is emailed without RESEND_API_KEY.",
    migration: "the matching tables are missing. run docs/migrations/008_matching.sql in Supabase.",
    loadFailed: "couldn't load from the database. refresh to try again.",
    noResend: "RESEND_API_KEY is not set, so nothing can be emailed.",
    badFrom: "MATCH_FROM_EMAIL must be an address on @bostonareabestie.com. using bestie@bostonareabestie.com.",
  },
  quota: (sent: number, cap: number) =>
    `emails sent today: ${sent} of ${cap} (RESEND_DAILY_CAP). ${Math.max(0, cap - sent)} more fit today.`,

  consentHeading: "contact sharing opt-in",
  consent: (yes: number, no: number) =>
    `${yes} ${yes === 1 ? "member has" : "members have"} said yes to sharing contact details. ${no} verified ${no === 1 ? "member hasn't" : "members haven't"} yet and won't be matched.`,
  policyButton: (fit: number) => `email the policy update (${fit} fit today)`,
  policyNone: "nobody is waiting for the policy update email.",
  policyNote: "one email per member, each with a single-use yes link. more than fit today? click again tomorrow.",
  finishHeading: "early signups: finish your profile",
  finishNote:
    "people who never confirmed their email or are missing answers matching needs. each gets one email, ever, with the photo their answers pick.",
  finishConfirm: (n: number) => `i checked these ${n} people`,
  finishButton: (n: number) => `send ${n} finish-your-profile ${n === 1 ? "email" : "emails"}`,
  photoNames: { walk: "walking photo", friends: "two friends photo", roadTrip: "road trip photo" },
  leadsHeading: "leads: finish signing up",
  leadsNote:
    "emails typed on the home page that never finished the questions. each gets one email, ever. the three photos take turns.",
  leadsConfirm: (n: number) => `i checked these ${n} leads`,
  leadsButton: (n: number) => `send ${n} finish-signing-up ${n === 1 ? "email" : "emails"}`,

  poolHeading: "this week's pool",
  pool: (n: number) => `${n} ${n === 1 ? "member is" : "members are"} ready to match.`,
  makeButton: "make this week's matches",
  makeNote: "runs the matcher and saves a draft. nothing is emailed until you send.",
  makeEveryone: (n: number) =>
    `also match the ${n} verified ${n === 1 ? "member" : "members"} who haven't said yes to sharing yet. they get a "we found you a match" email first, and their intro waits for the yes.`,
  notYetYes: "hasn't said yes yet",
  waitingNote: "waiting: someone here hasn't said yes to sharing. it sends once they all have.",
  matchFoundHeading: "we found you a match",
  matchFoundNote: (n: number) =>
    `${n} ${n === 1 ? "intro is" : "intros are"} waiting on a yes. this emails each person who hasn't said yes a single-use link. the email names nobody.`,
  matchFoundAllAsked: "everyone waiting already has a link. intros send once they tap yes: come back and send.",
  matchFoundConfirm: (n: number) => `email ${n} ${n === 1 ? "person" : "people"}`,
  matchFoundButton: (n: number) => `send ${n} "we found you a match" ${n === 1 ? "email" : "emails"}`,
  nothingReady: "no intro is ready yet: each waits until everyone in it says yes.",

  roundHeading: (id: number, when: string) => `draft round #${id}, made ${when}`,
  roundSent: (id: number) => `round #${id}`,
  lastRoundHeading: (id: number, when: string) => `last round #${id}, sent ${when}`,
  lastRoundSummary: (sent: number, notSent: number) =>
    `${sent} ${sent === 1 ? "intro" : "intros"} sent.${notSent ? ` ${notSent} removed or not sent.` : ""} these pairs never get matched again.`,
  constants: (floor: number, p95: number) => `percent scale: floor ${floor.toFixed(2)}, p95 ${p95.toFixed(2)}`,
  introHeading: (i: number, kind: "pair" | "group", percent: number) =>
    `${i}. ${kind === "pair" ? "pair" : "group"} · ${percent}%`,
  score: (s: number) => `score ${s.toFixed(3)}`,
  status: {
    draft: "ready to send",
    removed: "removed",
    sending: "sending",
    sent: "sent",
    failed: "failed",
  },
  stuck: "stuck in sending for over 24 hours. check Resend's log by hand. if it went out, leave it. if it didn't, mark it failed, then remove it or send again.",
  markStuck: "i checked Resend: mark failed",
  sendingRecent: "sending started recently. it is retried with the same Resend key if you send again.",
  errorCode: (code: string) => `last error: ${code}`,
  memberGone: "no longer eligible (unverified, paused, no consent or deleted). this intro will be dropped.",
  memberLeft: "someone in this intro deleted their account. it won't be sent; remove it.",
  remove: "remove",
  restore: "restore",
  previewHeading: "email preview",
  reasonsHeading: "reasons",
  age: (n: number) => `${n}`,
  lifeStage: Object.fromEntries(lifeStageOptions.map((o) => [o.value, o.label])) as Record<string, string>,

  sendHeading: "send",
  sendConfirm: (n: number) => `i checked ${n} ${n === 1 ? "intro" : "intros"}`,
  sendButton: (n: number) => `send ${n} ${n === 1 ? "intro" : "intros"}`,
  /** `at` is "2026-11-05T08:00:00-05:00". */
  sendAt8: (at: string) => `deliver at 8am boston time, ${at.slice(5, 10).replace("-", "/")}`,
  sendNow: "deliver right away",
  sendRecipients: (r: number, fit: number) => `${r} recipients. ${fit} emails fit today.`,
  sendOverCap: "that is more than fit today. remove some intros or send tomorrow.",
  nothingToSend: "nothing left to send in this round.",
  discardButton: "discard this draft",
  discardNote: "throws the draft away. nobody is emailed and nobody is marked as met.",

  unmatchedHeading: "not matched this week",
  unmatchedWhy: {
    no_compatible: "nobody passed the filters with them",
    all_seen: "already met everyone compatible",
    odd_one_out: "odd one out this week",
    manual_review: "lives elsewhere in greater boston: match by hand",
  } satisfies Record<Unmatched["why"], string>,
  removedWhy: "their intro was removed",
  notInDraft: "joined after this draft was made",
  incompleteHeading: "incomplete profiles (left out)",
  incomplete: (missing: string[]) => `missing ${missing.join(", ")}`,
  statsHeading: "pool stats",
  compatible: "compatible people per member",
  histogram: "pair scores (pairs that pass the filters)",
  none: "none",

  results: {
    created: (c: AdminCounts) => `draft made with ${c.n} ${c.n === 1 ? "intro" : "intros"}. review, then send.`,
    round_empty: () => "the matcher found no intros this week. nothing was saved.",
    round_exists: () => "a draft round already exists. send or discard it first.",
    round_discarded: () => "draft discarded.",
    round_failed: () => "saving the round failed. nothing changed, try again.",
    intro_removed: () => "intro removed.",
    intro_restored: () => "intro restored.",
    intro_failed: () => "couldn't change that intro. refresh and try again.",
    intro_marked_failed: () => "marked failed. remove it, or send again to retry.",
    sent: (c: AdminCounts) =>
      `sent ${c.n} ${c.n === 1 ? "intro" : "intros"}.${c.f ? ` ${c.f} didn't go out or may not have: see below. send again in 5 minutes to retry (Resend drops repeats).` : ""}`,
    scheduled: (c: AdminCounts) =>
      `${c.n} ${c.n === 1 ? "intro" : "intros"} scheduled for 8am. to cancel one, use the Resend dashboard.${c.f ? ` ${c.f} didn't go to Resend: see below, then send again.` : ""}`,
    matchfound_sent: (c: AdminCounts) =>
      `"we found you a match" went to ${c.n} ${c.n === 1 ? "person" : "people"}.${c.f ? ` ${c.f} failed: click again to retry them.` : ""}${c.left ? ` ${c.left} not started: click again.` : ""}`,
    matchfound_none: () => "nobody is waiting for that email.",
    matchfound_failed: () => "couldn't load who to email. try again.",
    partial: (c: AdminCounts) =>
      `sent ${c.n}, ${c.f} failed, ${c.left} not started (time ran out). send again to finish.`,
    count_mismatch: () => "the round changed since you loaded the page. check it again, then send.",
    round_changed: () => "that round is no longer the open draft. refresh.",
    not_confirmed: () => "tick the \"i checked\" box first.",
    over_cap: () => "that would go over today's email cap. nothing was sent.",
    resend_missing: () => "RESEND_API_KEY is not set. nothing was sent.",
    send_failed: () => "sending failed before any email went out. try again.",
    policy_sent: (c: AdminCounts) =>
      `policy update sent to ${c.n} ${c.n === 1 ? "member" : "members"}.${c.f ? ` ${c.f} failed.` : ""}${c.left ? " more are waiting: send again tomorrow." : ""}`,
    policy_none: () => "nobody was waiting for the policy update.",
    policy_over_cap: () => "today's email cap is used up. try again tomorrow.",
    policy_failed: () => "couldn't load who needs the policy update. try again.",
    finish_sent: (c: AdminCounts) =>
      `finish-your-profile email sent to ${c.n} ${c.n === 1 ? "person" : "people"}.${c.f ? ` ${c.f} failed: click again to retry them.` : ""}${c.left ? ` ${c.left} not started: click again.` : ""}`,
    finish_none: () => "nobody is waiting for the finish-your-profile email.",
    finish_failed: () => "couldn't load the early signups. if this keeps happening, run migration 009.",
    leads_sent: (c: AdminCounts) =>
      `finish-signing-up email sent to ${c.n} ${c.n === 1 ? "lead" : "leads"}.${c.f ? ` ${c.f} failed: click again to retry them.` : ""}${c.left ? ` ${c.left} not started: click again.` : ""}`,
    leads_none: () => "no leads are waiting for the finish-signing-up email.",
    leads_failed: () => "couldn't load the leads. if this keeps happening, run migration 009.",
    unavailable: () => "the matching store isn't configured.",
    bad_request: () => "that form was incomplete. refresh and try again.",
  },
} as const;

export type AdminResult = keyof typeof adminPage.results;

export function isAdminResult(value: unknown): value is AdminResult {
  return typeof value === "string" && Object.hasOwn(adminPage.results, value);
}
