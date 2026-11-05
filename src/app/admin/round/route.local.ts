import { runMatching } from "@/lib/matching";
import { adminNotAllowed, backToAdmin, formId, guardAdmin, readAdminForm } from "@/lib/server/admin-auth";
import { getMatchingStore, MatchingStateError } from "@/lib/server/matching-store";
import { logServer, storeErrorFields } from "@/lib/server/store";

// POST /admin/round (form: action=create[&everyone=yes] | action=discard&round_id=N) from /admin.
// create: runs the matcher on the current pool and saves a draft round. Nothing is emailed.
// everyone=yes also matches verified members who haven't said yes to sharing contact details:
// their intros wait in the draft, they get a "we found you a match" email with the yes link
// (/admin/matchfound), and /admin/send only sends an intro once everyone in it said yes.
// Refuses when a draft already exists. discard: throws away the open draft, only while none of
// its intros has gone out. Then a 303 back to /admin.

export async function POST(request: Request) {
  const refused = guardAdmin(request, { post: true });
  if (refused) return refused;
  const parsed = await readAdminForm(request);
  if (!parsed.ok) return parsed.response;
  const { form } = parsed;

  const store = getMatchingStore();
  if (!store) return backToAdmin("unavailable");

  const action = form.get("action");
  if (action === "create") {
    try {
      if (await store.openRound()) return backToAdmin("round_exists");
      const everyone = form.get("everyone") === "yes";
      const [pool, pastPairs, constants, priorityIds] = await Promise.all([
        everyone ? store.loadPreviewPool() : store.loadPool(),
        store.loadPastPairs(),
        store.loadFrozenConstants(),
        store.loadPriorityIds(),
      ]);
      const run = runMatching({ members: pool.members, pastPairs, constants, priorityIds });
      if (run.intros.length === 0) {
        logServer("info", "admin_round_empty", { pool: pool.members.length });
        return backToAdmin("round_empty");
      }
      const round = await store.createRound(run);
      logServer("info", "admin_round_created", {
        roundId: round.id,
        intros: run.intros.length,
        unmatched: run.unmatched.length,
        pool: pool.members.length,
        everyone,
      });
      return backToAdmin("created", { n: run.intros.length });
    } catch (err) {
      if (err instanceof MatchingStateError && err.code === "round_exists") return backToAdmin("round_exists");
      logServer("error", "admin_round_failed", storeErrorFields(err));
      return backToAdmin("round_failed");
    }
  }

  if (action === "discard") {
    const roundId = formId(form, "round_id");
    if (roundId === null) return backToAdmin("bad_request");
    try {
      const round = await store.openRound();
      if (!round || round.id !== roundId) return backToAdmin("round_changed");
      if (round.intros.some((r) => r.status === "sent" || r.status === "sending")) {
        return backToAdmin("round_changed");
      }
      await store.discardRound(roundId);
      logServer("info", "admin_round_discarded", { roundId });
      return backToAdmin("round_discarded");
    } catch (err) {
      if (err instanceof MatchingStateError) return backToAdmin("round_changed");
      logServer("error", "admin_round_failed", storeErrorFields(err));
      return backToAdmin("round_failed");
    }
  }

  return backToAdmin("bad_request");
}

const notAllowed = adminNotAllowed("POST");
export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
