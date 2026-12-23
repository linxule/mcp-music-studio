/**
 * Works out the home page's notes when the site is built: ABC in
 * (src/home/pieces.ts), timed notes out (src/generated/home-pieces.json).
 * A piece the checker finds fault with stops the build.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PIECES, type PackedSound } from "../src/home/pieces.js";
import { checkScore } from "../src/score/check.js";
import { perform } from "../src/score/perform.js";
import { readScore } from "../src/score/read.js";
import { soundsOf } from "../src/score/sounds.js";

const round = (x: number, places = 1000) => Math.round(x * places) / places;

const pieces = PIECES.map(({ abc, programs, ...words }) => {
  const score = readScore(abc);
  const faults = [...score.problems.map((p) => p.message).filter((m) => !/non standard/i.test(m)), ...checkScore(score).map((f) => f.message)];
  if (faults.length) throw new Error(`${score.title}: ${faults.join("; ")}`);
  if (score.voices.length !== programs.length) throw new Error(`${score.title}: ${score.voices.length} voices, ${programs.length} instruments`);
  score.voices.forEach((voice, i) => voice.notes.forEach((note) => { note.program = programs[i]!; }));
  const played = perform(score);
  return {
    ...words, title: score.title, seconds: round(played.seconds, 10), beat: round(score.tempo[0]!.secondsPerWhole / 4),
    sounds: soundsOf(played).map((s): PackedSound => [s.voice, s.program, s.pitch, round(s.at), round(s.hold), round(s.release), round(s.gain, 100), round(s.fades, 100)]),
  };
});
const out = fileURLToPath(new URL("../src/generated/home-pieces.json", import.meta.url));
writeFileSync(out, `${JSON.stringify(pieces)}\n`);
console.error(`[build-home] ${pieces.map((p) => `${p.title} ${p.seconds} s, ${p.sounds.length} sounds`).join("; ")}`);
