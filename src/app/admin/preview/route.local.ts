import { adminPage as copy } from "@/content/admin";
import { runMatching } from "@/lib/matching";
import type { Member } from "@/lib/matching/types";
import { MEET_OPTIONS } from "@/lib/signup-schema";
import { adminHeaders, adminNotAllowed, guardAdmin } from "@/lib/server/admin-auth";
import { escapeHtml as esc } from "@/lib/server/email";
import { getMatchingStore } from "@/lib/server/matching-store";
import { logServer, storeErrorFields } from "@/lib/server/store";

// GET /admin/preview: who the matcher would introduce if every verified member were in the pool,
// opted in or not. Read only: nothing is saved, nothing can be sent from here, and it uses no
// round history. Local only, like the rest of /admin.

function page(body: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>match preview</title>
<style>
body{margin:0;background:#f2f7f9;color:#08283a;font:16px/1.5 system-ui,sans-serif;padding:24px 16px}
main{max-width:900px;margin:0 auto}section,article{background:#fff;border-radius:14px;padding:16px 18px;margin:14px 0}
.note{color:#44606f;font-size:.9rem}.tag{font-size:.8rem;font-weight:600;border-radius:999px;padding:1px 8px;margin-left:6px}
.yes{color:#0b6b3a;border:1px solid #9fd3b5}.no{color:#b4234d;border:1px solid #e3a5b6}ul{margin:4px 0;padding-left:20px}
.people{list-style:none;padding:0}a{color:#0593c6}
</style></head><body><main>
<p><a href="/admin">← back to admin</a></p>
<h1>match preview</h1>
<p class="note">everyone verified, opted in or not. read only: nothing is saved and nothing can be sent from this page.</p>
${body}
</main></body></html>`;
}

const meetLabel = (m: Member) => MEET_OPTIONS.find((o) => o.value === m.meet)?.label ?? m.meet;
// 60 means "60+" in the signup chat: no upper limit.
const ageRange = (m: Member) => (m.ageMax >= 60 ? `${m.ageMin}+` : `${m.ageMin}-${m.ageMax}`);

function person(m: Member, consented: Set<number>): string {
  const stage = copy.lifeStage[m.lifeStage] ?? m.lifeStage;
  const wants = `<br><span class="note">wants to meet: ${esc(meetLabel(m))}, ages ${esc(ageRange(m))}</span>`;
  const tag = consented.has(m.id)
    ? `<span class="tag yes">opted in</span>`
    : `<span class="tag no">not opted in yet</span>`;
  return `<li><strong>${esc(m.firstName)}</strong> #${m.id} · ${m.age} · ${esc(m.gender)} · ${esc(m.neighborhood)} · ${esc(stage)}${tag}${wants}</li>`;
}

export async function GET(request: Request) {
  const refused = guardAdmin(request, { post: false });
  if (refused) return refused;

  const store = getMatchingStore();
  if (!store) return new Response(page(`<section>${esc(copy.setup.noStore)}</section>`), { headers: adminHeaders() });

  try {
    const pool = await store.loadPreviewPool();
    const consented = new Set(pool.consentedIds);
    const byId = new Map(pool.members.map((m) => [m.id, m]));
    const run = runMatching({ members: pool.members, pastPairs: [], constants: null });

    const intros = run.intros
      .map((intro, i) => {
        const people = intro.memberIds.map((id) => byId.get(id)).filter((m): m is Member => !!m);
        const reasons = intro.reasons.map((r) => `<li>${esc(r.text)}</li>`).join("");
        return `<article><h3>${i + 1}. ${esc(intro.kind)} · ${intro.percent}% <span class="note">score ${intro.score.toFixed(3)}</span></h3>
<ul class="people">${people.map((m) => person(m, consented)).join("")}</ul>
<p class="note">why</p><ul>${reasons}</ul></article>`;
      })
      .join("");
    const unmatched = run.unmatched
      .map((u) => {
        const m = byId.get(u.memberId);
        return m ? `<li>${person(m, consented).slice(4, -5)}: ${esc(copy.unmatchedWhy[u.why])}</li>` : "";
      })
      .join("");
    const incomplete = pool.incomplete
      .map((m) => `<li><strong>${esc(m.firstName)}</strong> #${m.id}: ${esc(copy.incomplete(m.missing))}</li>`)
      .join("");

    const body = `<section><strong>${pool.members.length}</strong> members in the preview, ${consented.size} opted in.
${run.intros.length} intros: ${run.intros.filter((i) => i.kind === "pair").length} pairs, ${run.intros.filter((i) => i.kind === "group").length} groups.</section>
${intros || `<section>no intros: nobody passed the filters together.</section>`}
<section><h2>not matched</h2><ul>${unmatched || "<li>nobody</li>"}</ul>
<h2>incomplete profiles (left out)</h2><ul>${incomplete || "<li>none</li>"}</ul></section>`;
    return new Response(page(body), { headers: adminHeaders() });
  } catch (err) {
    logServer("error", "admin_preview_failed", storeErrorFields(err));
    return new Response(page(`<section>couldn't load the preview. check the server log.</section>`), {
      status: 500,
      headers: adminHeaders(),
    });
  }
}

const notAllowed = adminNotAllowed("GET");
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
