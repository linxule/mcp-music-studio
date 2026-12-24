/**
 * @file Stage figures: the bassoon (Heckel system), 134 cm of maple in four joints. Measured on photographs of a Fox and a
 * Yamaha against that length: the bell 31, the long joint 57, the wing joint 48 beside it, the boot 43, oval, 7 by 4.9, which
 * both of them stand in; the crook rises 5 out of the wing and reaches 26 toward the player. The fingers' holes look away from
 * the player, the keys of both thumbs toward them.
 */
import { BASSOON } from "../fingerings";
import type { Figure } from "./common";
import { Bench, Tube, plus } from "./keywork";

/** Tube by tube. The long joint: the left little finger, and the thumb's low keys, from which the longest rods go up to the bell. */
const LONG = "Ec 62 18 78.6 .75 1,104 82 .9;Ct 74 18 80.8 .75 1,112 86 .9;Bb 212 184 66.6 .9 .36,178 23.5 1.2;B 100 166 68 .9 .36,126 38 1.15;C 88 168 70 .8 .5,118 51 1.2;D 216 186 73.4 1.8 .42,180 87.4 1.5";
/** The wing: the thumb's other keys. */
const WING = "W 145 188 30.6 .5 .8,160 4.6 .36;Cs 230 196 28.8 .45 .8,250 21 .6;Fa 215 178 26.6 .5 1,238 14 .5;Fb 222 186 24.2 1.3 .4,250 9 .5";
/** The boot: the right hand in front, its thumb behind. */
const BOOT = "R2 -40 -4 13 .62 0,34 10.6 .7;R3 34 -4 16.2 .9 .5,-2 28.6 1.2;F -62 -40 18.4 .75 .85,-6 35 1.2;Gs -26 -48 20.4 .7 .85,8 23.2 .8;Bt 215 174 4.6 .5 1.2,232 11 .8;P 152 184 8 1.3 1.3,178 34.4 1.2;Ft 166 192 11.4 .7 1.1,142 19 1.1; 168 194 13.6 .7 1.1,206 24 1.1";

export function bassoon(): Figure {
  const bench = new Bench(), maple = bench.put.bind(bench, "maple"), silver = bench.put.bind(bench, "silver");
  const long = new Tube(1.75, 0, 134, -90, 2.45, [[9, 0, 2.3], [11, 0, 3], [11, 0, 2.3], [60, 0, 2.4]]), wing = new Tube(-1.75, 0, 90, -90, 1.5, [[14, 0, 1.6], [33, 0, 2.1]]);
  // Thicker wood in front of the wing, through which the holes slant to where three fingers reach them. And two bores in one boot.
  const flank = new Tube(-0.6, 0.9, 80, -90, 0.1, [[8, 0, 1.75], [15, 0, 1.9], [5, 0, 0.2]]), boot = new Tube(0, 0, 43, -90, 2.45, [[43, 0, 2.05]], 1, 1.1);
  for (const tube of [long, wing, boot]) maple(tube.wall());
  bench.put("rosewood", flank.wall());
  for (const [tube, from, to, more] of [[long, 0, 0.8, 0.25], [long, 30.6, 34.4, 0.15], [wing, 0, 3.6, 0.15], [boot, 0, 4.6, 0.15], [boot, 37.4, 43, 0.15]] as const) silver(tube.wall(from, to, more));
  bench.put("hollow", [{ n: [0, 0, 1], pts: long.ring(0, -0.5) }]);
  const crook = new Tube(-1.75, 0, 89.8, 90, 0.42, [[3.5, 0, 0.4], [7.5, 130, 0.36], [6, -12, 0.32], [8, -34, 0.27], [7, 0, 0.23]]), { c, t } = crook.at(crook.long);
  silver(crook.wall());
  bench.reed(crook, 1.4, 3.8, 0.8);
  for (const [name, s, half] of [["L1", 16.5], ["H", 16.5, true], ["L2", 21]] as const) bench.hole(flank, name, 12, s, 0.45, half);
  bench.hole(boot, "R1", -4, 8, 0.45);
  bench.keys(flank, "maple", 0.75, 0.15, "L3 -50 12 24.8 .62 0");
  for (const [tube, keys] of [[long, LONG], [wing, WING], [boot, BOOT]] as const) bench.keys(tube, "maple", 0.75, 0.15, keys);
  // A low key closes the holes of all that are higher: pressed alone it is the note that is named after it.
  const figure = bench.figure("bassoon", BASSOON, plus(c, t, 5), { B: 35, C: 36, D: 38, P: 40, W: 53 });
  // Who closes all of the first hole closes its half too.
  return { ...figure, light: (pitches) => figure.light(pitches).flatMap((key) => (key === "L1" ? ["H", key] : key)) };
}
