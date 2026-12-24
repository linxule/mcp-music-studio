/** @file What went wrong with the sound itself, whatever music it is. */
import type { Bars, Fault, Loudness, Place } from "./heard.js";
import type { Break } from "./breaks.js";
import type { Trace } from "./listen.js";
import { SPEAKS } from "./notes.js";

const decibels = (amplitude: number) => 20 * Math.log10(Math.max(amplitude, 1e-9));

/** The seconds, and the bars they lie in. */
export function placeOf(from: number, to: number, bars?: Bars): Place {
  // What goes on for a moment after a bar line has not been in the next bar.
  const [first, last] = [from + 0.01, Math.max(from + 0.01, to - 0.01)];
  const touched = bars?.numbers.filter((_, i) => bars.at[i]! <= last && bars.at[i + 1]! > first) ?? [];
  return { from, to, bars: [...new Set(touched)].sort((a, b) => a - b) };
}

/** Stretches of slots for which something holds; those closer together than `gap` seconds are one. */
function stretches(length: number, is: (i: number) => boolean, gap: number): [from: number, to: number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < length; i++) {
    if (!is(i)) continue;
    const last = out.at(-1);
    if (last && i - last[1] <= gap) last[1] = i + 1;
    else out.push([i, i + 1]);
  }
  return out;
}

/**
 * A jump this many decibels under the loudness of the piece is not heard, not even in a pause: all the
 * power of one sample, spread over the ear's bands and over the time in which it adds up, is then next to nothing.
 */
const HEARD = 15;
/** Nor is a hole in what is this much softer than the piece. */
const AROUND = 20;
/** Seconds past full scale or cut off, within a second, from which it is heard; single peaks are not. */
const CLIPPED = 0.001;
/** Decibels that a limiter may take without anybody hearing more than that it is loud, and seconds over which that is measured. */
const [SQUEEZED, MOMENT] = [5, 1.2];

/** Where the whole is softer than what went into the limiter: `before`, weighed as loudness is. */
export function squeezed(mix: Trace, before: readonly [Float32Array, Float32Array], bars: Bars | undefined): Fault[] {
  const { weighed, slot } = mix, length = Math.round(MOMENT / slot), step = Math.round(length / 4), taken: number[] = [];
  for (let from = 0; from < weighed[0].length; from += step) {
    let [whole, sum] = [1e-9, 1e-9];
    for (let i = Math.max(0, from - (length - step) / 2); i < Math.min(weighed[0].length, from + (length + step) / 2); i++) {
      for (const c of [0, 1] as const) {
        whole += weighed[c][i]!;
        sum += before[c][i] ?? 0;
      }
    }
    taken.push(10 * Math.log10(sum / whole));
  }
  return stretches(taken.length, (i) => taken[i]! > SQUEEZED, 2 / (step * slot)).filter(([a, b]) => (b - a) * step * slot >= 1).map(([a, b]) => ({
    kind: "squeezed", ...placeOf(a * step * slot, b * step * slot, bars), times: 1, decibels: Math.max(...taken.slice(a, b)),
  }));
}

/** What is still this far under the loudness of the piece in its last thousandth of a second is heard to be cut: no sound stops as fast as that, and a player who fades out in a tenth of a second is long gone. */
const LETS_GO = 25;

/** So far off its middle, of 1, the wave costs loudness. A kick that swings more to one side is some 0.015 off. */
const STANDS = 0.025;

/** Silence that ends where a note begins is a rest. Where nobody says when notes begin, so is any but the shortest. */
const rests = ({ at, seconds }: { at: number; seconds: number }, begins?: readonly number[]) =>
  begins ? begins.some((b) => Math.abs(b - at - seconds) < 0.015) : seconds > 0.1;

/** What breaks within this many seconds of a note's beginning belongs to its stroke, or is hidden by it. Only one sample by itself, right as it begins, does not: a voice was open too early. */
const [WITH, STROKE] = [0.002, 0.04];
const struck = ({ at, lone }: Break, begins: readonly number[] = []) => begins.some((b) => at > b - WITH && at < b + STROKE && !(lone && at < b + WITH));

export interface Listened {
  /** A part by itself, in front of the limiter: how high it goes there does not matter. */
  part?: boolean;
  /** Only a stretch of the music: where it stops is not where it ends. */
  excerpt?: boolean;
  /** When something is written to begin, in seconds, in ascending order. */
  begins?: readonly number[];
}

export function faultsOf(trace: Trace, bars: Bars | undefined, loudness: Loudness, { part = false, excerpt = false, begins }: Listened = {}): Fault[] {
  const { slot, highest, over, flat, offset, seconds, broken } = trace, out: Fault[] = [];
  // Who has nothing to play is not missed, nor who has only just begun when it ends.
  if (loudness.integrated === null) return seconds > 0 && (!trace.notes || trace.notes.found.some(({ note }) => note.at < seconds - SPEAKS)) ? [{ kind: "silence", ...placeOf(0, seconds, bars), times: 1, decibels: decibels(trace.truePeak) }] : [];
  if (!part) for (const [a, b] of stretches(over.length, (i) => over[i]! + flat[i]! > 0, 1 / slot)) {
    const times = over.subarray(a, b).reduce((x, y) => x + y) + flat.subarray(a, b).reduce((x, y) => x + y);
    if (times / trace.rate < CLIPPED * Math.max(1, (b - a) * slot)) continue;
    out.push({ kind: "clipping", ...placeOf(a * slot, b * slot, bars), times, decibels: decibels(highest.subarray(a, b).reduce((x, y) => Math.max(x, y))) });
  }
  for (const kind of ["click", "hole"] as const) {
    const all = trace.breaks.filter((b) => b.kind === kind && !(broken && b.at > broken.from - 0.01 && b.at < broken.to + 0.01) && !struck(b, begins) && (kind === "click" ? decibels(b.size) > loudness.integrated! - HEARD : b.decibels > loudness.integrated! - AROUND && !rests(b, begins)));
    for (let from = 0; from < all.length;) {
      let to = from + 1;
      while (to < all.length && all[to]!.at - all[to - 1]!.at < 1) to++;
      const some = all.slice(from, to), end = some.at(-1)!;
      out.push({ kind, ...placeOf(some[0]!.at, end.at + end.seconds, bars), times: some.length, decibels: kind === "click" ? Math.max(...some.map((b) => decibels(b.size))) - loudness.integrated : Math.max(...some.map((b) => b.decibels)) - loudness.integrated });
      from = to;
    }
  }
  if (broken) out.push({ kind: "broken", ...placeOf(broken.from, broken.to, bars), times: broken.times, decibels: 0 });
  const last = decibels(trace.end);
  if (!part && !excerpt && last > loudness.integrated - LETS_GO) out.push({ kind: "cut off", ...placeOf(seconds - slot, seconds, bars), times: 1, decibels: loudness.integrated - last });
  const stands = Math.max(...offset.map(Math.abs));
  if (stands > STANDS) out.push({ kind: "offset", ...placeOf(0, seconds, bars), times: 1, decibels: decibels(stands) });
  return out.sort((a, b) => a.from - b.from);
}
