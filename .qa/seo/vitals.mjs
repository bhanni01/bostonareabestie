// LCP, CLS and bytes per page on a cold load, mobile emulation (390x844), 4x CPU slowdown,
// Fast 4G (DevTools preset: 9 Mbps down, 1.5 Mbps up, 60 ms RTT). Median of RUNS loads.
// Usage: node .qa/seo/vitals.mjs [base=http://localhost:3100] [runs=3]
import { launch, sleep } from "../cdp.mjs";

const BASE = process.argv[2] ?? "http://localhost:3100";
const RUNS = Number(process.argv[3] ?? 3);
const pages = ["/", "/careers", "/faq", "/about", "/legal/privacy"];
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const OBSERVE = `
  window.__v = { lcp: 0, cls: 0, lcpEl: "" };
  new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__v.lcp = e.startTime; window.__v.lcpEl = (e.element?.tagName ?? "") + (e.url ? " " + e.url.slice(0, 60) : ""); } }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__v.cls += e.value; }).observe({ type: "layout-shift", buffered: true });
`;

const rows = [];
for (const p of pages) {
  const lcps = [], clss = [], kbs = [];
  let el = "";
  for (let i = 0; i < RUNS; i++) {
    const b = await launch();
    try {
      await b.viewport(390, 844, true);
      await b.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      await b.send("Network.emulateNetworkConditions", {
        offline: false, latency: 60, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (1.5 * 1024 * 1024) / 8,
      });
      await b.send("Network.setCacheDisabled", { cacheDisabled: true });
      await b.send("Page.addScriptToEvaluateOnNewDocument", { source: OBSERVE });
      let bytes = 0;
      b.on("Network.loadingFinished", (e) => { bytes += e.encodedDataLength; });
      await b.goto(BASE + p, 3000);
      // Scroll to the bottom and back, like a reader, so late shifts get counted too.
      await b.evaluate("window.scrollTo(0, document.body.scrollHeight); true");
      await sleep(800);
      await b.evaluate("window.scrollTo(0, 0); true");
      await sleep(400);
      const v = await b.evaluate("window.__v");
      lcps.push(v.lcp); clss.push(v.cls); kbs.push(bytes / 1024); el = v.lcpEl;
    } finally {
      await b.close();
    }
  }
  rows.push({ page: p, lcp: Math.round(median(lcps)), cls: Number(median(clss).toFixed(3)), kb: Math.round(median(kbs)), el });
}
console.log("| page | LCP ms | CLS | transfer KB | LCP element |\n|---|---|---|---|---|");
for (const r of rows) console.log(`| ${r.page} | ${r.lcp} | ${r.cls} | ${r.kb} | ${r.el} |`);
const bad = rows.filter((r) => r.lcp >= 2000 || r.cls >= 0.1);
console.log(bad.length ? `MISSED: ${bad.map((r) => r.page).join(", ")}` : "all under LCP 2.0s and CLS 0.1");
