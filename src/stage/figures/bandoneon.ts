/**
 * @file Stage figures: the bandoneon of the tango, 142 voices on 71 buttons ("Rheinische Lage"), open over the knee.
 *
 * Measured on photographs of instruments by Alfred Arnold, one at each end with the hand on it (Wikimedia Commons): 24 square
 * and closed 40 wide, as the Bandonionfabrik Klingenthal gives them; three times five folds with two frames between them.
 * What is cut into the ends for the sound is three slots here; the lever for the air and the box under the left hand are left out.
 *
 * Each button has two notes, one while the bellows open and one while they close. What lights is where a note is while they
 * OPEN, for all notes, so that a chord can be held; as they close most of them are elsewhere. The places and the notes are
 * Omar Caccia's chart, and Carsten Heveling's (bando-bando.de) says the same for every one of them. The numbers of the buttons
 * in his chart, found again on the photographs, say how the charts lie: seen from outside, their upper edge to the front.
 * From A3 to A4 both hands have every note. A part that goes lower, and no higher, is all the left hand's, and turns that side
 * to the audience; in every other the right hand has them. If there is something for both, whoever plays looks at the audience,
 * and the bellows stand open behind, where the hands pull, so that both ends are seen.
 */
import type { Instrument } from "../instruments";
import { laid, seat, seen, type Hold } from "../hold";
import { aimed, put, turned } from "../ink/space";
import { box, norm, part, rotation, type Face, type Part, type PartOptions, type Vec3 } from "../solids";
import { folds, label, settled, strap } from "./accordion";
import { extrude, fold, loftRings, rect2, spin, stadium, type Figure, type P2 } from "./common";

/** Where the buttons are, in millimetres from the middle of their field, up to the front. The left hand's from C2 on, without C♯2, and the right hand's from A3 on, without A♯6. */
const LEFT = "76 -26 -76 -34 55 -23 -69 13 67 19 66 -9 55 7 -40 31 -50 17 -18 34 -54 -28 32 8 7 34 -58 0 -3 22 -68 -16 34 34 34 -22 -28 21 -46 -12 -37 4 45 21 -24 -9 -13 5 44 -8 -1 -5 11 -20 10 9 21 23 21 -5 -33 -25 57 32 -12 -20";
const RIGHT = "-77 -21 -66 -33 -69 -6 -58 10 -49 22 -37 12 -46 -29 -47 -2 -56 -16 -2 1 -14 14 -15 -13 19 0 -36 -14 6 -12 43 -2 -25 0 29 -12 -5 -24 64 -7 -25 -26 17 -25 77 -37 50 -16 38 -27 10 14 73 -21 33 11 58 -30 55 7 45 21 25 25 37 34 -2 25 13 36 -13 37 -27 25 -37 35";
const FROM = 36, RIGHTS = 57, TO = 95;
/** Neither has a button of its own while the bellows open. */
const MISSING: Readonly<Record<number, number>> = { 37: 49, 94: 82 };

/** The side of the square; how far under it the line is about which all of it is bent, and so many degrees to where its ends begin. */
const SIDE = 24, UNDER = 14, BENT = 17.5;
/** The same for both hands. There the line leans back so far that it nearly stands, before the instrument. */
const WIDE = { under: 6, bent: 50, leans: 72 };

/** The notes from `split` on are the right hand's. `both`: the left hand has some too. */
export function bandoneon(split = RIGHTS, both = false): Figure {
  const parts: Part[] = [], moves: Record<string, Vec3> = {};
  const add = (mat: string, faces: Face[], opts?: PartOptions) => parts.push(part(mat, faces, opts));
  // x to the player's left, y to the audience, z up.
  const leaning = (deg: number) => rotation("x", deg, [0, SIDE, 0]), there = leaning(WIDE.leans), back = leaning(-WIDE.leans);
  const bent = (deg: number): ReturnType<typeof rotation> => {
    if (!both) return rotation("y", deg, [0, 0, -UNDER]);
    const { point, dir } = rotation("y", (deg / BENT) * WIDE.bent, [0, 0, -WIDE.under]);
    return { point: (p) => there.point(point(back.point(p))), dir: (v) => there.dir(dir(back.dir(v))) };
  };
  const square = (d: number): P2[] => rect2(d, d, SIDE - d, SIDE - d);
  for (const k of [-1, 0, 1]) {
    add("page", folds(5, square, (u, [y, z]) => bent(11.6 * k - 4.8 + 9.6 * u).point([0, y, z])));
    if (k) add("lacquer", loftRings([-1, 1].map((d) => square(-0.1).map(([y, z]) => bent(5.8 * k + d).point([0, y, z]))), { caps: true, hard: () => true }));
  }
  for (const s of [-1, 1]) {
    const { point, dir } = bent(s * BENT), end = (mat: string, faces: Face[], opts?: PartOptions) => add(mat, faces.map((f) => ({ ...f, pts: f.pts.map(point), n: dir(f.n) })), opts);
    // Two boxes with a strip of metal between them, the corners of the outer one cut away.
    const slab = (mat: string, a: number, b: number, d: number) => end(mat, box(Math.min(s * a, s * b), d, d, Math.max(s * a, s * b), SIDE - d, SIDE - d));
    slab("lacquer", 0, 8, 0);
    slab("silver", 7.6, 8.4, -0.15);
    const cut = (x: number, c: number): Vec3[] => [[c, 0], [SIDE - c, 0], [SIDE, c], [SIDE, SIDE - c], [SIDE - c, SIDE], [c, SIDE], [0, SIDE - c], [0, c]].map(([y, z]) => [s * x, y!, z!]);
    end("lacquer", loftRings([cut(8.4, 0.01), cut(13, 4.5)], { caps: true, hard: () => true }));
    // Behind the strap the sound comes out, through slots that look into the dark.
    end("steel", [11, 14, 14].map((long, i) => ({ n: norm([s, 0, -0.9]), pts: stadium(long, 1.9).map(([a, b]): Vec3 => [s * 13.08, 3.4 + i * 2.7 + b, 12 + a]) })));
    end("silver", extrude(strap(18, 4.5).map(([z, x]): P2 => [s * (13 + x), z + 3]), "y", 11.6, 13.2, (i) => i % 13 < 12));
    const at = (s < 0 ? RIGHT : LEFT).split(" ").map(Number);
    for (let i = 0; 2 * i < at.length; i++) {
      const p = s < 0 ? RIGHTS + i + Number(i > 36) : FROM + i + Number(i > 0), key = p < split === s > 0 ? `b${p}` : "";
      const button = (up: number): Vec3 => [s * (13 + up), 18.2 + at[2 * i + 1]! / 10, 11.7 + (s * at[2 * i]!) / 10];
      end("page", spin(button(0), [s, 0, 0], [[0.75, 0], [0.75, 1.15], [0.6, 1.4]], 6, [1]), key ? { key, limb: key } : {});
      if (key) { moves[key] = dir([-0.4 * s, 0, 0]); parts.push(label(p, point(button(0.8)), dir([s, 0, 0]))); }
    }
  }
  const { by, ...made } = settled(parts, [0, 12, 0]), [w, d, h] = made.size, left = split > RIGHTS;
  return {
    kind: "bandoneon", ...made, moves, focus: both ? { min: [0, 0, 0], max: [w, d, h] } : { min: [left ? w - 15 : 0, 8, 0], max: [left ? w : 15, d, h] },
    light: (pitches) => pitches.map((p) => { const q = fold(p, FROM, TO); return `b${MISSING[q] ?? q}`; }),
    pitchOf: (key) => (/^b\d+$/.test(key) ? Number(key.slice(1)) : null),
  };
}

/** Over the knees of whoever sits, one end at each side of them; the one that has all to play is turned to the audience, or both are. */
const overTheKnees: Hold = (figure) => {
  const { min, max } = figure.focus!, left = min[0] > 0, both = max[0] - min[0] > 20, turn = turned("z", both ? -52 : left ? -104 : 0);
  return seen(figure, put(turn, laid(figure.held!, [0, -30, 56], [1, 0, 0], [0, 0, 1])), seat().map((t) => ({ ...t, pose: put(turn, t.pose) })), aimed(turn, both ? [0, 1, -0.2] : [left ? -0.9 : 0.9, 0.6, -0.12]));
};

export const bandoneons: Instrument = {
  kind: "bandoneon", programs: { 23: [45, 81] }, build: bandoneon, from: ({ low, high }) => (low < RIGHTS ? (high < 70 ? [70] : [RIGHTS, true]) : [RIGHTS]),
  hold: overTheKnees, sits: true, together: true, alone: 48, turns: () => 56,
};
