import { adminPage as copy, isAdminResult, type AdminCounts } from "@/content/admin";
import { emailPhotoFor, leadPhotoFor } from "@/lib/email-photo";
import { runMatching } from "@/lib/matching";
import { nextBostonHour } from "@/lib/next-thursday";
import type { MatchRun, Member, Unmatched } from "@/lib/matching/types";
import { adminHeaders, adminNotAllowed, guardAdmin } from "@/lib/server/admin-auth";
import {
  lostMember,
  matchFoundList,
  notYetConsented,
  recipientCount,
  sendable,
  sendPlan,
  splitByConsent,
  STUCK_MS,
} from "@/lib/server/admin-round";
import { escapeHtml as esc } from "@/lib/server/email";
import { dailyCap, matchFrom, orderContacts, introText, resendConfigured } from "@/lib/server/intro-email";
import {
  getMatchingStore,
  isMatchingSchemaMissing,
  type Contact,
  type IncompleteMember,
  type MatchingStore,
  type Round,
  type RoundIntroRow,
} from "@/lib/server/matching-store";
import { logServer, storeErrorFields } from "@/lib/server/store";

// GET /admin: the owner's page for the weekly intros. Basic auth (ADMIN_PASSWORD). A route
// handler that returns plain HTML: no client JavaScript and no inline script (the CSP stays
// strict), no React tree to cache, and it can answer 401 with WWW-Authenticate. Forms post to
// /admin/round, /admin/intro, /admin/send and /admin/policy, which 303 back here.
//
// Shows: setup problems, today's email quota, the contact-sharing opt-in with the policy update
// button, the draft round (each intro's people, percent, reasons, status, remove/restore and an
// escaped text preview of the exact email), the send form with its required checkbox, who is
// unmatched and why, incomplete profiles, and pool stats.

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
};

const p = (text: string, cls = "") => `<p${cls ? ` class="${cls}"` : ""}>${esc(text)}</p>`;

function countParam(params: URLSearchParams, name: string): number {
  const raw = params.get(name);
  return raw && /^\d{1,6}$/.test(raw) ? Number(raw) : 0;
}

function banner(params: URLSearchParams): string {
  const result = params.get("result");
  if (!isAdminResult(result)) return "";
  const counts: AdminCounts = { n: countParam(params, "n"), f: countParam(params, "f"), left: countParam(params, "left") };
  return `<p class="banner" role="status">${esc(copy.results[result](counts))}</p>`;
}

function personLine(id: number, contacts: Map<number, Contact>, members: Map<number, Member>, waiting: Set<number>): string {
  const m = contacts.get(id) ?? members.get(id);
  if (!m) return `<li>#${id} <span class="warn">${esc(copy.memberGone)}</span></li>`;
  const stage = copy.lifeStage[m.lifeStage] ?? m.lifeStage;
  const gone = contacts.has(id)
    ? ""
    : waiting.has(id)
      ? ` <span class="tag">${esc(copy.notYetYes)}</span>`
      : ` <span class="warn">${esc(copy.memberGone)}</span>`;
  return `<li><strong>${esc(m.firstName)}</strong> #${m.id} · ${esc(copy.age(m.age))} · ${esc(m.neighborhood)} · ${esc(stage)}${gone}</li>`;
}

function introCard(
  row: RoundIntroRow,
  index: number,
  contacts: Map<number, Contact>,
  members: Map<number, Member>,
  contactsLoaded: boolean,
  now: number,
  waiting: Set<number>,
): string {
  const people = row.memberIds.map((id) => personLine(id, contacts, members, waiting)).join("");
  const reasons = row.reasons.map((r) => `<li>${esc(r.text)}</li>`).join("");
  const notes: string[] = [];
  let stuckForm = "";
  if (row.status === "sending") {
    const t = row.claimedAt ? Date.parse(row.claimedAt) : NaN;
    const stuck = !(Number.isFinite(t) && now - t < STUCK_MS);
    notes.push(stuck ? copy.stuck : copy.sendingRecent);
    if (stuck) {
      stuckForm = `<form method="post" action="/admin/intro">
<input type="hidden" name="intro_id" value="${row.id}">
<input type="hidden" name="stuck" value="1">
<button class="ghost">${esc(copy.markStuck)}</button>
</form>`;
    }
  }
  if (row.status !== "sent" && row.status !== "removed" && lostMember(row)) notes.push(copy.memberLeft);
  const isWaiting = (row.status === "draft" || row.status === "failed") && row.memberIds.some((id) => waiting.has(id));
  if (isWaiting) notes.push(copy.waitingNote);
  if (row.error) notes.push(copy.errorCode(row.error));
  if (row.sentAt) notes.push(`${copy.status.sent} ${when(row.sentAt)}`);

  let toggle = "";
  if ((row.status === "draft" || row.status === "removed" || row.status === "failed")) {
    const removed = row.status !== "removed";
    toggle = `<form method="post" action="/admin/intro">
<input type="hidden" name="intro_id" value="${row.id}">
<input type="hidden" name="removed" value="${removed ? "1" : "0"}">
<button class="${removed ? "ghost" : ""}">${esc(removed ? copy.remove : copy.restore)}</button>
</form>`;
  }

  let preview = "";
  if (contactsLoaded && row.status !== "sent" && row.status !== "removed") {
    const ordered = orderContacts(row.memberIds, [...contacts.values()]);
    if (ordered) {
      const text = introText({ id: row.id, kind: row.kind, percent: row.percent, reasons: row.reasons }, ordered);
      preview = `<details><summary>${esc(copy.previewHeading)}</summary><pre>${esc(text)}</pre></details>`;
    }
  }

  return `<article class="${esc(row.status)}">
<h3>${esc(copy.introHeading(index + 1, row.kind, row.percent))} <span class="tag">${esc(isWaiting ? copy.notYetYes : copy.status[row.status])}</span></h3>
<p class="meta">intro #${row.id} · ${esc(copy.score(row.score))}</p>
<ul class="people">${people}</ul>
<p class="label">${esc(copy.reasonsHeading)}</p>
<ul>${reasons || `<li>${esc(copy.none)}</li>`}</ul>
${notes.map((n) => p(n, "note")).join("")}
${toggle}${stuckForm}
${preview}
</article>`;
}

function histogramText(histogram: number[]): string {
  const max = Math.max(1, ...histogram);
  return histogram
    .map((n, i) => {
      const bar = "#".repeat(Math.round((n / max) * 40));
      return `${(i / 10).toFixed(1)}-${((i + 1) / 10).toFixed(1)}  ${bar} ${n}`;
    })
    .join("\n");
}

function statsSection(run: MatchRun | null, members: Map<number, Member>): string {
  if (!run) return "";
  const counts = Object.entries(run.compatibleCounts)
    .map(([id, n]) => ({ id: Number(id), n }))
    .sort((a, b) => a.n - b.n || a.id - b.id)
    .map(({ id, n }) => `<li>${esc(members.get(id)?.firstName ?? "?")} #${id}: ${n}</li>`)
    .join("");
  return `<section><h2>${esc(copy.statsHeading)}</h2>
<p class="label">${esc(copy.histogram)}</p>
<pre>${esc(histogramText(run.histogram))}</pre>
<details><summary>${esc(copy.compatible)}</summary><ul class="cols">${counts || `<li>${esc(copy.none)}</li>`}</ul></details>
</section>`;
}

type UnmatchedRow = { id: number; why: string };

function unmatchedSection(rows: UnmatchedRow[], members: Map<number, Member>, incomplete: IncompleteMember[]): string {
  const list = rows
    .map((r) => `<li><strong>${esc(members.get(r.id)?.firstName ?? "?")}</strong> #${r.id}: ${esc(r.why)}</li>`)
    .join("");
  const inc = incomplete
    .map((m) => `<li><strong>${esc(m.firstName)}</strong> #${m.id}: ${esc(copy.incomplete(m.missing))}</li>`)
    .join("");
  return `<section><h2>${esc(copy.unmatchedHeading)}</h2><ul>${list || `<li>${esc(copy.none)}</li>`}</ul>
<h2>${esc(copy.incompleteHeading)}</h2><ul>${inc || `<li>${esc(copy.none)}</li>`}</ul></section>`;
}

/** Who sits out this draft and why: the matcher's reason when it has one, else what happened in the draft. */
function unmatchedForRound(round: Round, run: MatchRun | null, pool: Member[]): UnmatchedRow[] {
  const active = new Set<number>();
  const removed = new Set<number>();
  for (const row of round.intros) {
    for (const id of row.memberIds) (row.status === "removed" ? removed : active).add(id);
  }
  const why = new Map<number, Unmatched["why"]>((run?.unmatched ?? []).map((u) => [u.memberId, u.why]));
  return pool
    .filter((m) => !active.has(m.id))
    .map((m) => {
      const w = why.get(m.id);
      return {
        id: m.id,
        why: removed.has(m.id) ? copy.removedWhy : w ? copy.unmatchedWhy[w] : copy.notInDraft,
      };
    });
}

/** The newest sent round, read only: who was introduced and each intro's final status. */
function lastRoundSection(round: Round, members: Map<number, Member>): string {
  const sentAt = round.intros
    .map((r) => r.sentAt)
    .filter((t): t is string => Boolean(t))
    .sort()
    .at(-1);
  const sent = round.intros.filter((r) => r.status === "sent").length;
  const rows = round.intros
    .map((row, i) => {
      const names = row.memberIds.map((id) => `${esc(members.get(id)?.firstName ?? "?")} #${id}`).join(", ");
      return `<li>${esc(copy.introHeading(i + 1, row.kind, row.percent))}: ${names} <span class="tag">${esc(copy.status[row.status])}</span></li>`;
    })
    .join("");
  return `<section><h2>${esc(copy.lastRoundHeading(round.id, when(sentAt ?? round.createdAt)))}</h2>
${p(copy.lastRoundSummary(sent, round.intros.length - sent), "meta")}
<ul>${rows || `<li>${esc(copy.none)}</li>`}</ul></section>`;
}

function page(body: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="same-origin"><title>${esc(copy.title)}</title>
<style>
:root{--bg:#f2f7f9;--paper:#fff;--ink:#08283a;--soft:#44606f;--accent:#0593c6;--warn:#b4234d}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif;padding:24px 16px}
main{max-width:900px;margin:0 auto}h1{margin:0 0 8px}h2{margin:28px 0 8px;font-size:1.2rem}h3{margin:0 0 4px;font-size:1.05rem}
section,article{background:var(--paper);border-radius:14px;padding:16px 18px;margin:14px 0}
article.removed{opacity:.6}article.failed,article.sending{border-left:4px solid var(--warn)}
.meta,.note,.label{color:var(--soft);font-size:.9rem;margin:4px 0}.label{margin-top:10px;font-weight:600}
.warn,.problem{color:var(--warn)}.problem{font-weight:600}
.banner{background:var(--paper);border-left:4px solid var(--accent);padding:10px 14px;border-radius:8px;margin:16px 0}
.tag{font-size:.8rem;font-weight:600;color:var(--soft);border:1px solid #c9d6dd;border-radius:999px;padding:1px 8px;margin-left:6px}
ul{margin:4px 0;padding-left:20px}.people{list-style:none;padding:0}.cols{columns:2}
pre{white-space:pre-wrap;word-break:break-word;background:#f6f8fa;border-radius:8px;padding:12px;font-size:.85rem}
form{margin:10px 0 0}button{font:inherit;font-weight:600;border:0;border-radius:999px;padding:9px 20px;cursor:pointer;background:var(--accent);color:#fff}
button.ghost{background:transparent;color:var(--warn);border:2px solid var(--warn)}button.big{padding:12px 28px;font-size:1.05rem}
label{display:block;margin:8px 0}details{margin-top:10px}summary{cursor:pointer;color:var(--soft)}
</style></head><body><main>
<h1>${esc(copy.title)}</h1>
<p><a href="/admin/preview">preview who would match (everyone verified, read only) →</a></p>
${body}
</main></body></html>`;
}

function htmlResponse(body: string): Response {
  return new Response(page(body), { headers: adminHeaders() });
}

async function loadEverything(store: MatchingStore) {
  const [pool, preview, round, sentToday, pastPairs, constants, priorityIds] = await Promise.all([
    store.loadPool(),
    store.loadPreviewPool(),
    store.openRound(),
    store.countSentToday(),
    store.loadPastPairs(),
    store.loadFrozenConstants(),
    store.loadPriorityIds(),
  ]);
  return { pool, preview, round, sentToday, pastPairs, constants, priorityIds };
}

export async function GET(request: Request) {
  const refused = guardAdmin(request, { post: false });
  if (refused) return refused;

  const params = new URL(request.url).searchParams;
  const parts: string[] = [banner(params)];

  const problems: string[] = [];
  const store = getMatchingStore();
  if (!store) problems.push(copy.setup.noStore);
  else if (store.kind === "memory") problems.push(copy.setup.memoryStore);
  if (!resendConfigured()) problems.push(copy.setup.noResend);
  if (matchFrom().problem) problems.push(copy.setup.badFrom);

  const setup = () =>
    problems.length
      ? `<section><h2>${esc(copy.setupHeading)}</h2>${problems.map((t) => p(t, "problem")).join("")}</section>`
      : "";

  if (!store) return htmlResponse(parts.join("") + setup());

  let data: Awaited<ReturnType<typeof loadEverything>>;
  try {
    data = await loadEverything(store);
  } catch (err) {
    logServer("error", "admin_load_failed", storeErrorFields(err));
    problems.push(isMatchingSchemaMissing(err) ? copy.setup.migration : copy.setup.loadFailed);
    return htmlResponse(parts.join("") + setup());
  }
  const { pool, preview, round, sentToday, pastPairs, constants, priorityIds } = data;
  // Everyone verified, so a draft made with "include everyone" still shows names.
  const members = new Map([...preview.members, ...pool.members].map((m) => [m.id, m]));
  const waiting = notYetConsented(preview);
  const cap = dailyCap();
  const fit = Math.max(0, cap - sentToday);
  const now = Date.now();

  // A fresh run for the unmatched reasons and the stats. Pure and deterministic, so with the
  // same pool it says the same thing the draft was made from. A draft that holds anyone who
  // hasn't said yes was made with "include everyone", so it reruns on that pool.
  const everyone = round?.intros.some((r) => r.memberIds.some((id) => waiting.has(id))) ?? false;
  const runPool = everyone ? preview.members : pool.members;
  let run: MatchRun | null = null;
  try {
    run = runMatching({ members: runPool, pastPairs, constants, priorityIds });
  } catch (err) {
    logServer("error", "admin_match_preview_failed", { error: err instanceof Error ? err.name : "unknown" });
  }

  parts.push(setup());
  parts.push(`<section>${p(copy.quota(sentToday, cap))}</section>`);

  // Opt-in for contact sharing.
  const consent = [`<h2>${esc(copy.consentHeading)}</h2>`, p(copy.consent(pool.members.length, pool.notConsented))];
  if (pool.notConsented > 0 && fit > 0) {
    consent.push(`<form method="post" action="/admin/policy"><button>${esc(copy.policyButton(Math.min(fit, pool.notConsented)))}</button></form>`);
    consent.push(p(copy.policyNote, "note"));
  } else if (pool.notConsented === 0) {
    consent.push(p(copy.policyNone, "note"));
  }
  parts.push(`<section>${consent.join("")}</section>`);

  // Early signups: the one-time "finish your profile" email (migration 009).
  const early = await store.listFinishProfile().catch((err: unknown) => {
    logServer("error", "admin_finish_list_failed", storeErrorFields(err));
    return null;
  });
  if (early && early.length > 0) {
    const rows = early
      .map((m) => `<li><strong>${esc(m.firstName || "?")}</strong> #${m.id} · ${esc(copy.photoNames[emailPhotoFor(m)])}</li>`)
      .join("");
    parts.push(`<section><h2>${esc(copy.finishHeading)}</h2>${p(copy.finishNote, "note")}<ul>${rows}</ul>
<form method="post" action="/admin/finish"><input type="hidden" name="expected" value="${early.length}">
<label><input type="checkbox" name="confirm" value="1" required> ${esc(copy.finishConfirm(early.length))}</label>
<button>${esc(copy.finishButton(early.length))}</button></form></section>`);
  }

  // Leads: the one-time "finish signing up" email (migration 009). Addresses stay off the page.
  const leads = await store.listFinishSignup().catch((err: unknown) => {
    logServer("error", "admin_leads_list_failed", storeErrorFields(err));
    return null;
  });
  if (leads && leads.length > 0) {
    const counts = { walk: 0, friends: 0, roadTrip: 0 };
    for (const l of leads) counts[leadPhotoFor(l.id)]++;
    const split = (Object.keys(counts) as Array<keyof typeof counts>)
      .map((k) => `${counts[k]} ${copy.photoNames[k]}`)
      .join(", ");
    parts.push(`<section><h2>${esc(copy.leadsHeading)}</h2>${p(copy.leadsNote, "note")}${p(`${leads.length} leads: ${split}`)}
<form method="post" action="/admin/leads"><input type="hidden" name="expected" value="${leads.length}">
<label><input type="checkbox" name="confirm" value="1" required> ${esc(copy.leadsConfirm(leads.length))}</label>
<button>${esc(copy.leadsButton(leads.length))}</button></form></section>`);
  }

  if (!round) {
    parts.push(`<section><h2>${esc(copy.poolHeading)}</h2>${p(copy.pool(pool.members.length))}
<form method="post" action="/admin/round"><input type="hidden" name="action" value="create">
<label><input type="checkbox" name="everyone" value="yes" checked> ${esc(copy.makeEveryone(waiting.size))}</label>
<button class="big">${esc(copy.makeButton)}</button></form>
${p(copy.makeNote, "note")}</section>`);
    // After a send the round closes, so show it here: the owner sees it went out.
    const last = await store.lastSentRound().catch((err: unknown) => {
      logServer("error", "admin_last_round_failed", storeErrorFields(err));
      return null;
    });
    if (last) parts.push(lastRoundSection(last, members));
    const rows = (run?.unmatched ?? []).map((u) => ({ id: u.memberId, why: copy.unmatchedWhy[u.why] }));
    parts.push(unmatchedSection(rows, members, pool.incomplete));
    parts.push(statsSection(run, members));
    return htmlResponse(parts.join("\n"));
  }

  // Fresh contacts for the previews, the same rows a send would use.
  const previewIds = [...new Set(round.intros.filter((r) => r.status !== "sent").flatMap((r) => r.memberIds))];
  let contacts = new Map<number, Contact>();
  let contactsLoaded = false;
  try {
    contacts = new Map((await store.loadContacts(previewIds)).map((c) => [c.id, c]));
    contactsLoaded = true;
  } catch (err) {
    logServer("error", "admin_contacts_failed", storeErrorFields(err));
    parts.push(`<section>${p(copy.setup.loadFailed, "problem")}</section>`);
  }

  const plan = sendPlan(round, now);
  const split = splitByConsent(sendable(plan), waiting);
  const toSend = split.ready;
  const recipients = recipientCount(toSend);
  const anySent = round.intros.some((r) => r.status === "sent" || r.status === "sending");

  const cards = round.intros
    .map((row, i) => introCard(row, i, contacts, members, contactsLoaded, now, waiting))
    .join("\n");
  parts.push(`<h2>${esc(copy.roundHeading(round.id, when(round.createdAt)))}</h2>
${p(copy.constants(round.constants.floor, round.constants.p95), "meta")}
${cards}`);

  // Intros waiting on a yes: the "we found you a match" email to whoever hasn't had a yes link.
  if (split.waiting.length > 0) {
    const ask: string[] = [`<h2>${esc(copy.matchFoundHeading)}</h2>`, p(copy.matchFoundNote(split.waiting.length), "note")];
    const people = await matchFoundList(store, round.id, now).catch((err: unknown) => {
      logServer("error", "admin_matchfound_list_failed", storeErrorFields(err));
      return null;
    });
    if (people === null) ask.push(p(copy.setup.loadFailed, "problem"));
    else if (people.length === 0) ask.push(p(copy.matchFoundAllAsked));
    else {
      const rows = people
        .map((m) => `<li><strong>${esc(m.firstName || "?")}</strong> #${m.id} · ${esc(copy.photoNames[emailPhotoFor(m.member)])}</li>`)
        .join("");
      ask.push(`<ul>${rows}</ul>
<form method="post" action="/admin/matchfound">
<input type="hidden" name="round_id" value="${round.id}">
<input type="hidden" name="expected" value="${people.length}">
<label><input type="checkbox" name="confirm" value="1" required> ${esc(copy.matchFoundConfirm(people.length))}</label>
<label><input type="radio" name="when" value="8am" checked> ${esc(copy.sendAt8(nextBostonHour(new Date(now), 8)))}</label>
<label><input type="radio" name="when" value="now"> ${esc(copy.sendNow)}</label>
<button class="big">${esc(copy.matchFoundButton(people.length))}</button>
</form>`);
    }
    parts.push(`<section>${ask.join("\n")}</section>`);
  }

  const send: string[] = [`<h2>${esc(copy.sendHeading)}</h2>`];
  if (toSend.length === 0) {
    send.push(p(split.waiting.length > 0 ? copy.nothingReady : copy.nothingToSend));
  } else {
    send.push(p(copy.sendRecipients(recipients, fit)));
    if (recipients > fit) {
      send.push(p(copy.sendOverCap, "problem"));
    } else {
      send.push(`<form method="post" action="/admin/send">
<input type="hidden" name="round_id" value="${round.id}">
<input type="hidden" name="expected" value="${toSend.length}">
<label><input type="checkbox" name="confirm" value="yes" required> ${esc(copy.sendConfirm(toSend.length))}</label>
<label><input type="radio" name="when" value="8am" checked> ${esc(copy.sendAt8(nextBostonHour(new Date(), 8)))}</label>
<label><input type="radio" name="when" value="now"> ${esc(copy.sendNow)}</label>
<button class="big">${esc(copy.sendButton(toSend.length))}</button>
</form>`);
    }
  }
  if (!anySent) {
    send.push(`<form method="post" action="/admin/round">
<input type="hidden" name="action" value="discard">
<input type="hidden" name="round_id" value="${round.id}">
<button class="ghost">${esc(copy.discardButton)}</button>
</form>${p(copy.discardNote, "note")}`);
  }
  parts.push(`<section>${send.join("\n")}</section>`);

  parts.push(unmatchedSection(unmatchedForRound(round, run, runPool), members, everyone ? preview.incomplete : pool.incomplete));
  parts.push(statsSection(run, members));
  return htmlResponse(parts.join("\n"));
}

const notAllowed = adminNotAllowed("GET");
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
