// Which format does each website image arrive in? Usage: node .qa/seo/images.mjs [base]
const BASE = process.argv[2] ?? "http://localhost:3100";
const pages = ["/", "/about", "/faq", "/careers", "/careers/growth", "/legal/privacy"];
for (const p of pages) {
  const html = await (await fetch(BASE + p)).text();
  const imgs = html.match(/<img\b[^>]*>/gi) ?? [];
  const svgs = (html.match(/<svg\b[^>]*>/gi) ?? []).filter((s) => !/aria-hidden="true"/.test(s));
  for (const tag of imgs) {
    const alt = /\salt="([^"]*)"/.exec(tag)?.[1];
    const src = (/\ssrcset="([^"]*)"/.exec(tag)?.[1]?.split(",").pop()?.trim().split(" ")[0] ?? /\ssrc="([^"]*)"/.exec(tag)?.[1] ?? "").replace(/&amp;/g, "&");
    const res = await fetch(new URL(src, BASE), { headers: { accept: "image/avif,image/webp,image/*,*/*;q=0.8" } });
    const bytes = (await res.arrayBuffer()).byteLength;
    console.log(`${p}  ${res.status} ${res.headers.get("content-type")} ${Math.round(bytes / 1024)}KB  alt="${alt}"  ${src.slice(0, 70)}`);
  }
  console.log(`${p}  ${imgs.length} <img>, ${svgs.length} <svg> not hidden from screen readers`);
}
