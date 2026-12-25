// The twelve as files to listen to, for the front page: each once through, then until it has died away.
// Usage: bun scripts/sounds/listen.mjs      needs ffmpeg, lame and the files of the shelf (scripts/recordings/files.mjs)
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { evalStrudel, setupStrudel } from "../../src/shared/strudel-eval.ts";
import { noteOf } from "../../src/strudel/piece.ts";
import { TWELVE } from "../../src/strudel/sounds/twelve.ts";
import { soundsInFull, soundsOf } from "../../src/strudel/sounds/used.ts";

const to = fileURLToPath(new URL("../../worker/static/listen/1/", import.meta.url)), work = mkdtempSync(join(tmpdir(), "listen-"));
mkdirSync(to, { recursive: true });
const pieces = TWELVE.map(({ id, cycles, rings, code }) => {
  writeFileSync(join(work, `${id}.js`), `// ${cycles} cycles, ${rings} seconds\n${code}\n`);
  return join(work, `${id}.js`);
});
execFileSync("bun", [fileURLToPath(new URL("play.mjs", import.meta.url)), work, work, ...pieces], { stdio: "inherit" });
await setupStrudel();
for (const { id, title, cycles, code } of TWELVE) {
  const { pattern, error } = await evalStrudel(code);
  if (error || !pattern) throw error ?? new Error(`${id}: evaluated to no pattern`);
  const made = soundsInFull(soundsOf(pattern.queryArc(0, cycles).map((hap) => noteOf(hap, null, false)).filter(Boolean)));
  // The last half second fades, whatever is still sounding. 1.12 gives back the decibel
  // of room that play.mjs leaves; lame takes half of one, so the peaks stay under -1.
  execFileSync("ffmpeg", ["-v", "error", "-i", join(work, `${id}.wav`), "-af", "areverse,afade=t=in:d=0.5,areverse", "-c:a", "pcm_s24le", join(work, `${id}-soft.wav`)]);
  execFileSync("lame", ["--quiet", "--scale", "1.12", "-b", "160", "-q", "2", "--id3v2-only", "--tt", title, "--tl", "Music Studio", "--tc", made.join("; "), join(work, `${id}-soft.wav`), join(to, `${id}.mp3`)]);
}
rmSync(work, { recursive: true });
