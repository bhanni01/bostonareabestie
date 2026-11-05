// Usage: node .qa/seo/page-shot.mjs <path> <out.png> [width=390]
import { launch } from "../cdp.mjs";
const [path, out, w = "390"] = process.argv.slice(2);
const b = await launch();
try {
  await b.viewport(Number(w), Number(w) < 600 ? 844 : 900, Number(w) < 600);
  await b.goto("http://localhost:3100" + path, 1500);
  console.log(await b.screenshot(out));
} finally { await b.close(); }
