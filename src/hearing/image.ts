/** @file Left and right: how wide a sound is, where it leans, and what one loudspeaker makes of it. */
import { BANDS, middleOf } from "./bands.js";
import type { Image } from "./heard.js";
import type { Trace } from "./listen.js";
import { weightOf } from "./loudness.js";

const weights = Float64Array.from({ length: BANDS }, (_, b) => weightOf(middleOf(b)));

export function imageOf({ bands: { left, right, both } }: Trace): Image {
  let [l, r, lr] = [0, 0, 0];
  for (let i = 0; i < left.length; i++) {
    const w = weights[i % BANDS]!;
    l += w * left[i]!; r += w * right[i]!; lr += w * both[i]!;
  }
  const all = l + r;
  if (all < 1e-9) return { width: 0, leans: 0, lostInMono: null };
  // The middle is (L+R)/√2 and the sides (L-R)/√2.
  return { width: Math.max(0, (all / 2 - lr) / all), leans: (r - l) / all, lostInMono: Math.max(0, -10 * Math.log10(Math.max(1e-9, (all / 2 + lr) / all))) };
}
