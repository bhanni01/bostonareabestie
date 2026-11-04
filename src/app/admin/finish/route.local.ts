import { emailPhotoFor } from "@/lib/email-photo";
import { adminNotAllowed, backToAdmin, guardAdmin, readAdminForm } from "@/lib/server/admin-auth";
import { runLimited } from "@/lib/server/admin-round";
import { dailyCap, resendConfigured, sendFinishProfileEmail } from "@/lib/server/intro-email";
import { getMatchingStore, type FinishProfileMember } from "@/lib/server/matching-store";
import { logServer, storeErrorFields } from "@/lib/server/store";

// POST /admin/finish from /admin: the "finish your profile" email to early signups (no confirmed
// email, or missing answers matching needs). One email per person, ever: each row is claimed in
// the database before sending (migration 009). Needs the "i checked" box and the count the page
// showed, so a stale tab can't send to a different list. Then a 303 back to /admin.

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

  if (form.get("confirm") !== "1") return backToAdmin("not_confirmed");
  if (!resendConfigured()) return backToAdmin("resend_missing");
  const store = getMatchingStore();
  if (!store) return backToAdmin("unavailable");

  let members: FinishProfileMember[];
  let fit: number;
  try {
    members = await store.listFinishProfile();
    fit = dailyCap() - (await store.countSentToday());
  } catch (err) {
    logServer("error", "admin_finish_load_failed", storeErrorFields(err));
    return backToAdmin("finish_failed");
  }
  if (members.length === 0) return backToAdmin("finish_none");
  if (String(members.length) !== form.get("expected")) return backToAdmin("count_mismatch");
  if (members.length > fit) return backToAdmin("over_cap");

  let sent = 0;
  let failed = 0;
  const begun = await runLimited(
    members,
    CONCURRENCY,
    async (member) => {
      let claimed: boolean;
      try {
        claimed = await store.claimFinishProfile(member.id);
      } catch (err) {
        failed++;
        logServer("error", "admin_finish_claim_failed", { signupId: member.id, ...storeErrorFields(err) });
        return;
      }
      if (!claimed) return; // another click already sent it
      const result = await sendFinishProfileEmail(member, emailPhotoFor(member));
      if (result.ok) {
        sent++;
        return;
      }
      failed++;
      // A refused email never reached them: release so a later click tries again. A timeout may
      // have landed, so that one stays marked as sent.
      if (result.code !== "timeout" && result.code !== "network") {
        await store.releaseFinishProfile(member.id).catch((err: unknown) => {
          logServer("error", "admin_finish_release_failed", { signupId: member.id, ...storeErrorFields(err) });
        });
      }
    },
    () => Date.now() > started + BUDGET_MS,
  );

  logServer("info", "admin_finish_done", { sent, failed, notStarted: members.length - begun });
  return backToAdmin("finish_sent", { n: sent, f: failed, left: members.length - begun });
}

const notAllowed = adminNotAllowed("POST");
export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
