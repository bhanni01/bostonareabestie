import { checkCronAuth } from "@/lib/server/cron-auth";
import { methodNotAllowed, reply } from "@/lib/server/http";
import { getSupabaseStore, logServer, storeErrorFields, type RetentionResult } from "@/lib/server/store";

// GET /api/cron/keepalive, called once a day by Vercel Cron (vercel.json).
//   1. Keeps the free Supabase project from pausing after ~7 idle days with one
//      cheap authenticated read (leads?select=id&limit=1).
//   2. Enforces the 12-month retention promise for waitlist emails that never became
//      signups, through public.purge_stale_leads (docs/DATABASE.md). Dry run (count
//      only) unless LEADS_RETENTION_MODE=delete. Logs counts, never emails.
// Protected by CRON_SECRET; see docs/DATABASE.md "Deploy checklist".

type Body =
  | { ok: true; pinged: boolean; retention: RetentionResult | "skipped" | "error" }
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
    return reply<Body>(200, { ok: true, pinged: false, retention: "skipped" });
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

  logServer("info", "keepalive_ok");
  return reply<Body>(200, { ok: true, pinged: true, retention });
}

const notAllowed = methodNotAllowed("GET");
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
