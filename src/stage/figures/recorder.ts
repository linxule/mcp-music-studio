/**
 * @file Stage figures: the recorder (baroque), in the size that the music asks for: soprano, alto, tenor or bass.
 *
 * Measured on the soprano in Yamaha's fingering chart (musical instrument guide), 33 cm long: the head with its beak 13, the middle joint,
 * the foot from 28 on; the holes from the top at 14.9, 17, 19.4, 21.7, 24, 26 and, on the foot and to the side, 28.5; the thumb's is
 * behind the first. Those of the last two fingers are double, so that each can close one half. The others are as much longer.
 */
import type { PartOptions, Vec3 } from "../solids";
import { RECORDERS } from "../fingerings";
import { fold, loftRings, ring3d, type Figure } from "./common";
import { Bench, Tube, type Piece } from "./keywork";
import type { Instrument } from "../instruments";
import { atTheLips } from "../hold";

/** The lowest note of each, and how much longer it is than a soprano. */
const SIZES = [[72, 1], [65, 1.42], [60, 1.94], [53, 2.7]] as const;
/** Which of them somebody would take: the smallest that goes down far enough. */
export const recorderFor = (low: number): number => (SIZES.find(([lowest]) => low >= lowest) ?? SIZES[3])[0];
/** Closed altogether, a double hole has both closed, and the thumb's both parts. Half closed, it is the small one that opens: the finger rolls off it. */
const BOTH: Record<string, string> = { T: "Tp", R3: "Rh", P: "Ph" };

export function recorder(lowest = 72): Figure {
  const k = SIZES.find(([low]) => low === lowest)![1], bench = new Bench(), wood = bench.put.bind(bench, "maple");
  // Its three joints, by how far down each begins.
  const joint = (from: number, r: number, pieces: readonly Piece[]) => new Tube(0, 0, (33 - from) * k, -90, r, pieces, k);
  const head = joint(0, 1.25, [[2.8, 0, 1.25], [1.8, 0, 1.3], [5.2, 0, 1.25], [1.6, 0, 1.5], [1.9, 0, 1.4]]), middle = joint(13.3, 1.22, [[13.9, 0, 0.98]]), foot = joint(27.2, 1.2, [[1, 0, 1.22], [1.6, 0, 1.12], [1.7, 0, 0.9], [1.5, 0, 1.55]]);
  // The beak: round where it leaves the head, thin at the lips, cut away behind.
  const beak = (s: number, wide: number, deep: number): Vec3[] => { const { c, f, r } = head.at(s * k); return ring3d([c[0], c[1] + f[1] * (r - deep * k), c[2]], [1, 0, 0], f, wide * k, 24, deep * k); };
  bench.put("maple", loftRings([beak(0, 0.75, 0.24), beak(0.25, 0.9, 0.36), beak(1.4, 1.1, 0.72), beak(2.8, 1.25, 1.25)], { caps: true }), { key: "blow", cls: "blow" });
  for (const [tube, from] of [[head, 2.8], [middle, 0], [foot, 0]] as const) wood(tube.wall(from * k));
  for (const [tube, from, to, more] of [[head, 4.3, 4.6, 0.12], [head, 9.9, 10.2, 0.12], [head, 12.9, 13.3, 0.12], [foot, 0, 0.4, 0.14], [foot, 2.4, 2.7, 0.12], [foot, 5.3, 5.7, 0.08]] as const) bench.put("ivory", tube.wall(from * k, to * k, more * k));
  bench.put("hollow", [{ n: foot.at(foot.long).t, pts: foot.ring(foot.long + 0.03, -0.45 * k) }]);
  // The window, and the edge that the breath is blown against.
  const flat = (mat: string, wide: number, from: number, to: number, opts?: PartOptions) => bench.put(mat, [{ n: head.out(0, from * k), pts: ([[-wide, from], [wide, from], [wide, to], [-wide, to]] as const).map(([phi, s]) => head.spot(phi, s * k, 0.13 * k)) }], opts);
  flat("hollow", 22, 4.9, 5.6, { key: "blow", cls: "blow" });
  flat("ivory", 22, 5.6, 6.9);
  for (const [key, phi, s, r] of [["L1", 0, 1.6, 0.27], ["L2", 0, 3.7, 0.3], ["L3", 0, 6.1, 0.3], ["R1", 0, 8.4, 0.26], ["R2", 0, 10.7, 0.3], ["Rh", -16, 12.7, 0.27], ["R3", 18, 12.75, 0.18], ["T", 180, 1.2, 0.3]] as const) bench.hole(middle, key, phi, s * k, r * k);
  bench.hole(middle, "Tp", 180, 1.2 * k, 0.3 * k, true);
  bench.hole(foot, "Ph", -44, 1.3 * k, 0.27 * k); bench.hole(foot, "P", -16, 1.35 * k, 0.17 * k);
  const chart = RECORDERS(60 - lowest), figure = bench.figure("recorder", chart, head.spot(0, 0.4 * k, -0.4 * k), { T: lowest + 13, R1: lowest + 5, Rh: lowest + 2, Ph: lowest });
  return { ...figure, light: (pitches) => figure.light(pitches.map((p) => fold(p, lowest, lowest + 26))).flatMap((key) => (BOTH[key] ? [BOTH[key]!, key] : key)) };
}

export const recorders: Instrument = { kind: "recorder", programs: { 74: [74, 86] }, build: recorder, from: (p) => [recorderFor(p.low)], hold: atTheLips([0, 0.95, 1], [0, -1, 0.8], [-0.3, 1, -0.4]) };
