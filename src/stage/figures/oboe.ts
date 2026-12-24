/**
 * @file Stage figures: the oboe (conservatoire system) and the English horn.
 *
 * Oboe, measured on Yamaha's drawing of a YOB (owner's manual, page 5) against its length without the reed, 59.5 cm: upper
 * joint 23.3, lower joint 23.6, bell 12.6, the bell's rim 5 wide; the reed stands 6.6 above it. The holes from the top:
 * first finger 13.1, second 16.4, third 19.6; 25.2, 28.7 and 31.7 for the right hand; E♭ 35.8, C 38.2, C♯ 41.7, B 45, B♭ 49.
 * The English horn is 1.28 times as large, with a bell like a pear and its reed on a bent tube.
 */
import { OBOES } from "../fingerings";
import type { Figure } from "./common";
import { Bench, Tube, plus } from "./keywork";

/** Fingers and vents; the little fingers, three keys that stand out on the left and three on the right; for a trill; the octaves. */
const KEYS = " -75 -75 11.6,-75 21; -75 -75 24.2,-75 33;L1 -75 0 13.1 .62;H -75 0 14.2 .32 .36;L2 -75 0 16.4 .58;L3 -75 0 19.6 .6; 75 0 15.2 .34,0 18 .36,0 22 .38;R1 -75 0 25.2 .66;R2 -75 0 28.7 .66;R3 -75 0 31.7 .68; 75 0 27 .42;F 40 -14 30.2 .3 .62,68 29.4 .4;" +
  "Gs 78 44 20.5 .4 .95,140 21.6 .42;B 86 52 21.6 .4 .95,-72 45 .8;Bb 98 60 22.7 .4 .95,-72 49.2 .82,62 51.6 .42;C 6 -58 32.9 .38 .85,-70 38.2 .74;Cs 14 -46 33.9 .32 .6,40 41.7 .5;Eb 0 -66 34.4 .38 .85,32 35.8 .5;" +
  " -100 -78 23.6 1.1 .28,-120 20 .36;Oa 150 178 9.6 1 .4,118 7.8 .34;Ob 50 74 11.2 1.6 .3,8 4.4 .36";

export function oboe(program: number): Figure {
  const english = program === 69, k = english ? 1.28 : 1, bench = new Bench();
  const tube = new Tube(0, 0, 59.5 * k, -90, 0.8, [[0.5, 0, 1.2], [0.8, 0, 1.2], [0.9, 0, 1], [21.1, 0, 1.2], [23.6, 0, 1.42], ...(english ? [[3, 0, 1.7], [4.5, 0, 2.5], [2.5, 0, 2.2], [0.9, 0, 1.5]] as const : [[10, 0, 1.75], [1.3, 0, 2.45], [1.3, 0, 2.5]] as const)], k);
  bench.put("ebony", tube.wall());
  for (const s of [2.2, 23, 46.6]) bench.put("silver", tube.wall(s * k, (s + 0.6) * k, 0.13));
  const staple = new Tube(0, 0, 59.4 * k, 90, 0.32, english ? [[1, 0, 0.3], [6, 34, 0.26], [2, 0, 0.26]] : [[2.1, 0, 0.26]]), { c, t } = staple.at(staple.long);
  bench.put("silver", staple.wall());
  bench.reed(staple, 1.2, 3.3, 0.36);
  bench.keys(tube, "ebony", 0.5 * k, 0.1 * k, KEYS);
  return bench.figure("oboe", OBOES(english ? 7 : 0), plus(c, t, 4.4));
}
