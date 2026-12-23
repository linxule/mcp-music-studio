// Usage: node dev/strings/render.mjs <strings dir> <out dir> <score.abc>...   (writes .wav; needs a built dev/strings/render.js beside it)
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { basename, join } from "node:path";
import { chromium } from "@playwright/test";

const [, , strings, out, ...scores] = process.argv;
const bundle = readFileSync(process.env.BUNDLE);
const server = createServer((req, res) => {
  if (req.url === "/") return res.end("<!doctype html><script type=module src=/render.js></script>");
  if (req.url === "/render.js") return res.setHeader("content-type", "text/javascript"), res.end(bundle);
  try { res.end(readFileSync(join(strings, decodeURIComponent(req.url.replace(/^\/strings\//, ""))))); } catch { res.statusCode = 404; res.end(); }
}).listen(0);
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
page.on("pageerror", (e) => console.error("page error:", e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForFunction(() => window.renderScore);
for (const path of scores) {
  const abc = readFileSync(path, "utf8");
  for (const solo of process.env.STEMS ? [undefined, 0, 1, 2, 3] : [undefined]) {
    const r = await page.evaluate(([a, s]) => window.renderScore(a, s ?? undefined), [abc, solo ?? null]);
    const name = basename(path, ".abc") + (solo === undefined ? "" : `-voice${solo + 1}`);
    writeFileSync(join(out, `${name}.wav`), Buffer.from(r.wav, "base64"));
    console.log(name, `${r.seconds.toFixed(1)} s of music, ${r.files} recordings, loaded in ${r.prepareMs.toFixed(0)} ms, rendered in ${r.renderMs.toFixed(0)} ms`);
  }
}
await browser.close();
server.close();
