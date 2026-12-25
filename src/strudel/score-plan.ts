/**
 * @file A score as something that goes round: which notes, how many bars, where the first bar line is,
 * and who plays. From ABC to numbers; the sound of it is made in score.ts. It reads notation, and what does that
 * is large: the page has it packed, for a Worker (score-worker.ts), and imports no more than score-facts.ts.
 */
import { arrange } from "../score/arrange.js";
import { checkScore } from "../score/check.js";
import { add, compare, equal, sub, toNumber, ZERO } from "../score/ratio.js";
import { readScore } from "../score/read.js";
import { soundsOf } from "../score/sounds.js";
import { unroll } from "../score/unroll.js";
import { DRUMS } from "../sound/gm.js";
import type { Part, Plan, ScoreWishes } from "./score-facts.js";

/** A sound can be this long at its own tempo, and no more: a minute in stereo is 23 MB in memory. */
const LONGEST_SECONDS = 60;
const MOST_PROBLEMS = 5;

export function planOf(abc: string, { transpose = 0, ...wishes }: ScoreWishes = {}): Plan {
  const score = readScore(abc), performance = arrange(score, wishes), { tempo } = performance;
  const sounds = soundsOf(performance).map((s) => (transpose && s.program !== DRUMS ? { ...s, pitch: s.pitch + transpose, ...(s.slideTo === undefined ? {} : { slideTo: s.slideTo + transpose }) } : s));
  if (!sounds.length) throw new Error(score.problems.find((p) => p.severe)?.message ?? "There are no notes in it.");
  const secondsAt = (whole: number) => { const t = tempo.findLast((c) => c.whole <= whole + 1e-9) ?? tempo[0]!; return t.seconds + (whole - t.whole) * t.secondsPerWhole; };

  const { lines, pickup } = roundOf(score), first = secondsAt(pickup), problems = [...score.problems.map((p) => p.message), ...checkScore(score).map((f) => f.message)];
  const fit = Math.max(1, lines.filter((line) => secondsAt(line) - first <= LONGEST_SECONDS + 1e-6).length), end = secondsAt(lines[fit - 1]!);
  if (fit < lines.length) problems.unshift(`Only its first ${fit} bars of ${lines.length}: a sound is a minute long at most.`);
  return {
    // The pickup is heard at the end, and stands there: whoever plays them hands them over one after the other.
    sounds: sounds.filter((s) => s.at < end - 1e-6).map((s) => (s.at < first - 1e-6 ? { ...s, at: s.at + end - first } : s)).sort((a, b) => a.at - b.at), begins: first, seconds: end, bars: fit, round: end - first,
    parts: partsOf(performance.voices), problems: problems.slice(0, MOST_PROBLEMS),
  };
}

/** In whole notes: what comes before the first bar line, and where each bar after it ends. */
function roundOf(score: ReturnType<typeof readScore>): { lines: number[]; pickup: number } {
  const [leading] = score.voices.map((v) => v.bars).sort((a, b) => b.length - a.length), passages = unroll(score);
  const played = passages.flatMap(({ from, to }) => leading!.filter((bar) => compare(bar.at, from) >= 0 && compare(bar.at, to) < 0)), [opening] = played, metre = opening?.meter;
  const pickup = opening && metre && played.length > 1 && compare(opening.length, metre) < 0 ? toNumber(opening.length) : 0;
  // One metre all through: as many of its bars as the music needs. Often the last one leaves room for the pickup.
  if (metre && played.every((bar) => bar.meter && equal(bar.meter, metre))) {
    const bar = toNumber(metre), all = toNumber(passages.reduce((sum, { from, to }) => add(sum, sub(to, from)), ZERO)) / bar;
    const bars = Math.max(1, Math.abs(all - Math.round(all)) < 1e-6 ? Math.round(all) : Math.ceil(all - pickup / bar - 1e-6));
    return { lines: Array.from({ length: bars }, (_, i) => pickup + (i + 1) * bar), pickup };
  }
  let at = 0;
  const lines = played.map((bar) => (at += toNumber(bar.length)));
  return { lines: pickup ? lines.slice(1) : lines, pickup };
}

/** Whoever has a staff, or two in a brace, or is in the band. A second line in a staff is its player's. */
function partsOf(voices: ReturnType<typeof arrange>["voices"]): Part[] {
  const parts = new Map<string, Part>();
  voices.forEach(({ over, brace, name, id, notes }, v) => {
    const mine = over === null ? v : voices.findIndex((other) => other.id === voices[over]!.id), key = brace === undefined || over !== null ? `voice ${mine}` : `brace ${brace}`;
    const part = parts.get(key) ?? [...parts.values()].find((p) => p.voices.includes(mine));
    if (part) { part.voices.push(v); part.name ||= name; }
    else if (notes.length) parts.set(key, { name: name || id, voices: [v] });
  });
  return [...parts.values()];
}
