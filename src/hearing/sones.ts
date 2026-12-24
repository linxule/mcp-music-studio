/**
 * @file How loud a sound is to an ear, band by band, alone and with others over it.
 *
 * The model is that of Moore, Glasberg and Baer (1997), whose part without maskers became ANSI S3.4-2007:
 * what reaches the inner ear, how it spreads there, upwards more than downwards and more when loud,
 * how it is compressed, and what is left of it where something else is loud in the same place. The
 * steps are one band wide in place of a tenth. Tests hold it to the curves of equal loudness (ISO 226).
 * OUTER, MIDDLE, EXPONENT and ADDED are those of the standard as torch_amt has them; QUIET and OVER_NOISE had no second source.
 */
import { BANDS, middleOf } from "./bands.js";

type Table = readonly (readonly [hertz: number, value: number])[];
function read(table: Table, hertz: number): number {
  const i = table.findIndex(([f]) => f >= hertz);
  if (i === 0) return table[0]![1];
  if (i < 0) return table.at(-1)![1];
  const [[f0, y0], [f1, y1]] = [table[i - 1]!, table[i]!];
  return y0 + ((y1 - y0) * Math.log(hertz / f0)) / Math.log(f1 / f0);
}

/** Decibels from the open air in front of a listener to the eardrum. */
const OUTER: Table = [[100, 0], [125, 0.1], [160, 0.3], [200, 0.5], [250, 0.9], [315, 1.4], [400, 1.6], [500, 1.7], [630, 2.5], [750, 2.7], [1000, 2.6], [1250, 3.2], [1500, 5.2], [1600, 6.6], [2000, 12], [2500, 16.8], [3000, 15.3], [3150, 15.2], [4000, 14.2], [5000, 10.7], [6000, 7.1], [6300, 6.4], [8000, 1.8], [9000, -0.9], [10000, -1.6], [11200, 1.9], [12500, 4.9], [14000, 2], [15000, -2], [16000, 2.5]];
/** And through the middle ear. */
const MIDDLE: Table = [[20, -39.6], [25, -32], [31.5, -25.85], [40, -21.4], [50, -18.5], [63, -15.9], [80, -14.1], [100, -12.4], [125, -11], [160, -9.6], [200, -8.3], [250, -7.4], [315, -6.2], [400, -4.8], [500, -3.8], [630, -3.3], [750, -2.9], [800, -2.6], [1000, -2.6], [1250, -4.5], [1500, -5.4], [1600, -6.1], [2000, -8.5], [2500, -10.4], [3000, -7.3], [3150, -7], [4000, -6.6], [5000, -7], [6000, -9.2], [6300, -10.2], [8000, -12.2], [9000, -10.8], [10000, -10.1], [11200, -12.7], [12500, -15], [14000, -18.2], [15000, -23.8], [16000, -32.3]];
/** The least that is heard in quiet, in decibels at the inner ear. */
const QUIET: Table = [[20, 44], [25, 40], [31.5, 36], [40, 32], [50, 28.18], [63, 23.9], [80, 19.2], [100, 15.68], [125, 12.67], [160, 10.09], [200, 8.08], [250, 6.3], [315, 5.3], [400, 4.5], [500, 3.63]];
/** How far above a noise, in decibels, a tone must be to be heard in it. */
const OVER_NOISE: Table = [[50, 13], [63, 10], [80, 8], [100, 6], [125, 4], [160, 2.5], [200, 1], [250, -0.3], [315, -1.5], [400, -2.3], [500, -2.8], [750, -3]];
/** By how much less the inner ear amplifies there: the exponent of loudness, and what is added to keep it from beginning at a corner. */
const EXPONENT: Table = [[1, 0.2], [5, 0.21055], [10, 0.22228], [15, 0.23679], [20, 0.25016], [25, 0.26692]];
const ADDED: Table = [[1, 4.83], [5, 5.25], [10, 5.9], [15, 6.78], [20, 7.7], [25, 8.98]];

const C = 0.047;
const power = (decibels: number) => 10 ** (decibels / 10);

const bands = Array.from({ length: BANDS }, (_, b) => {
  const hertz = middleOf(b), quiet = power(read(QUIET, hertz)), less = read(QUIET, hertz) - 3.63;
  const exponent = less < 1 ? 0.2 : read(EXPONENT, less), added = less < 1 ? 4.72 : read(ADDED, less);
  return {
    quiet, exponent, added,
    gain: power(-less),
    reaches: power(read(OUTER, hertz) + read(MIDDLE, hertz)),
    overNoise: power(read(OVER_NOISE, hertz)),
    floor: added ** exponent,
    /** Loudness at the edge of hearing. */
    least: (quiet * power(-less) + added) ** exponent - added ** exponent,
  };
});

// How a band spreads into the others: the louder, the further up. By 3 dB, from 0 to 120.
const [LOUDEST, STEP, DOWN, UP] = [120, 3, 4, 14];
const spreads = Array.from({ length: LOUDEST / STEP + 1 }, (_, level) => {
  const out = new Float64Array(BANDS * (DOWN + UP + 1));
  for (let from = 0; from < BANDS; from++) for (let to = Math.max(0, from - DOWN); to <= Math.min(BANDS - 1, from + UP); to++) {
    const [f, heard] = [middleOf(from), middleOf(to)];
    const sharp = (4 * heard) / (24.7 * (0.00437 * heard + 1));
    const p = to > from ? Math.max(sharp * 0.1, sharp * (1 - (0.35 / 30.2) * (level * STEP - 51))) : sharp;
    const g = Math.abs(f - heard) / heard;
    out[from * (DOWN + UP + 1) + to - from + DOWN] = (1 + p * g) * Math.exp(-p * g);
  }
  return out;
});

/** What a sound excites in the inner ear, from its power in each band, given as sound pressure (1 is 0 dB SPL). */
export function excite(powers: Float64Array, out: Float64Array): void {
  out.fill(0);
  for (let from = 0; from < BANDS; from++) {
    const p = powers[from]! * bands[from]!.reaches;
    if (p < 1e-3) continue;
    const level = Math.min(spreads.length - 1, Math.max(0, Math.round((10 * Math.log10(p)) / STEP)));
    const spread = spreads[level]!, row = from * (DOWN + UP + 1) + DOWN;
    for (let by = -Math.min(DOWN, from), most = Math.min(UP, BANDS - 1 - from); by <= most; by++) out[from + by]! += p * spread[row + by]!;
  }
}

/** Sones in one band, for one ear, with nothing else sounding. */
export function alone(band: number, sound: number): number {
  const { quiet, exponent, added, gain, floor } = bands[band]!;
  if (sound < 1e-3) return 0;
  const n = C * ((sound * gain + added) ** exponent - floor);
  return sound < quiet ? n * ((2 * sound) / (sound + quiet)) ** 1.5 : n;
}

/** Sones in one band, for one ear, that are left of `sound` when `other` sounds too. */
export function under(band: number, sound: number, other: number): number {
  if (other < 1e-3) return alone(band, sound);
  if (sound < 1e-3) return 0;
  const { quiet, exponent, added, gain, overNoise, floor, least } = bands[band]!;
  const edge = overNoise * other + quiet;
  const at = (x: number) => (x * gain + added) ** exponent;
  const both = at(sound + other);
  if (sound >= edge) return Math.max(0, C * (both - floor) - C * (at(other * (1 + overNoise) + quiet) - at(quiet)) * (edge / sound) ** 0.3);
  const masked = at(other);
  return (C * ((2 * sound) / (sound + edge)) ** 1.5 * least * (both - masked)) / (at(other * (1 + overNoise) + quiet) - masked);
}
