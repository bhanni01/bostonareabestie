import { adminNotAllowed, backToAdmin, formId, guardAdmin, readAdminForm } from "@/lib/server/admin-auth";
import {
  lostMember,
  notYetConsented,
  recipientCount,
  runLimited,
  sendable,
  sendPlan,
  splitByConsent,
} from "@/lib/server/admin-round";
import { dailyCap, orderContacts, resendConfigured, sendIntroEmail } from "@/lib/server/intro-email";
import { nextBostonHour } from "@/lib/next-thursday";
import { getMatchingStore, type Contact, type RoundIntroRow } from "@/lib/server/matching-store";
import { logServer, storeErrorFields } from "@/lib/server/store";

// POST /admin/send (form: round_id, expected, confirm=yes, when=now|8am) from /admin. Sends the
// open draft's kept intros, one Resend POST /emails per intro, 3 at a time. when=8am hands them
// to Resend now with scheduled_at set to the next 8am in Boston; they count as sent here.
//
// Never twice: every intro is claimed in the database first (claim_match_intro: draft, failed,
// or a `sending` row whose last try is 5 minutes to 24 hours old -> sending; only one caller
// wins), and every email carries the Resend Idempotency-Key intro-<id>, so a retry of a send that
// died mid-way is dropped by Resend if the first one landed. Older `sending` rows are shown on
// /admin for a hand check and never retried.
//
// Refuses when the round or the number of intros changed since the page was loaded, when the
// "i checked" box is unticked, and when the recipients would pass RESEND_DAILY_CAP today.
// Intros where someone hasn't said yes to sharing contact details yet stay in the draft, untouched,
// for a later send. Contacts are reloaded here, so anyone who unverified, paused, withdrew consent or was deleted
// since the draft drops their intro (failed: member_ineligible). Then a 303 back to /admin.

export const maxDuration = 60;

const CONCURRENCY = 3;
/** Stop starting new intros after this, so the function answers before maxDuration. */
const BUDGET_MS = 45_000;

export async function POST(request: Request) {
  const started = Date.now();
  const refused = guardAdmin(request, { post: true });
  if (refused) return refused;
  const parsed = await readAdminForm(request);
  if (!parsed.ok) return parsed.response;
  const { form } = parsed;

  const roundId = formId(form, "round_id");
  const expectedRaw = form.get("expected");
  const expected = expectedRaw && /^\d{1,6}$/.test(expectedRaw) ? Number(expectedRaw) : null;
  if (roundId === null || expected === null) return backToAdmin("bad_request");
  if (form.get("confirm") !== "yes") return backToAdmin("not_confirmed");
  const when = form.get("when") ?? "now";
  if (when !== "now" && when !== "8am") return backToAdmin("bad_request");
  const scheduledAt = when === "8am" ? nextBostonHour(new Date(started), 8) : undefined;

  const store = getMatchingStore();
  if (!store) return backToAdmin("unavailable");
  if (!resendConfigured() && process.env.NODE_ENV === "production") return backToAdmin("resend_missing");

  let rows: RoundIntroRow[];
  let contacts: Contact[];
  try {
    const round = await store.openRound();
    if (!round || round.id !== roundId) return backToAdmin("round_changed");
    const waiting = notYetConsented(await store.loadPreviewPool());
    rows = splitByConsent(sendable(sendPlan(round, started)), waiting).ready;
    if (rows.length !== expected) {
      logServer("warn", "admin_send_count_mismatch", { roundId, expected, actual: rows.length });
      return backToAdmin("count_mismatch");
    }
    if (rows.length === 0) return backToAdmin("sent", { n: 0 });

    const recipients = recipientCount(rows);
    const sentToday = await store.countSentToday();
    const cap = dailyCap();
    if (sentToday + recipients > cap) {
      logServer("warn", "admin_send_over_cap", { roundId, recipients, sentToday, cap });
      return backToAdmin("over_cap");
    }
    contacts = await store.loadContacts([...new Set(rows.flatMap((r) => r.memberIds))]);
  } catch (err) {
    logServer("error", "admin_send_load_failed", { roundId, ...storeErrorFields(err) });
    return backToAdmin("send_failed");
  }

  let sent = 0;
  let failed = 0;
  const deadline = started + BUDGET_MS;

  const sendOne = async (row: RoundIntroRow) => {
    try {
      if (!(await store.claimIntro(row.id))) {
        logServer("info", "admin_intro_claim_lost", { introId: row.id });
        return;
      }
    } catch (err) {
      failed++;
      logServer("error", "admin_intro_claim_failed", { introId: row.id, ...storeErrorFields(err) });
      return;
    }

    // A deleted member drops out of the intro's member list (on delete cascade). A group that
    // lost someone is not the group the owner checked, so it never goes out short.
    if (lostMember(row)) {
      failed++;
      logServer("warn", "admin_intro_member_left", { introId: row.id });
      await store.failIntro(row.id, "member_left").catch((err: unknown) => {
        logServer("error", "admin_intro_fail_record_failed", { introId: row.id, ...storeErrorFields(err) });
      });
      return;
    }
    const ordered = orderContacts(row.memberIds, contacts);
    if (!ordered) {
      failed++;
      logServer("warn", "admin_intro_ineligible", { introId: row.id });
      await store.failIntro(row.id, "member_ineligible").catch((err: unknown) => {
        logServer("error", "admin_intro_fail_record_failed", { introId: row.id, ...storeErrorFields(err) });
      });
      return;
    }

    const result = await sendIntroEmail(
      { id: row.id, kind: row.kind, percent: row.percent, reasons: row.reasons },
      ordered,
      scheduledAt,
    );
    if (result.ok) {
      sent++;
      // If this write fails the row stays `sending`: /admin shows it, and a later send reuses the
      // same Resend key, so the email still never goes twice.
      await store.finishIntro(row.id, result.resendId).catch((err: unknown) => {
        logServer("error", "admin_intro_finish_failed", { introId: row.id, ...storeErrorFields(err) });
      });
    } else if (result.code === "timeout" || result.code === "network") {
      // Maybe sent, maybe not: leave it `sending`. After 5 minutes a send click claims it again
      // and reuses the same Resend key, which drops the email if the first try landed.
      failed++;
      logServer("warn", "admin_intro_unsure", { introId: row.id, code: result.code });
    } else {
      failed++;
      await store.failIntro(row.id, result.code).catch((err: unknown) => {
        logServer("error", "admin_intro_fail_record_failed", { introId: row.id, ...storeErrorFields(err) });
      });
    }
  };

  const begun = await runLimited(rows, CONCURRENCY, sendOne, () => Date.now() > deadline);
  const left = rows.length - begun;
  logServer("info", "admin_send_done", { roundId, sent, failed, left, scheduled: Boolean(scheduledAt), ms: Date.now() - started });
  if (scheduledAt && left === 0) return backToAdmin("scheduled", { n: sent, f: failed });
  return backToAdmin(left > 0 ? "partial" : "sent", { n: sent, f: failed, left });
}

const notAllowed = adminNotAllowed("POST");
export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
