/**
 * @file Stage figures: the hammered dulcimer, a chromatic one from D3 to E6 (Dusty Strings D500: a long rail of 45 inches toward the
 * player, one of 18 away from them, 20 deep, 4 thick, and the maker's tuning chart). 16 courses of two strings go over the treble
 * bridge, 14 over the bass bridge, six over small ones, all measured on its photograph. The treble bridge parts a course two to
 * three: left of it sounds a fifth above the right. The bass courses pass through it, and sound to the left of their own bridge.
 *
 * It leans toward whoever plays it, who stands: by how much, and how high, is their own business (here 22 degrees and 88 cm).
 * One strikes about an inch from the bridge (Dusty Strings, Owner's Guidebook), with a hammer in each hand.
 */
import { add, decal, part, prism, rod, rotate, rotation, scale, sub, type Part, type Vec3 } from "../solids";
import { cell, flatDecal, fold, noteName, pBox, type Figure, type P2 } from "./common";
import type { Instrument } from "../instruments";
import { inSpace, seen } from "../hold";
import { about, moved, put, turned } from "../ink/space";

const WIDE = 114.3, DEEP = 50.8, UP = 88, LEAN = 22, EDGE: Vec3 = [0, DEEP, UP];
/** Over the board: a course on its bridge, and where it ends. */
const HIGH = 2.4, LOW = 1.2;
type Line = (v: number) => number;
/** From the long rail `v` cm up: where the courses end at the left and at the right, and the bridges. */
const left: Line = (v) => 3 + v * 0.57, right: Line = (v) => 110.1 - v * 0.834, treble: Line = () => 46, bass: Line = (v) => 75.5 - v * 0.158;
const lowest: Line = () => 19.3, single: Line = () => 64.4, highest: Line = () => 30.3, stop: Line = () => 50.5;

/** What sounds on one side of a bridge: which way it goes, from which bridge to where, its first row, and its notes from the top down. The bass rows are between those of the treble. */
const SIDES: readonly (readonly [way: 1 | -1, from: Line, to: Line, row: number, notes: readonly number[]])[] = [
  [1, treble, right, 0, [82, 80, 77, 76, 74, 72, 71, 69, 67, 66, 64, 62, 61, 59, 57, 56]],
  [-1, treble, left, 0, [88, 86, 84, 83, 81, 79, 78, 76, 74, 73, 71, 69, 68, 66, 64, 63]],
  [-1, bass, left, 1.5, [72, 70, 69, 67, 65, 64, 62, 60, 59, 57, 55, 54, 52, 50]],
  [1, lowest, right, 12.2, [58, 53, 51]],
  [-1, single, () => 31.5, 0.2, [75]],
  [1, highest, stop, 0.6, [87, 85]],
];
const ALL = SIDES.flatMap((s) => s[4]);

export function dulcimer(fifths = 0): Figure {
  const parts: Part[] = [], strings: Part[] = [], at = (x: number, v: number, z = 0): Vec3 => [x, DEEP - v, UP + z];
  const flat = (mat: string, z0: number, z1: number, ...pts: P2[]) => parts.push(part(mat, prism(pts.map(([x, v]): P2 => [x, DEEP - v]), "z", UP + z0, UP + z1)));
  flat("wood", -10.2, 0, [2, 0], [WIDE - 2, 0], [WIDE, 1.6], [74.4, 50], [72.4, DEEP], [28, DEEP], [26.2, 50], [0, 2]);
  parts.push(part("wood", [], { decals: [flatDecal(at(57.5, 25.8), `<circle class="rosette" r="3.6"/><circle class="hole" r="2.7"/>`, [-4, -4, 4, 4])] }));
  for (const [line, a, b, half, mat] of [[left, 1.5, 43, 0.6, "maple"], [right, 1.5, 48.5, 0.6, "maple"], [stop, 43, 48, 0.4, "maple"], [treble, 1.6, 50.4, 1.2, "ivory"], [bass, 3, 46.4, 1.2, "ivory"], [lowest, 4.2, 13.8, 1.2, "ivory"], [single, 46.6, 50.2, 1.2, "ivory"], [highest, 43.2, 50.2, 1.2, "ivory"]] as const) flat(mat, 0, LOW - 0.05, [line(a) - half, a], [line(a) + half, a], [line(b) + half, b], [line(b) - half, b]);

  for (const [way, from, to, row, notes] of SIDES) notes.forEach((p, k) => {
    const v = 49 - 3.03 * (row + k), x = from(v), end = to(v), key = `s${strings.length}`;
    const string = (d: number, cls: string) => ({ cls, pts: [at(x, v + d, HIGH), at(x + way, v + d, HIGH), at(end, v + d, LOW)] });
    strings.push(part("metal", [], { key, strokes: [string(0.25, "wire w0 kd-groove"), string(-0.25, "gp-str")] }));
    // A bridge is high only under its own courses, and lets the others through between them. On the treble bridge each side has its half.
    const [a, b] = [x - (from === treble ? 0 : 1.2 * way), x + 1.3 * way].sort((a, b) => a - b);
    parts.push(pBox("page", a!, DEEP - v - 1, UP + LOW, b!, DEEP - v + 1, UP + HIGH - 0.1, { key }));
    parts.push(cell(`${key}f0`, "cell", [decal(at(x + way * 3.5, v, HIGH), [1, 0, 0], [0, 1, 0], `<circle class="dot" r="0.9"/><text class="fing" font-size="1">${noteName(p, fifths).slice(0, -1)}</text>`, [-2.2, -0.75, 2.2, 0.75])]));
    // What does not sound: the way to the pins, and the other side of a bass bridge.
    if (to !== left && to !== right) return;
    const pin = at(end + way * 4, v, 0.6), strokes = [{ cls: "gp-str", pts: [at(end, v, LOW), pin] }];
    if (from !== treble) strokes.push({ cls: "gp-str", pts: [at(x, v, HIGH), at((way < 0 ? right : left)(v), v, LOW)] });
    parts.push(part("steel", rod(pin, add(pin, [0, 0, 1.8]), 0.35), { strokes }));
  });

  // The stand: two pairs of crossed bars on rubber feet. The floor is level, whatever leans.
  const floor = rotation("x", LEAN, EDGE).point;
  for (const x of [34, 74]) for (const [y, foot] of [[8, DEEP + 4], [DEEP - 8, -6]] as const) {
    const top: Vec3 = [x, y, UP - 8.8], end = floor([x + (x < 50 ? -6 : 6), foot, 0.8]), rubber = add(end, scale(sub(top, end), 0.1));
    parts.push(part("steel", rod(top, rubber, 1.6)), part("steel", rod(rubber, end, 1.8)));
  }
  return {
    // What sounds is drawn last, or the strings beside it would grey it.
    kind: "dulcimer", parts: [...parts, ...strings], size: [WIDE, DEEP, UP + HIGH], focus: { min: [12, 0, UP], max: [102, DEEP, UP + HIGH] },
    /** Half a scale, four notes, is on one side of a bridge: there it is played, if there is a side that has all four. */
    light: (pitches) => [...new Set(pitches.map((p) => fold(p, 50, 88)))].flatMap((p) => {
      const step = (p + fifths * 5 + 60) % 12, half = [0, 2, 4, 5].map((d) => p - step + (step > 6 ? 7 : 0) + d), has = SIDES.filter((s) => s[4].includes(p));
      const side = has.find((s) => half.every((q) => s[4].includes(q))) ?? has[0]!, key = `s${SIDES.slice(0, SIDES.indexOf(side)).reduce((n, s) => n + s[4].length, side[4].indexOf(p))}`;
      return [key, `${key}f0`];
    }),
    pitchOf: (key) => ALL[Number(/^s(\d+)(?:f0)?$/.exec(key)?.[1])] ?? null,
  };
}

/** Lying along +x, what strikes under the origin: a bent blade on a flat handle, which is held low over the strings. */
const hammer = (): Part[] => ([[[[-1.8, 0.5], [-1.4, -0.7], [0, -1.5], [1.6, -1], [3, -0.1], [3, 0.7], [0, 0.2], [-1.2, 0.8]], 0.85], [[[2.9, 0], [21, -0.2], [21, 0.9], [2.9, 0.6]], 0.5]] as const)
  .map(([outline, wide]) => part("hickory", rotate(prism(outline, "y", -wide, wide), "y", 14, [0, 0, 0])));

export const dulcimers: Instrument = {
  kind: "dulcimer", programs: { 15: [60, 81] }, build: dulcimer, from: (p) => [p.fifths ?? 0], large: 36, stands: -2.25, alone: -14, turns: (u) => (u <= 0 ? -36 : 34), swing: 0.5, together: true,
  // Its hammers are light and stay low: higher, two on one side of a bridge would meet on their way back.
  struck: { with: hammer, most: 2, lift: 10, at: ({ parts }, key) => parts.find((p) => p.key === `${key}f0`)!.decals[0]!.o },
  hold: (figure) => seen(figure, put(moved(-WIDE / 2, DEEP / 2, 0), about(inSpace(EDGE), turned("x", LEAN))), [], [0.1, 1, -1.3]),
};
