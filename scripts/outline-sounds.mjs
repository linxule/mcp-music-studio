// How loud each of the twelve sounds is from its beginning to its end, for the drawing beside it (src/home/sounds.ts).
// Run by hand when a file in worker/static/listen has changed. Needs ffmpeg.
//   bun scripts/outline-sounds.mjs     writes src/home/outlines.json
import { spawnSync } from "node:child_process";
import { readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const STROKES = 110, RATE = 8000;
const folder = new URL("../worker/static/listen/1/", import.meta.url);
const outlines = {};
for (const file of readdirSync(folder).filter((f) => f.endsWith(".mp3")).sort()) {
  const { stdout, status, stderr } = spawnSync("ffmpeg", ["-v", "error", "-i", fileURLToPath(new URL(file, folder)), "-ac", "1", "-ar", String(RATE), "-f", "s16le", "-"], { maxBuffer: 1 << 28 });
  if (status !== 0) throw new Error(`${file}: ${stderr}`);
  const heard = new Int16Array(stdout.buffer, stdout.byteOffset, stdout.length >> 1);
  const loud = Array.from({ length: STROKES }, (_, i) => {
    const part = heard.subarray(Math.floor((i * heard.length) / STROKES), Math.floor(((i + 1) * heard.length) / STROKES));
    return Math.sqrt(part.reduce((sum, x) => sum + x * x, 0) / part.length);
  });
  const most = Math.max(...loud);
  // A quiet passage is still to be seen: the ear hears a tenth of the power as half as loud.
  outlines[file.replace(".mp3", "")] = { seconds: +(heard.length / RATE).toFixed(2), strokes: loud.map((x) => Math.round(100 * (x / most) ** 0.6)) };
}
writeFileSync(new URL("../src/home/outlines.json", import.meta.url), `${JSON.stringify(outlines).replace(/},/g, "},\n")}\n`);
console.log(Object.entries(outlines).map(([name, { seconds }]) => `${name} ${seconds} s`).join(", "));
