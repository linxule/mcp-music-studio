/**
 * @file Stage figures: the five-string banjo with a resonator, as in bluegrass, made upright like the guitars. In centimetres,
 * from the data sheets of Deering's Sierra and Scott Avett (scale 26 1/4", head 11", 24 hooks, resonator 13 7/8", nut 1 1/4",
 * strings 1 11/16" apart at the bridge, 22 frets) and of the Smithsonian's Gibson (3 1/4" deep); the rest is measured on Deering's
 * photographs, which it was laid over. Across the neck it is 1.2 times as wide, as the guitars are.
 *
 * Tuned in open G. The fifth string is the highest and lies beside the lowest: it begins at the fifth fret, where the neck
 * becomes wider, and has its peg just above. Not settled: how deep in the pot the flange lies.
 */
import type { Instrument } from "../instruments";
import { onItsStrap } from "../hold";
import { part, translate, type Part, type Vec3 } from "../solids";
import { FLOAT, loftRings, loftY, move2, onFront, pBox, pRod, rev, smooth2, stadium, svgCirc, svgLine, svgPath, type Figure, type P2 } from "./common";
import { liftNeck, neckFigure, neckParts, stopZ, stringX, throat, type NeckSpec } from "./necks";

/** The resonator's radius; its middle is as high. */
const R = 17.6, HOOKS = 24;
/** Of the peghead: half its width, and how far over the nut. */
const HEAD: readonly P2[] = [[1.92, 0], [2, 1.2], [2.5, 2.6], [3, 4.1], [3.1, 5.2], [2.7, 6.3], [2.1, 6.8], [2.9, 7.9], [3.6, 9.2], [3.8, 10.6], [3.3, 11.8], [2.4, 12.3], [1.2, 12.4], [0, 13.2]];
/** Its pegs, for the fourth string to the first. */
const PEGS: readonly P2[] = [[-1.7, 4.9], [-2.35, 10], [2.35, 10], [1.7, 4.9]];

const around = (r: number, deg: number, y: number): Vec3 => [Math.cos((deg * Math.PI) / 180) * r, y, R + Math.sin((deg * Math.PI) / 180) * r];
export function banjo(): Figure {
  // y = 0 is the skin.
  const parts: Part[] = [], front = 1.35, top = 0.95, under = 0.35, bridgeZ = R - 3.5, nutZ = bridgeZ + 66.7, end = R + 14.2;
  const put = (mat: string, faces: Part["faces"], decals: Part["decals"] = []) => parts.push(part(mat, faces, { decals }));
  /** The peghead leans back; its middle is that of the four long strings. */
  const middle = 0.48, slope = 0.23, face = (z: number) => top - 0.15 - slope * (z - nutZ), peg = ([x, s]: P2, out: number): Vec3 => [middle + x, face(nutZ + s) + out, nutZ + s + out * slope];
  const neck: NeckSpec = {
    tuning: [67, 50, 55, 59, 62], from: [5], frets: 22, nutZ, bridgeZ, nutHalf: 1.92, bridgeHalf: 2.58, y: front - 0.4, fretted: true, wire: "steel",
    tail: (i) => [(i - 2) * 0.9, 0.7, R - 9.7],
    head: (i) => (i ? peg(PEGS[i - 1]!, 0.5) : [stringX(neck, 0, fifth) - 0.1, front - 0.1, fifth + 1.9]),
  };
  const fifth = stopZ(neck, 5), step = fifth + 0.5, left = (z: number) => (z < step ? stringX(neck, 0, z) - 0.48 : -1.44 - (0.4 * (nutZ - z)) / (nutZ - fifth)), right = (z: number) => stringX(neck, 4, z) + 0.48;

  // The pot from behind: the resonator, the flange on its edge with a hole between two hooks, the rim, the skin and its hoop.
  put("wood", rev("y", [0, R], [[0, -7.2], [11, -7], [16, -6.4], [17.2, -5.6], [R, -4.4], [R, -1.5], [16.8, -1.5], [16.8, -2.3]], 6, [4, 5, 6]));
  const holes = Array.from({ length: HOOKS }, (_, k) => svgPath(move2(move2(stadium(2.9, 1.1), 0, 15.8), 0, R, k * 15), true, true)).join("");
  put("metal", rev("y", [0, R], [[0, -2.5], [16.8, -2.5], [16.8, -2.1], [0, -2.1]], 6, [2]), [onFront(-2.1, `<path class="hole" d="${holes}"/>`)]);
  put("maple", rev("y", [0, R], [[14.2, -2.1], [14.2, -0.3]]));
  put("skin", rev("y", [0, R], [[14.2, -0.4], [14.2, 0], [0, 0]]));
  put("metal", rev("y", [0, R], [[14, -0.6], [14.8, -0.6], [14.8, 0.5], [14, 0.5], [14, 0]], 6, [1, 2, 3]));
  for (let k = 0; k < HOOKS; k++) { const deg = k * 15 + 7.5; parts.push(pRod("metal", around(15, deg, -2.1), around(15, deg, 0.7), 0.27)); }

  // Bridge, tailpiece, and the rest for the arm that plucks.
  const foot = (x: number, z: number): P2[] => [[-x, bridgeZ - z], [x, bridgeZ - z], [x, bridgeZ + z], [-x, bridgeZ + z]], tail: P2[] = [[-2.1, R - 9.6], [2.1, R - 9.6], [1.55, R - 15.4], [-1.55, R - 15.4]];
  put("maple", loftY(foot(4.1, 0.4), [0, 0], foot(3.6, 0.15), [front, 0]));
  put("metal", loftY(tail, [0.2, 0], tail, [0.75, 0]));
  parts.push(pBox("metal", -1.2, -2.1, R - 15.5, 1.2, 0.2, R - 14.9));
  const arm = (r: number, from: number, to: number) => Array.from({ length: 9 }, (_, k): P2 => { const [x, , z] = around(r, from + ((to - from) * k) / 8, 0); return [x, z]; }), rest = [...arm(16.4, 190, 252), ...arm(13.8, 252, 190)];
  put("metal", loftY(rest, [0.4, 0], rest, [1.1, 0], { smooth: true }));

  // The neck, its heel in the pot; then the board with its step, and the frets.
  put("maple", loftRings([[end, 4.4], [R + 17.5, 3.6], [R + 21, 2.5], [R + 25, 2.1], [fifth, 2], [step, 1.95], [nutZ + 0.6, 1.8]].map(([z, deep]) => throat(z!, left(z!), right(z!), under, deep!)), { caps: true, hard: (i) => i === 9 }));
  const board = [...[end, fifth, step, nutZ].map((z): P2 => [left(z), z]), ...[nutZ, end].map((z): P2 => [right(z), z])], mid = (k: number) => (stopZ(neck, k) + stopZ(neck, k - 1)) / 2;
  const dots = [3, 5, 7, 10, 12, 15, 17, 19].map((k) => svgCirc((left(mid(k)) + right(mid(k))) / 2, mid(k), 0.38, "inlay")).join("");
  const frets = Array.from({ length: 22 }, (_, k) => { const z = stopZ(neck, k + 1); return svgLine(left(z) + 0.05, z, right(z) - 0.05, z, "fret"); }).join("");
  put("ebony", loftY(board, [under, 0], board, [top, 0]), [onFront(top, dots + frets)]);
  parts.push(pBox("ivory", left(nutZ), under, nutZ, right(nutZ), front, nutZ + 0.6), pBox("ivory", left(fifth) + 0.1, top, fifth, left(fifth) + 1, front, fifth + 0.4));

  // The peghead, dark in front; the pegs go through it. The fifth is at the side of the neck.
  const half = smooth2(HEAD, [6, 11, 12]), head = [...half, ...half.slice(0, -1).reverse().map(([x, s]): P2 => [-x, s])].map(([x, s]): P2 => [x + middle, s + nutZ]), leans = (deep: number): P2 => [face(0) - deep, -slope];
  put("maple", loftY(head, leans(1.5), head, leans(0.2), { smooth: true, frontCap: false }));
  put("ebony", loftY(head, leans(0.2), head, leans(0), { smooth: true, backCap: false }));
  for (const p of PEGS) parts.push(pRod("metal", peg(p, 0), peg(p, 0.7), 0.35), pRod("metal", peg(p, -1.5), peg(p, -2.4), 0.6), pRod("ivory", peg(p, -2.4), peg(p, -4), 0.9, 0.7));
  const [px, , pz] = neck.head(0), beside = (x: number, y = -0.15): Vec3 => [px + x, y, pz];
  parts.push(pRod("metal", beside(0.6), beside(-0.9), 0.6), pRod("metal", beside(0), beside(0, front + 0.15), 0.3), pRod("ivory", beside(-0.9), beside(-2.9), 0.8, 0.95));

  const lift: Vec3 = [20, 8, FLOAT];
  return neckFigure("banjo", translate([...parts, ...neckParts(neck)], lift), [40, 16, Math.ceil(nutZ + 14 + FLOAT)], liftNeck(neck), lift);
}

export const banjos: Instrument = { kind: "banjo", programs: { 105: [50, 84] }, build: banjo, hold: onItsStrap, alone: 6, swing: 0.24 };
