/**
 * Works out the front page's music when the site is built.
 *
 * Scores: ABC in (src/home/pieces.ts), drawn lines and timed notes out (src/generated/home-pieces.json).
 * A piece the checker finds fault with stops the build, and so does a line that is not how its piece begins.
 *
 * Code: the twelve sketches in (src/strudel/sounds/twelve.ts), and out, with where to hear them, who made
 * the sounds, and for the one that is shown large the lanes under its lines (src/generated/home-sounds.json).
 */
import { existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PIECES, type Built, type PackedSound } from "../src/home/pieces.js";
import { checkScore } from "../src/score/check.js";
import { perform } from "../src/score/perform.js";
import { drawScore, readScore, type Score } from "../src/score/read.js";
import { soundsOf } from "../src/score/sounds.js";
import { playSearchParams, scoreSearchParams } from "../src/shared/share-url.js";
import outlines from "../src/home/outlines.json" with { type: "json" };
import { LARGE, type SoundPiece } from "../src/home/sounds-data.js";
import { TWELVE } from "../src/strudel/sounds/twelve.js";
import { soundsInFull, soundsOf as soundsUsed } from "../src/strudel/sounds/used.js";
import { lanesOf } from "./lib/lanes.js";

const round = (x: number, places = 1000) => Math.round(x * places) / places;
/** How wide the engine draws, for a page of about 900 pixels and for a phone. */
const [WIDE, NARROW] = [740, 310];

const pieces = PIECES.map(({ abc: written, programs, line }): Built => {
  const abc = withPrograms(written, programs);
  const score = readScore(abc);
  const faults = [...score.problems.map((p) => p.message).filter((m) => !/non standard/i.test(m)), ...checkScore(score).map((f) => f.message)];
  if (faults.length) throw new Error(`${score.title}: ${faults.join("; ")}`);
  if (score.voices.length !== programs.length) throw new Error(`${score.title}: ${score.voices.length} voices, ${programs.length} instruments`);

  const head = written.slice(0, abc.indexOf("V:1")).split("\n").filter((l) => /^[XMLQK]:/.test(l)).join("\n");
  const sung = `${head}\n%%stretchlast 1\n${line.bars}\nw: ${line.words}\n`;
  const begins = readScore(sung);
  const notes = (s: Score) => s.voices[0]!.notes.map((n) => `${n.at.n}/${n.at.d} ${n.pitches.join()}`);
  const [short, whole] = [notes(begins), notes(score)];
  if (short.join("|") !== whole.slice(0, short.length).join("|")) throw new Error(`${score.title} does not begin like its line`);

  const played = perform(score);
  // The line is as long as it is: what comes after it is heard, not seen.
  const heads = perform(begins).heads.filter((h) => !h.rest).map((h): Built["heads"][number] => [h.id, round(h.from), round(h.to)]);
  return {
    title: score.title, ask: line.words.replace(/(\S)-(?=\S)/g, "$1"), seconds: round(played.seconds, 10), beat: round(score.tempo[0]!.secondsPerWhole / 4), heads,
    sounds: soundsOf(played).map((s): PackedSound => [s.voice, s.program, s.pitch, round(s.at), round(s.hold), round(s.release), round(s.gain, 100), round(s.fades, 100)]),
    drawn: { wide: hyphenOnce(drawScore(sung, WIDE).page), narrow: hyphenOnce(drawScore(sung, NARROW).page) },
    href: `/score?${scoreSearchParams({ abcNotation: abc, title: score.title })}`,
  };
});

/** A word that goes on in the next line has its hyphen where it breaks off, and not a second one there. */
function hyphenOnce(lines: string[]): string[] {
  return lines.map((line) => {
    const sung = [...line.matchAll(/<text [^>]*x="([\d.]+)"[^>]*>([^<]+)<\/text>/g)].filter(([, , said]) => /^[a-z,.-]+$/i.test(said!)).sort((a, b) => Number(a[1]) - Number(b[1]));
    return sung[0]?.[2] === "-" ? line.replace(sung[0][0], "") : line;
  });
}

/** The same music, with its instruments written into it. */
function withPrograms(abc: string, programs: number[]): string {
  return abc.replace(/^V:(\d+).*$/gm, (line, n: string) => `${line}\n%%MIDI ${programs[Number(n) - 1] === 128 ? "channel 10" : `program ${programs[Number(n) - 1]}`}`);
}

const out = fileURLToPath(new URL("../src/generated/home-pieces.json", import.meta.url));
writeFileSync(out, `${JSON.stringify(pieces)}\n`);
console.error(`[build-home] ${pieces.map((p) => `${p.title} ${p.seconds} s, ${p.sounds.length} sounds`).join("; ")}`);

const sounds = await Promise.all(TWELVE.map(async ({ id, title, say, code }): Promise<SoundPiece> => {
  const file = `/listen/1/${id}.mp3`, outline = (outlines as Record<string, { seconds: number; strokes: number[] }>)[id];
  // The npm package has the pages and not their sounds: the hosted service is built from the repository.
  if (!outline || (existsSync(new URL("../worker/static/listen", import.meta.url)) && !existsSync(new URL(`../worker/static${file}`, import.meta.url)))) throw new Error(`${title}: there is no ${file}, or no outline of it (scripts/outline-sounds.mjs)`);
  const { page, cps } = await lanesOf(code);
  return {
    id, title, say, file, ...outline, href: `/play?${playSearchParams({ code, title })}`,
    made: soundsInFull(soundsUsed(page.lanes.flatMap((lane) => lane.notes))),
    ...(id === LARGE ? { code, cps, lanes: page.lanes.map(({ name, to, silent, rows, range, notes }) => ({ name, to, silent, rows, range, notes: notes.map(({ from, to, pitch, sound, gain }) => ({ from, to, pitch, sound, gain })) })) } : {}),
  };
}));
writeFileSync(fileURLToPath(new URL("../src/generated/home-sounds.json", import.meta.url)), `${JSON.stringify(sounds)}\n`);
console.error(`[build-home] ${sounds.length} sounds, ${sounds.find((s) => s.lanes)?.title} with its code`);
