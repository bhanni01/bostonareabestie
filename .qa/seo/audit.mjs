// SEO audit of a running build (no JavaScript: what a crawler sees in the HTML).
// Usage: node .qa/seo/audit.mjs [base=http://localhost:3100] [out=.qa/seo/audit.md]
// For every URL in /sitemap.xml plus every internal link reachable from /, records status, redirect
// hops, title, description, canonical, robots meta and header, h1 count, images without alt,
// JSON-LD blocks, links out and in. Prints a problem list and writes a markdown report.
import { writeFileSync } from "node:fs";

const BASE = (process.argv[2] ?? "http://localhost:3100").replace(/\/$/, "");
const OUT = process.argv[3] ?? ".qa/seo/audit.md";
const PRIVATE = ["/signup", "/welcome", "/verify", "/all-set", "/share-ok", "/admin", "/api"];
const isPrivate = (p) => PRIVATE.some((x) => p === x || p.startsWith(x + "/") || p.startsWith(x + "?"));

const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const attr = (tag, name) => {
  const m = new RegExp(`\\s${name}=("([^"]*)"|'([^']*)')`, "i").exec(tag);
  return m ? decode(m[2] ?? m[3] ?? "") : null;
};
const metaContent = (html, key, val) => {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) if (attr(tag, key)?.toLowerCase() === val) return attr(tag, "content");
  return null;
};

async function fetchHops(path) {
  let url = BASE + path;
  const hops = [];
  for (let i = 0; i < 6; i++) {
    const res = await fetch(url, { redirect: "manual", headers: { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" } });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      hops.push(`${res.status} ${res.headers.get("location")}`);
      url = new URL(res.headers.get("location"), url).toString();
      await res.body?.cancel();
      continue;
    }
    return { res, hops, finalUrl: url, html: (res.headers.get("content-type") ?? "").includes("html") ? await res.text() : "" };
  }
  return { res: null, hops, finalUrl: url, html: "" };
}

function analyze(html) {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const canon = (html.match(/<link\b[^>]*>/gi) ?? []).find((t) => attr(t, "rel") === "canonical");
  const imgs = html.match(/<img\b[^>]*>/gi) ?? [];
  const ld = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => {
    try { const j = JSON.parse(m[1]); return [j["@type"] ?? (j["@graph"] ? "graph:" + j["@graph"].map((g) => g["@type"]).join("+") : "?")].flat().join("+"); } catch { return "BROKEN"; }
  });
  const links = [...html.matchAll(/<a\b[^>]*href="([^"]+)"/gi)].map((m) => decode(m[1]));
  const body = html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<head[\s\S]*?<\/head>/i, "");
  const text = body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return {
    title: title ? decode(title.trim()) : null,
    description: metaContent(html, "name", "description"),
    canonical: canon ? attr(canon, "href") : null,
    robotsMeta: metaContent(html, "name", "robots"),
    ogTitle: metaContent(html, "property", "og:title"),
    ogDescription: metaContent(html, "property", "og:description"),
    ogUrl: metaContent(html, "property", "og:url"),
    ogImage: metaContent(html, "property", "og:image"),
    twitterCard: metaContent(html, "name", "twitter:card"),
    h1: (html.match(/<h1\b/gi) ?? []).length,
    imgsNoAlt: imgs.filter((t) => attr(t, "alt") === null).map((t) => attr(t, "src")),
    imgs: imgs.length,
    ld,
    links,
    words: text.split(" ").filter(Boolean).length,
  };
}

const sitemapXml = await (await fetch(BASE + "/sitemap.xml")).text();
const sitemap = [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
const robots = await (await fetch(BASE + "/robots.txt")).text();

const queue = ["/", ...sitemap];
const seen = new Map();
const inbound = new Map();
while (queue.length) {
  const path = queue.shift();
  if (seen.has(path)) continue;
  const { res, hops, html } = await fetchHops(path);
  const a = html ? analyze(html) : null;
  seen.set(path, { status: res?.status ?? "loop", hops, xRobots: res?.headers.get("x-robots-tag"), ...a });
  for (const href of a?.links ?? []) {
    if (/^(mailto:|tel:|#|javascript:)/.test(href)) continue;
    const u = new URL(href, BASE + path);
    if (u.origin !== new URL(BASE).origin && u.hostname !== "bostonareabestie.com") continue;
    const p = u.pathname + (u.search && !u.search.startsWith("?utm") ? u.search : "");
    if (!inbound.has(p)) inbound.set(p, new Set());
    if (p !== path) inbound.get(p).add(path);
    if (!seen.has(p) && !queue.includes(p) && !p.startsWith("/_next")) queue.push(p);
  }
}

const problems = [];
// A missing page must answer a real 404 with noindex, wherever it is.
for (const p of ["/no-such-page", "/careers/no-such-role", "/legal/no-such-doc"]) {
  let res = await fetch(BASE + p, { redirect: "manual" });
  let html = await res.text();
  // Local `next start` renders an unknown slug's first hit on demand and answers 200 (with noindex);
  // later hits and Vercel answer 404. Ask twice.
  if (res.status === 200) { res = await fetch(BASE + p, { redirect: "manual" }); html = await res.text(); }
  if (res.status !== 404) problems.push(`${p}: missing page answers ${res.status}, not 404`);
  if (!/noindex/i.test(metaContent(html, "name", "robots") ?? "")) problems.push(`${p}: 404 page has no noindex`);
}
const titles = new Map();
const descs = new Map();
for (const [p, r] of seen) {
  const priv = isPrivate(p);
  const indexable = !priv && r.status === 200;
  if (r.hops.length) problems.push(`${p}: internal link redirects (${r.hops.join(" -> ")})`);
  if (r.status !== 200 && !priv) problems.push(`${p}: status ${r.status} (linked from ${[...(inbound.get(p) ?? [])].join(", ") || "sitemap"})`);
  if (!indexable) continue;
  if (/noindex/i.test(r.robotsMeta ?? "") || /noindex/i.test(r.xRobots ?? "")) problems.push(`${p}: noindex on an indexable page`);
  if (!r.title) problems.push(`${p}: no <title>`);
  if (!r.description) problems.push(`${p}: no meta description`);
  else if (r.description.length > 160) problems.push(`${p}: description ${r.description.length} chars`);
  if (!r.canonical) problems.push(`${p}: no canonical`);
  else if (new URL(r.canonical, BASE).pathname.replace(/\/$/, "") !== p.replace(/\/$/, "")) problems.push(`${p}: canonical points elsewhere (${r.canonical})`);
  else if (!r.canonical.startsWith("https://bostonareabestie.com")) problems.push(`${p}: canonical not absolute on the live domain (${r.canonical})`);
  if (!r.ogTitle) problems.push(`${p}: no og:title`);
  if (!r.ogDescription) problems.push(`${p}: no og:description`);
  if (!r.ogUrl) problems.push(`${p}: no og:url`);
  else if (new URL(r.ogUrl, BASE).pathname.replace(/\/$/, "") !== p.replace(/\/$/, "")) problems.push(`${p}: og:url points elsewhere (${r.ogUrl})`);
  if (!r.ogImage) problems.push(`${p}: no og:image`);
  if (!r.twitterCard) problems.push(`${p}: no twitter:card`);
  if (r.h1 !== 1) problems.push(`${p}: ${r.h1} <h1>`);
  for (const src of r.imgsNoAlt) problems.push(`${p}: img without alt (${src})`);
  for (const t of r.ld) if (t === "BROKEN") problems.push(`${p}: JSON-LD does not parse`);
  if (p !== "/" && !r.ld.some((t) => t.includes("BreadcrumbList"))) problems.push(`${p}: no BreadcrumbList`);
  if (!sitemap.includes(p)) problems.push(`${p}: indexable but not in sitemap`);
  if (!(inbound.get(p)?.size) && p !== "/") problems.push(`${p}: orphan (no internal links in)`);
  if (r.words < 40) problems.push(`${p}: only ${r.words} words in server HTML`);
  titles.set(r.title, [...(titles.get(r.title) ?? []), p]);
  descs.set(r.description, [...(descs.get(r.description) ?? []), p]);
}
for (const [t, ps] of titles) if (t && ps.length > 1) problems.push(`duplicate title "${t}": ${ps.join(", ")}`);
for (const [d, ps] of descs) if (d && ps.length > 1) problems.push(`duplicate description: ${ps.join(", ")}`);
for (const p of sitemap) if (isPrivate(p)) problems.push(`sitemap lists private ${p}`);
for (const p of PRIVATE.filter((x) => x !== "/api")) if (!robots.includes(`Disallow: ${p}`)) problems.push(`robots.txt no longer disallows ${p}`);
if (/Disallow: \/\s*$/m.test(robots) || /Disallow: \/_next/.test(robots)) problems.push("robots.txt blocks the whole site or /_next");

const rows = [...seen].map(([p, r]) =>
  `| ${p} | ${r.status}${r.hops.length ? " (" + r.hops.length + " hops)" : ""} | ${isPrivate(p) ? "private" : "index"} | ${(r.title ?? "").slice(0, 50)} | ${r.description?.length ?? "-"} | ${r.canonical ? "yes" : "-"} | ${r.robotsMeta ?? ""}${r.xRobots ? " / " + r.xRobots : ""} | ${r.h1 ?? "-"} | ${r.imgs ?? 0}/${r.imgsNoAlt?.length ?? 0} | ${(r.ld ?? []).join(", ")} | ${inbound.get(p)?.size ?? 0} | ${r.words ?? 0} |`);
const report = `# SEO audit, ${BASE}, ${new Date().toISOString()}

Sitemap: ${sitemap.length} URLs. Crawled: ${seen.size}.

| path | status | kind | title | desc len | canonical | robots | h1 | img/no alt | JSON-LD | links in | words |
|---|---|---|---|---|---|---|---|---|---|---|---|
${rows.join("\n")}

## robots.txt
\`\`\`
${robots.trim()}
\`\`\`

## Problems (${problems.length})
${problems.map((x) => "- " + x).join("\n") || "none"}
`;
writeFileSync(OUT, report);
console.log(problems.length ? problems.join("\n") : "no problems");
console.log(`report: ${OUT}`);
