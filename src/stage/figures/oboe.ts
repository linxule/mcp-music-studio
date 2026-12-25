/**
 * @file Stage figures: the oboe (full conservatoire system) and the English horn.
 *
 * Oboe, 59.5 cm without the reed: measured on Yamaha's photograph of a YOB (owner's manual, page 5) and Howarth's of an XL, which agree
 * within a centimetre. English horn, 76 cm: Howarth's XL from the front and from behind, and a Lorée. It is no larger oboe: its keys are as
 * large as an oboe's and lie elsewhere, and it ends at B. Which key and which pad is what: Greenwald, "The Adjustment of the Oboe and
 * English Horn", figures 1 to 4; which pads are closed when nobody touches it: Seaton, "Oboe Adjustment Guide".
 *
 * Inferred: that at the half hole an English horn's upper plate stays down alone (the lower one is the finger's, says Greenwald), and how far
 * forward the little fingers' keys stand, and the measures of the thumb rest; the levers between two rods are left out.
 */
import { madeWithin, unionBox, type Face } from "../solids";
import { OBOES } from "../fingerings";
import { loftRings, ring3d, spin, type Figure } from "./common";
import { Bench, Tube, plus, type Piece } from "./keywork";
import type { Instrument } from "../instruments";
import { atTheLips } from "../hold";

/**
 * Where two numbers stand, the second is an English horn's. Steel; the left hand's fingers, and a spatula beside the first; G♯, its cup, and the right hand's
 * lever for it; the right hand's fingers, F, C for the ring finger; the right little finger's C, C♯, E♭; the left one's B, F, E♭; three octave keys, for the
 * thumb, the side of the first finger, the thumb; for trills two cups, their touches and one for the right hand; and what only the forked F needs.
 */
const KEYS = " -75 -75 12.2/16.2 -,-75 22.6/30.8 -; -75 -75 24.2/32.8 -,-75 33/46.2 -;L2 -75 0 16.4/22.7 .58 -.15;Bv -75 -100 18/24.3 .12 .12,0 18/24.3 .36;Sp -75 -50 14.6/19.4 .75 .2;" +
  "Gs 4/20 36 21/27.1 1 .45 .55 20 65,-60 21.4/29.2 .1 .1,4/20 20.4/26.4 0/-,4/20 21.7/29.6 0/-;Gv -75 -100 22.4/30.8 .12 .12,0 22.4/30.8 .38;Gr -105 -100 22.9/32.6 1.1/2.8 .3 1 -50 180,-105 19/25 -;" +
  "Fv -75 0/-100 27/37.5 .42;R2 -75 0 28.7/41.1 .64 -.07/-.12;F -50 -30 30.5/42.35 .62 .3 .5 0 90,-100 29.75/41.5 .38,-50 29.5/41.25,-50 30.85/42.6;R3 -75 0 31.7/44.5 -.68 .3;Cl 72 50 32.5/45.6 .9 .2,72 33.6/46.8;" +
  "C 6 -49 33.3/45.9 .75 .5 .85 -25 -75,6 37.55/52.95 -;Ck 6 -70 38.2/53.6 .74;Cs -7 -42 34.2/46.8 .5 .38 .6 -25 -70,40 41.7/59.5 .48;Eb -20 -53 35.1/47.7 .85 .5 1 -25 -65,32 35.8/49.3 .48,-20 36.3/49.6 0/-;" +
  "B 84 70 22.3/28.4 1.05 .42 1 20 48,12 39.8/55.9 .1 .1;Bk 6 -72 45/64 .8,6 40.2/56.3 -;Fl 110 71 25/31.4 1.6 .3 1.5 20 -4,110 27/34 -;El 62 48 22.2/28.2 .55 .48 .7 20 0,62 23/29.2;" +
  "Oa -100 -180 13.2/18.8 1 .38,0 7.9 .36;Ob 68 88 9.5/13.4 1.9/2.5 .28 .85 60 180,0 2.9 .36;Oc -110 -184 11.4/16.6 .65 .3,-55 9.4/11.5 .3;" +
  " 24 72 11.1/15.2 .1 .1,-28 11.1/15.2 .38,-28 12.2/16.6 .38,72 12.2/16.6 .1 .1,24 9.2/13 -; 78 52 14.9/21.1 .4 .22,52 17.8/24 .4 .22,78 10.6/14.7 -; 70 -10 27.8/39.9 .5 .26 .6 -30 -90,70 24.4/33 -,70 30/42 -; -84 -70 35.6/49.3 .1 .1,-100 35.6/49.3 .36,-84 33.4/47 -;";
/** Only an oboe has: a cup for C between its plates, a round touch for a trill on G♯, low B♭ with two cups on the bell. */
const OBOE = "L1 -75 0 13.1 .62 -.08;Cv -75 -100 15.2 .12 .12,0 15.2 .34;L3 -75 0 19.6 .6 -.14;R1 -75 0 25.2 .66 -.01,0 25.97 .24 .36 -1;Gt -113 -100 22.1 .32 .3 1.05 -50 -90,-113 19.2 -;Bb 96 76 23.3 1.1 .42 1.35 20 48,12 47.6 .1 .1;Bl 6 -72 49.2 .82,62 51.6 .42,6 47.9 -";
/** Only an English horn: two plates for the first finger, two fingers whose cups lie elsewhere, a small cup on the bell. */
const ENGLISH = "H -75 0 17.4 .62 -.01,0 18.72 .68 .42;L1 -75 0 20.3 .6 -.01;L3 -75 8 25.4 .6 0,-20 27.4 .44;R1 -75 0 38.7 .64 0,0 39.45 .24 .36 -1,0 34.6 .46;Bl 6 -20 67.4 .1 .1,36 67.8 .42,6 66.8";
/** What closes along with a finger's key. */
const ALONG = { R1: "Cv Bv", R2: "Fv", R3: "Fv", Gs: "Gv", C: "Ck", Cs: "Ck", Bb: "Bk Bl" };
/** The right first finger lets two small cups rise, for C and B♭, unless one of these fingers holds them down. */
const HELD: Record<string, string> = { Cv: "L2", Bv: "L3" };

export function oboe(program: number): Figure {
  const english = program === 69, bench = new Bench(), by = english ? 7 : 0, long = english ? 76.2 : 59.5, joints = english ? [31.9, 65.9] : [23, 46.6];
  const tube = (from: number, r: number, pieces: readonly Piece[]) => new Tube(0, 0, long - from, -90, r, pieces), wood = (faces: Face[]) => bench.put("ebony", faces);
  // The body is one straight cone, so that no cup sinks into it; the bell goes on from the lower joint's ring as the cone does, and then opens.
  // In pieces of 10 cm: without a graphics chip a face is left out as soon as one of its corners is beside the eye.
  const [thin, wide] = english ? [1.03, 1.47] : [0.98, 1.64], body = tube(0, thin, [1, 2, 3, 4, 5, 6, 7].map((k) => [10, 0, thin + ((wide - thin) * k) / 7])), bell = joints[1]! + 0.3;
  wood(body.wall(2, bell));
  wood(tube(bell, body.at(bell).r, english ? [[3.1, 0, 1.52], [2.4, 0, 2.52], [1.6, 0, 2.86], [1.4, 0, 2.65], [1, 0, 2.1], [0.5, 0, 2.05]] : [[5.6, 0, 1.52], [4.2, 0, 2.05], [0.9, 0, 2.42], [0.9, 0, 2.47], [0.7, 0, 2.15], [0.3, 0, 1.7]]).wall());
  wood(tube(0, 0.75, [[0.8, 0, 1.28], [1, 0, 1.25], [0.3, 0, 1.05]]).wall());
  wood(body.wall(2.4, 2.7, 0.1));
  for (const s of joints) bench.put("silver", body.wall(s, s + 0.6, 0.13));
  // Cork, or an English horn's bent tube in it, and the reed.
  const cork = new Tube(0, 0, long - 0.1, 90, 0.36, [[0.8, 0, 0.36]]), crook = new Tube(0, 0, long + 0.6, 90, 0.28, [[1, 0, 0.26], [3.4, 30, 0.24], [1.2, 0, 0.24]]), end = english ? crook : cork, { c, t } = end.at(end.long);
  bench.put("spruce", cork.wall());
  if (english) bench.put("silver", crook.wall());
  bench.reed(end, 1.9, 2.6, 0.38);
  // What the right thumb carries it by: a plate that stands out from the back, and is hollow below, where the thumb is.
  const rest = english ? 37.4 : 25.5, back = body.out(180, rest), { t: down } = body.at(rest), out = (lift: number) => body.spot(180, rest, lift);
  bench.put("silver", spin(out(-0.1), back, [[0.5, 0], [0.5, 0.34], [0.42, 0.4]], 6, [1]));
  bench.put("silver", loftRings(([[-0.95, 0.3], [-0.85, 0.42], [-0.45, 0.52], [0, 0.55], [0.45, 0.52], [0.85, 0.42], [0.95, 0.3]] as const).map(([x, deep]) => ring3d(plus(plus(out(0.75), [1, 0, 0], x), down, 0.35 * x * x), back, down, deep, 12, 0.08)), { caps: true }));
  bench.keys(body, "ebony", 0.5, 0.1, (KEYS + (english ? ENGLISH : OBOE)).replace(/([^ ,;/]+)\/([^ ,;]+)/g, english ? "$2" : "$1"));
  // Of one piece with the first finger's plate: what it rolls down to for the half hole.
  if (!english) bench.put("silver", madeWithin(0.01, () => bench.leaf(body.spot(0, 13.93, 0.27), body.out(0, 14), body.at(14).t, 0.32, 0.36, 0.1)), { key: "H", cls: "wkey", limb: "L1" });
  const alone = Object.fromEntries(Object.entries({ Cv: 72, Bv: 70, Sp: 70, Gv: 68, Gr: 68, Gt: 68, Fv: 66, Fl: 65, El: 63, Ck: 60, Cl: 60, Bk: 59, Bl: english ? 59 : 58 }).map(([key, w]) => [key, w - by]));
  const figure = bench.figure("oboe", OBOES(by), plus(c, t, 4.4), alone, { ...ALONG, ...(english ? { L1: "H", B: "Bk Bl" } : { H: "L1", B: "Bk" }) });
  return {
    ...figure,
    // From the first finger's octave key down to the right little finger's.
    focus: unionBox(["Ob", "B", "Eb"].map((key) => figure.parts.find((p) => p.key === key)!.box)),
    light: (pitches) => { const keys = figure.light(pitches); return keys.filter((key) => !keys.includes(HELD[key]!)); },
  };
}

export const oboes: Instrument = { kind: "oboe", programs: { 68: [67, 79], 69: [60, 72] }, build: oboe, from: (p) => [p.program], hold: atTheLips([0, 0.84, 1], [0, -1, 0.4], [-0.3, 1, -0.3]), alone: 24 };
