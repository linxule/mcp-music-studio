// Takes a bank of recorded instruments (made by scripts/recordings/build.py):
// its index as the player carries it, src/sound/recordings.json, and its notes for the Worker.
// Usage: bun scripts/recordings/index.mjs <bank dir>
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const bank = process.argv[2];
const here = (path) => new URL(`../../${path}`, import.meta.url);
const { programs, notes } = JSON.parse(readFileSync(`${bank}/index.json`, "utf8"));
const files = here("worker/static/recordings/1/");
rmSync(files, { recursive: true, force: true });
mkdirSync(files, { recursive: true });
const sets = {};
for (const n of notes) {
  const set = `${n.inst}-${n.how}-${n.dyn}`;
  // The player finds the file by the pitch, so half-way between two keys it has to lean to its own.
  const key = Number(n.file.slice(set.length + 1));
  if (!n.file.startsWith(`${set}-`) || Math.abs(n.midi - key) > 0.6) throw new Error(`${n.file} is not where its pitch says`);
  const pitch = Math.min(key + 0.49, Math.max(key - 0.49, n.midi));
  copyFileSync(`${bank}/notes/${n.file}.mp3`, new URL(`${n.file}.mp3`, files));
  // Pitch, when the tone is there, when it has gone, and how loud the file is.
  (sets[set] ??= []).push([pitch, n.speaks, n.until, n.rms / n.scale].map((x, i) => Number(x.toFixed([2, 3, 2, 3][i]))));
}
for (const set of Object.values(sets)) set.sort((a, b) => a[0] - b[0]);
const lines = Object.entries(sets).sort().map(([name, set]) => `    ${JSON.stringify(name)}: ${JSON.stringify(set)}`);
writeFileSync(here("src/sound/recordings.json"), `{\n  "programs": ${JSON.stringify(programs)},\n  "sets": {\n${lines.join(",\n")}\n  }\n}\n`);
console.log(`${notes.length} notes in ${lines.length} sets`);
// Where the held ones go round is looked for afterwards, and takes some minutes.
const { status } = spawnSync("uv", [..."run --with numpy --with scipy --with soundfile python3 -I".split(" "), fileURLToPath(here("scripts/recordings/loops.py"))], { stdio: "inherit" });
if (status !== 0) throw new Error("loops.py failed: no held note can be played");
