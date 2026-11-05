// When does the real landing photo finish, and what makes up the transfer? Same throttling as vitals.mjs.
import { launch, sleep } from "../cdp.mjs";
const BASE = process.argv[2] ?? "http://localhost:3100";
const b = await launch();
try {
  await b.viewport(390, 844, true);
  await b.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await b.send("Network.emulateNetworkConditions", { offline: false, latency: 60, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (1.5 * 1024 * 1024) / 8 });
  await b.send("Network.setCacheDisabled", { cacheDisabled: true });
  const types = {};
  const urls = new Map();
  b.on("Network.responseReceived", (e) => urls.set(e.requestId, [e.type, e.response.url]));
  b.on("Network.loadingFinished", (e) => { const [t, u] = urls.get(e.requestId) ?? ["?", ""]; types[t] = (types[t] ?? 0) + e.encodedDataLength; if (t === "Script" && e.encodedDataLength > 20000) console.log("  big script", Math.round(e.encodedDataLength / 1024) + "KB", u.split("/").pop()); });
  await b.goto(BASE + "/", 3000);
  const t = await b.evaluate(`({
    photo: Math.round(performance.getEntriesByType("resource").find(r => r.name.includes("/_next/image"))?.responseEnd ?? -1),
    decoded: (() => { const i = document.querySelector("main img"); return i ? i.complete && i.naturalWidth > 0 : false; })(),
    fcp: Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? -1),
    dcl: Math.round(performance.getEntriesByType("navigation")[0].domContentLoadedEventEnd),
    load: Math.round(performance.getEntriesByType("navigation")[0].loadEventEnd),
  })`);
  console.log(JSON.stringify(t));
  console.log(Object.fromEntries(Object.entries(types).map(([k, v]) => [k, Math.round(v / 1024) + "KB"])));
} finally { await b.close(); }
