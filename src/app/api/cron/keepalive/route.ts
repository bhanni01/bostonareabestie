import { checkCronAuth } from "@/lib/server/cron-auth";
import { purgeFaceFiles, type FaceRetention } from "@/lib/server/face-check";
import { methodNotAllowed, reply } from "@/lib/server/http";
import { getSupabaseStore, logServer, storeErrorFields, type RetentionResult } from "@/lib/server/store";

// GET /api/cron/keepalive, called once a day by Vercel Cron (vercel.json).
//   1. Keeps the free Supabase project from pausing after ~7 idle days with one
//      cheap authenticated read (leads?select=id&limit=1).
//   2. Enforces the 12-month retention promise for waitlist emails that never became
//      signups, through public.purge_stale_leads (docs/DATABASE.md). Dry run (count
//      only) unless LEADS_RETENTION_MODE=delete. Logs counts, never emails.
//   3. Email verification retention, dry run unless VERIFY_RETENTION_MODE=delete:
//      purge_email_verifications (used or expired links older than 1 day) and
//      purge_unverified_signups (signups still unverified 7 days after created_at).
//   4. Face-check files (src/lib/server/face-check.ts, purgeFaceFiles): selfie frames once a
//      human decides or 30 days pass, and every file of a failed or abandoned check. Always
//      deletes, no dry run: the privacy policy promises it. Logs counts only.
// Protected by CRON_SECRET; see docs/DATABASE.md "Deploy checklist".

type Step = RetentionResult | "error";
type VerifyRetention = { tokens: Step; unverifiedSignups: Step };

type Body =
  | {
      ok: true;
      pinged: boolean;
      retention: RetentionResult | "skipped" | "error";
      verifyRetention: VerifyRetention | "skipped";
      faceRetention: FaceRetention | "skipped" | "error";
    }
  | { ok: false; reason: "cron_unconfigured" | "unauthorized" | "store_error" };

export async function GET(request: Request) {
  // checkCronAuth reads request.headers first thing, which also keeps Next from
  // prerendering this GET at build time.
  const auth = checkCronAuth(request.headers);
  if (!auth.ok) {
    if (auth.reason === "unauthorized") {
      logServer("warn", "cron_unauthorized");
      return reply<Body>(401, { ok: false, reason: "unauthorized" }, { "WWW-Authenticate": "Bearer" });
    }
    logServer("error", auth.reason === "weak_secret" ? "cron_secret_weak" : "cron_secret_missing", {
      hint: "add CRON_SECRET (32+ random chars) in Vercel > Project > Settings > Environment Variables, Production, then redeploy",
    });
    return reply<Body>(503, { ok: false, reason: "cron_unconfigured" });
  }

  const supabase = getSupabaseStore();
  if (!supabase) {
    logServer("warn", "keepalive_skipped", { reason: "supabase_not_configured" });
    return reply<Body>(200, {
      ok: true,
      pinged: false,
      retention: "skipped",
      verifyRetention: "skipped",
      faceRetention: "skipped",
    });
  }

  try {
    await supabase.ping();
  } catch (err) {
    logServer("error", "keepalive_failed", storeErrorFields(err));
    return reply<Body>(503, { ok: false, reason: "store_error" });
  }

  let retention: RetentionResult | "error";
  try {
    retention = await supabase.purgeStaleLeads(process.env.LEADS_RETENTION_MODE?.trim() !== "delete");
    logServer("info", "lead_retention", { mode: retention.mode, count: retention.count });
  } catch (err) {
    // A missing function (PGRST202) shouldn't fail the keepalive itself.
    retention = "error";
    logServer("error", "lead_retention_failed", storeErrorFields(err));
  }

  // Each step logs and fails on its own; a missing function never fails the keepalive.
  const verifyDryRun = process.env.VERIFY_RETENTION_MODE?.trim() !== "delete";
  async function step(event: string, run: () => Promise<RetentionResult>): Promise<Step> {
    try {
      const result = await run();
      logServer("info", event, { mode: result.mode, count: result.count });
      return result;
    } catch (err) {
      logServer("error", `${event}_failed`, storeErrorFields(err));
      return "error";
    }
  }
  const verifyRetention: VerifyRetention = {
    tokens: await step("verify_token_retention", () => supabase.purgeEmailVerifications(verifyDryRun)),
    unverifiedSignups: await step("unverified_signup_retention", () =>
      supabase.purgeUnverifiedSignups(verifyDryRun),
    ),
  };

  let faceRetention: FaceRetention | "error";
  try {
    faceRetention = await purgeFaceFiles(supabase);
    logServer("info", "face_file_retention", faceRetention);
  } catch (err) {
    faceRetention = "error";
    logServer("error", "face_file_retention_failed", storeErrorFields(err));
  }

  logServer("info", "keepalive_ok");
  return reply<Body>(200, { ok: true, pinged: true, retention, verifyRetention, faceRetention });
}

const notAllowed = methodNotAllowed("GET");
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
