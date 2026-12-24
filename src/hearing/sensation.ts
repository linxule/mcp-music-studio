/**
 * @file A trace as an ear takes it in: loudness in every band at every moment. From this come where a
 * sound sits, and what others leave of it.
 */
import { BANDS, hertzOf, middleOf, stepOf } from "./bands.js";
import { REGIONS, type Balance, type Region } from "./heard.js";
import type { Trace } from "./listen.js";
import { alone, excite } from "./sones.js";

/**
 * How loud the listener is taken to have it, in decibels of sound pressure for the piece as a whole:
 * music at home, not turned up. Bass and masking depend on it, but ten decibels more or less change
 * a share by a few hundredths.
 */
export const AT_HOME = 70;

/** What a number in a trace must be multiplied by to be sound pressure, for a piece of this loudness in LUFS. */
export const pressure = (integrated: number) => 10 ** ((AT_HOME - integrated) / 10);

/** Sones in every band of every frame, both ears together. */
export function sensation(trace: Trace, scale: number): Float32Array {
  const { left, right } = trace.bands, out = new Float32Array(left.length);
  const [powers, excited] = [new Float64Array(BANDS), new Float64Array(BANDS)];
  for (const ear of [left, right]) for (let at = 0; at < ear.length; at += BANDS) {
    // Each ear hears its own channel at the pressure that both together would have in the middle.
    for (let b = 0; b < BANDS; b++) powers[b] = ear[at + b]! * 2 * scale;
    excite(powers, excited);
    for (let b = 0; b < BANDS; b++) out[at + b]! += alone(b, excited[b]!);
  }
  return out;
}

/** The mean over frames `from` up to `to`, band by band. */
export function meanOf(sones: Float32Array, from = 0, to = sones.length / BANDS): Float64Array {
  const out = new Float64Array(BANDS);
  for (let frame = from; frame < to; frame++) for (let b = 0; b < BANDS; b++) out[b]! += sones[frame * BANDS + b]!;
  return out.map((x) => x / Math.max(1, to - from));
}

export function balanceOf(mean: Float64Array): Balance {
  const all = mean.reduce((a, b) => a + b, 0);
  const shares = Object.fromEntries(REGIONS.map(({ name, from, to }, r) => {
    // Whatever lies outside of the regions belongs to the nearest one.
    const low = r === 0 ? 0 : stepOf(from), high = r === REGIONS.length - 1 ? Infinity : stepOf(to);
    const sum = mean.reduce((s, x, b) => s + x * Math.max(0, Math.min(high, b + 1.5) - Math.max(low, b + 0.5)), 0);
    return [name, all ? sum / all : 0];
  })) as Record<Region, number>;
  let [below, centre] = [0, null as number | null];
  for (let b = 0; b < BANDS && centre === null && all; b++) {
    if (below + mean[b]! >= all / 2) centre = hertzOf(b + 0.5 + (all / 2 - below) / mean[b]!);
    below += mean[b]!;
  }
  return { shares, centre };
}

/** The loudest band with its neighbours: a tone lies in two or three of them. */
export function mostOf(mean: Float64Array): { hertz: number; share: number } | null {
  const all = mean.reduce((a, b) => a + b, 0);
  if (!all) return null;
  const about = (b: number) => (mean[b - 1] ?? 0) + mean[b]! + (mean[b + 1] ?? 0), loudest = mean.reduce((best, _, b) => (about(b) > about(best) ? b : best), 0);
  const [below, here, above] = [mean[loudest - 1] ?? 0, mean[loudest]!, mean[loudest + 1] ?? 0];
  return { hertz: middleOf(loudest + (above - below) / (below + here + above)), share: about(loudest) / all };
}
