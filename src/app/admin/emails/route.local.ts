import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  matchFoundCopy,
  noMatchCopy,
  noMatchFinishCopy,
  noMatchShareHref,
} from "@/content/email";
import { site } from "@/config/site";
import { adminHeaders, adminNotAllowed, guardAdmin } from "@/lib/server/admin-auth";
import { escapeHtml as esc } from "@/lib/server/email";
import {
  finishProfileHtml,
  finishProfilePhotoUrl,
  finishProfileUrl,
  introHtml,
  introSubject,
  shareOkUrl,
  type IntroForEmail,
} from "@/lib/server/intro-email";
import type { Contact } from "@/lib/server/matching-store";

// GET /admin/emails: every match-week email, rendered with made-up people, so the owner can see
// them before a send. Read only: nothing is loaded from the database and nothing is sent.

function sample(id: number, firstName: string, age: number, neighborhood: string, icebreaker: string | null): Contact {
  return {
    id,
    firstName,
    age,
    gender: "woman",
    pronouns: "she_her",
    meet: "women",
    ageMin: 22,
    ageMax: 32,
    lifeStage: "professional",
    openToOtherStages: true,
    neighborhood,
    travel: "transit",
    tenure: "2_to_5",
    lifeNow: [],
    bestieTypes: ["a whole group chat"],
    interests: ["hiking", "trivia nights"],
    hangSize: "either",
    socialBattery: "middle",
    availability: ["weekday_evenings"],
    email: `${firstName.toLowerCase()}.example@gmail.com`,
    phone: "+16175550000",
    icebreaker,
  };
}

const maya = sample(901, "Maya", 26, "allston / brighton", "best trivia night in allston?");
const jordan = sample(902, "Jordan", 26, "somerville", null);
const sam = sample(903, "Sam", 23, "allston / brighton", null);

const pair: IntroForEmail = {
  id: 0,
  kind: "pair",
  percent: 94,
  reasons: [
    { kind: "interest", text: "you're both into trivia nights and hiking" },
    { kind: "bestie_type", text: "you're both looking for a whole group chat" },
    { kind: "time", text: "you're both free weekday evenings" },
  ],
};
const group: IntroForEmail = {
  id: 0,
  kind: "group",
  percent: 90,
  reasons: [
    { kind: "interest", text: "all 3 of you are into hiking" },
    { kind: "bestie_type", text: "all 3 of you want a whole group chat" },
  ],
};

function emails(): Array<{ name: string; who: string; subject: string; html: string }> {
  const fake = shareOkUrl("sample-link-does-not-work");
  return [
    {
      name: "we found you a match",
      who: "everyone in this week's draft who hasn't said yes to sharing yet",
      subject: matchFoundCopy.subject,
      html: finishProfileHtml("Maya", "friends", fake, finishProfilePhotoUrl("friends"), matchFoundCopy),
    },
    {
      name: "intro, pair",
      who: "both people, once both said yes",
      subject: introSubject(pair),
      html: introHtml(pair, [maya, jordan]),
    },
    {
      name: "intro, group of 3",
      who: "everyone in the group, once all said yes",
      subject: introSubject(group),
      html: introHtml(group, [maya, jordan, sam]),
    },
    {
      name: "no match this week",
      who: "complete profiles the round left out",
      subject: noMatchCopy.subject,
      html: finishProfileHtml("Maya", "walk", noMatchShareHref, finishProfilePhotoUrl("walk"), noMatchCopy),
    },
    {
      name: "no match, finish your profile",
      who: "signups missing birthday, gender or who they want to meet",
      subject: noMatchFinishCopy.subject,
      html: finishProfileHtml("Maya", "friends", finishProfileUrl(), finishProfilePhotoUrl("friends"), noMatchFinishCopy),
    },
  ];
}

/**
 * The live site's images, read from /public and inlined: the page's CSP allows data: images, and
 * a sandboxed frame can't load them from this server (it has no admin login).
 */
function local(html: string): string {
  return html.replace(new RegExp(`src="${site.url.replace(/[.]/g, "\\.")}/([a-z0-9/_.-]+\\.(png|jpg))"`, "g"), (all, path: string, ext: string) => {
    try {
      const data = readFileSync(join(process.cwd(), "public", path)).toString("base64");
      return `src="data:image/${ext === "jpg" ? "jpeg" : "png"};base64,${data}"`;
    } catch {
      return all;
    }
  });
}

export function GET(request: Request) {
  const refused = guardAdmin(request, { post: false });
  if (refused) return refused;
  const cards = emails()
    .map(
      (e) => `<section><h2>${esc(e.name)}</h2>
<p class="note">to: ${esc(e.who)}<br>subject: <strong>${esc(e.subject)}</strong></p>
<iframe sandbox="" srcdoc="${esc(local(e.html))}" title="${esc(e.name)}"></iframe></section>`,
    )
    .join("\n");
  const body = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>email previews</title>
<style>
body{margin:0;background:#f2f7f9;color:#08283a;font:16px/1.5 system-ui,sans-serif;padding:24px 16px}
main{max-width:1200px;margin:0 auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:16px}
header{grid-column:1/-1}section{background:#fff;border-radius:14px;padding:14px}h2{margin:0 0 4px;font-size:1.05rem}
.note{color:#44606f;font-size:.85rem;margin:0 0 10px}iframe{width:100%;height:900px;border:1px solid #dde6eb;border-radius:8px;background:#fff}a{color:#0593c6}
</style></head><body><main>
<header><p><a href="/admin">← back to admin</a></p><h1>email previews</h1>
<p class="note">made-up people, real templates. links in these previews don't work.</p></header>
${cards}
</main></body></html>`;
  return new Response(body, { headers: adminHeaders() });
}

const notAllowed = adminNotAllowed("GET");
export const POST = notAllowed;
export const PUT = notAllowed;
export const PATCH = notAllowed;
export const DELETE = notAllowed;
