import { adminPage, isAdminResult } from "@/content/admin";
import { pronounOptions } from "@/content/signup";
import { CHALLENGE_STEPS } from "@/lib/face-check";
import { checkBirthDate } from "@/lib/signup-schema";
import { adminChallenge, checkAdminAuth } from "@/lib/server/admin-auth";
import { methodNotAllowed } from "@/lib/server/http";
import { getSupabaseStore, logServer, storeErrorFields, type FaceReview } from "@/lib/server/store";

// GET /admin: face checks waiting on a human, with photos, selfie frames and approve/reject
// buttons. Owner only (ADMIN_PASSWORD, Basic auth). A route handler that returns plain HTML: no
// client JavaScript, no React tree to cache, and it can answer 401 with WWW-Authenticate, which a
// page can't. Images come from /admin/file, decisions go to /admin/decide.

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });

const img = (id: number, name: string, alt: string) =>
  `<a href="/admin/file?id=${id}&amp;name=${name}" target="_blank" rel="noopener"><img src="/admin/file?id=${id}&amp;name=${name}" alt="${esc(alt)}" loading="lazy"></a>`;

function card(r: FaceReview): string {
  const photos = r.photoSlots.map((slot) => img(r.id, `photo-${slot}.jpg`, `photo ${slot}`)).join("");
  const selfie =
    r.reviewReason === "no_camera" || r.selfieAttempts === 0
      ? `<p class="note">${esc(adminPage.noSelfie)}</p>`
      : `<div class="row">${CHALLENGE_STEPS.map((step) =>
          img(r.id, `selfie-${r.selfieAttempts}-${step}.jpg`, `selfie ${step}`),
        ).join("")}</div>`;
  const birth = r.birthDate ? checkBirthDate(r.birthDate) : null;
  const age = birth?.ok && birth.age !== undefined ? `${birth.age}` : null;
  const pronouns = pronounOptions.find((o) => o.value === r.pronouns)?.label ?? null;
  const about = [age, r.gender, pronouns].filter(Boolean).join(", ");
  const who = [r.firstName, about, r.email, r.phone].filter(Boolean).map((s) => esc(String(s)));
  const reason = r.reviewReason ? adminPage.reasons[r.reviewReason] : "";
  return `<article>
  <h2>${who.join(" · ")}</h2>
  <p class="meta">#${r.id} · ${esc(when(r.createdAt))} · ${esc(reason)} · ${esc(adminPage.score(r.score))}</p>
  <h3>${esc(adminPage.photos)}</h3>
  <div class="row">${photos}</div>
  <h3>${esc(adminPage.selfie)}</h3>
  ${selfie}
  <form method="post" action="/admin/decide">
    <input type="hidden" name="id" value="${r.id}">
    <button name="decision" value="approve" class="yes">${esc(adminPage.approve)}</button>
    <button name="decision" value="reject" class="no" onclick="return confirm(${esc(JSON.stringify(adminPage.confirmReject))})">${esc(adminPage.reject)}</button>
  </form>
</article>`;
}

function page(body: string, banner: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(adminPage.title)}</title>
<style>
:root{--bg:#ebe4f7;--paper:#fcfaff;--ink:#2e1a4f;--soft:#5b4a7a;--accent:#6d3fc0;--error:#b4234d}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif;padding:24px 16px}
main{max-width:860px;margin:0 auto}h1{margin:0 0 4px}h2{margin:0;font-size:1.1rem;word-break:break-all}
h3{margin:16px 0 6px;font-size:.85rem;color:var(--soft);font-weight:600}
.meta,.note,.sub{color:var(--soft);font-size:.9rem;margin:4px 0}
.banner{background:var(--paper);border-left:4px solid var(--accent);padding:10px 14px;border-radius:8px;margin:16px 0}
article{background:var(--paper);border-radius:16px;padding:18px;margin:16px 0}
.row{display:flex;gap:8px;flex-wrap:wrap}.row img{width:160px;height:200px;object-fit:cover;border-radius:10px;background:#ddd}
form{display:flex;gap:10px;margin-top:16px}
button{font:inherit;font-weight:600;border:0;border-radius:999px;padding:10px 22px;cursor:pointer}
.yes{background:var(--accent);color:#fff}.no{background:transparent;color:var(--error);border:2px solid var(--error)}
</style></head><body><main>
<h1>${esc(adminPage.title)}</h1>
<p class="sub">${esc(adminPage.reminder)}</p>
${banner}
${body}
</main></body></html>`;
}

export async function GET(request: Request) {
  const auth = checkAdminAuth(request.headers);
  if (!auth.ok) {
    logServer("warn", "admin_auth_failed", { reason: auth.reason });
    return adminChallenge(auth.reason);
  }

  const result = new URL(request.url).searchParams.get("result");
  const banner = isAdminResult(result) ? `<p class="banner">${esc(adminPage.results[result])}</p>` : "";

  let body: string;
  const store = getSupabaseStore();
  if (!store) {
    body = `<p>${esc(adminPage.unconfigured)}</p>`;
  } else {
    try {
      const reviews = await store.listFaceReviews();
      body =
        reviews.length === 0
          ? `<p>${esc(adminPage.empty)}</p>`
          : `<p><strong>${esc(adminPage.waiting(reviews.length))}</strong></p>${reviews.map(card).join("")}`;
    } catch (err) {
      logServer("error", "admin_list_failed", storeErrorFields(err));
      body = `<p>${esc(adminPage.loadFailed)}</p>`;
    }
  }

  return new Response(page(body, banner), {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
    },
  });
}

const notAllowed = methodNotAllowed("GET");
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
