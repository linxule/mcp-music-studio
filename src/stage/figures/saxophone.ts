/**
 * @file Stage figures: the saxophones. One table of keys, by where they are along the tube, on an alto's
 * measures (cm); the others are as much larger or smaller, and bent as they are.
 *
 * Alto (Yamaha YAS-62 and YAS-875EX, measured on the maker's photographs against the bell's 12.3 cm):
 * from the bow to the neck's socket 60, the bow 8.2 from middle to middle, the bell's rim 31 above the floor.
 * What the right hand's side opens for C and B♭ is seen only from behind: a Conn 6M (Wikimedia Commons).
 * Soprano (YSS-475II): straight, its keys further down than on a smaller alto, its low cups toward the player's left, but for C.
 * Baritone (YBS-82, YBS-62II, Yanagisawa B-WO1): over the keys its tube turns toward the bell, comes down a fifth of its height and passes
 * the body on its left to a plain neck; its bell is so long, for a low A, that it ends beside the left hand. Its holes are further apart than
 * it is larger, and the highest are up where the tube turns (the YBS-82 from in front, taken as 105 cm long, as cases for it are).
 *
 * Which hole is whose, and which are shut when nobody plays: UNSW Music Acoustics' page for each note (soprano), and the photographs. What
 * closes along: Stohrer, "Troubleshooting". Inferred: how the rods lie behind each other. The guards over the low cups are left out: they
 * would hide what sounds.
 */
import { scale } from "../solids";
import { SAXOPHONE } from "../fingerings";
import { spin, type Figure } from "./common";
import { tube } from "./brass";
import { Bench, Tube, plus, wires, type Piece } from "./keywork";
import type { Instrument } from "../instruments";
import { atTheLips, toward } from "../hold";

const TENOR: readonly Piece[] = [[3.4, 8, 1.2], [5.5, 92, 1], [3.4, 0, 0.9], [3, -28, 0.8], [3.4, 0, 0.7]];
/** Program → how much larger than an alto, semitones from what sounds to what is written, and its neck. */
const SIZES: Record<number, readonly [k: number, written: number, neck: readonly Piece[]]> = {
  64: [0.76, 2, [[3, 0, 1]]], 65: [1, 9, [[3, 6, 1.2], [5.6, 66, 1], [8, -4, 0.7]]], 66: [1.24, 14, TENOR], 67: [1.6, 21, [[1.4, 0, 1.25], [4.4, 94, 1], [2.6, 0, 0.75]]],
};
/**
 * The steel of both stacks; the left hand's fingers, and the cups that go along; the right hand's; its side, from the lowest touch up; the left
 * palm, the lever in front for the high F, and that one's cup; the thumb; the vent on the body. A cup that nobody touches and that comes up has
 * first a place across its rod, which would go down.
 */
const KEYS = " -101 -101 10 0 0,-101 26 0 0; -8 -8 31 0 0,-8 40.3,-8 48.6 0 0;Cv -101 -60 11 .95;L1 -101 -28 14.3 .75 0,-60 14 1.45;Bv -101 -60 17.2 1.45;L3 -112 -12 19.8 .75 0,-60 25 1.5;" +
  "Gv -8 -60 33.4 1.6;R1 -8 -62 39.1 .75 0,-60 37.2 1.7;R2 -8 -60 42.7 .75 0,-60 41.6 1.8;R3 -8 -62 46 .75 0,-60 46.6 1.95;" +
  "Fa -130 -116 43 .9 .5,-130 37.5 0 0;Fc -108 -90 35.4 0 0,-122 35.4 .9,-108 33.9;Hf -122 -126 39.5 1.5 .4,-40 2.8 1;Sb -140 -160 38.8 1.15 .55,-122 20.2 1.1,-140 21.2 0 0;Sc -147.5 -166 36.3 1.15 .55,-126 13.3 .9,-147.5 14.4 0 0;Se -155 -171 33.8 1.15 .55,-62 5.9 1;" +
  "Pe 72 90 13.3 1.4 .42,35 6.5 .75;Pd 62 106 15.1 1.5 .45,30 8.5 .7;Pf 40 78 16.7 1.3 .42,40 11 0 0;Fk 40 76 10 0 0,0 4.3 1;Ff 2 -24 12.5 .8 .5,2 9.6 0 0;Oct 145 158 13 .9 .6,145 10.9 0 0,145 15.1 0 0;Vent -112 -135 4.2 0 0,-96 4.2 .4,-112 4.9;";
/** On the same steel as others, and so a little thicker. */
const OVER = "Bis -101 -26 15.9 .5 0;L2 -101 -22 18 .75 0,-60 21.3 1.5";
/** Both little fingers' keys, whose cups are on the bow and the bell, on a bell for a low A further from each other. */
const bent = (cs: number, b: number, bb: number) => `Gs -2 34 21.8 .5 1.3,-60 29 1.65;Cs 5 46 23 .8 .5,5 25.2 0 0;Ck 5 75 ${cs} 0 0,-75 ${cs} 1.9,5 27 0 0;B 16 22 23 .8 .5,16 25.2 0 0;Bk 16 -75 ${b} 2.3,16 27 0 0;` +
  `Bb 27 34 24.6 .55 1.4,27 27 0 0;Bl 27 -75 ${bb} 2.4,27 28.8 0 0;Eb -146 -116 46.2 .6 1,-184 50 1.55;C -137 -116 47.8 .7 1,-92 56.1 2.1`;
/** …of a soprano, whose upper vent is on the same tube. */
const STRAIGHT = "Gs -2 34 25.8 .5 1.3,-60 29 1.65,-2 30 0 0;Cs 34 46 27.6 .8 .5,34 30 0 0;Ck 34 46 63.8 0 0,2 63.8 1.9,34 31.3 0 0;B 9 22 27.6 .8 .5,9 30 0 0;Bk 9 56 69.4 2.3,9 31.3 0 0;" +
  "Bb 0 34 29.9 .55 1.4,0 31.5 0 0;Bl 0 56 76.2 2.4,0 32.8 0 0;Eb -64 -116 50 .6 1,10 52.1 1.6;C -72 -116 52.1 .7 1,-130 58 2.1;Neck -112 -90 -8.9 0 0,-140 -8.9 .4,-112 1 0 0";
const ALONG: Record<string, string> = { L1: "Cv", L2: "Cv Bv", Bis: "Bv", R1: "Gv", R2: "Gv", R3: "Gv", Cs: "Ck", B: "Bk", Bb: "Bk Bl", A: "Bk Bl", Pf: "Fk", Ff: "Fk", Fa: "Fc" };
/** What the fingers do with a key that is in no first fingering (Woodwind Fingering Guide). */
const WITH: Record<string, string> = { Bis: "L1", Sc: "L1", Fa: "L1 L2 L3 R1", Ff: "Oct L2" };

export function saxophone(program: number): Figure {
  const [k, written, neck] = SIZES[program]!, curved = program !== 64, low = program === 67, bench = new Bench(), at = (y: number, z: number, deg: number, r: number, pieces: readonly Piece[]) => new Tube(0, y, z * k, deg, r, pieces, k);
  // A baritone's bell stands beside its body and turns away only at the top (YBS-82, a Selmer and an Amati, Wikimedia Commons).
  const SHAPE: readonly Piece[] = low ? [[51, 0, 2.25], [12.9, 180, 2.65], [31, -1, 3.15], [5, -8, 3.6], [3.6, -10, 4.5], [1.8, -7, 5.5], [0.5, -1, 6.15]] : [[51, 0, 2.6], [12.9, 180, 3.4], [12, -8, 3.95], [6, -9, 4.6], [3, -8, 5.6], [0.9, -2, 6.15]];
  const body = at(0, 60, -90, 1.35, SHAPE.map(([long, turn, r]) => [long, curved ? turn : 0, r]));
  const end = body.long, brass = bench.put.bind(bench, "brass"), silver = bench.put.bind(bench, "silver"), out = [0.95 * k, 0.17 * k] as const;

  brass(body.wall().slice(0, -1));
  brass(body.wall(0, end, -0.15, true));
  // How deep one can look into the bell.
  bench.put("hollow", [{ n: body.at(end).t, pts: body.ring(end - 3.6 * k, -0.3) }]);
  brass(body.wall(end - 0.35 * k, end, 0.2 * k).slice(0, -2));
  for (const s of curved ? [-0.5, 51, 63.9] : [-0.5]) brass(body.wall((s - 0.5) * k, (s + 0.6) * k, 0.15 * k));
  if (curved) brass(wires([body.spot(0, 30 * k, -0.6 * k), body.spot(0, (low ? 86 : 80) * k, -0.6 * k)], 0.3 * k));
  // Behind: the ring for the strap, and what the right thumb carries it by.
  for (const [s, deg, long, bend] of [[27, 90, 4.4, 360], [42, 180, 2, 80]] as const) { const { c, r } = body.at((curved ? s : 9 + 0.87 * s) * k); silver(new Tube(0, c[1] - r, c[2], deg, 0.2, [[long, bend, 0.2]], k).wall()); }

  if (low) brass(tube([[0, 0, 95.5], [0, 0, 106, 3], [1, 6, 106, 3], [4, 6, 86, 3], [4, -6, 86, 3], [4, -6, 95]], 2.1, 1.7));
  const crook = low ? new Tube(4, -6, 94.5, 90, 1.1, neck, k) : at(0, 60, 90, 1.25, neck);
  brass(crook.wall());
  const lips = bench.beak(crook, k);

  // Hands are no larger on a larger one: what they press lies as on an alto. On a straight one the fingers are in front, where the reed is behind.
  // A baritone's holes go up from the ring finger's, the five highest closer together, before the tube turns; and its hands with them.
  const up = (s: number) => (!low || s > 47 ? s : s > 8.5 ? 1.18 * s - 9.7 : 0.8 * s - 6.5), [left, right] = low ? [10, 37.5] : [15, 39];
  const fit = (table: string) => table.split(";").map((line) => {
    const [name, rod, ...rest] = line.split(" "), turn = curved ? 0 : 45;
    return `${name} ${Number(rod) + turn} ${rest.join(" ").split(",").map((item) => {
      const [phi, s, a, b] = item.split(" ").map(Number) as [number, number, number?, number?], from = s < 30 ? 15 : 39, hand = s < 30 ? left! : right!, near = curved && b !== undefined && (a || (name && phi === Number(rod))) ? k : 1;
      return [phi + turn, curved ? near === 1 ? up(s) : hand + (s - from) / near : 9 + 0.87 * s, a! / near, b! / near].filter((v) => !isNaN(v)).join(" ");
    }).join(",")}`;
  }).join(";"), last = curved ? 51 * k : end;
  bench.keys(body, "brass", ...out, fit(KEYS + (curved ? low ? `${bent(65, 73.5, 81.5)};A 40 158 19 .8 .55,-75 89.5 2.5` : bent(60.9, 68, 74.6) : STRAIGHT)), last);
  bench.keys(body, "brass", 0.95 * k, 0.2 * k, fit(OVER), last);
  // Where the air speaks an octave higher from A5 on: over the neck; on a baritone's tube, below it.
  if (low) bench.keys(new Tube(4, -6, 95, -90, 1.7, [[4, 0, 1.7]]), "brass", ...out, "Neck 50 95 2.6 0 0,0 2.6 .6,50 1.6");
  else if (curved) {
    const over = (u: number, lift: number, x = 0) => { const p = crook.at(u * crook.long); return plus(plus(p.c, p.f, -(p.r + lift * k)), [1, 0, 0], x * k); };
    const loop = (x: number) => wires([0, 1, 2, 3, 4, 5, 6, 7].map((i) => over(0.02 + i * 0.11, 0.2 + 0.65 * Math.sin(i / 2.6), x * Math.max(0, 1 - i / 4) ** 0.5)), 0.12 * k);
    silver([...loop(1.3), ...loop(-1.3), ...spin(over(0.8, 0), scale(crook.at(0.8 * crook.long).f, -1), [[0.42 * k, 0], [0.42 * k, 0.3 * k], [0.3 * k, 0.45 * k]])], { key: "Neck", cls: "wkey" });
  }
  const figure = bench.figure("sax", SAXOPHONE(written), lips, Object.fromEntries(Object.entries({ Neck: 81, Vent: 74, Cv: 72, Bis: 70, Bv: 70, Gv: 66, Fa: 66, Fc: 66, Ck: 61, Bk: 59, Bl: 58, Ff: 89, Fk: 89, Sc: 72 }).map(([key, w]) => [key, w - written])));
  return {
    ...figure,
    // One thumb key opens one of two vents, and the left ring finger says which: with it down the one on the body, without it the upper one.
    light: (pitches, { pressed = "" } = {}) => {
      const keys = WITH[pressed] ? ["blow", pressed, ...WITH[pressed]!.split(" ")] : figure.light(pitches);
      return [...new Set([...keys, ...keys.flatMap((key) => ALONG[key]?.split(" ") ?? []), ...(keys.includes("Oct") ? [keys.includes("L3") ? "Vent" : "Neck"] : [])])];
    },
  };
}

const made = { build: saxophone, from: (p: { program: number }) => [p.program] };
export const saxophones: Instrument[] = [
  // Its foot is at the right hip, its bell looks past the left shoulder, and in a band too never at the audience: behind it one would not see the keys.
  { ...made, kind: "sax", programs: { 65: [58, 70], 66: [51, 63], 67: [42, 54] }, alone: 26, turns: (u) => 26 - 14 * u, hold: atTheLips([0.2, -0.04, 1], toward(32, 0), [0.42, 1, -0.24]) },
  // A straight one goes ahead, as a clarinet does, and not so far down.
  { ...made, kind: "soprano sax", programs: { 64: [65, 77] }, alone: 24, hold: atTheLips([0, 0.8, 1], [0, -1, 0.4], [0.2, 1, -0.3]) },
];
