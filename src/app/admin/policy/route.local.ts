import { adminNotAllowed, backToAdmin, guardAdmin, readAdminForm } from "@/lib/server/admin-auth";
import { runLimited } from "@/lib/server/admin-round";
import { dailyCap, sendShareConsentEmail, shareOkUrl } from "@/lib/server/intro-email";
import { getMatchingStore } from "@/lib/server/matching-store";
import { logServer, storeErrorFields } from "@/lib/server/store";
import { generateToken } from "@/lib/server/verification";

// POST /admin/policy from /admin: the policy update email to verified members who haven't said
// yes to sharing contact details. One email per member, each with its own single-use
// /share-ok#token=… link (only the hash is stored). As many as fit under RESEND_DAILY_CAP
// today; the rest wait for another click on a later day. Then a 303 back to /admin.

export const maxDuration = 60;

const CONCURRENCY = 3;
const BUDGET_MS = 45_000;

export async function POST(request: Request) {
  const started = Date.now();
  const refused = guardAdmin(request, { post: true });
  if (refused) return refused;
  const parsed = await readAdminForm(request);
  if (!parsed.ok) return parsed.response;

  const store = getMatchingStore();
  if (!store) return backToAdmin("unavailable");

  let members: Array<{ id: number; email: string; firstName: string }>;
  let fit: number;
  try {
    fit = dailyCap() - (await store.countSentToday());
    if (fit <= 0) return backToAdmin("policy_over_cap");
    members = await store.listNeedingShareConsent(fit);
  } catch (err) {
    logServer("error", "admin_policy_load_failed", storeErrorFields(err));
    return backToAdmin("policy_failed");
  }
  if (members.length === 0) return backToAdmin("policy_none");

  let sent = 0;
  let failed = 0;
  const begun = await runLimited(
    members.slice(0, fit),
    CONCURRENCY,
    async (member) => {
      const { token, tokenHash } = generateToken();
      try {
        await store.createShareToken(member.id, tokenHash);
      } catch (err) {
        failed++;
        logServer("error", "admin_share_token_failed", { signupId: member.id, ...storeErrorFields(err) });
        return;
      }
      const result = await sendShareConsentEmail(member, shareOkUrl(token));
      if (result.ok) {
        sent++;
        return;
      }
      failed++;
      // A refused email never reached them: drop the link so the next click asks again. A timeout
      // may have landed, so that link stays (and so does the member's place off the list).
      if (result.code !== "timeout" && result.code !== "network") {
        await store.dropShareToken(tokenHash).catch((err: unknown) => {
          logServer("error", "admin_share_token_drop_failed", { signupId: member.id, ...storeErrorFields(err) });
        });
      }
    },
    () => Date.now() > started + BUDGET_MS,
  );

  // A full batch may mean more are waiting; an unfinished one surely does.
  const left = begun < members.length || members.length >= fit ? 1 : 0;
  logServer("info", "admin_policy_done", { sent, failed, notStarted: members.length - begun });
  return backToAdmin("policy_sent", { n: sent, f: failed, left });
}

const notAllowed = adminNotAllowed("POST");
export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
