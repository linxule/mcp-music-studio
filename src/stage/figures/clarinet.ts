/**
 * @file Stage figures: the clarinet in B♭ (Boehm system, 17 keys and 6 rings), 66.5 cm long.
 *
 * Measured on a photograph of a Buffet Crampon E13 from the front (Wikimedia Commons, "BC E13"), and compared with one of the joints of an
 * R13; which lever of the lower joint closes or opens which cup: US patent 2633048 (Sutter, 1953), figure 1. What cannot be seen there, on
 * the back and the far side, is where the notes need a hole: a clarinet speaks from the first one that is open. In front of it are the holes for six fingers, five of them in rings, and between those the cups that go along with the rings;
 * on the back, the thumb's ring and the register key, and at the top the reed, which lies on the lower lip.
 */
import { CLARINET } from "../fingerings";
import { decal } from "../solids";
import type { Figure } from "./common";
import { Bench, Tube } from "./keywork";
import type { Instrument } from "../instruments";
import { atTheLips } from "../hold";

/**
 * From the barrel on. The upper joint: the throat's A and G♯; the register key; rings and the two cups that go along; E♭ for the left hand,
 * C♯; the four at the side for the right hand. The lower joint: rings, the cup above them, the lever between with its cup at the side, and behind the rest for the thumb; three levers for the left
 * little finger, F, E and F♯; four for the right, G♯, F♯, F and E, and the cups: G♯'s and F♯'s (Fk) are closed, F's (Fv) and E's (Eg) stand open.
 */
const KEYS = " -75 -75 14.4,-75 17.7,-75 24.1;A 0 -10 15.5 .85 .4,10 12.1 .5;Gs 36 62 15.7 1.05 .4,-36 13.1 .48; 36 36 12.1,36 14.3;Reg 180 170 15.6 .8 .32,190 9.1 .4;L1 -75 0 17 -.6;Gv -75 0 14.8 .4;T -150 -180 16.5 -.6;Ev -75 0 18.9 .5;L2 -75 0 20.3 -.68;" +
  "Eb_Bb 55 14 21.4 .12 .72,98 20.6 .36;LP_Cs -50 58 23.9 .5 .4,-92 22.9 .4;side1 -98 -88 23.7 .34 .24,-128 8.6 .34;side2 -106 -90 24.5 .34 .24,-134 12.3 .36;side3 -114 -92 25.3 .34 .24,-140 15.6 .36;side4 -122 -94 26.2 .4 .26,-148 20.6 .4;" +
  " -75 -75 26.4,-75 33.6;Cv -75 0 26.8 .48;R1 -75 0 28.3 -.7;R2 -75 0 30.9 -.7;R3 -75 0 33.2 -.74; -75 6 31.9 .1 .62,-118 28.8 .36; 180 180 30 .3 .7,180 30;LP_F 88 68 24.6 .6 .36,88 35.2;LP_E 46 62 25.8 .95 .34,46 35.6;LP_Fs 60 94 26.4 1 .36,60 35.2;" +
  "RP_Gs 32 -34 34.9 .56 .4,78 36.5 .7;RP_Fs 9 -82 34.5 .56 .38,9 41.3;RP_F 20 -34 36.2 .56 .4;RP_E -4 -80 35.8 .56 .38,-4 45.3;Fv 20 -60 39 .8,20 37;Fk 9 -16 42 .12 .12,50 42.1 .8;Eg -4 -60 46.1 .8";
/** What closes along with a ring or a little finger's key. */
const ALONG = { T: "Gv", L1: "Gv", L2: "Ev", R1: "Cv", R2: "Cv", R3: "Cv", LP_Fs: "Fk Fv", LP_F: "Fv", RP_F: "Fv", RP_Fs: "Fk Fv", LP_E: "Fv Eg", RP_E: "Fv Eg" };

export function clarinet(): Figure {
  const bench = new Bench(), joint = (from: number, r: number, pieces: readonly (readonly [number, number, number])[]) => new Tube(0, 0, 58.5 - from, -90, r, pieces);
  const barrel = joint(0, 1.5, [[3.2, 0, 1.4], [3.3, 0, 1.52]]), body = joint(6.5, 1.37, [[41.4, 0, 1.37]]), bell = joint(47.9, 1.6, [[2.4, 0, 1.55], [4, 0, 1.95], [3.2, 0, 2.7], [1, 0, 3.3]]);
  // The third finger's hole is the only one without a ring: black in black, one sees its edge.
  bench.put("ebony", barrel.wall()); bench.put("ebony", body.wall(), { decals: [decal(body.spot(4, 16.1, 0.07), [1, 0, 0], [0, 0, -1], `<circle class="clar-rim" r="0.46"/>`)] });
  bench.put("ebony", bell.wall().slice(0, -1)); bench.put("ebony", bell.wall(0, bell.long, -0.2, true));
  bench.put("hollow", [{ n: bell.at(6).t, pts: bell.ring(6, -0.25) }]);
  for (const [tube, from, to, more] of [[barrel, 0, 0.5, 0.1], [barrel, 6, 6.5, 0.1], [body, 17.9, 18.7, 0.16], [bell, 0, 0.8, 0.12], [bell, 10.3, 10.6, 0.06]] as const) bench.put("silver", tube.wall(from, to, more).slice(0, tube === bell && from ? -2 : undefined));
  // On from the barrel to the lips; the reed is behind, as the front of a tube that goes up is.
  const top = new Tube(0, 0, 58.5, 90, 1.25, [[0.3, 0, 1.25]]), lips = bench.beak(top, 0.98);
  const all = joint(0, 1.37, [[47.9, 0, 1.37]]);
  bench.hole(all, "L3", 4, 22.6, 0.36);
  bench.keys(all, "ebony", 0.5, 0.11, KEYS);
  // By themselves: the cups that go along, and what no first fingering uses; the two for trills as high as their holes are. It sounds a tone lower than it is written.
  return bench.figure("clarinet", CLARINET, lips, { Gv: 64, Ev: 61, Cv: 57, Fv: 51, Fk: 52, Eg: 50, Eb_Bb: 61, side1: 69, side2: 68, side3: 64, LP_F: 51, RP_Fs: 52, RP_E: 50 }, ALONG);
}

export const clarinets: Instrument = { kind: "clarinet", programs: { 71: [60, 74] }, build: clarinet, hold: atTheLips([0, 0.62, 1], [0, -1, 0.4], [0.2, 1, -0.3]), alone: 24 };
