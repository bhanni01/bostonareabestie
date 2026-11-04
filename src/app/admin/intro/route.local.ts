import { adminNotAllowed, backToAdmin, formId, guardAdmin, readAdminForm } from "@/lib/server/admin-auth";
import { STUCK_MS } from "@/lib/server/admin-round";
import { getMatchingStore, MatchingStateError } from "@/lib/server/matching-store";
import { logServer, storeErrorFields } from "@/lib/server/store";

// POST /admin/intro from /admin, then a 303 back to /admin.
//   intro_id, removed=1|0: remove an intro from the open draft, or put it back. Only intros of
//     the open draft that haven't gone out can change.
//   intro_id, stuck=1: an intro stuck in `sending` for over 24 hours, after the owner checked
//     Resend's log by hand. Marks it failed ("stuck"), so it can be removed or sent again.

export async function POST(request: Request) {
  const refused = guardAdmin(request, { post: true });
  if (refused) return refused;
  const parsed = await readAdminForm(request);
  if (!parsed.ok) return parsed.response;
  const { form } = parsed;

  const introId = formId(form, "intro_id");
  if (introId !== null && form.get("stuck") === "1") return markStuck(introId);
  const removedRaw = form.get("removed");
  if (introId === null || (removedRaw !== "1" && removedRaw !== "0")) return backToAdmin("bad_request");
  const removed = removedRaw === "1";

  const store = getMatchingStore();
  if (!store) return backToAdmin("unavailable");
  try {
    const round = await store.openRound();
    const row = round?.intros.find((r) => r.id === introId);
    const changeable = removed
      ? row?.status === "draft" || row?.status === "failed"
      : row?.status === "removed";
    if (!row || !changeable) return backToAdmin("intro_failed");
    await store.setIntroRemoved(introId, removed);
    logServer("info", "admin_intro_toggled", { introId, removed });
    return backToAdmin(removed ? "intro_removed" : "intro_restored");
  } catch (err) {
    if (err instanceof MatchingStateError) return backToAdmin("intro_failed");
    logServer("error", "admin_intro_failed", { introId, ...storeErrorFields(err) });
    return backToAdmin("intro_failed");
  }
}

async function markStuck(introId: number): Promise<Response> {
  const store = getMatchingStore();
  if (!store) return backToAdmin("unavailable");
  try {
    const round = await store.openRound();
    const row = round?.intros.find((r) => r.id === introId);
    const claimed = row?.claimedAt ? Date.parse(row.claimedAt) : NaN;
    if (!row || row.status !== "sending" || !(Date.now() - claimed >= STUCK_MS)) return backToAdmin("intro_failed");
    await store.failIntro(introId, "stuck");
    logServer("info", "admin_intro_marked_stuck", { introId });
    return backToAdmin("intro_marked_failed");
  } catch (err) {
    logServer("error", "admin_intro_failed", { introId, ...storeErrorFields(err) });
    return backToAdmin("intro_failed");
  }
}

const notAllowed = adminNotAllowed("POST");
export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
