/**
 * @file Stage figures: the ocarina of twelve holes, a sweet potato of clay with a spout to blow, in the size that the music asks for. As a rule that is
 * the alto in C (A4 to F6), 17.5 cm long, 10.6 with its spout and 4.5 thick (Thomann C3; Instruments du Monde: 17.6, 11.1 and 5.2). Those in F are 21.5
 * (Thomann F4; 20.3 for Larkin's), the bass 24.5 to 25.8, the contrabass 35.5: an octave lower is 1.4 times as long.
 *
 * It stands on its tail here, the holes in front, the spout to -x; when it is held its head is at the player's left. Its outline and the places of its
 * holes are the mean of two altos photographed from above (Commons: "Ocarina SopranoF AltoC", "2016-01 Ocarina front"), the thumbs' and the window from
 * the back of the second.
 *
 * What sounds is all that lies open together, wherever it is: with the widths measured there, every fingering of the chart is right to a semitone
 * (tests/stage-ocarina.test.ts). The chart is Pure Ocarinas' and the one of Commons ("Ocarina 12 hole fingering chart"); they agree on every note but the
 * high D♯, for which each has another finger beside the left little one. It is the second's here, the right ring finger as for the other sharps: not settled.
 * The two small holes are for the middle fingers, which slide on to them (as makers in Taiwan have it; in Japan the left one is at the right index).
 */
import { chartOf } from "../fingerings";
import { atTheLips } from "../hold";
import type { Instrument } from "../instruments";
import { madeWithin, type Vec3 } from "../solids";
import { RAD, fold, lerpTable, loftRings, ring3d, smooth2, type Figure, type P2 } from "./common";
import { Bench, plus } from "./keywork";
import { opening } from "./shakuhachi";

/** The lowest note of each. */
const LOWEST = [81, 74, 69, 62, 57, 45];
/** Which of them somebody would take: the smallest that goes down far enough. */
export const ocarinaFor = (low: number): number => LOWEST.find((lowest) => low >= lowest) ?? 45;
const ALL = "T123LpRt456";
/** T, Rt: the thumbs, Lp, Rp: the little fingers, Ls, Rs: the small holes. */
export const OCARINAS = (lowest: number) => ({
  ...chartOf("ocarina", 69 - lowest, 69, [
    ALL + "RpLsRs", ALL + "RpLs", ALL + "RpRs", ALL + "Rp", ALL + "Rs", ALL, "T123LpRt45Rs", "T123LpRt45", "T123LpRt4", "T123LpRt6", "T123LpRt",
    "T12LpRt6", "T12LpRt", "T1LpRt6", "T1LpRt", "TLpRt", "LpRt6", "LpRt", "Lp6", "Lp", "",
  ], [], "T"),
  // The other way round, as they are lifted from the low C on.
  sequence: ["Lp", "Rt", "T", "L1", "L2", "L3", "R1", "R2", "R3", "Rp"],
});
/** Each hole: how far from the head, where round the body (degrees from the front, away from the player), and how wide. */
export const OCARINA_HOLES = [
  ["L1", 1.1, -8, 0.75], ["L2", 2.8, -8, 1.03], ["Ls", 3.1, -38, 0.42], ["L3", 4.9, 0, 0.95], ["Lp", 6.9, 20, 0.95],
  ["R1", 8.9, -24, 0.83], ["R2", 10.8, 0, 0.53], ["Rs", 10.6, 24, 0.38], ["R3", 13, 0, 0.73], ["Rp", 15, 4, 0.58], ["T", 4.9, 168, 1.35], ["Rt", 11.2, 180, 1.1],
] as const;
const curve = (...pts: P2[]) => madeWithin(0.007, () => smooth2(pts));
/** From the head to the tail: so far, and half as wide there. And the spout, from within the body on: so far, and half as wide, half as thick. */
const SHAPE = curve([0, 0], [0.12, 0.7], [0.7, 1.55], [1.8, 2.2], [3.4, 2.6], [5.2, 2.72], [7.5, 2.52], [10, 2.12], [12.5, 1.66], [15, 1.16], [16.6, 0.78], [17.35, 0.42], [17.5, 0]);
const WIDE = curve([0, 3.2], [0.6, 3.9], [1.6, 3.5], [2.5, 2.75], [3.5, 1.8], [4.8, 1.2], [6.6, 1]), DEEP = curve([0, 1.65], [0.6, 1.72], [1.6, 1.62], [2.5, 1.42], [3.5, 1.16], [4.8, 0.92], [6.6, 0.7]);
/** So thick is the body beside its width. */
const FLAT = 0.83;

export function ocarina(lowest = 69): Figure {
  const k = 1.4 ** ((69 - lowest) / 12), bench = new Bench(), clay = bench.put.bind(bench, "maple");
  const wall = (phi: number, s: number): Vec3 => { const a = lerpTable(s, SHAPE) * k; return [Math.sin(phi * RAD) * a, Math.cos(phi * RAD) * a * FLAT, -s * k]; };
  clay(loftRings(SHAPE.map(([s, a]) => ring3d([0, 0, -s * k], [1, 0, 0], [0, 1, 0], a * k, 32, a * FLAT * k))));
  const tilt = 12 * RAD, out: Vec3 = [-Math.cos(tilt), 0, Math.sin(tilt)], side: Vec3 = [Math.sin(tilt), 0, Math.cos(tilt)], root: Vec3 = [0, 0, -6.6 * k];
  // Its root spreads toward the tail.
  const across = (d: number, a: number, b: number, n = 24) => ring3d(plus(plus(root, out, d * k), side, -0.15 * Math.max(0, 4.6 - d) * k), side, [0, 1, 0], a * k, n, b * k);
  clay(loftRings(WIDE.map(([d, a]) => across(d, a, lerpTable(d, DEEP)))));
  bench.put("ivory", loftRings([across(6.6, 1, 0.7), across(7.8, 0.94, 0.52)], { caps: true }), { key: "blow", cls: "blow" });
  bench.put("hollow", [{ n: out, pts: across(7.83, 0.6, 0.13) }]);
  // The window is under it, where it leaves the body.
  opening(bench, "blow", [0, -1, 0], (x, y) => { const d = 4 + y; return plus(plus(root, out, d * k), [Math.sin(tilt) * x * k, -lerpTable(d, DEEP) * k, Math.cos(tilt) * x * k]); }, 0.45);
  for (const [key, s, phi, wide] of OCARINA_HOLES) {
    const a = lerpTable(s, SHAPE), turn = phi * RAD;
    opening(bench, key, [Math.sin(turn), Math.cos(turn) / FLAT, 0], (x, y) => wall(phi + x / a / RAD, s + y), wide / 2);
  }
  const figure = bench.figure("ocarina", OCARINAS(lowest), plus(root, out, 7.8 * k));
  return { ...figure, light: (pitches) => figure.light(pitches.map((p) => fold(p, lowest, lowest + 20))) };
}

export const ocarinas: Instrument = { kind: "ocarina", programs: { 79: [72, 84] }, build: ocarina, from: (p) => [ocarinaFor(p.low)], hold: atTheLips([1, 0, 0.04], [0, -0.8, 1], [0.12, 1, -0.95]) };
