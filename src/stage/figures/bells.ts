/**
 * @file Stage figures: what hangs in a frame and is struck with a hammer, the tubular bells and the tinkle bell.
 *
 * Tubular bells: 18 tubes of 38 mm from C4 to F5, as an orchestra has them; if the part needs them, 20, up to G5 (Adams
 * BK3216), 25 from F3, or 29 from E♭3 to G5 (Vienna Symphonic Library). The naturals hang in front, the accidentals
 * behind and 18 cm higher. The longest is 155 cm, and as a tube's pitch goes with 1 / L², each semitone is a 24th of an
 * octave shorter: F5 is 0.61 of C4, as it is on the photograph of the whole instrument (Yamaha, "Anatomy of Chimes");
 * VSL's 75 cm for it are not. From there too: the box half-way up whose felts lie on the tubes until the right foot is on
 * the pedal, the rails, the cords, the feet. 81 x 71 x 177-181 cm (Yamaha YCH-7018). One strikes the edge of the cap.
 *
 * Tinkle bell: General MIDI does not say what that is. Here it is what the name says, a tintinnabulum: small bells on a
 * bar, struck with two hammers from below, as in the Hunterian Psalter (about 1170), on Perinetto da Benevento's fresco and
 * by David in Jean de Berry's psalter (1386). Malmark still sells handbells so, chromatic on a rack with two mallets; the
 * second bar, for the accidentals, is ours. Each is as wide as the handbell of that name. Measures are few: 14.4 cm for a
 * Whitechapel 18G (Wikimedia Commons), 9 for an 8C (ebells.co.uk), 5 for the highest (Canadian Encyclopedia), and one law
 * goes through all three. That 18G is G4 and 8C is C6 is not settled: English and American ringers name them differently.
 */
import { decal, part, rod, type Box3, type Decal, type Part, type Vec3 } from "../solids";
import { extrude, flatDecal, fold, isBlack, named, noteName, pBox, pCyl, pLathe, pRod, rev, smooth2, type Figure, type P2 } from "./common";
import type { Instrument, Struck } from "../instruments";
import { atTheKeys } from "../hold";

/**
 * A hammer with a head so long and so thick. A stick (../sticks.ts) lies 26° up, falls from above, and its hand is 28 cm
 * nearer to the player and 14 higher than its tip. These are held from below: so all of it is made as far above the tip as
 * brings the hand under the head, and swung from there it comes forward and down, onto an edge.
 */
function hammer(long: number, r: number, handle: number, at: (figure: Figure, key: string) => Vec3): Struck {
  const [sin, cos, up, out] = [0.59, 0.807, 0.4373, 0.8993], reach = (27.9 - (long / 2) * sin) / cos, over = 13.6 + reach * sin - (long / 2) * cos;
  /** So far toward the player and up from the tip, in the frame of a stick that lies 26° up. */
  const p = (y: number, z: number): Vec3 => [y * out + z * up, 0, z * out - y * up];
  return {
    most: 2, apart: 13, at: (figure, key) => { const [x, y, z] = at(figure, key); return [x, y, z - over - 1.5]; },
    with: () => [part("yarn", rod(p(0, over), p(long * sin, over + long * cos), r)), part("hickory", rod(p((long / 2) * sin, over + (long / 2) * cos), p(30, 12.1), handle))],
  };
}

/** How many naturals a key is from the lowest C there is; those of the black ones are halves. */
const place = (p: number) => Math.floor(p / 12) * 7 + [0, 0.5, 1, 1.5, 2, 3, 3.5, 4, 4.5, 5, 5.5, 6][p % 12]!;
/** Each is two parts: `k60` where it is struck and has its name, `s60` the rest of it, which rings. */
const rings = (parts: Part[], size: Vec3, lo: number, hi: number, focus: Box3): Figure =>
  ({ kind: "mallets", parts, size, focus, light: (pitches) => pitches.flatMap((p) => ["k", "s"].map((k) => k + fold(p, lo, hi))), pitchOf: (key) => (/^[ks]\d+$/.test(key) ? Number(key.slice(1)) : null) });
/** What is written on the white ones: each C says which it is. */
const called = (p: number) => (p % 12 ? noteName(p)[0]! : noteName(p));

export function chimes(lo: number, hi: number): Figure {
  const PITCH = 6.2, D = 71, mid = D / 2, R = 1.9, parts: Part[] = [], long = (p: number) => 155 * 2 ** ((60 - p) / 24);
  const top = long(lo) + 7, xOf = (p: number) => 9.5 + (place(p) - place(lo)) * PITCH, W = xOf(hi) + 9.5, holes: string[] = [], pins = [new Set<string>(), new Set<string>()];
  for (let p = lo; p <= hi; p++) {
    const x = xOf(p), black = isBlack(p), y = mid + (black ? -7 : 6), z = top + (black ? 18 : 0), rail = y - 3.4;
    const tube = (key: string, outline: P2[], creases: number[], decals?: Decal[]) => parts.push(part("silver", rev("z", [x, y], outline, 6, creases), { key: key + p, decals }));
    tube("k", [[R, z - 14], [R, z - 13], [R, z - 2.4], [R + 0.35, z - 2.4], [R + 0.35, z - 0.3], [R, z], [0, z]], [2, 3, 4, 5], isBlack(p) ? [] : [flatDecal([x, y, z], named(called(p)))]);
    tube("s", [[0, z - long(p)], [R, z - long(p)], [R, z - long(p) + 1], [R, z - 14]], [1]);
    const [from, to] = [x - PITCH / 2, x + PITCH / 2];
    parts.push(part("cord", [], { strokes: [{ cls: "mb-cord", pts: [[from, rail, z - 3], [x - R, y, z - 5], [x + R, y, z - 5], [to, rail, z - 3]] }] }));
    for (const pin of [from, to]) pins[Number(black)]!.add(`<circle class="mb-bolt" cx="${pin.toFixed(1)}" cy="0" r="0.5"/>`);
    holes.push(`<circle class="hole" cx="${x}" cy="${y}" r="${R + 0.5}"/>`);
  }
  // The damper: three plates, all the tubes go through them, the shortest too, and between them the felts.
  const box = (mat: string, z0: number, z1: number, by: number, decals: Decal[] = []) => parts.push(pBox(mat, 6, mid - 13 + by, z0, W - 6, mid + 13 - by, z1, { decals }));
  const at = Math.max(top * 0.54, ...parts.map(({ key, box }) => (key?.startsWith("s") ? box.min[2] + 1 : 0)));
  box("metal", at, at + 2, 0); box("felt", at + 2, at + 5, 1); box("metal", at + 5, at + 7, 0); box("felt", at + 7, at + 10, 1);
  box("metal", at + 10, at + 12, 0, [flatDecal([0, 0, at + 12], holes.join(""), [6, mid - 13, W - 6, mid + 13])]);
  // The rails, and at each end a column on its foot.
  for (const [y, z, row] of [[mid + 2.6, top - 3, 0], [mid - 10.4, top + 15, 1]] as const) parts.push(pBox("metal", 4, y - 1, z - 1.4, W - 4, y, z + 1.4, { decals: [decal([0, y, z], [1, 0, 0], [0, 0, -1], [...pins[row]!].join(""), [4, -1, W - 4, 1])] }));
  parts.push(pCyl("metal", "x", [mid, 17], 1.4, 1.4, 4, W - 4));
  const half: P2[] = [[2.6, 40], [4, 28], [12, 18], [29, 13.5]], foot = [...smooth2(half), [31, 10], [28, 9]] as P2[];
  const outline = [...foot, ...foot.slice().reverse().map(([y, z]): P2 => [-y, z])].map(([y, z]): P2 => [mid + y, z]);
  for (const x of [4, W - 4]) {
    parts.push(pCyl("metal", "z", [x, mid], R, R, 38, top + 1), part("metal", extrude(outline, "x", x - 2.4, x + 2.4, () => true)));
    parts.push(pRod("metal", [x, mid, top - 2], [x, mid - 11, top + 15], 1.5), pCyl("metal", "x", [mid - 11, top + 15], 2.7, 2.7, x - 2.6, x + 2.6), pBox("metal", x - 2.5, mid - 5, at - 1, x + 2.5, mid + 5, at + 13));
    for (const y of [6, D - 6]) parts.push(pCyl("metal", "z", [x, y], 1.2, 1.2, 6, 10), pCyl("ebony", "x", [y, 4.8], 4.8, 4.8, x - 1.4, x + 1.4));
  }
  // The pedal, for the right foot, and its rod.
  const heel: Vec3 = [W - 10, mid, 17], toe: Vec3 = [W - 27, D - 8, 4];
  parts.push(pRod("metal", heel, toe, 1.3), pLathe("metal", "z", [toe[0], toe[1]], [[5, 2.6], [5, 3.6], [0, 5.4]], 16, [1]), pRod("metal", [W - 14, mid + 6, 13.6], [W - 9, mid, at], 0.6));
  // From close by one sees what is struck, and over it so much that the heads of the hammers stay in the picture.
  return rings(parts, [W, D, top + 18], lo, hi, { min: [6, mid - 9, top - 14], max: [W - 6, mid + 9, top + 28] });
}

/** A bell from its lip to its crown: how wide, of its lip, and how high, of what it is wide there. */
const waist = smooth2([[1, 0.05], [0.8, 0.2], [0.64, 0.45], [0.58, 0.66], [0.46, 0.8], [0.2, 0.85], [0, 0.85]]);
const half = waist.findIndex(([, up]) => up > 0.44);
const wide = (p: number) => 9.2 * 2 ** (-0.037 * (p - 84));

export function tinkleBells(lo: number, hi: number): Figure {
  const D = 46, y = D / 2, parts: Part[] = [], edge = new Map<number, number>(), BAR = 118, upper = BAR + 11.5 + wide(lo) * 0.85;
  let x = 9;
  for (let p = lo; p <= hi; p++) if (!isBlack(p)) { edge.set(p, x); x += wide(p) + 1; }
  const W = x + 8;
  for (let p = lo; p <= hi; p++) {
    const d = wide(p), r = d / 2, black = isBlack(p), cx = black ? edge.get(p + 1)! - 0.5 : edge.get(p)! + r, bar = black ? upper : BAR, z = bar - 1.6 - d * 0.85, h = (k: number) => z + d * k;
    const bell = (key: string, outline: P2[], decals?: Decal[]) => parts.push(part("silver", rev("z", [cx, y], outline.map(([k, up]) => [k * r, h(up)]), 6, [2, 3]), { key: key + p, decals }));
    // Its name is on its own skirt: in front of it, it would be before the neighbour's for whoever walks round.
    bell("k", [[0, 0.04], [0.9, 0.04], [1, 0], ...waist.slice(0, half + 1)], [decal([cx, y, h(0.04)], [1, 0, 0], [0, -1, 0], `<circle class="hole" r="${r * 0.86}"/>`), ...(black ? [] : [decal([cx, y + r * 0.82, h(0.2)], [1, 0, 0], [0, 0, -1], `<text font-size="2.4">${called(p)}</text>`)])]);
    bell("s", waist.slice(half));
    parts.push(pBox("cord", cx - 0.8, y - 0.35, h(0.84), cx + 0.8, y + 0.35, bar + 0.1));
  }
  for (const z of [BAR, upper]) parts.push(pBox("wood", 3, y - 2, z, W - 3, y + 2, z + 4));
  parts.push(pBox("wood", 5.5, y - 1.5, 12, W - 5.5, y + 1.5, 17));
  for (const x0 of [0.5, W - 5.5]) parts.push(pBox("wood", x0, y - 2.5, 5, x0 + 5, y + 2.5, upper + 6), part("wood", extrude([[0, 0], [8, 0], [9, 1.5], [D - 9, 1.5], [D - 8, 0], [D, 0], [D, 3], [y + 5, 6.5], [y - 5, 6.5], [0, 3]], "x", x0 - 0.5, x0 + 5.5)));
  return rings(parts, [W, D, upper + 6], lo, hi, { min: [0, y - 6, BAR - 13], max: [W, y + 6, upper + 5] });
}

/** The front of the part's edge: the cap of a tube, the lip of a bell. */
const front = (up: number) => ({ parts }: Figure, key: string): Vec3 => { const { min, max } = parts.find((p) => p.key === key)!.box; return [(min[0] + max[0]) / 2, min[1] + max[0] - min[0] + (up ? -0.2 : 0.3), up ? max[2] : min[2] + 1.4]; };
const SETS = [[60, 77], [60, 79], [53, 77], [51, 79]] as const;
const beside = { large: 40, stands: -2.1, alone: -18, turns: (u: number) => (u <= 0 ? -30 : 30), together: true } as const;
export const bells: Instrument[] = [
  { ...beside, hold: atTheKeys(-0.8), kind: "chimes", programs: { 14: [60, 77] }, build: chimes, from: ({ low, high }) => SETS.find(([lo, hi]) => low >= lo && high <= hi) ?? SETS.at(-1)!, struck: hammer(11, 2, 0.8, front(1)) },
  { ...beside, hold: atTheKeys(-0.4), kind: "bells", programs: { 112: [72, 93] }, build: tinkleBells, struck: hammer(6, 1.3, 0.55, front(0)),
    // From C to C, two octaves, or three if the part needs them, and none lower than C4.
    from: ({ low, high }) => { const lo = Math.min(84, Math.max(60, 12 * Math.floor(low / 12))); return [lo, lo + (high > lo + 24 && lo < 84 ? 36 : 24)]; } },
];
