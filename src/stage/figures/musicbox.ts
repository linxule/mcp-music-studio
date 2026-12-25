/**
 * @file Stage figures: a music box, as Swiss makers built them about 1885: a cylinder with pins, a steel comb before it, in a
 * case that stands on a table of its own. Between two teeth there are 8.7 mm, as in Paillard's box with 63 teeth and a
 * cylinder of 21 9/16 inches (Smithsonian, 605776); a comb of three octaves so has a cylinder of 33 cm. Where what is, and
 * that the bass is at the left and has the longer teeth, is from photographs: a Paillard of the Nethercutt Collection, and a
 * small one with a crank (Commons, "Music box with detachable handle"), after which the crank is at the right.
 *
 * It is turned by hand, for it has no spring. Of a piece that is written the pins are its notes: one turn of the cylinder is
 * the whole of it, and each pin is at its tooth when the note begins. It lifts the tip and lets it go.
 *
 * Not as it was: a comb has the notes of its airs, and this one every semitone; the case is lower than most, or one would not
 * see the comb from the front; and as with keys its front is turned to us.
 */
import type { Instrument } from "../instruments";
import { atTheKeys } from "../hold";
import type { Player } from "../stage-model";
import { part, prism, rotate, type Part, type Vec3 } from "../solids";
import { fold, isBlack, keyRange, loftRings, noteName, pBox, pCyl, pLathe, pRod, small, tongue, type Figure, type P2 } from "./common";

const PITCH = 0.87, /** The cylinder. */ R = 3.4;
/** How high the table is, the case's floor and its rim, and the axle; and how far from the back the axle is, and the teeth end. */
const TABLE = 72, FLOOR = 79, RIM = 81, AXLE = 83, BACK = 19, TIPS = BACK + R + 0.1;
/** So many places for pins there are around the cylinder. */
const ROUND = 3600;

/** `pins`: for each its place around the cylinder times 128, and its pitch. */
export function musicBox(lo: number, hi: number, ...pins: number[]): Figure {
  const n = hi - lo + 1, x0 = 8.5, x1 = x0 + n * PITCH + 1, side = x1 + 11.5, top = AXLE + 0.15;
  const xOf = (p: number) => x0 + 0.5 + (p - lo + 0.5) * PITCH, root = (p: number) => TIPS + 6 - (3.2 * (p - lo)) / (n - 1);
  const block = (mat: string, y: number, x: number, z0: number, wide: number, deep: number, z1: number) => pBox(mat, x, y - deep, z0, x + wide, y + deep, z1);
  /** Four boards round a rectangle: `at` gives two corners of each for where it is, outside and `i` further in. */
  const frame = (mat: string, at: (a: number, b: number, i: number) => Vec3[]) => part(mat, loftRings([[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => [...at(a!, b!, 0), ...at(a!, b!, 1.2).reverse()]), { closed: true, hard: () => true }));
  const open = ({ mat, faces }: Part) => part(mat, rotate(faces, "x", 12, [0, 10, RIM])), across = (a: number, i: number) => (a ? side - i : 4 + i);
  const cylinder = { limb: "cylinder" }, crank = { key: "crank", limb: "crank" };
  const places = pins.length ? pins.map((v) => [xOf(v % 128), (v >> 7) / ROUND] as const) : Array.from({ length: n * 9 }, (_, i) => [xOf(lo + ((i * 7) % n)) + PITCH / 2, i * 0.618] as const);
  const parts = [
    // The table.
    pBox("cushion", 0, 4, TABLE - 3, side + 4, 42, TABLE), ...[3, side + 1].flatMap((x) => [7, 39].map((y) => pRod("cushion", [x, y, TABLE - 3], [x, y, 0], 2, 1.2))),
    // The case, black at its foot and inside, and its lid, which stands open.
    pBox("lacquer", 3.4, 9.4, TABLE, side + 0.6, 37.6, TABLE + 1.6), pBox("lacquer", 5.2, 11.2, FLOOR - 1, side - 1.2, 35.8, FLOOR),
    frame("wood", (a, b, i) => [TABLE + 1.6, RIM].map((z) => [across(a, i), b ? 37 - i : 10 + i, z])),
    open(frame("lacquer", (a, b, i) => [2, 10].map((y) => [across(a, i), y, RIM + (b ? 27 - i : i)]))), open(pBox("wood", 5.2, 2, RIM + 1.2, side - 1.2, 3, RIM + 25.8)),
    // The cylinder with its pins and its wheel, on an axle between a post and the box with the gear; and out of that the crank.
    { ...pCyl("brass", "x", [BACK, AXLE], R, R, x0, x1, 6, cylinder), strokes: places.map(([x, at]) => ({ cls: "tine", pts: [[R, 0.03], [R + 0.4, 0]].map(([r, late]): Vec3 => { const a = -2 * Math.PI * (at + late!); return [x, BACK + r! * Math.cos(a), AXLE + r! * Math.sin(a)]; }) })) },
    pCyl("brass", "x", [BACK, AXLE], R + 0.4, R + 0.4, x1, x1 + 0.7, 6, cylinder), pRod("steel", [x0 - 1, BACK, AXLE], [x1 + 2, BACK, AXLE], 0.45),
    block("brass", BACK, x0 - 1.8, FLOOR, 1.2, 1.5, AXLE + 1.4), block("brass", BACK, x1 + 1.6, FLOOR, 4.4, 2.6, AXLE + 2.2), block("brass", BACK, side - 1.2, RIM, 1.2, 1, AXLE + 1),
    pRod("brass", [x1 + 6, BACK, AXLE], [side + 2, BACK, AXLE], 0.5, 0.5, 6, crank), pRod("brass", [side + 2, BACK, AXLE - 0.6], [side + 2, BACK, AXLE + 6.8], 0.6, 0.6, 6, crank),
    pLathe("ebony", "x", [BACK, AXLE + 6.2], [[0, side + 2.4], [0.8, side + 2.4], [1.2, side + 4.6], [1, side + 7], [0, side + 7.4]], 6, [1], crank),
    // The comb, screwed on its foot.
    part("silver", prism([[x0, root(lo)], [x1, root(hi)], [x1, 32], [x0, 32]], "z", FLOOR, top)), ...[0.12, 0.5, 0.88].map((k) => pCyl("silver", "z", [x0 + (x1 - x0) * k, 30], 0.6, 0.6, top, top + 0.35)),
  ];
  const hinges = new Map<string, readonly [Vec3, number, "x"]>(["cylinder", "crank"].map((limb) => [limb, [[0, BACK, AXLE], -360, "x"]]));
  for (let p = lo; p <= hi; p++) {
    const y = root(p), half: P2[] = [[0.33, y], [0.33, TIPS + 1], [0.15, TIPS]], [x, key] = [xOf(p), `k${p}`];
    parts.push(tongue(key, [...half, ...half.map(([dx, dy]): P2 => [-dx, dy]).reverse()].map(([dx, dy]) => [x + dx, dy]), top - 0.3, top, small([x, y - 0.7, top], 0.6, isBlack(p) ? "" : noteName(p)[0]!)));
    hinges.set(key, [[0, y, AXLE], 3, "x"]);
  }
  return {
    kind: "musicbox", parts, size: [side + 4, 42, 108], focus: { min: [x0 - 1, BACK - 3, FLOOR], max: [x1 + 6, 33, AXLE + R] }, hinges,
    // With every note, as a mouthpiece does, the crank: it is what one has in the hand.
    light: (pitches) => pitches.flatMap((p) => [`k${fold(p, lo, hi)}`, "crank"]), pitchOf: (key) => (key === "crank" ? null : Number(key.slice(1))),
  };
}

/** A piece is once round the cylinder. */
const long = ({ notes }: Player) => (notes.at(-1)?.end ?? 1) * 1.02;

export const musicBoxes: Instrument = {
  kind: "musicbox", programs: { 10: [60, 84] }, build: musicBox, hold: atTheKeys(-0.9), plucked: true, together: true, alone: -30, turns: (u) => -34 - 10 * u,
  // Only what is written has a key: a pattern goes on as long as one likes, and has the pins of other airs, which pass between the teeth.
  from: (p) => { const [lo, hi] = keyRange(p.low, p.high); return [lo, hi, ...(p.fifths === undefined ? [] : p.notes.map((n) => Math.round((n.start / long(p)) * ROUND) * 128 + fold(n.pitch, lo, hi)))]; },
  round: (limb, t, p) => (limb === "crank" ? t * 0.7 : limb !== "cylinder" ? undefined : p.fifths === undefined ? t / 60 : t / long(p)),
};
