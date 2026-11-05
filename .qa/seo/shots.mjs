// Landing page screenshots for the "landing stays the same" check.
// Usage: node .qa/seo/shots.mjs <label> [base=http://localhost:3100]
// Writes .qa/seo/landing-<label>-390.png and -1440.png (first screen only).
import { mkdirSync } from "node:fs";
import { launch } from "../cdp.mjs";

const label = process.argv[2] ?? "now";
const BASE = process.argv[3] ?? "http://localhost:3100";
const OUT = new URL("./", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const b = await launch();
try {
  for (const [w, h, mobile] of [[390, 844, true], [1440, 900, false]]) {
    await b.viewport(w, h, mobile);
    await b.goto(BASE + "/", 2500);
    // Stop animations and the caret so two runs compare cleanly.
    await b.evaluate(`document.querySelectorAll('*').forEach(e => { e.getAnimations?.().forEach(a => a.finish()); }); document.activeElement?.blur(); true`);
    console.log(await b.screenshot(`${OUT}landing-${label}-${w}.png`));
  }
} finally {
  await b.close();
}
