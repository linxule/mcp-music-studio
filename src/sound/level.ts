/**
 * @file How loud a score is as a whole, before anybody has heard it: from its notes alone, in a moment, with nothing
 * fetched. So its first note is as loud as it is to be, and a piece for full orchestra is turned down once instead of
 * being crushed by the limiter bar by bar.
 *
 * Every recording has the same loudness (samples.ts), holds it or dies away at its instrument's own pace, and is played
 * with the gain that the score gives it. What this adds up to is mostly within one decibel of what a rendering measures,
 * and within about two for a score that goes from the softest to the loudest there is (scripts/verify-keep.mjs compares them).
 */
import type { Sound } from "../score/sounds.js";
import { DRUMS, KIT } from "./gm.js";

/** LUFS that every piece is brought to: down as far as it takes, up by a little. */
export const TARGET = -16;
const MOST_UP = 6;
/** A piece is only turned up while its highest point stays under this, in dBTP. */
export const HIGHEST = -1;

/** The gain for a piece of this loudness, whose highest point is that high: decibels of a whole piece as it comes. */
export function levelFor(loudness: number, peak: number): number {
  const up = Math.min(MOST_UP, Math.max(0, HIGHEST - peak));
  return 10 ** (Math.min(TARGET - loudness, up) / 20);
}

/** Struck and plucked: a low key, its LUFS and what it loses in its first half second, and the same for a high one. */
type Struck = readonly [low: number, loud: number, falls: number, high: number, loudHigh: number, fallsHigh: number];
const STRUCK: Readonly<Record<number, Struck>> = {
  0: [40, -24.3, -7.5, 90, -19.3, -29], 9: [80, -17.9, -7.3, 104, -17.6, -9], 12: [48, -21.3, -5.7, 84, -16.3, -34], 13: [74, -28.6, -32, 100, -26.5, -30],
  24: [48, -20, -6.3, 74, -18.3, -15], 32: [32, -16.3, -20, 57, -14.8, -15], 45: [39, -15.7, -19, 83, -13.3, -34], 46: [42, -20.8, -3.4, 86, -17.3, -23], 47: [44, -27.1, -13, 52, -26.1, -18],
};
/** Each of the drums, from the first key of the kit to the last: LUFS of its first tenth of a second, and of the half second after it. All of them measured, struck once at a gain of 1. */
const DRUM: readonly (readonly [loud: number, after: number])[] = [
  [-12.7, -24.5], [-22.9, -41.7], [-21.8, -40], [-21.9, -40], [-28.5, -47.3], [-28.1, -47.6], [-13.7, -26.5], [-20.7, -40.6], [-20.7, -40.8], [-19.8, -36.5], // 28 to 37
  [-18, -34.9], [-16, -32.8], [-20.1, -37.8], [-16.6, -26.2], [-31.3, -48.5], [-14.9, -26], [-29.8, -49.4], [-20.3, -28.2], [-29.9, -35.1], [-19.2, -27.2], // 38 to 47
  [-20.1, -27], [-19.4, -20], [-20.9, -30.2], [-24.5, -32.7], [-19.8, -26.5], [-23.8, -29.8], [-16.2, -32.3], [-21, -28.8], [-20.7, -39], [-19.5, -21.1], // 48 to 57
  [-17.6, -19.2], [-25.1, -34.8], [-20.8, -39.2], [-19.1, -37.1], [-23.2, -41.7], [-18.3, -30.9], [-16.3, -32.6], [-16.3, -29.7], [-16, -28.9], [-22, -37.6], // 58 to 67
  [-21.1, -35.9], [-17.6, -38.1], [-20.7, -40.5], [-14.2, -27.3], [-12.3, -15], [-18, -35.6], [-21, -25.7], [-16.7, -35.3], [-19.3, -37.4], [-18.7, -36.2], // 68 to 77
  [-13.5, -21.2], [-12.6, -16.6], [-19.5, -42.4], [-17.1, -30.7], [-20.3, -36.8], [-16.9, -21.6], [-59.9, -19.4], [-24.7, -44.4], [-17.2, -31.3], [-14.5, -24.8], // 78 to 87
];
/** Bowed and blown, and what else is held: they stay as they are. */
const HELD = -15.7;
/** A bow or a breath is not all there at once. */
const SPEAKS = { seconds: 0.08, decibels: -4 };
/** Which others of General MIDI die away, and like whom: pianos, bells and bars, guitars, basses, harps and drums. */
const LIKE: readonly (readonly [from: number, to: number, like: number])[] = [[1, 8, 0], [9, 11, 9], [12, 15, 12], [24, 31, 24], [32, 39, 32], [45, 45, 45], [46, 46, 46], [47, 47, 47], [104, 108, 24], [112, 119, 12]];

function struck({ program, plucked }: Pick<Sound, "program" | "plucked">): Struck | null {
  if (plucked && program >= 40 && program <= 43) return STRUCK[45]!;
  return STRUCK[program] ?? STRUCK[LIKE.find(([from, to]) => program >= from && program <= to)?.[2] ?? -1] ?? null;
}

/** Whether it dies away while it is held. */
export const diesAway = (program: number): boolean => struck({ program }) !== null;

/** Slots in a second. */
const FINE = 10;
/** Enough for an hour of an orchestra, and that hour. A page full of notes that never end is weighed by its beginning. */
const MOST = 2e6, LONGEST = 36_000;
const power = (lufs: number) => 10 ** ((lufs + 0.691) / 10), lufs = (power: number) => 10 * Math.log10(power) - 0.691;

/** LUFS of the whole, as BS.1770 has it, and of its loudest tenth of a second. Null when nothing sounds. */
export function loudnessOf({ sounds, begins }: { sounds: readonly Sound[]; begins: number }): { whole: number; loudest: number } | null {
  const slots: number[] = [];
  /** What is held evenly, by how much more of it there is from a slot on. */
  const more: number[] = [];
  let left = MOST;
  /** The loudest that begins, whichever tenths of a second it falls into. */
  let loudest = 0;
  const stroke = (from: number, to: number, power: number) => {
    loudest = Math.max(loudest, power);
    for (let i = Math.floor(from * FINE); i < to * FINE && left > 0; i++, left--) slots[i] = (slots[i] ?? 0) + Math.max(0, Math.min(to * FINE, i + 1) - Math.max(from * FINE, i)) * power;
  };
  for (const sound of sounds) {
    const { at, pitch, gain, fades, release } = sound, from = Math.max(0, at - begins);
    if (sound.program === DRUMS) {
      const drum = DRUM[pitch - KIT[0]];
      if (!drum) continue; // nobody plays on that key
      stroke(from, from + 0.1, gain * gain * power(drum[0]));
      stroke(from + 0.1, from + 0.6, gain * gain * power(drum[1]));
      continue;
    }
    const kind = struck(sound), dies = !!kind, hold = Math.max(0.05, sound.hold), high = kind && Math.max(-0.3, Math.min(1.3, (pitch - kind[0]) / (kind[3] - kind[0])));
    const loud = kind ? kind[1] + high! * (kind[4] - kind[1]) : HELD, falls = kind ? Math.min(-2, kind[2] + high! * (kind[5] - kind[2])) : 0;
    if (dies) loudest = Math.max(loudest, gain * gain * power(loud));
    const lasts = hold + Math.min(0.15, release), last = Math.ceil((from + lasts) * FINE) - 1;
    for (let i = Math.floor(from * FINE); i <= last && left > 0; i++, left--) {
      const [a, b] = [Math.max(0, i / FINE - from), Math.min(lasts, (i + 1) / FINE - from)], t = (a + b) / 2;
      if (b <= a) continue;
      if (!dies && gain === fades && a > SPEAKS.seconds && i < last) {
        const even = gain * gain * power(loud);
        more[i] = (more[i] ?? 0) + even;
        more[last] = (more[last] ?? 0) - even;
        i = last - 1;
        continue;
      }
      const now = dies ? gain : gain + (fades - gain) * Math.min(1, t / hold), quieter = dies ? (t < 0.1 ? 0 : falls * (2 * (t - 0.1)) ** 0.8) : t < SPEAKS.seconds ? SPEAKS.decibels : 0;
      // Once it cannot be heard any more there is nothing left to add.
      if (quieter < -40) break;
      slots[i] = (slots[i] ?? 0) + (b - a) * FINE * now * now * power(loud + quieter);
    }
  }
  let even = 0;
  for (let i = 0; i < Math.min(LONGEST, Math.max(slots.length, more.length)); i++) slots[i] = (slots[i] ?? 0) + Math.max(0, (even += more[i] ?? 0));
  const blocks = Array.from({ length: Math.max(1, Math.min(LONGEST, slots.length) - 3) }, (_, i) => [0, 1, 2, 3].reduce((sum, k) => sum + (slots[i + k] ?? 0), 0) / 4), mean = (all: readonly number[]) => all.reduce((sum, x) => sum + x, 0) / all.length;
  const heard = blocks.filter((x) => x > power(-70));
  if (!heard.length) return null;
  const least = mean(heard) / 10;
  return { whole: lufs(mean(heard.filter((x) => x > least))), loudest: lufs(slots.reduce((a, b) => Math.max(a, b ?? 0), loudest)) };
}

/** How far the highest point of the wave stands above its loudest tenth of a second. */
const CREST = 11.5;

/** The gain for a score, all of its parts playing. */
export function levelOf(piece: { sounds: readonly Sound[]; begins: number }): number {
  const loudness = loudnessOf(piece);
  if (!loudness) return 1;
  return levelFor(loudness.whole, loudness.loudest + CREST);
}
