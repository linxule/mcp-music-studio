/**
 * @file Stage figures: the Great Highland bagpipe, as it is held: the bag under the left arm, the drones over that shoulder.
 *
 * Measured on Andrew Lenz's labelled photograph of his own and in his tables (bagpipejourney.com: bags, where the stocks go, drones):
 * bass drone 82 cm above the bag, tenors 48, bag 71 long, chanter 34 below its stock. The holes are spaced as on a practice chanter
 * that Tony Koop measured with calipers, and that has the proportions of the one in Lenz's photograph; here 3 % further apart.
 * How it lies is from photographs of pipers, from in front and from the side. Thicker than they are: the chanter by 4 mm, its holes, the cord.
 *
 * The fingers are Lenz's as well: covered, so that each note sounds from the first hole that is open, whatever is closed under it.
 * With his C and F natural there are eleven, from G4 to A5, as they are written; a real one sounds more than a semitone higher.
 * B♭, D♯ and G♯ it has not: no fingers are shown. What is beyond is taken from the nearest octave, but for A3 and A2, which its
 * drones play, unless a tune has them that is written so low: nobody plays that on a drone. They light for those notes alone, as
 * the sound that is played here has no drones of its own.
 * Not settled: how much wider than a practice chanter's the holes of a real one are apart.
 */
import { atTheLips } from "../hold";
import type { Instrument } from "../instruments";
import { lastBy } from "../playing";
import { norm, rotate, rotation, scale, unionBox, type Vec3 } from "../solids";
import type { Player } from "../stage-model";
import { across, fold, loftRings, ring3d, spin, type Figure, type P2 } from "./common";
import { Bench, Tube, plus } from "./keywork";

const FINGERS: Readonly<Record<number, string>> = { 67: "T123456P", 69: "T123456", 71: "T12345", 72: "T12346", 73: "T1234P", 74: "T123P", 76: "T12456", 77: "T13456", 78: "T1456", 79: "T456", 81: "3456" };
/** Each hole, where it is, and what one plays who closes it and all above it. The last are open always. */
const HOLES = [["T", 180, 1.9, 79], ["1", 0, 3.8, 78], ["2", 0, 6.1, 76], ["3", 0, 8.5, 74], ["4", 0, 11.3, 73], ["5", 0, 13.2, 71], ["6", 0, 16.3, 69], ["P", 0, 20, 67], ["", 80, 24.6], ["", -80, 24.6]] as const;
const DRONES: Readonly<Record<number, string>> = { 57: "tenor", 45: "bass" };
const DOWN: Vec3 = [0, 0, -1];

/** Which of the drones' notes are the tune's: those that are more often alone than under a higher one. A part of nothing else is the drones'. */
function inTheTune({ notes }: Player): number[] {
  if (notes.every((n) => DRONES[n.pitch])) return [];
  return Object.keys(DRONES).map(Number).filter((low) => {
    // Until when anything higher has sounded that began no later than each of them. What only touches is not together.
    const higher = notes.filter((n) => n.pitch > low), until: number[] = [], SLIP = 0.02;
    for (const { end } of higher) until.push(Math.max(end, until.at(-1) ?? 0));
    const own = notes.filter((n) => n.pitch === low), under = own.filter((n) => (until[lastBy(higher, n.end - SLIP)] ?? 0) > n.start + SLIP);
    return under.length < own.length / 2;
  });
}

/** So much higher a tune is played that is written below the chanter: all of it, or its highest note would be its lowest. */
function higher({ notes }: Player, tune: readonly number[]): number {
  const own = notes.map((n) => n.pitch).filter((p) => !DRONES[p] || tune.includes(p)), low = Math.min(...own), up = 12 * Math.ceil((67 - low) / 12);
  return up > 0 && Math.max(...own) + up <= 81 ? up : 0;
}

/** `up`: how much higher it is played than it is written. `tune`: which of the drones' notes it plays on the chanter. */
function bagpipe(up = 0, ...tune: number[]): Figure {
  const bench = new Bench(), put = bench.put.bind(bench), [X, Y, Z] = [6, 29, -27];
  // From the lips on: the chanter hangs before whoever plays, and from its top the bag bends back under the arm.
  const chanter = new Tube(X, Y + 0.65, Z - 12, -87, 1.05, [[31.3, 0, 1.5]]), stock = new Tube(X, Y, Z, -87, 1.9, [[9.4, 0, 1.9]]);
  const bag = new Tube(X, Y, Z - 0.5, 93, 2.4, [[2, 0, 2.5], [13, 104, 5], [14, 22, 7.8], [14, -3, 8.5], [10, -3, 8.2], [7, -3, 6.6], [3.6, 0, 3.8], [1, 0, 0]]), turn = [18, [X, Y, 0]] as const, { point } = rotation("z", ...turn);
  put("maple", rotate(bag.wall(), "z", ...turn));
  for (const tube of [stock, new Tube(X, Y + 0.5, Z - 9.2, -87, 1.6, [[1.4, 0, 1.6], [1.6, 0, 1.05]]), chanter]) put("ebony", tube.wall());
  put("silver", stock.wall(7.4, 9.4, 0.15)); put("ivory", chanter.wall(28.9, 31.3, 0.55));
  for (const [key, phi, s] of HOLES) {
    put("ebony", spin(chanter.spot(phi, s, -0.4), chanter.out(phi, s), [[0.62, 0], [0.62, 0.44]]));
    bench.hole(chanter, key, phi, s, 0.5);
  }
  const bore = (at: Vec3, d: Vec3, r: number) => put("hollow", [{ n: d, pts: ring3d(plus(at, d, 0.03), ...across(d), r, 16) }]);
  bore(chanter.at(31.3).c, chanter.at(31.3).t, 0.9);
  /** Something turned that stands in the bag, there: places along it, pieces of it, and rings. */
  const pipe = (phi: number, s: number, way: (from: Vec3) => Vec3) => {
    const from = point(bag.spot(phi, s, -3)), d = norm(way(from)), at = (k: number) => plus(from, d, k);
    // A step in it slopes a little: of what is quite flat nobody can say which side is out.
    const turned = (mat: string, k: number, prof: readonly P2[], key = "") => put(mat, spin(at(k), d, prof.map(([r, s], i) => [r, prof[i - 1]?.[1] === s ? s + 0.1 : s])), { key });
    return { at, d, turned, ring: (mat: string, k: number, r: number, long: number) => turned(mat, k, [[r, 0], [r, long]]), long: Math.hypot(...from) };
  };
  const blow = pipe(176, 17, (from) => scale(from, -1));
  blow.turned("ebony", 0, [[1.7, 0], [1.7, 8], [1, 8], [1, blow.long - 5]]); blow.ring("silver", 7, 1.85, 1.6); blow.ring("ivory", blow.long - 6.6, 1.6, 0.9);
  blow.turned("ivory", blow.long - 5.2, [[1.05, 0], [0.75, 3.8], [0.6, 5.2]], "blow");
  /** A drone: its stock, the joints that slide on each other, each so long, and the bell. */
  const drone = (key: string, phi: number, s: number, way: Vec3, ...joints: number[]) => {
    const { at, d, turned, ring } = pipe(phi, s, () => way), wood: P2[] = [[1.9, 0], [1.9, 12]];
    let k = 12;
    ring("silver", 10.4, 2.05, 1.8);
    for (const long of joints) {
      wood.push([1.1, k], [1.1, k += long], [0.75, k], [0.75, k += 6], [1.8, k], [1.8, k += 10]);
      ring("ivory", k - 16.6, 2, 1); ring("silver", k - 10.2, 1.95, 1.8);
    }
    turned("ebony", 0, [...wood, [1.1, k], [1.1, k + 8], [2.3, k + 10], [2.3, k + 13.4]], key); ring("ivory", k + 13.3, 2.5, 1.2);
    bore(at(k + 14.5), d, 0.8);
    return at;
  };
  const bass = drone("bass", 199, 32, [0.12, -0.6, 0.8], 15, 11), inner = drone("tenor", 147, 34, [0.36, -0.55, 0.78], 9), outer = drone("tenor", 100, 36, [0.52, -0.5, 0.7], 9);
  // The cord, from drone to drone, and a tassel at both ends.
  const cord = (a: Vec3, b: Vec3, sag: number) => put("felt", loftRings(Array.from({ length: 9 }, (_, i) => ring3d(plus(plus(a, plus(b, a, -1), i / 8), DOWN, sag * (i / 4) * (2 - i / 4)), ...across(norm(plus(b, a, -1))), 0.45, 8))));
  const ties = [outer(45), inner(45), bass(52), bass(78)];
  ties.slice(1).forEach((to, i) => cord(ties[i]!, to, 3.5));
  for (const end of [ties[0]!, ties[3]!]) { const low = plus(end, DOWN, 22); cord(end, low, 0); put("felt", spin(low, DOWN, [[0.8, 0], [1, 1.5], [0.7, 2], [1.7, 9]])); }
  const plays: Record<string, number> = { blow: 81 - up, tenor: 57, bass: 45, ...Object.fromEntries(HOLES.map(([key, , , note]) => [key, note! - up])) };
  const chart = { instrument: "bagpipe", writtenOffset: 0, keys: [], sequence: [], held: [], chart: Object.fromEntries(Object.entries(FINGERS).map(([note, keys]) => [note, [...keys]])) }, figure = bench.figure("bagpipe", chart, [0, 0, 0], plays), sounding = (p: number) => (tune.includes(p) ? undefined : DRONES[p]);
  return {
    ...figure, focus: unionBox(figure.parts.filter((p) => p.key?.length === 1).map((p) => p.box)),
    light: (pitches) => pitches.flatMap((p) => sounding(p) ?? []).concat(figure.light(pitches.filter((p) => !sounding(p)).map((p) => fold(p + up, 67, 81)))),
  };
}

const lips = atTheLips([0, 0, 1], [0, -1, 0], [-0.15, 1, -0.1]);
/** Nobody sits who plays it. Alone, the side with the bag is turned to the audience. */
export const bagpipes: Instrument = { kind: "bagpipe", programs: { 109: [69, 81] }, build: bagpipe, from: (player) => { const tune = inTheTune(player); return [higher(player, tune), ...tune]; }, hold: (figure, how) => lips(figure, { ...how, sits: false }), alone: -28 };
