/**
 * @file Stage figures: the harpsichord, the celesta, and the upright piano of a honky-tonk, all three open, so that one sees what sounds.
 * Of each note the key lights (`k60`), and what it moves (`s60`): a jack and its string, a hammer and its bar, a hammer and its string.
 */
import { atTheKeys, type Hold } from "../hold";
import type { Instrument } from "../instruments";
import { box, decal, part, plate, prism, rod, rotate, rotation, translate, unionBox, type Face, type Part, type PartOptions, type Vec3 } from "../solids";
import { bez, closedSpline, extrude, f2, flatDecal, fold, insetPoly, isBlack, keyRange, lerpTable, loftZ, named, noteName, onFront, pLathe, rect2, smooth2, svgPath, type Figure, type P2, type Pt2 } from "./common";

/** The parts of something that is made of `mat` where nothing else is said. */
function workshop(mat: string) {
  const parts: Part[] = [], put = (faces: Face[], opts?: PartOptions, of = mat) => { parts.push(part(of, faces, opts)); };
  return { parts, put, beam: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, opts?: PartOptions, of?: string) => put(box(x0, y0, z0, x1, y1, z1), opts, of) };
}
type Shop = ReturnType<typeof workshop>;

/** Where a key is, in white keys from the lowest C there is: the black ones part C to E in fifths, and F to B in sevenths. */
const placeOf = (p: number) => 7 * Math.floor(p / 12) + [0, 0.9, 1, 2.1, 2, 3, 3 + 6 / 7, 4, 5, 5, 3 + 22 / 7, 6][p % 12]!;
/** Keys with their tops at `z`: how wide a white one is, how long both are, and what they are made of. Where each begins. */
function manual({ put, beam }: Shop, [lo, hi]: P2, x0: number, y0: number, z: number, w = 2.35, long = 15, short = 9.5, white = "ivory", black = "ebony", upper = false): (p: number) => number {
  const at = (p: number) => x0 + w * (placeOf(p) - placeOf(lo)), all = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i), key = (p: number) => (upper ? { key: `u${p}`, limb: `u${p}` } : { key: `k${p}` });
  // Between the keys it is dark.
  beam(x0, y0, z - 2.6, at(hi) + w, y0 + long - 0.3, z - 2.25, {}, "felt");
  for (const p of all) if (!isBlack(p)) beam(at(p) + 0.06, y0, z - 2.2, at(p) + w - 0.06, y0 + long, z, { ...key(p), decals: upper ? [] : [flatDecal([at(p) + w / 2, y0 + long - 1.7, z], named(p % 12 ? noteName(p)[0]! : noteName(p)))] }, white);
  for (const p of all) if (isBlack(p)) put(prism([[-0.27, 0], [0.27, 0], [0.21, 1.2], [-0.21, 1.2]].map(([a, b]): P2 => [at(p) + a! * w, z + b!]), "y", y0, y0 + short), key(p), black);
  return at;
}

/** What has been made about a keyboard, on its own footprint. Close by one sees the octaves that are `used`, from `y0`, `z0` to `y1`, `z1`. */
function keyed(kind: string, all: Part[], [lo, hi]: P2, at: (p: number) => number, used: P2, [y0, z0, y1, z1]: readonly [number, number, number, number], moves: Figure["moves"] = {}): Figure {
  const { min, max } = unionBox(all.map((p) => p.box)), [dx, dy] = [-min[0], -min[1]], a = Math.max(lo, Math.min(hi - 24, used[0])), b = Math.min(hi, Math.max(a + 24, used[1]));
  return {
    kind, moves, parts: translate(all, [dx, dy, 0]), size: [max[0] + dx, max[1] + dy, max[2]], focus: { min: [at(a) + dx - 3, y0 + dy, z0], max: [at(b) + dx + 5.5, y1 + dy, z1] },
    light: (pitches, { pressed = "" } = {}) => pitches.flatMap((p) => [`${pressed.startsWith("u") ? "u" : "k"}${fold(p, lo, hi)}`, `s${fold(p, lo, hi)}`]), pitchOf: (key) => (/^[ksu]\d+$/.test(key) ? Number(key.slice(1)) : null),
  };
}

/** For each note of a range. */
const each = ([lo, hi]: P2, make: (p: number, i: number) => void) => { for (let p = lo; p <= hi; p++) make(p, p - lo); };
/** A string, or whatever pulls or pushes: faint while it is still, and wide enough to be seen when it is red, from close by and from afar. */
const line = (...pts: Vec3[]) => ["wire w0 wh-flue", "wh-flue"].map((cls) => ({ cls, pts }));
/** A hammer's felt, `2 r` wide about `x`. `to`: where something is that is so far to the side of its nose, and so far behind it. */
const felt = (x: number, r: number, to: (aside: number, behind: number) => P2) =>
  extrude(closedSpline([[0, 0], [1.25, 1.1], [1.2, 2.5], [0.5, 4.3], [-0.5, 4.3], [-1.2, 2.5], [-1.25, 1.1]].map(([a, b]) => to(a!, b!))), "x", x - r, x + r, () => true);
const pedal = ({ put }: Shop, x: number, y: number) => put(extrude([[x - 1, y], [x + 1, y], [x + 1.7, y + 9], [x + 1.2, y + 11], [x - 1.2, y + 11], [x - 1.7, y + 9]], "z", 3.5, 4.5), {}, "brass");

// -----------------------------------------------------------------------------
// Harpsichord
// -----------------------------------------------------------------------------
/*
 * A French one, FF to f3 on two manuals, on a trestle. Its measures are Blanchet's of about 1740 (Yale: 232.4 long, 90.8 wide, 26 deep, the
 * cheek 63.8, an octave 15.9, the string of c2 34), the rest is from photographs of it and of Hyman's of 1977 after such ones (Zuckermann:
 * 237.5 × 91.4, 92.7 high): naturals of ebony, sharps with bone on them, then the pins, the jacks under their rail, strings straight back
 * from the keys, and the front of the lid folded behind it. No pedals. How long the strings between are, where they are plucked and
 * how far the manuals are apart is not settled. Walls, bottom and lid are drawn thicker than they are, or their lines would be lost
 * from afar. Of its three choirs the 8' of the lower manual is drawn, which is what is played here.
 */
const FF: P2 = [29, 89];
function harpsichord(...used: [number, number]): Figure {
  const shop = workshop("body"), { parts, put, beam } = shop, W = 90.8, L = 232.4, w = 15.9 / 7, BOT = 66, RIM = 93, T = 2.4, x0 = W / 2 - 18 * w, E = W - T;
  const at = manual(shop, FF, x0, -15.5, 74, w, 12, 8, "ebony", "ivory");
  manual(shop, FF, x0, -27.5, 80, w, 12, 8, "ebony", "ivory", true);
  const bent = smooth2([[W, -63.8], [80, -72], [70, -80.5], [62, -89.5], [54, -104], [46.5, -123], [38, -149], [30.7, -177], [22.6, -208]]), m = bent.length;
  const outside: Pt2[] = [[W, 0], ...bent, [0, -L], [0, 0]], inside = insetPoly(outside, T).slice(1, -1), within = (y: number): Pt2[] => [[T, y], [E, y], ...inside];
  // The walls, open at the front; the bottom; the soundboard, and before the jacks the block with the pins.
  put(extrude([...outside, [T, 0], ...[...inside].reverse(), [E, 0]], "z", BOT, RIM, (i) => (i > 0 && i < m) || (i > m + 4 && i < 2 * m + 4)), { decals: [decal([W, 0, RIM], [0, -1, 0], [0, 0, -1], `<rect class="gp-trim" x="4" y="4" width="55.8" height="19"/>`)] });
  put(extrude(within(0), "z", BOT, BOT + 2.4));
  const Z = RIM - 6, bridge: P2[] = []; let pins = "";
  each(FF, (p, i) => {
    const x = x0 + ((i + 0.5) * 36 * w) / 61, nut = -34 - i / 7.5, end = nut - Math.exp(lerpTable(p, [[29, 5.18], [36, 5.11], [48, 4.83], [60, 4.22], [72, 3.53], [84, 2.84], [89, 2.58]])), pin = -30.8 - (i % 2) * 1.6;
    bridge.push([x, end]); pins += `<circle class="g-dot" cx="${f2(x)}" cy="${pin}" r="0.4"/>`;
    beam(x - 0.5, -50.4, Z, x + 0.5, -49.6, RIM - 3, { key: `s${p}`, strokes: line([x, pin, Z + 1], [x, nut, Z + 1.4], [x, end, Z + 1.4], [x, end - 5, Z + 0.6]) }, "wood");
  });
  put(plate(within(-29).map(([a, b]) => [a, b, Z]), [0, 0, 1]), {
    decals: [flatDecal([0, 0, Z], `<path class="gp-bridge" d="${svgPath(bridge, false)}"/><path class="gp-bridge" d="M${T} -34L${E} -42.2"/><rect class="hole" x="${T}" y="-53" width="${W - 2 * T}" height="6"/><circle class="gp-hole" cx="36" cy="-92" r="4.5"/><circle class="rosette" cx="36" cy="-92" r="3.2"/>${pins}`)],
  }, "spruce");
  beam(T, -52.6, RIM - 3, E, -47.4, RIM - 1);
  // Round the keys: the slip, a board under the upper ones and one behind them, blocks at their ends.
  beam(T, -3.4, BOT + 2.4, E, -1.6, 72); beam(T, -16, BOT + 2.4, E, -15.6, 77.7);
  beam(T, -29, BOT + 2.4, E, -27.6, RIM - 1, { decals: [onFront(-27.6, `<path class="gp-trim" d="M${T} -87H${E}"/>`)] });
  for (const a of [T, W - x0 + 0.1]) for (const [y, z] of [[-15.5, 74.6], [-27.5, 80.6]] as const) beam(a, y, BOT + 2.4, a + x0 - T - 0.1, y + 12, z, {}, "ebony");
  // The lid on its spine, open to the right, and the stick from the cheek.
  const pivot: Vec3 = [0, 0, RIM], lid: Pt2[] = [[0, -52], [W, -52], ...bent, [0, -L]], up = rotation("y", -48, pivot), raised = (faces: Face[], opts?: PartOptions) => put(rotate(faces, "y", -48, pivot), opts);
  raised(extrude(lid, "z", RIM, RIM + 2.4, (i) => i > 1 && i < m + 1), { decals: [decal(pivot, [0, 1, 0], up.dir([1, 0, 0]), `<path class="gp-trim" d="${svgPath(insetPoly(lid, 5).map(([a, b]) => [b, a]))}"/>`)] });
  raised(box(0, -102, RIM + 2.5, W, -52, RIM + 4.9));
  put(rod([W - 0.8, -58, RIM], up.point([58, -58, RIM]), 0.6));
  // The trestle, and a bench.
  for (const [y, a, b] of [[-20, 13, W - 13], [-166, 7, 27]] as const) {
    beam(a - 3, y - 3, BOT - 5, b + 3, y + 3, BOT); beam(a - 2, y - 1.2, 17, b + 2, y + 1.2, 22.5);
    for (const [x, foot] of [[a, a - 2], [b, b + 2]] as const) put(loftZ(0, rect2(foot - 1.8, y - 1.8, foot + 1.8, y + 1.8), BOT - 5, rect2(x - 2.6, y - 2.6, x + 2.6, y + 2.6), [0, 1, 2, 3]));
  }
  put(prism([[44.2, -21.2], [46.6, -21.2], [18.2, -164.8], [15.8, -164.8]], "z", 17.6, 21.9));
  beam(13.4, 30, 45, 77.4, 62, 49, {}, "seat");
  for (const x of [17, 73.8]) for (const y of [34, 58]) beam(x - 1.8, y - 1.8, 0, x + 1.8, y + 1.8, 45);
  const moves: Record<string, Vec3> = {};
  each(FF, (p) => { moves[`u${p}`] = [0, 0, -0.7]; });
  return keyed("harpsichord", parts, FF, at, used, [-66, BOT, 2, 88], moves);
}

// -----------------------------------------------------------------------------
// Celesta
// -----------------------------------------------------------------------------
/*
 * Mustel's without its front, as Yamaha's guide to instruments shows it: under the keys two rows of steel bars, C and C sharp in the upper, D and
 * D sharp in the lower and so on, 2 to 3 wide, on boxes of wood that sound with them, and hammers of felt that fall on them from above.
 * One pedal. Five octaves that sound from C3 to C8 (written an octave lower), in a case about 100 wide, 60 deep and 110 high (Vienna Symphonic Library;
 * Schiedmayer's with as many keys is 123 with its handles, 59 and 108). How long the bars are and where the rows are is from the
 * photographs, and not settled. It has no stool, which would stand before the bars.
 */
const C3: P2 = [48, 108], ROWS = [50, 27];
function celesta(...used: [number, number]): Figure {
  const shop = workshop("wood"), { parts, put, beam } = shop, W = 102, S = 2.5, E = W - S, x0 = W / 2 - 18 * 2.35, at = manual(shop, C3, x0, 42, 75), step = (36 * 2.35) / 61, moves: Record<string, Vec3> = {};
  const side: Pt2[] = [[0, 2.5], [40, 2.5], [38.4, 12], ...bez([38.4, 12], [36, 40], [36, 56], [44, 62], 8), [60, 64], [60, 79], [44, 84], [27, 92], [0, 92]];
  for (const x of [0, E]) put(extrude(side, "x", x, x + S, (i) => i > 1 && i < 10));
  // The foot and what is behind; what the keys lie on, the slip before them and blocks at their ends.
  beam(-1.5, -1, 0, W + 1.5, 43, 2.5); beam(S, 36, 2.5, E, 37.4, 9); pedal(shop, W / 2, 37.4);
  beam(S, 0, 2.5, E, 1.5, 90.2, { decals: [28, 56, 82].map((z) => decal([W - 10, 0, z], [-1, 0, 0], [0, 0, -1], `<rect class="gp-trim" x="0" y="0" width="${W - 20}" height="20"/>`)) });
  beam(S, 14, 64, E, 57.4, 72.3); beam(S, 57.4, 64, E, 59, 74);
  for (const x of [S, W - x0 + 0.1]) beam(x, 42, 72.3, x + x0 - S - 0.1, 57.4, 76);
  // The board behind the keys, the top, and the lid, which stands open and holds the music.
  put(extrude([[42, 72.3], [42, 77], [26, 90.2], [24.4, 90.2], [40.6, 76]], "x", S, E)); beam(S, 1.5, 90.2, E, 27, 92);
  put(extrude([[25, 92], [26.6, 92], [19, 110], [17.4, 110]], "x", S, E));
  for (const B of ROWS) {
    // The boxes, deeper the lower the note; before them a rail, and one behind, from which the hammers come.
    const x = x0 - 1.4, boxes = [12.5, 9.5, 7.5, 6, 5, 4, 3.2].flatMap((deep, k): Pt2[] => [[x + k * 12.4, B - 0.6 - deep], [x + (k + 1) * 12.4, B - 0.6 - deep]]);
    put(extrude([[x, B - 0.6], ...boxes, [x + 86.8, B - 0.6]], "y", 14, 33)); beam(S, 33.6, B - 3.6, E, 35, B - 0.6); beam(S, 8, B - 0.6, E, 10.4, B + 3.6);
  }
  each(C3, (p, i) => {
    const B = ROWS[(i >> 1) % 2]!, x = x0 + 2 * step * ((i >> 1) + (i % 2)), from = x0 + (i + 0.5) * step, key = `s${p}`, k = 1 - i / 150, half = 1.34 - i / 180;
    moves[key] = [0, 0, -1.9];
    put(felt(x, 0.9 * k, (a, b) => [27 + a * k, B + 2.6 + b * k]), { key, limb: key, strokes: line([x, 27, B + 2.6 + 3.8 * k], [x, 10.5, B + 3]) }, "ivory");
    beam(x - half, 33 - 19 * k, B, x + half, 33, B + 0.6, { key, strokes: line([from, 9.2, B + 3.6], [from, 9.2, 64]) }, "silver");
  });
  return keyed("celesta", parts, C3, at, used, [26, 20, 60, 82], moves);
}

// -----------------------------------------------------------------------------
// Upright piano
// -----------------------------------------------------------------------------
/*
 * A tall one of the old make with its upper panel out, as large as Steinway's K-52: 132 high, 152.5 wide, 68 deep, 88 keys. What is in it is measured
 * from Highsmith's photograph of an open one, and Bullard's drawing of 1886: about 37 above the keys the hammers' line, a rail
 * on which they rest, 4.7 from the strings, a rod to each from the end of its key; above them the pins. The lowest strings lean to the right as they
 * go down, before the others, which lean to the left: 20, as in our grand, is not settled. The dampers are left out. No tacks: a honky-tonk piano is
 * out of tune, a tack piano has them in its hammers.
 */
const A0: P2 = [21, 108];
function upright(...used: [number, number]): Figure {
  const shop = workshop("wood"), { parts, put, beam } = shop, W = 152.5, S = 4, E = W - S, x0 = W / 2 - 26 * 2.35, at = manual(shop, A0, x0, 49.5, 68.2);
  const side: Pt2[] = [[0, 0], [36, 0], [36, 62], [68, 62], [68, 71], ...bez([68, 71], [67, 77], [52, 72], [45, 80], 6), ...bez([45, 80], [40, 86], [40, 90], [40, 96], 4), [40, 129.5], [0, 129.5]];
  for (const right of [0, 1]) {
    const x = right * E, foot = right ? W - 11 : 1;
    put(extrude(side, "x", x, x + S, (i) => i > 3 && i < 14));
    beam(right ? W - x0 + 0.1 : S, 49.5, 65.5, right ? E : x0 - 0.1, 64.9, 70); beam(foot, 36.1, 0, foot + 10, 67, 6);
    parts.push(pLathe("wood", "z", [foot + 5, 61], [[3.6, 6], [3.6, 9], [2.2, 11], [3.8, 34], [2.4, 53], [3.8, 56], [3.8, 62]], 14, [1, 5]));
  }
  // The lid; the lower panel, and the pedals under it; what the keys lie on, and what is before and behind them.
  beam(-2, -1, 129.5, W + 2, 42, 132); beam(S, 33, 0, E, 35.6, 8); for (const x of [-7, 0, 7]) pedal(shop, W / 2 + x, 35.6);
  beam(S, 33, 8, E, 35, 62, { decals: [onFront(35, [12, 79].map((x) => `<rect class="gp-trim" x="${x}" y="-55" width="61.5" height="41"/>`).join(""))] });
  beam(S, 28, 62, E, 67, 65.5); beam(S, 65, 65.5, E, 67, 67.6); beam(S, 47.4, 65.5, E, 49.2, 71);
  // Behind: posts between two beams, and the soundboard.
  beam(S, 0, 120, E, 20, 129.5); beam(S, 0, 0, E, 20, 10); beam(S, 12, 10, E, 13.4, 120, {}, "spruce");
  for (let k = 0; k < 5; k++) beam(S + k * 34.4, 0, 10, S + k * 34.4 + 6.9, 11, 120);
  // The rail that the hammers rest on, the one that carries them, and a board where the dampers would be.
  beam(S, 34, 98.6, E, 36, 101.6, {}, "felt"); beam(S, 30, 85.6, E, 35, 90); beam(S, 28, 65.5, E, 29.4, 96);
  let pins = "";
  each(A0, (p, i) => {
    const x = x0 + ((i + 0.5) * 52 * 2.35) / 88, bass = i < 20, pin = 116.6 + (i % 3) * 2.6, on = (y: number, z: number): Vec3 => [x + (bass ? -0.24 : 0.3 - (i - 20) / 224) * (z - 107), y, z], y = bass ? 24.4 : 23.2;
    pins += `<circle class="g-dot" cx="${f2(on(0, pin)[0])}" cy="${-pin}" r="0.5"/>`;
    // The felts by themselves and all alike: from afar what is small is drawn without its outline.
    put(felt(x, 0.48, (a, b) => [28.6 + b * 0.9, 107 + a * 0.9]), { key: `s${p}` }, "ivory");
    put([], { key: `s${p}`, strokes: [...line(on(21.4, pin), on(y, 112.6), on(y, 66)), ...line([x, 41, 65.5], [x, 36.6, 85.6]), ...line([x, 30.4, 90], [x, 32, 106.4])] });
  });
  put(plate([[S, 21, 62], [E, 21, 62], [E, 21, 127], [S, 21, 127]], [0, 1, 0]), { decals: [onFront(21, `<path class="gp-bridge" d="M${S} -112.6H${E}"/>${pins}`)] }, "iron");
  // A round stool on a turned foot.
  const x = W / 2, y = 98;
  parts.push(pLathe("seat", "z", [x, y], [[14, 46], [15, 47], [15, 49], [13.6, 50], [0, 50]], 22, [1, 2]), pLathe("wood", "z", [x, y], [[3.4, 9], [4.2, 13], [2, 17], [3.2, 27], [1.7, 36], [2.2, 43], [11, 45], [11, 46]], 14, [6]));
  for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) put(rod([x + a, y + b, 11], [x + a * 13.5, y + b * 13.5, 1.5], 1.8, 1.4));
  return keyed("upright", parts, A0, at, used, [24, 62, 68, 120]);
}

/** Whoever comes close looks into it, and not only at its keys; whoever plays it looks down on them. */
const opened = (down: number): Hold => (figure, how) => ({ ...atTheKeys(down)(figure, how), hands: atTheKeys(-0.95)(figure, how).near });
const asKeys = { from: (p: { low: number; high: number }) => keyRange(p.low, p.high, 4), together: true } as const, turns = (u: number) => (u <= 0 ? -38 : 36);
export const claviers: Instrument[] = [
  { kind: "harpsichord", programs: { 6: [48, 72] }, build: harpsichord, ...asKeys, hold: atTheKeys(-0.95), large: 20, stands: -2.9, alone: -62, turns: () => -46 },
  { kind: "celesta", programs: { 8: [60, 84] }, build: celesta, ...asKeys, hold: opened(-0.26), large: 24, stands: -2.5, alone: -24, turns },
  { kind: "upright", programs: { 3: [48, 72] }, build: upright, ...asKeys, hold: opened(-0.4), large: 24, stands: -2.8, alone: -30, turns },
];
