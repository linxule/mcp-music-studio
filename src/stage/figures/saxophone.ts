/**
 * @file Stage figures: the saxophones. One table of keys, by where they are along the tube, on an alto's
 * measures (cm); the others are as much larger or smaller, and bent as they are.
 *
 * Alto (Yamaha YAS-62 and YAS-875EX, measured on the maker's photographs against the bell's 12.3 cm):
 * from the bow to the neck's socket 60, the bow 8.2 from middle to middle, the bell's rim 31 above the floor.
 * A baritone's tube is too long to go straight up: over the keys it turns toward the bell, comes down a sixth of its height and
 * passes the body on its left to the neck; its bell is longer (photographs of a Conn 12M and an Amati, Wikimedia Commons).
 */
import { scale, type Vec3 } from "../solids";
import { SAXOPHONE } from "../fingerings";
import { loftRings, ring3d, spin, type Figure } from "./common";
import { tube } from "./brass";
import { Bench, Tube, plus, wires, type Piece } from "./keywork";

const TENOR: readonly Piece[] = [[3.4, 8, 1.2], [5.5, 92, 1], [3.4, 0, 0.9], [3, -28, 0.8], [3.4, 0, 0.7]];
/** Program → how much larger than an alto, semitones from what sounds to what is written, and its neck. */
const SIZES: Record<number, readonly [k: number, written: number, neck: readonly Piece[]]> = {
  64: [0.76, 2, [[3, 0, 1]]], 65: [1, 9, [[3, 6, 1.2], [5.6, 66, 1], [8, -4, 0.7]]], 66: [1.24, 14, TENOR], 67: [1.6, 21, TENOR],
};
/** Fingers and vents of both hands; the table of the left little finger, the two of the right; the palm, the side, the thumb. A baritone has a low A for the thumb too. */
const KEYS = " -115 -115 10,-115 22.8,-115 35,-115 48.6; -115 -60 11 .95;L1 -115 -28 14.5 .75 0,-60 14 1.45;L2 -115 -24 18 .75 0,-60 17.4 1.5;L3 -115 -14 20.3 .75 0,-60 21.3 1.5; -115 -60 29 1.65,-60 33.4 1.6;" +
  "R1 -115 -62 39.1 .75 0,-60 37.2 1.7;R2 -115 -60 42.7 .75 0,-60 41.6 1.8;R3 -115 -62 46 .75 0,-60 46.6 1.95;" +
  "Gs -8 34 21 .5 1.3,-60 25 1.5;Cs 4 40 22.6 .75 .75,-75 60.5 1.9;B 14 22 24.6 .75 .7,-60 68 2.3;Bb 26 44 24.6 .75 .8,-60 74.6 2.4;Eb -135 -116 46.2 .6 1,-165 50 1.6;C -148 -116 47.8 .7 1,-92 56.5 2.1;" +
  "Pd 86 58 14.6 1.5 .45,112 9 .8;Pe 76 44 12 1.4 .42,100 7 .75;Pf 96 74 11.6 1.3 .42,122 5 .75;Se -132 -156 33.8 1.15 .55,-62 6.4 1; -140 -160 36.3 1.15 .55,-74 9 .9;Sb -148 -164 38.8 1.15 .55,-88 18 .95;Oct 165 178 12 .9 .6,140 7.4 .4";

export function saxophone(program: number): Figure {
  const [k, written, neck] = SIZES[program]!, curved = program !== 64, low = program === 67, bench = new Bench(), at = (y: number, z: number, deg: number, r: number, pieces: readonly Piece[]) => new Tube(0, y, z * k, deg, r, pieces, k);
  const body = at(0, 60, -90, 1.35, ([[51, 0, 2.6], [12.9, 180, 3.4], [low ? 17 : 12, -8, 3.95], [6, -9, 4.6], [3, -8, 5.6], [0.9, -2, 6.15]] as const).map(([long, turn, r]) => [long, curved ? turn : 0, r]));
  const end = body.long, brass = bench.put.bind(bench, "brass");

  brass(body.wall().slice(0, -1));
  brass(body.wall(0, end, -0.15, true));
  // How deep one can look into the bell.
  bench.put("hollow", [{ n: body.at(end).t, pts: body.ring(end - 3.6 * k, -0.3) }]);
  brass(body.wall(end - 0.35 * k, end, 0.2 * k).slice(0, -2));
  for (const s of [-0.5, 51, 63.9]) brass(body.wall((s - 0.5) * k, (s + 0.6) * k, 0.15 * k));
  if (curved) brass(wires([body.spot(0, 30 * k, -0.6 * k), body.spot(0, 80 * k, -0.6 * k)], 0.3 * k));

  if (low) brass(tube([[0, 0, 95.5], [0, 0, 106, 3], [1, 6, 106, 3], [4, 5, 91, 2.6], [4, -5, 91, 2.6], [4, -5, 95]], 2.1, 1.7));
  const crook = low ? new Tube(4, -5, 94.5, 90, 1, neck, k) : at(0, 60, 90, 1.25, neck), { c, t, f } = crook.at(crook.long);
  brass(crook.wall());
  // The mouthpiece, the reed under it and the ligature that holds it: how far out, half as wide, above the middle, below it.
  const shape = (u: number, w: number, high: number, low = high): Vec3[] => ring3d(plus(plus(c, t, u * k), f, ((low - high) / 2) * k), [1, 0, 0], f, w * k, 16, ((high + low) / 2) * k);
  bench.put("ebony", loftRings([shape(-0.6, 1.02, 1.02), shape(2.6, 1.2, 1.2), shape(4.6, 1.15, 1.05, 1.1), shape(6.4, 1, 0.2, 1.08), shape(8, 0.8, -0.8, 1)], { caps: true, creases: [1] }));
  bench.put("silver", loftRings([shape(2.4, 1.28, 1.28, 1.35), shape(4.6, 1.24, 1.2, 1.3)]));
  bench.blown(shape(2, 0.7, -1.05, 1.3), shape(5, 0.68, -1.02, 1.28), shape(7.9, 0.66, -0.96, 1.04));

  bench.keys(body, "brass", 0.95 * k, 0.17 * k, low ? KEYS + ";A 40 158 19 .8 .55,-60 81.5 2.5" : KEYS, curved ? 51 * k : end);
  // Over the neck, to where the air speaks an octave higher; on a soprano, which has none, the hole is under the thumb's key.
  const over = (u: number, lift: number, x = 0) => { const p = crook.at(u * crook.long); return plus(plus(p.c, p.f, -(p.r + lift * k)), [1, 0, 0], x * k); };
  const loop = (x: number) => wires([0, 1, 2, 3, 4, 5, 6, 7].map((i) => over(0.02 + i * 0.11, 0.2 + 0.65 * Math.sin(i / 2.6), x * Math.max(0, 1 - i / 4) ** 0.5)), 0.12 * k);
  if (curved) bench.put("silver", [...loop(1.3), ...loop(-1.3), ...spin(over(0.8, 0), scale(crook.at(0.8 * crook.long).f, -1), [[0.42 * k, 0], [0.42 * k, 0.3 * k], [0.3 * k, 0.45 * k]])], { key: "Neck", cls: "wkey" });
  const figure = bench.figure("sax", SAXOPHONE(written), plus(plus(c, t, 8 * k), f, 0.9 * k), { Neck: 81 - written });
  // One thumb key opens one of two vents, and the left ring finger says which: with it down the one on the body, without it the one
  // on the neck, from A5 up. (That there are two: US patent 1735411. Which finger, and from where on: from memory.)
  return { ...figure, light: (pitches) => { const keys = figure.light(pitches); return curved && keys.includes("Oct") && !keys.includes("L3") ? [...keys, "Neck"] : keys; } };
}
