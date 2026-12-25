/**
 * @file Stage figures: the concert flute (Boehm system, C foot, closed G♯, the G keys set aside for the ring finger) and the piccolo.
 *
 * Measured on Yamaha's photograph of one from the front and the back (musical instrument guide, "The names of the parts of the
 * flute"), against its length of 67.5 cm; which hole is for what: UNSW Music Acoustics, "Flute anatomy". It has 16 holes. From the
 * top: two small ones on the back for trills, a small one for C♯, on the back the thumb's for C, B♭, A, G, G♯ twice, F♯, F, E, D; on the foot
 * E♭, C♯, C. The index finger lies on the second plate, which has no hole of its own: the small cup above it goes down with it (US patent
 * 4376403, and what teachers tell beginners: skip the first).
 *
 * It is made standing on its foot, the keys in front. Its rods are at the side of whoever plays it, and there the thumb is too,
 * further back; only the lever for G♯ is on the other side, where the little finger of the left hand comes from.
 */
import type { Vec3 } from "../solids";
import { FLUTE, PICCOLO, type FingeringChart } from "../fingerings";
import { RAD, fold, loftRings, type Figure } from "./common";
import { Bench, Tube } from "./keywork";
import type { Instrument } from "../instruments";
import { atTheLips } from "../hold";

/** Left hand, right hand, and what only goes along; the thumb's two levers, B♭ above B; G♯; for trills, long rods to the top; the lever for A♯; the foot. */
const KEYS = " -72 -72 29.4,-72 36.6,-72 43.6,-72 54;Vt -72 0 30.6 .66;L1 -72 0 33.6 .74 .74;As -72 0 35.6 .96;L2 -72 0 37.7 .96;L3 -72 20 40 .96;G2 -72 20 42.4 .96;Fs -72 0 44.8 .96;R1 -72 0 47.4 .96;R2 -72 0 50.3 .96;R3 -72 0 53.3 .96;" +
  "Bt -114 -134 33.6 .72 .6;thumbB -114 -134 35.5 1 .4,-134 33.6 .74,-114 37;Gs -58 66 41.2 .85 .4 .5 66 0,-130 42.4 .84;trill1 -88 -12 48.9 .4 .28,-124 28.8 .6;trill2 -101 -12 51.9 .4 .28,-124 27.2 .6; -58 -24 46 .35 .26,-58 44;" +
  "Eb -4 -40 55.2 .7 .45,44 56.3 .84;Cs -4 -34 57 .6 .38;C 10 -60 57 .85 .24,-62 63.2 1;Cc -4 -62 59.8 1; 0 0 58.4,0 64.6";
/**
 * The piccolo has no foot, and its lowest note is D. Measured on Yamaha's photograph of a YPC-82, 32 cm long, its body of wood: from
 * the mouth on each hole is at 0.494 of the flute's place. They are so close together that three fingers have a plate between two cups.
 */
const SMALL = " -72 -72 13.8,-72 17.1,-72 29.2;L1 -72 0 16.5 .57;As -72 0 18.7 .5;L2 -72 0 19.4 .56 .56,0 20 .5;L3 -72 24 21.7 .56 .56,0 21.1 .5;G2 -72 0 22.2 .5;Fs -72 0 23.5 .5;R1 -72 0 24.2 .56 .56,0 24.8 .5;R2 -72 0 26.3 .57;R3 -72 0 27.9 .57;" +
  "Bt -112 -136 16.8 .42 .42;thumbB -112 -136 18 .5;Gs -56 74 22.9 .78 .34 .42 74 0,-130 22.3 .5;trill1 -86 -46 25.6 .3 .18,-124 15.6 .38;trill2 -99 -46 27.1 .3 .18,-124 14.7 .38; -58 -40 23 .24 .24,-58 22.4;Eb -4 -48 30.5 .6 .42,46 29.3 .5";
/** What closes along with a finger's key: that is how A closes the hole of B♭ too, and F, E and D that of F♯. A piccolo's index finger is on the small cup itself. */
const ALONG = { L1: "Vt", L2: "As", L3: "G2", R1: "As Fs", R2: "Fs", R3: "Fs", Cs: "Cc", C: "Cc" };

/** `mouth`: how far from the crown one blows; the lip plate is so long to both sides. */
function blown(bench: Bench, tube: Tube, keys: string, chart: FingeringChart, high: number, mouth: number, long: number): Figure {
  // The lip plate follows the tube, and rises to the hole that is blown across.
  const oval = (wide: number, by: number, lift: number): Vec3[] => Array.from({ length: 28 }, (_, i) => { const a = (i * 360 * RAD) / 28; return tube.spot(wide * Math.sin(a), mouth + by * Math.cos(a), lift); }), blow = { key: "blow", cls: "blow" };
  bench.put("silver", loftRings([oval(66, long, 0.02), oval(66, long, 0.26), oval(38, 1.35, 0.42)], { creases: [1] }));
  bench.put("silver", loftRings([oval(38, 1.35, 0.42), oval(24, 0.72, 0.56)]), blow);
  bench.put("hollow", [{ n: tube.out(0, mouth), pts: oval(24, 0.72, 0.54) }], blow);
  bench.put("hollow", [{ n: tube.at(tube.long).t, pts: tube.ring(tube.long + 0.02, -0.08) }]);
  bench.keys(tube, "silver", high, high * 0.22, keys);
  // What each cup by itself is called after; the piccolo's sound an octave higher.
  const up = -chart.writtenOffset, alone = Object.fromEntries(Object.entries({ thumbB: 71, Bt: 70, Vt: 72, As: 70, G2: 67, Fs: 66, Cc: 61 }).map(([key, p]) => [key, p + up]));
  return bench.figure("flute", chart, tube.spot(-46, mouth, 0.5), alone, ALONG);
}

export function flute(): Figure {
  const bench = new Bench(), tube = new Tube(0, 0, 67.5, -90, 0.88, [[18.8, 0, 0.98], [48.7, 0, 0.98]]);
  bench.put("silver", tube.wall());
  for (const [from, to, more] of [[0, 0.7, 0.13], [18.7, 23, 0.1], [22.6, 23.2, 0.2], [54.3, 55, 0.16], [66.8, 67.5, 0.13]] as const) bench.put("silver", tube.wall(from, to, more));
  return blown(bench, tube, KEYS, FLUTE, 0.5, 7.2, 2.45);
}

export function piccolo(): Figure {
  const bench = new Bench(), tube = new Tube(0, 0, 32, -90, 0.6, [[10, 0, 0.62], [2.7, 0, 0.86], [19.3, 0, 0.7]]);
  bench.put("silver", tube.wall(0, 12.7));
  bench.put("ebony", tube.wall(12.7, 32));
  for (const [from, to, more] of [[0, 0.5, 0.05], [10.4, 12.7, 0.1], [31.5, 32, 0.1]] as const) bench.put("silver", tube.wall(from, to, more));
  // It cannot go below its D: what is lower is shown an octave higher, or two.
  const figure = blown(bench, tube, SMALL, PICCOLO, 0.42, 5, 2.05);
  return { ...figure, light: (pitches) => figure.light(pitches.map((p) => fold(p, 74, 108))) };
}

export const flutes: Instrument = {
  kind: "flute", programs: { 73: [74, 86], 72: [86, 98] }, build: (small: boolean) => (small ? piccolo() : flute()), from: (p) => [p.program === 72], alone: 4,
  // Its foot is to the right, its keys up.
  hold: atTheLips([1, 0.2, 0.1], [0, -0.5, 1], [0.12, 1, -0.95]),
};
