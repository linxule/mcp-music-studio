/**
 * @file Stage figures: the bassoon (Heckel system), 134 cm of maple in four joints. Measured on photographs of a Fox and a
 * Yamaha against that length: the bell 31, the long joint 57, the wing joint 48 beside it, the boot 43, oval, 7 by 4.9, which
 * both of them stand in; the crook rises 5 out of the wing and reaches 26 toward the player. The fingers' holes look away from
 * the player, the keys of both thumbs toward them.
 *
 * The keys are where the Fox has them (Wikimedia Commons, "FoxBassoon", front and back); which one closes what: US patent 3,202,030,
 * and Yamaha's chart with its 29 places for fingers (musical instrument guide; the Fox has no second C). The air comes down the wing and one side of the boot
 * and goes up its other side and the long joint, past low E, D, E♭, C, C♯, B and B♭. Inferred: a real one's long levers rock
 * across the tube; here they are rods along it, as everywhere on this bench, and some cups sit up to 25 degrees further round for that.
 */
import { madeWithin } from "../solids";
import { BASSOON } from "../fingerings";
import { spin, type Figure } from "./common";
import { Bench, Tube, plus, wires } from "./keywork";
import type { Instrument } from "../instruments";
import { atTheLips, toward } from "../hold";

/** Tube by tube, and further from the wood what crosses something else, or nearer. The long joint: the left little finger's C♯, the thumb's low C and D; over the cup of C, B♭ and B; under the rod for C♯, E♭. */
const LONG = "Ct 88 18 80.4 .75 1.15,114 50.2 1.1;C 122 150 68.3 .75 .6,173 65.3 1.15;D 210 150 71.7 2.4 .45,183 87.1 1.1", OVER = "Bb 214 202 68.3 1.2 .38,178 23.5 1.2;B 188 176 68.3 1.2 .38,90 37.1 1.2", UNDER = "Ec 52 18 78.6 .75 1.15,98 75.7 1.1";
/** The wing: the thumb's other keys, from the high D down; the long rod to the crook's little hole; the cup that goes along with the ring. Under the rod for C♯, the whisper key. */
const WING = "Fd 164 147 23.4 .5 .55,186 4.5 .65;Fb 180 162 24.6 .5 .55,203 8.4 .7;Fa 203 177 25.8 .5 .95,226 13.5 .7;Cs 175 150 27.1 .5 .7,194 45.7 .68;Wp 250 236 46.2 .5 .25,250 .5 0 0;Dv 292 276 43.3 .55,292 31.5 0 0", WHISPER = "W 217 151 28.3 .45 .6,240 33.7 .4 .35";
/** In front of the wing: a ring, and two levers for trills with a cup each. */
const FLANK = "L3 -40 18 24.8 -.95,-40 21.5 0 0; -26 17 13.2 .75 .35,16 18.3 .35 .85,-80 12 .5,-80 14.6 .5";
/** The boot: the right hand in front, its thumb behind; without a name, what no first fingering uses. Under the arm for F, A♭. */
const BOOT = "R2 26 0 11.7 -1.05,1 9.4 .8;R3 37 -7 15.1 .75 1.8,14 29.6 .4 1.2;Gc 230 204 34.2 1.05,230 33.2 0,230 35.2 0;F -96 -56 15.7 .75 .9,13 27.7 1.3;Bt 188 214 5.7 .45 1.2,163 17.5 1.3;P 245 211 7.9 1.3,245 .6 0 0;" +
  "Ft 196 216 9.95 .5 1.1,161 20.5 .9; 208 226 11.2 .5 1.1,161 32.3 1.25; -3 -22 17 .6 .7,25 21 .6; 37 -2 13.4 .3 1.2,37 13.4 0; -75 -22 4.8 .4 .6,-100 4.8 .5,-75 3.9 0,-75 5.7 0", FLAT = "Gs -39 -68 17.5 .8 1,19 34.1 1.2";

export function bassoon(): Figure {
  const bench = new Bench(), maple = bench.put.bind(bench, "maple"), silver = bench.put.bind(bench, "silver"), goes = (key: string) => ({ key, cls: "wkey", limb: key });
  const long = new Tube(1.75, 0, 134, -90, 2.45, [[9, 0, 2.3], [11, 0, 3], [10, 0, 2.3], [1, 0, 2.3], [60, 0, 2.4]]), wing = new Tube(-1.75, 0, 90, -90, 1.5, [[14, 0, 1.6], [33, 0, 2.1]]);
  // Thicker wood in front of the wing, through which the holes slant to where three fingers reach them. And two bores in one boot.
  const flank = new Tube(-1, 0.9, 80, -90, 0.01, [[2.5, 0, 0.5], [2.5, 0, 1.25], [2, 0, 1.65], [1.5, 0, 1.75], [17.5, 0, 1.9], [1, 0, 1.9], [3.5, 0, 0.2]], 1, 0.4), boot = new Tube(0, 0, 43, -90, 2.45, [[43, 0, 2.05]], 1, 1.1);
  for (const tube of [long, wing, boot]) maple(tube.wall());
  bench.put("rosewood", flank.wall());
  // The metal lies over the end of the wood, not in one plane with it.
  for (const [tube, from, to, more] of [[long, -0.05, 0.8, 0.25], [long, 30.6, 34.4, 0.15], [wing, -0.05, 3.6, 0.15], [boot, -0.05, 4.6, 0.15], [boot, 37.4, 43.05, 0.15]] as const) silver(tube.wall(from, to, more));
  bench.put("hollow", [{ n: [0, 0, 1], pts: long.ring(-0.07, -0.5) }]);
  const crook = new Tube(-1.75, 0, 89.8, 90, 0.42, [[3.5, 0, 0.4], [7.5, 130, 0.36], [6, -12, 0.32], [8, -34, 0.27], [7, 0, 0.23]]), { c, t } = crook.at(crook.long);
  silver(crook.wall());
  bench.reed(crook, 1.4, 3.8, 0.8);
  // The rest for the right hand, and the ring for a strap.
  const rest = new Tube(-6.3, -0.6, 30.6, 95, 0.12, [[4.4, -18, 0.85], [2.6, -8, 1], [0.9, -8, 0.35]]);
  bench.put("ebony", madeWithin(0.03, () => rest.wall()));
  silver(wires([boot.spot(262, 8), rest.at(4.6).c], 0.35));
  silver(new Tube(-0.3, -2.4, 41.8, 180, 0.13, [[2.3, 180, 0.13]]).wall());
  for (const [name, s, half] of [["L1", 16.5], ["H", 16.5, true], ["L2", 21]] as const) bench.hole(flank, name, 18, s, 0.55, half);
  bench.hole(boot, "R1", -4, 7, 0.55);
  // Last a plate that nobody presses: it keeps clothes off the pad of low D.
  for (const [tube, high, keys] of [[flank, 0.75, FLANK], [long, 0.75, LONG], [long, 1.2, OVER], [long, 0.45, UNDER], [wing, 0.75, WING], [wing, 0.45, WHISPER], [boot, 0.75, BOOT], [boot, 0.45, FLAT], [long, 0.22, " 108 136 86.8 3.2 .95"]] as const) bench.keys(tube, "maple", high, 0.15, keys);
  // The ring's rod turns the one to its cup. And at the upper end of the long one, beside the crook, the whisper key's pad.
  silver(wires([flank.spot(-40, 21.5, 0.75), wing.spot(292, 31.5, 0.75)], 0.12), goes("L3"));
  const pad = plus(crook.at(1.3).c, [-0.45, 0, 0]);
  silver([...spin(pad, [-1, 0, 0], [[0.5, 0], [0.5, 0.3], [0.3, 0.45]]), ...wires([wing.spot(250, 0.5, 0.75), wing.spot(250, -1.3, 0.75), pad], 0.15)], goes("Wp"));
  // A low key closes the holes of all that are higher: pressed alone it is the note that is named after it.
  const figure = bench.figure("bassoon", BASSOON, plus(c, t, 5), { B: 35, C: 36, D: 38, P: 40, W: 53, Wp: 53, Gc: 43, Dv: 48 }, { R3: "Gc", L3: "Dv", W: "Wp", P: "Wp" });
  // The hands are above the cup that the ring finger closes at the foot of the boot.
  const { min: [x, y], max } = figure.focus!;
  // Who closes all of the first hole closes its half too.
  return { ...figure, focus: { min: [x, y, 24], max }, light: (pitches) => figure.light(pitches).flatMap((key) => (key === "L1" ? ["H", key] : key)) };
}

/** From the right hip over the left shoulder. */
export const bassoons: Instrument = { kind: "bassoon", programs: { 70: [43, 58] }, build: bassoon, hold: atTheLips([0.42, 0.1, 1], toward(-14, 0), [-0.2, 1, -0.2]), alone: -20 };
