/**
 * @file Stage figures: the shakuhachi, bamboo from the root up, 1.8 shaku long (54.5 cm, all closed D4); where the music goes lower, one of 2.4 (A3).
 *
 * Its places are those of a maker's drawing (Ken LaCosse, Mujitsu: a flute of seven nodes, the holes 12.1, 17.55, 22.75 and 28.35 cm from the
 * root's end and the thumb's behind at 31.95, 11 mm wide, the third 10); the rule on the Shakumail list (0.215, 0.315, 0.41, 0.52 and 0.58 of
 * the length) says the same to half a centimetre. The blown edge is cut at 30 degrees, on the side of the holes.
 *
 * The chart goes from a tone under all closed to E6. Kalavinka Studio's, Sugawara Kuniyoshi's ("Shakuhachi nyumon") and the Woodwind Fingering
 * Guide's agree up to the B before C6, also on which hole is closed in part (but the last has other fingers for C♯5); from there on each note is one
 * that two of them have, or one and Ueda-ryu's.
 * Left thumb, index and ring, right index and ring: the middle fingers only hold. Not drawn: that the chin goes down for C and C♯ and for every
 * hole that is closed in part. The middle D has two fingerings; here it is the low one, overblown. So has the A flat; here the third hole is
 * half closed, as John Kaizan Neptune and Japan World Music have it first (the other, U, leaves it open and closes both below).
 * Not settled: how far the root bends (from photographs).
 */
import { chartOf } from "../fingerings";
import { atTheLips } from "../hold";
import type { Instrument } from "../instruments";
import { norm, type Vec3 } from "../solids";
import { RAD, fold, loftRings, ring3d, type Figure } from "./common";
import { Bench, Tube, plus, type Piece } from "./keywork";

/** The lowest note of each with all closed, and how much longer it is than one of 1.8. */
const SIZES: Record<number, number> = { 62: 1, 57: 72.7 / 54.5 };
export const shakuhachiFor = (low: number): number => (low < 60 ? 57 : 62);
/** D to C♯, the same in both octaves. h: the upper half of a hole, q: a quarter more; then the number of the finger. */
const OCTAVE = "T1346,T134h6q6,T134h6,T134,T13h4,T13,T1h3,T1,h1q1T46,h1T46,T46,Th46".split(",");
export const SHAKUHACHIS = (lowest: number) => ({
  ...chartOf("shakuhachi", 62 - lowest, 60, ["T1346", "T1346", ...OCTAVE, ...OCTAVE, "46", "36", "1"], [], "T"),
  sequence: ["T", "L1", "L3", "R1", "R3"],
});
/** Each hole, from the top: how far down, where round the tube, how wide, and what of it can be closed alone. */
const HOLES = [["T", 22.55, 180, 0.55, "Th"], ["L1", 26.15, 0, 0.55, "h1", "q1"], ["L3", 31.75, 0, 0.5, "h3"], ["R1", 36.95, 0, 0.55, "h4"], ["R3", 42.4, 0, 0.55, "h6", "q6"]] as const;

/**
 * A hole for a finger, or what lies between these degrees of it. `at`: the place on the wall, so far round it and so far down from the hole's middle.
 * It is as round as the wall is, or it would sink into it.
 */
export function opening(bench: Bench, key: string, out: Vec3, at: (x: number, y: number) => Vec3, r: number, lift = 0.07, ...arcs: (readonly [number, number])[]): void {
  const n = norm(out), rim = (arcs.length ? arcs : [[0, 360]]).flatMap(([from, to]) => Array.from({ length: (to! - from!) / 15 + 1 }, (_, i) => { const t = (from! + i * 15) * RAD; return plus(at(Math.cos(t) * r, Math.sin(t) * r), n, lift); }));
  const middle = plus(at(0, 0), n, lift);
  bench.put("hollow", rim.slice(1).map((p, i) => ({ n, pts: [middle, rim[i]!, p] })), { key, cls: "hole" });
}

export function shakuhachi(lowest = 62): Figure {
  const k = SIZES[lowest]!, w = Math.sqrt(k), long = 54.5 * k, bench = new Bench(), R = 1.75, EDGE = 1;
  // From node to node, thinner between them; the last ones are close together, and wide.
  const pieces: Piece[] = ([[9.75, 0, 1.56], [9.75, 0, 1.7], [7.35, 0, 1.57], [7.35, 0, 1.72], [5.25, 0, 1.6], [5.25, 1, 1.78], [2.7, 3, 1.86], [2.7, 3, 2.02], [2.2, 3, 2.1], [2.2, 2, 2.25]] as const).map(([l, turn, r]) => [l * k, turn, r * w]);
  const tube = new Tube(0, 0, long, -90, R * w, pieces), wood = bench.put.bind(bench, "maple");
  // The top slopes to the chin; in front of the edge it is cut away steeply. Its corners are points of the ring.
  const a = Math.acos(EDGE / R), round = [...Array.from({ length: 11 }, (_, i) => -a + (a * i) / 5), ...Array.from({ length: 19 }, (_, i) => a + ((2 * Math.PI - 2 * a) * (i + 1)) / 20)];
  const top = (x: number, y: number): Vec3 => [x * w, y * w, long + (y > EDGE ? 1.73 : -0.2) * (EDGE - y) * w], rim = round.map((t) => top(Math.sin(t) * R, Math.cos(t) * R));
  const ring = (s: number) => round.map((t) => tube.spot(t / RAD, s * k));
  bench.put("ivory", [{ n: [0, 0.87, 0.5], pts: rim.slice(0, 11) }], { key: "blow", cls: "blow" });
  wood([{ n: [0, -0.2, 0.98], pts: [...rim.slice(10), rim[0]!] }, ...loftRings([rim, ring(5), ring(9.75), ring(14), ring(19.5)])]);
  bench.put("hollow", [{ n: [0, -0.2, 0.98], pts: Array.from({ length: 20 }, (_, i) => plus(top(Math.sin(i * 18 * RAD), EDGE - 1 + Math.cos(i * 18 * RAD) * 0.98), [0, 0, 0.03])) }]);
  wood(tube.wall(19.5 * k, tube.long - 0.2));
  // Its nodes, and two collars where the roots were.
  for (const [s, half, grow] of [[19.5, 0.22, 0.17], [34.2, 0.22, 0.17], [44.7, 0.22, 0.17], [50.1, 0.25, 0.2], [52.3, 0.42, 0.4], [54.5 - 0.42 / k, 0.42, 0.45]] as const) wood(tube.wall(s * k - half, s * k + half, grow));
  const end = tube.at(tube.long);
  bench.put("hollow", [{ n: end.t, pts: ring3d(plus(end.c, end.t, 0.03), [1, 0, 0], end.f, 1 * w, 20) }]);
  for (const [key, s, phi, r, half, more] of HOLES) {
    const at = (x: number, y: number) => tube.spot(phi + (x * w) / tube.at(s * k).r / RAD, s * k + y * w), n = tube.out(phi, s * k);
    opening(bench, key, n, at, r);
    opening(bench, half, n, at, r, 0.1, [180, 360]);
    if (more) opening(bench, more, n, at, r, 0.1, [0, 30], [150, 180]);
  }
  const whole = new Map<string, readonly string[]>(HOLES.map(([key, , , , ...rest]) => [key, rest]));
  const figure = bench.figure("shakuhachi", SHAKUHACHIS(lowest), top(0, -0.9), { blow: lowest + 12, T: lowest + 10, R3: lowest });
  return { ...figure, light: (pitches) => figure.light(pitches.map((p) => fold(p, lowest - 2, lowest + 26))).flatMap((key) => [...(whole.get(key) ?? []), key]) };
}

export const shakuhachis: Instrument = { kind: "shakuhachi", programs: { 77: [62, 81] }, build: shakuhachi, from: (p) => [shakuhachiFor(p.low)], hold: atTheLips([0, 0.9, 1], [0, -1, 0.8], [-0.3, 1, -0.4]) };
