import { emailPhotoFor } from "@/lib/email-photo";
import { nextBostonHour } from "@/lib/next-thursday";
import { adminNotAllowed, backToAdmin, formId, guardAdmin, readAdminForm } from "@/lib/server/admin-auth";
import { matchFoundList, runLimited, type MatchFoundPerson } from "@/lib/server/admin-round";
import { dailyCap, sendMatchFoundEmail, shareOkUrl } from "@/lib/server/intro-email";
import { getMatchingStore } from "@/lib/server/matching-store";
import { logServer, storeErrorFields } from "@/lib/server/store";
import { generateToken } from "@/lib/server/verification";

// POST /admin/matchfound (form: round_id, expected, confirm=1, when=now|8am) from /admin. For a
// draft made with "include everyone": emails each member of a kept intro who hasn't said yes to
// sharing contact details "we found you a match", with their own single-use /share-ok#token=…
// link (only the hash is stored). The email names nobody. Someone who was ever sent a yes link
// (this email or the policy update) is skipped, so a second click never emails them again.
// when=8am hands the emails to Resend now, scheduled for the next 8am in Boston.

export const maxDuration = 60;

const CONCURRENCY = 3;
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
  if (form.get("confirm") !== "1") return backToAdmin("not_confirmed");
  const when = form.get("when") ?? "now";
  if (when !== "now" && when !== "8am") return backToAdmin("bad_request");
  const scheduledAt = when === "8am" ? nextBostonHour(new Date(started), 8) : undefined;

  const store = getMatchingStore();
  if (!store) return backToAdmin("unavailable");

  let people: MatchFoundPerson[];
  try {
    const list = await matchFoundList(store, roundId, started);
    if (list === null) return backToAdmin("round_changed");
    people = list;
    if (people.length === 0) return backToAdmin("matchfound_none");
    if (people.length !== expected) return backToAdmin("count_mismatch");
    if ((await store.countSentToday()) + people.length > dailyCap()) return backToAdmin("over_cap");
  } catch (err) {
    logServer("error", "admin_matchfound_load_failed", storeErrorFields(err));
    return backToAdmin("matchfound_failed");
  }

  let sent = 0;
  let failed = 0;
  const begun = await runLimited(
    people,
    CONCURRENCY,
    async (person) => {
      const { token, tokenHash } = generateToken();
      try {
        await store.createShareToken(person.id, tokenHash);
      } catch (err) {
        failed++;
        logServer("error", "admin_share_token_failed", { signupId: person.id, ...storeErrorFields(err) });
        return;
      }
      const photo = emailPhotoFor(person.member);
      const result = await sendMatchFoundEmail(person, roundId, shareOkUrl(token), photo, scheduledAt);
      if (result.ok) {
        sent++;
        return;
      }
      failed++;
      // Refused: drop the link so the next click asks again. A timeout may have landed, so it stays.
      if (result.code !== "timeout" && result.code !== "network") {
        await store.dropShareToken(tokenHash).catch((err: unknown) => {
          logServer("error", "admin_share_token_drop_failed", { signupId: person.id, ...storeErrorFields(err) });
        });
      }
    },
    () => Date.now() > started + BUDGET_MS,
  );

  logServer("info", "admin_matchfound_done", {
    roundId,
    sent,
    failed,
    notStarted: people.length - begun,
    scheduled: Boolean(scheduledAt),
  });
  return backToAdmin("matchfound_sent", { n: sent, f: failed, left: people.length - begun });
}

const notAllowed = adminNotAllowed("POST");
export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
