/** @file Stage figures: whistle (split from src/stage/figures.ts; see its header for conventions). */
import { cylinder, norm, part, translate, type Part, type Vec3 } from "../solids";
import { cell, flatDecal, fold, loftRings, ring3d, type Figure } from "./common";
import type { Instrument } from "../instruments";
import { downAhead } from "../hold";

// -----------------------------------------------------------------------------
// Tin whistle (six holes, the simple system of a whistle or an Irish flute in D)
// -----------------------------------------------------------------------------

/**
 * Fingering for each semitone above the flute's D, holes top (left hand) to
 * bottom: x closed, o open, h half-holed. C natural is the cross fingering
 * oxxooo. The second octave repeats the first, blown harder, but for two notes.
 */
export const FLUTE_FINGERING = [
  "xxxxxx", "xxxxxh", "xxxxxo", "xxxxho", "xxxxoo", "xxxooo",
  "xxhooo", "xxoooo", "xhoooo", "xooooo", "oxxooo", "oooooo",
];
/** High D lifts the first finger, and the cross fingering of high C natural closes the right hand. */
const HIGH: Record<number, string> = { 74: "oxxxxx", 84: "oxoxxx" };
export const FLUTE_D = 62;

/** The keys a pitch lights: the holes its fingering closes, the mouthpiece, the octave mark. */
export function fluteKeys(pitch: number): string[] {
  const p = fold(pitch, FLUTE_D, FLUTE_D + 23);
  const keys = ["blow"];
  [...(HIGH[p] ?? FLUTE_FINGERING[(p - FLUTE_D) % 12])].forEach((c, i) => {
    if (c === "x") keys.push(`h${i}`);
    if (c === "h") keys.push(`h${i}h`);
  });
  if (p >= FLUTE_D + 12) keys.push("oct");
  return keys;
}

/** A pressed hole, either half of it, plays the note you get covering it and every hole above it; the mouthpiece alone, all open. */
export function flutePitch(key: string): number | null {
  if (key === "blow") return FLUTE_D + 11;
  const m = /^h(\d)h?$/.exec(key);
  if (!m) return null;
  const s = FLUTE_FINGERING.indexOf("x".repeat(Number(m[1]) + 1).padEnd(6, "o"));
  return s < 0 ? null : FLUTE_D + s;
}

/**
 * The six-hole tin whistle in D, as Generation, Feadog and others make it: a drawn brass tube in a
 * moulded plastic head. Built along +x, the lip at x = 0, level, the window and the holes on top,
 * the player's right toward +y.
 *
 * Measures (cm):
 *   from the blade to the holes 11.75 13.8 16.1 18.35 20.1 22.65, to the bell 26.55; the holes across .5 .66 .56 .57
 *   .77 .69: a high D Feadog, measured (chiffandfipple.com/t/larger-holes/90980). A Generation is as long
 *   (chiffandfipple.com/t/question-about-gen-mellow-dog/65611), and a Guinness whistle has the same steps. From a
 *   photograph of that one (commons.wikimedia.org/wiki/File:Guinness_Tin_Whistle.JPG): lip to blade 3, the window .6,
 *   the head 5.8, 1.42 wide at the lip, and round it a collar from 3.9 to 4.4; the tube 1.27 thick.
 *   INFERRED: the beak from the side, flat above, where the windway is, and cut away below; the wall of the tube.
 *
 * So that one sees from afar what sounds, all is a fifth thicker than it is, and the holes are larger still, the small
 * ones most.
 *
 * A half-holed note leaves open the side away from the hand: the finger is drawn back, or straightened
 * (chiffandfipple.com/t/half-holing-technique/85912). So the closed half, `h<i>h`, is the player's
 * left one under the left hand and the right one under the right.
 */
export function whistle(): Figure {
  const Z = 58, K = 1.2, RT = 0.635 * K, BLADE = 3, HEAD = 5.8, END = BLADE + 26.55, ROOF = 0.78;
  const parts: Part[] = [];
  // Across the head at x: half as wide, and how far down it goes below the middle. Over the windway its roof is planed flat.
  const ring = (x: number, wide: number, floor = wide, roof = wide) => ring3d([x, 0, 0], [0, 1, 0], [0, 0, 1], wide, 24).map(([, y, z]): Vec3 => [x, y, Z + Math.min(roof, z < 0 ? (z * floor) / wide : z)]);
  const beak = [0, 0.5, 1, 1.5, 2, 2.5].map((x) => { const u = x / 2.5, wide = 0.82 + 0.12 * u; return ring(x, wide, 0.2 + 0.74 * u * u * (3 - 2 * u), (ROOF * wide) / 0.94); });
  parts.push(part("plastic", loftRings([...beak, ring(3.8, 0.94, 0.94, ROOF), ring(3.82, 1.04), ring(4.35, 1.04), ring(4.37, 0.94), ring(HEAD, 0.94)], { caps: true, creases: [7, 8] })));
  parts.push(part("brass", cylinder("x", [0, Z], RT, RT, HEAD, END)));
  parts.push(part("hollow", [{ n: [1, 0, 0], pts: ring3d([END + 0.03, 0, Z], [0, 1, 0], [0, 0, 1], 0.595 * K, 20) }]));
  // What a finger may press is larger than what is drawn. The window, and the ramp that rises from its blade: here one blows.
  parts.push(cell("blow", "blow", [flatDecal([BLADE, 0, Z + ROOF], `<path class="wh-ramp" d="M0 -.44H.7V.44H0Z"/><rect class="mouth" x="-.6" y="-.44" width=".6" height=".88"/>`, [-1.9, -1.3, 1.9, 1.3])]));
  // The slot that one blows into.
  parts.push(part("hollow", [{ n: [-1, 0, 0], pts: ([[-0.5, 0.26], [0.5, 0.26], [0.5, 0.42], [-0.5, 0.42]] as const).map(([y, z]) => [-0.03, y, Z + z]) }], { key: "blow", cls: "blow" }));
  parts.push(cell("oct", "oct", [flatDecal([9.5, -3, Z + RT], `<text class="octmark" font-size="2.2">8va</text>`)]));
  ([[11.75, 0.46], [13.8, 0.57], [16.1, 0.5], [18.35, 0.51], [20.1, 0.65], [22.65, 0.6]] as const).forEach(([d, r], i) => {
    const hand = i < 3 ? -1 : 1;
    for (const [key, side] of [[`h${i}`, -hand], [`h${i}h`, hand]] as const) {
      // Each half in slices along the tube, that lie on its round.
      const slices = Array.from({ length: 6 }, (_, k) => {
        const [a, b] = [k, k + 1].map((j) => { const t = (j * Math.PI) / 12, y = side * r * Math.sin(t), w = r * Math.cos(t), z = Z + Math.sqrt((RT + 0.02) ** 2 - y * y); return [[BLADE + d - w, y, z], [BLADE + d + w, y, z]] as const; });
        return { n: norm([0, a![0][1] + b![0][1], a![0][2] + b![0][2] - 2 * Z]), pts: [a![0], a![1], b![1], b![0]] as Vec3[] };
      });
      parts.push(cell(key, "hole", [flatDecal([BLADE + d, 0, Z + RT], "", side < 0 ? [-0.87, -1.5, 0.87, 0] : [-0.87, 0, 0.87, 1.5])]), part("hollow", slices, { key, cls: "hole" }));
    }
  });
  return {
    kind: "whistle",
    parts: translate(parts, [2, 5, 0]),
    size: [END + 4, 10, Z + 2],
    // A closed hole has both its halves closed.
    light: (pitches) => (pitches.length ? fluteKeys(Math.max(...pitches)).flatMap((k) => (/^h\d$/.test(k) ? [`${k}h`, k] : k)) : []),
    pitchOf: flutePitch,
    // Where the hands go: the window and the six holes.
    focus: { min: [3, 2.5, Z - 2], max: [END + 2.5, 7.5, Z + 2] },
  };
}

export const whistles: Instrument = { kind: "whistle", programs: { 78: [72, 84] }, build: whistle, hold: downAhead, alone: 40 };
