/**
 * Works out the home page's notes when the site is built: ABC in
 * (src/home/pieces.ts), timed notes out (src/generated/home-pieces.json).
 * A piece the checker finds fault with stops the build.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PIECES } from "../src/home/pieces.js";
import { checkScore } from "../src/score/check.js";
import { perform } from "../src/score/perform.js";
import { readScore } from "../src/score/read.js";

const round = (x: number, places = 1000) => Math.round(x * places) / places;

const pieces = PIECES.map(({ abc, programs, ...words }) => {
  const score = readScore(abc);
  const faults = [...score.problems.map((p) => p.message).filter((m) => !/non standard/i.test(m)), ...checkScore(score).map((f) => f.message)];
  if (faults.length) throw new Error(`${score.title}: ${faults.join("; ")}`);
  if (score.voices.length !== programs.length) throw new Error(`${score.title}: ${score.voices.length} voices, ${programs.length} instruments`);
  const played = perform(score);
  const level = (points: [number, number][], t: number) => {
    const i = points.findIndex(([x]) => x > t);
    if (i <= 0) return (i < 0 ? points.at(-1)! : points[0]!)[1];
    const [[x0, y0], [x1, y1]] = [points[i - 1]!, points[i]!];
    return y0 + ((y1 - y0) * (t - x0)) / (x1 - x0 || 1);
  };
  return {
    ...words,
    title: score.title,
    seconds: round(played.seconds, 10),
    beat: round((score.tempo[0]!.secondsPerWhole * 1) / 4),
    // [program, pitch, start, length, loudness 0..1]
    notes: played.voices
      .flatMap((v, i) => v.notes.flatMap((n) => n.pitches.map((p) => [programs[i]!, p, round(n.start), round(n.written), round(10 ** (level(v.loudness, n.start) / 28), 100)])))
      .sort((a, b) => a[2]! - b[2]!),
  };
});
const out = fileURLToPath(new URL("../src/generated/home-pieces.json", import.meta.url));
writeFileSync(out, `${JSON.stringify(pieces)}\n`);
console.error(`[build-home] ${pieces.map((p) => `${p.title} ${p.seconds} s, ${p.notes.length} notes`).join("; ")}`);
