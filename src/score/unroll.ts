/**
 * @file The order the music is played in: repeats and endings, written out.
 *
 * A Score says what is on the page. This says what is heard: a list of
 * passages, each a stretch of written time, in the order they sound. The
 * player, the cursor and the Stage all follow this one list.
 */
import { ZERO, add, compare, equal, sub, type Ratio } from "./ratio.js";
import type { Score, ScoreBar, ScoreNote, ScoreVoice } from "./read.js";

export interface Passage {
  /** Written time, from the start of the score. */
  from: Ratio;
  to: Ratio;
}

/** The colons on either side of a bar line: `:|` ends one repeat, `|:` starts one, `::` does both. */
function colons(line: string): { before: number; after: number } {
  let before = 0;
  let after = 0;
  for (const mark of line.replace(/[[\]]/g, "").split(" ")) {
    const [, left, strokes, right] = /^(:*)(\|*)(:*)/.exec(mark)!;
    const both = strokes ? 0 : Math.ceil(left!.length / 2);
    before = Math.max(before, both || left!.length);
    after = Math.max(after, both || right!.length);
  }
  return { before, after };
}
const startsRepeat = (line: string) => colons(line).after > 0;
const endsRepeat = (line: string) => colons(line).before > 0;
const isDouble = (line: string) => /\|\||\|\]|\[\|/.test(line);

/** Nobody writes more repeats than this; a line of a thousand colons is not a request for a thousand. */
const MOST_TIMES = 99;

/** "1", "1,3", "1-3" → the times through that an ending belongs to. */
function passesOf(ending = ""): Set<number> {
  const passes = new Set<number>();
  for (const part of ending.split(",")) {
    const [, first, last] = /^\s*(\d+)(?:\s*-\s*(\d+))?/.exec(part) ?? [];
    if (!first) continue;
    for (let n = Number(first); n <= Math.min(Number(last ?? first), MOST_TIMES); n++) passes.add(n);
  }
  return passes;
}

/** Repeats are usually written in one voice; the voice that says the most about them leads. */
function leadingBars(score: Score): ScoreBar[] {
  const says = (bars: ScoreBar[]) => bars.filter((b) => b.ending || endsRepeat(b.close) || startsRepeat(b.open)).length;
  return score.voices.map((v) => v.bars).reduce((best, bars) => (says(bars) > says(best) ? bars : best), score.voices[0]?.bars ?? []);
}

interface Ending {
  from: number;
  to: number;
  passes: Set<number>;
}

/** Bars `from` up to `body` are played every time through; then the ending for that time, if there is one. */
interface Section {
  from: number;
  body: number;
  endings: Ending[];
  to: number;
  times: number;
}

/** The section that begins at `from`. */
function sectionAt(bars: ScoreBar[], from: number): Section {
  const passes = (i: number) => passesOf(bars[i]?.ending);
  /** The first bar after `i` where a repeat turns, or another ending begins. */
  const turn = (i: number) => {
    let j = i + 1;
    while (j < bars.length && !bars[j - 1]!.close.includes(":") && !passes(j).size) j++;
    return j;
  };

  const body = passes(from).size ? from : turn(from);
  const endings: Ending[] = [];
  const taken = new Set<number>();
  let to = body;
  // An ending cannot follow a repeat sign unless it follows an ending.
  while (passes(to).size && (endings.length > 0 || to === from || !bars[to - 1]!.close.includes(":")) && ![...passes(to)].some((n) => taken.has(n))) {
    const ending: Ending = { from: to, to: turn(to), passes: passes(to) };
    ending.passes.forEach((n) => taken.add(n));
    endings.push(ending);
    to = ending.to;
  }

  // Every ending but the last runs to the next one. The last runs to a double bar; with
  // none written, it is as long as the first, so it does not swallow the next section.
  const last = endings.at(-1);
  if (last) {
    const double = bars.slice(last.from, last.to).findIndex((bar) => isDouble(bar.close));
    const first = endings[0]!;
    const length = double >= 0 ? double + 1 : last === first ? Infinity : first.to - first.from;
    last.to = to = Math.min(last.to, last.from + length);
  }
  const signs = [body, ...endings.map((e) => e.to)].filter((end) => end > from).map((end) => colons(bars[end - 1]!.close).before);
  // Ending numbers give an order, not a count: with 1 and 3 written, 3 is played second.
  // So every ending is heard, and first and second endings mean twice through, repeat sign or not.
  const turns = [...taken].toSorted((x, y) => x - y);
  for (const ending of endings) ending.passes = new Set([...ending.passes].map((n) => turns.indexOf(n) + 1));
  return { from, body, endings, to, times: Math.max(turns.length, Math.min(Math.max(...signs) + 1, MOST_TIMES)) };
}

/** The bars in the order they are played, as indexes into the leading voice. */
export function playedBars(bars: ScoreBar[]): number[] {
  const order: number[] = [];
  const play = (from: number, to: number) => { for (let i = from; i < to; i++) order.push(i); };
  for (let at = 0; at < bars.length; ) {
    const section = sectionAt(bars, at);
    for (let pass = 1; pass <= section.times; pass++) {
      play(section.from, section.body);
      const ending = section.endings.find((e) => e.passes.has(pass));
      if (ending) play(ending.from, ending.to);
    }
    at = section.to;
  }
  return order;
}

/** Where the longest voice stops. */
function endOf(score: Score): Ratio {
  return score.voices.flatMap((v) => v.bars.slice(-1)).map((bar) => add(bar.at, bar.length))
    .reduce((a, b) => (compare(a, b) >= 0 ? a : b), ZERO);
}

export function unroll(score: Score): Passage[] {
  const bars = leadingBars(score);
  const passages: Passage[] = [];
  for (const i of playedBars(bars)) {
    const from = bars[i]!.at;
    const to = bars[i + 1]?.at ?? endOf(score);
    const before = passages.at(-1);
    if (before && equal(before.to, from)) before.to = to;
    else passages.push({ from, to });
  }
  return passages;
}

/** What is heard: every repeat written out, and time counted from the first sound. */
export interface Played {
  voices: { id: string; name: string; band?: ScoreVoice["band"]; notes: ScoreNote[] }[];
  tempo: Score["tempo"];
  countIn?: ScoreVoice;
}

/** Notes keep their `id`, `span` and `bar`, so each sounding still points at its notehead. */
export function played(score: Score): Played {
  const passages = unroll(score);
  if (passages.length < 2) return score;
  const voices: Played["voices"] = score.voices.map(({ id, name, band }) => ({ id, name, ...(band ? { band } : {}), notes: [] }));
  const tempo: Score["tempo"] = [];
  let at = ZERO;
  passages.forEach(({ from, to }, i) => {
    const jumps = i < passages.length - 1;
    const within = (t: Ratio) => compare(t, from) >= 0 && (!jumps || compare(t, to) < 0);
    const moved = (t: Ratio) => add(at, sub(t, from));
    score.voices.forEach((voice, v) => {
      for (const note of voice.notes) {
        if (!within(note.at)) continue;
        const room = sub(to, note.at); // a voice that overruns its bar stops when the others jump
        voices[v]!.notes.push({ ...note, at: moved(note.at), dur: jumps && compare(note.dur, room) > 0 ? room : note.dur });
      }
    });
    const pace = score.tempo.findLast((t) => compare(t.at, from) <= 0) ?? score.tempo[0]!;
    tempo.push({ ...pace, at }, ...score.tempo.filter((t) => compare(t.at, from) > 0 && within(t.at)).map((t) => ({ ...t, at: moved(t.at) })));
    at = moved(to);
  });
  return { voices, tempo, ...(score.countIn ? { countIn: score.countIn } : {}) };
}
