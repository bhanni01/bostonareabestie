import { leadPhotoFor } from "@/lib/email-photo";
import { adminNotAllowed, backToAdmin, guardAdmin, readAdminForm } from "@/lib/server/admin-auth";
import { runLimited } from "@/lib/server/admin-round";
import { dailyCap, resendConfigured, sendFinishSignupEmail } from "@/lib/server/intro-email";
import { getMatchingStore } from "@/lib/server/matching-store";
import { logServer, storeErrorFields } from "@/lib/server/store";

// POST /admin/leads from /admin: the "finish signing up" email to leads (an email typed on the home
// page that never became a signup or a pending submission). One email per lead, ever: each row is
// claimed in the database before sending (migration 009). The three photos take turns by lead id.
// Needs the "i checked" box and the count the page showed. Then a 303 back to /admin.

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

  let members: Array<{ id: number; email: string }>;
  let fit: number;
  try {
    members = await store.listFinishSignup();
    fit = dailyCap() - (await store.countSentToday());
  } catch (err) {
    logServer("error", "admin_leads_load_failed", storeErrorFields(err));
    return backToAdmin("leads_failed");
  }
  if (members.length === 0) return backToAdmin("leads_none");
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
        claimed = await store.claimFinishSignup(member.id);
      } catch (err) {
        failed++;
        logServer("error", "admin_leads_claim_failed", { leadId: member.id, ...storeErrorFields(err) });
        return;
      }
      if (!claimed) return; // another click already sent it
      const result = await sendFinishSignupEmail(member, leadPhotoFor(member.id));
      if (result.ok) {
        sent++;
        return;
      }
      failed++;
      // A refused email never reached them: release so a later click tries again. A timeout may
      // have landed, so that one stays marked as sent.
      if (result.code !== "timeout" && result.code !== "network") {
        await store.releaseFinishSignup(member.id).catch((err: unknown) => {
          logServer("error", "admin_leads_release_failed", { leadId: member.id, ...storeErrorFields(err) });
        });
      }
    },
    () => Date.now() > started + BUDGET_MS,
  );

  logServer("info", "admin_leads_done", { sent, failed, notStarted: members.length - begun });
  return backToAdmin("leads_sent", { n: sent, f: failed, left: members.length - begun });
}

const notAllowed = adminNotAllowed("POST");
export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
