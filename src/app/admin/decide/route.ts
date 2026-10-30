import type { AdminResult } from "@/content/admin";
import { adminChallenge, checkAdminAuth, isSameOrigin } from "@/lib/server/admin-auth";
import { methodNotAllowed } from "@/lib/server/http";
import { getSupabaseStore, logServer, storeErrorFields } from "@/lib/server/store";

// POST /admin/decide (form: id, decision=approve|reject) from the /admin buttons. Approve marks the
// check passed and stamps signups.face_checked_at, so the person can be matched. Then a 303 back
// to /admin with the result, so a refresh doesn't resubmit.

function back(result: AdminResult): Response {
  return new Response(null, {
    status: 303,
    headers: { Location: `/admin?result=${result}`, "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  const auth = checkAdminAuth(request.headers);
  if (!auth.ok) return adminChallenge(auth.reason);
  if (!isSameOrigin(request)) {
    logServer("warn", "admin_cross_origin");
    return new Response("Forbidden", { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  let id = NaN;
  let decision: FormDataEntryValue | null = null;
  try {
    const form = await request.formData();
    id = Number(form.get("id"));
    decision = form.get("decision");
  } catch {
    // Not a form body: falls through to the 400 below.
  }
  if (!Number.isSafeInteger(id) || id < 1 || (decision !== "approve" && decision !== "reject")) {
    return new Response("Bad request", { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  const store = getSupabaseStore();
  if (!store) return back("error");
  try {
    const result = await store.decideFaceCheck(id, decision === "approve");
    logServer("info", "admin_face_decided", { id, decision, result });
    return back(result);
  } catch (err) {
    logServer("error", "admin_decide_failed", { id, ...storeErrorFields(err) });
    return back("error");
  }
}

const notAllowed = methodNotAllowed("POST");
export const GET = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
