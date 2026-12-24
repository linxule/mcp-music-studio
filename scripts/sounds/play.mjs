// Plays code with files from a folder of this machine, and writes what comes out: to try a sound before it goes anywhere.
// In the code, `samples({ name: ['a.wav'] }, 'https://here/')` reads from the folder.
// Usage: bun scripts/sounds/play.mjs <folder> <out folder> <piece.js> ...     cycles and tail in the first line: // 8 cycles, 2 seconds
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { chromium } from "playwright";
import { strudel } from "../lib/strudel.mjs";

const [folder, out, ...pieces] = process.argv.slice(2);
const root = fileURLToPath(new URL("../..", import.meta.url)), kept = process.env.KEPT;
mkdirSync(out, { recursive: true });
const outDir = mkdtempSync(join(tmpdir(), "play-"));
await build({ root: join(root, "dev"), logLevel: "error", plugins: [strudel(root), viteSingleFile()], build: { target: "es2022", outDir, rollupOptions: { input: join(root, "dev/measure.html") } } });
const html = readFileSync(join(outDir, "measure.html"));
const server = createServer((_, response) => { response.setHeader("content-type", "text/html"); response.end(html); }).listen(0, "127.0.0.1");
await new Promise((ready) => server.once("listening", ready));

const browser = await chromium.launch(), page = await browser.newPage();
await page.route((url) => url.protocol === "https:", async (route) => {
  const url = new URL(route.request().url()), headers = { "access-control-allow-origin": "*" }, path = decodeURIComponent(url.pathname);
  const file = url.host === "here" ? resolve(folder, `.${path}`) : url.host === "music-studio.linxule.com" ? join(root, "worker/static", path) : kept && `${kept}/${createHash("sha1").update(url.href).digest("hex")}`;
  if (url.host === "here" && !file.startsWith(resolve(folder) + sep)) return route.abort();
  if (file && existsSync(file)) return route.fulfill({ body: readFileSync(file), headers });
  console.log("  not here:", url.href);
  return url.host === "here" ? route.fulfill({ status: 404, headers, body: "" }) : route.continue();
});
page.on("pageerror", (error) => console.log("  page:", error.message));
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForFunction(() => window.play);
for (const piece of pieces) {
  const code = readFileSync(piece, "utf8"), [, cycles, tail] = /^\/\/ (\d+) cycles?, ([\d.]+) seconds/.exec(code);
  const { pcm, ...heard } = await page.evaluate(([code, cycles, tail]) => play(code, cycles, tail), [code, Number(cycles), Number(tail)]).catch((error) => ({ problem: error.message.split("\n")[0] }));
  if (heard.problem) { console.log(basename(piece), "DID NOT PLAY:", heard.problem); continue; }
  const data = Buffer.from(pcm, "base64"), head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(36 + data.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22);
  head.writeUInt32LE(48000, 24); head.writeUInt32LE(192000, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(data.length, 40);
  writeFileSync(join(out, `${basename(piece, ".js")}.wav`), Buffer.concat([head, data]));
  const { integrated, truePeak } = heard.loudness;
  console.log(`${basename(piece, ".js").padEnd(22)} ${(data.length / 192000).toFixed(1)} s, ${integrated?.toFixed(1)} LUFS, peak ${truePeak.toFixed(1)}; ${Object.entries(heard.shares).map(([region, share]) => `${region} ${Math.round(100 * share)}`).join(" ")}${[...heard.missing.map((m) => `MISSING ${m}`), ...heard.problems, ...heard.faults].map((x) => `; ${x}`).join("")}`);
}
await browser.close();
server.close();
