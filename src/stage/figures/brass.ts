/** @file Stage figures: the brass. Made lying along +x, the mouthpiece's rim at the origin, what is up when it is played toward +z, the player's right hand toward +y. */
import { add, box, cross, decal, dot, lathe, norm, part, prism, rotate, scale, sidesOf, sub, thinned, translate, unionBox, type Face, type Part, type PartOptions, type Vec3 } from "../solids";
import { across, atAxis, axisVec, cell, loftRings, rev, ring3d, type Figure, type P2 } from "./common";
import type { Instrument } from "../instruments";
import { downFromTheLips, onTheLap, straightAhead } from "../hold";

// -----------------------------------------------------------------------------
// Which valves, and how far the slide
// -----------------------------------------------------------------------------

/**
 * A brass tube sounds the notes of one series; whatever lies between them is reached from the next one above
 * by making the tube longer, by `most` semitones: six with three valves or a slide. That rule gives the usual fingering of every note, if
 * the seventh of the series is left out, which is too low. Compared note by note (24 Dec 2026) with Yamaha's
 * charts for the trumpet, the trombone and the double horn, and with Micah Everett's for the tuba and the trombone
 * (University of Mississippi): tests/stage-brass.test.ts has them.
 */
const SERIES = [0, 12, 19, 24, 28, 31, 36, 38, 40, 43];
/** By how many semitones the tube is longer than when it sounds `root`, or null: nobody plays that note. */
function longer(pitch: number, root: number, series = SERIES, most = 6): number | null {
  const by = series.map((s) => root + s - pitch).find((d) => d >= 0) ?? 99;
  return by > most ? null : by;
}
/** The first valve makes it longer by two semitones, the second by one, the third by three. */
const VALVES = ["", "2", "1", "12", "23", "13", "123"];
/** With a fourth, by five, one also gets further down. */
const FOUR = ["", "2", "1", "12", "23", "4", "24", "124", "234", "134", "1234"];
const valves = (by: number | null, all = VALVES) => [...(all[by ?? 0] ?? "")].map((v) => `v${v}`);

/** The lowest note of a series is one that trumpets do not play, and its ninth would give the high C sharp and D the fingers of second choice. */
const TUBA = 22, TRUMPET = 46, SOUNDING = SERIES.filter((s) => s && s !== 38);

/** What a brass player's right hand and breath do for the highest of these pitches. */
const blown = (pitches: readonly number[], fingers: (pitch: number) => string[]) => (pitches.length ? ["blow", ...fingers(Math.max(...pitches))] : []);
/** What a valve plays when somebody presses it: the notes under the open one at `open`. The third goes with the second. */
const pressedAt = (open: number) => (key: string): number | null => ({ blow: open, v1: open - 2, v2: open - 1, v3: open - 4, v4: open - 5 })[key] ?? null;

// -----------------------------------------------------------------------------
// Bent brass
// -----------------------------------------------------------------------------

/** A tube through these corners, each rounded with the radius that stands behind it, as thick as `r0` where it begins and `r1` where it ends. */
export function tube(way: readonly (readonly [x: number, y: number, z: number, round?: number])[], r0: number, r1 = r0): Face[] {
  const at = way.map(([x, y, z]): Vec3 => [x, y, z]), rings: { c: Vec3; d: Vec3; far: number }[] = [];
  const ring = (c: Vec3, d: Vec3) => { const last = rings.at(-1), step = last ? Math.hypot(...sub(c, last.c)) : 0; if (!last || step > 1e-6) rings.push({ c, d, far: (last?.far ?? 0) + step }); };
  at.forEach((p, i) => {
    const a = norm(sub(p, at[i - 1] ?? sub(scale(p, 2), at[1]!))), b = norm(sub(at[i + 1] ?? add(p, a), p)), turns = dot(a, b), round = way[i]![3];
    if (!round) return ring(p, i ? a : b);
    const angle = Math.acos(turns), n = Math.max(2, Math.ceil((sidesOf(round, 12) * angle) / (2 * Math.PI))), aside = norm(sub(b, scale(a, turns))), from = sub(p, scale(a, round * Math.tan(angle / 2)));
    for (let k = 0; k <= n; k++) { const t = (angle * k) / n; ring(add(from, add(scale(a, round * Math.sin(t)), scale(aside, round * (1 - Math.cos(t))))), add(scale(a, Math.cos(t)), scale(aside, Math.sin(t)))); }
  });
  let [side] = across(rings[0]!.d);
  const all = rings.at(-1)!.far, n = sidesOf(Math.max(r0, r1));
  return loftRings(rings.map(({ c, d, far }) => { side = norm(sub(side, scale(d, dot(side, d)))); return ring3d(c, side, cross(d, side), r0 + ((r1 - r0) * far) / all, n); }), { caps: true });
}
/** Something turned, along x or z through (y, z) or (x, y): `[radius, place]` one after another. */
const turnedOf = (axis: "x" | "z", c: P2, profile: readonly P2[], creases: readonly number[] = []): Face[] => lathe(axis, c, profile, 6, creases);

/**
 * A bell along x or z, from `from` to its rim at `to`: as wide as `rim` there and quickly narrower behind it, as
 * all of them are, down to `least`. One sees into it as far as the dark.
 */
function bell(axis: "x" | "z", c: P2, from: number, to: number, rim: number, quick: number, least: number, opts: PartOptions = {}): Part[] {
  const wide = (d: number) => Math.max(least, rim * (1 + d / quick) ** -0.8), depth = rim * 0.75;
  const curve = (until: number, within = (_: number) => 0) => thinned(Array.from({ length: 41 }, (_, i): P2 => { const d = until * (i / 40) ** 2; return [wide(d) * (1 - 0.4 * within(d)) - 0.22 * Math.sign(within(1)), to - d]; }));
  // Inside it is narrower than the sheet is thick: the end of what is drawn there would be seen through the wall.
  const outer = curve(to - from).reverse(), inner = curve(depth, (d) => d / depth), dark = inner.at(-1)!;
  const around = Array.from({ length: 24 }, (_, i) => atAxis(axis, c, dark[0], i * 15, dark[1] + 0.1));
  return [
    part("bell", rev(axis, c, [[0, from], ...outer, ...inner, [0, dark[1]]], 6, [outer.length, outer.length + 1]), opts),
    part("hollow", [{ pts: around, n: axisVec(axis) }], opts),
  ];
}
const mouthpiece = (rim: number, long: number, shank: number): Part =>
  part("brass", turnedOf("x", [0, 0], [[rim * 0.7, 0.12], [rim * 0.86, 0], [rim, 0.14], [rim, 0.5], [rim * 0.8, long * 0.24], [shank * 1.15, long * 0.42]], [2, 3]), { key: "blow", cls: "blow" });

/** A valve that goes down along z: its casing, and the button on its stem. */
function piston(key: string, c: P2, r: number, foot: number, head: number, up: number): Part[] {
  return [
    part("brass", turnedOf("z", c, [[r * 0.94, head], [r * 0.94, head + 0.25], [0.32, head + 0.3], [0.32, head + up - 0.35], [r * 0.9, head + up - 0.3], [r * 0.9, head + up]], [1, 4]), { key, cls: "wkey", limb: key }),
    part("brass", turnedOf("z", c, [[r * 0.5, foot - 0.5], [r * 1.1, foot], [r * 1.1, foot + 1], [r, foot + 1.05], [r, head - 1.05], [r * 1.1, head - 1], [r * 1.1, head]], [1, 2, 3, 4, 5]), { key, cls: "wkey" }),
  ];
}

const figureOf = (kind: Figure["kind"], parts: Part[], rest: Pick<Figure, "light" | "pitchOf" | "moves"> & Partial<Figure>): Figure => {
  const { min, max } = unionBox(parts.map((p) => p.box));
  return { kind, parts, size: sub(max, min), held: [0, 0, 0], focus: { min, max }, ...rest };
};

// -----------------------------------------------------------------------------
// Trumpet
// -----------------------------------------------------------------------------

/**
 * The B flat trumpet (GM 56, 59 with a mute, and 61 for a section that is not a trombone's): 48 cm without its mouthpiece, bell 12.3 across,
 * three valves 2.4 apart. Places are measured in photographs from the side: Yamaha's guide to the instrument, and the YTR-8335LA on Wikipedia;
 * names from the parts list in Yamaha's manual. Behind the valves is a saddle for the left thumb, before them a ring for its third finger:
 * with these one pushes out the slides of the first and the third. The tubes are drawn a third thicker than they are, or they would be wires.
 */
export function trumpet(muted = false): Figure {
  const r = 0.82, low = -5.7, V = [21.3, 23.75, 26.2] as const, parts: Part[] = [];
  const pipe = (way: Parameters<typeof tube>[0], thick = r, opts: PartOptions = {}) => parts.push(part("brass", tube(way, thick), opts));
  const sleeve = (y: number, z: number, from: number, to: number, thick = r + 0.24) => parts.push(part("brass", turnedOf("x", [y, z], [[thick, from], [thick, to]])));
  parts.push(mouthpiece(1.4, 8, 0.62));
  // From the mouth past the valves on the right, round the tuning slide, and back into the third valve.
  pipe([[3, 0.05, 0], [16, 1.9, 0, 40], [43.7, 1.9, 0, low / -2], [43.7, 1.2, low, low / -2], [V[2], 0.75, low]]);
  sleeve(0.6, 0, 6, 8.4, r + 0.12); sleeve(1.9, 0, 32.5, 34); sleeve(0.97, low, 34, 35.5);
  // Out of the first valve to the left, past its slide, round behind, and forward into the bell.
  pipe([[V[0], -0.7, low], [18.6, -1.9, low, 2], [7.2, -1.9, low, 3.6], [7.2, -1.9, 1.9, 3.6], [14, -1.9, 1.9]]);
  parts.push(...bell("x", [-1.9, 1.9], 13.8, 55.5, 6.2, 2.9, r, { cls: "bell" }));
  // The saddle and the ring, each on its slide.
  pipe([[17.5, 0.2, -1.2], [17.5, 0.2, -3.65, 1.15], [19.9, 0.2, -3.65, 1.15], [19.9, 0.2, -1.2]], 0.22);
  pipe([[30.4, -0.95, -3.1], [31.4, -0.95, -3.1, 1], [31.4, -0.95, -1.1, 1], [29.4, -0.95, -1.1, 1], [29.4, -0.95, -3.1, 1], [30.4, -0.95, -3.1]], 0.22);
  for (const [i, x] of V.entries()) parts.push(...piston(`v${i + 1}`, [x, 0], 1.08, -8.8, 2.4, 2.1));
  // The slide of each valve: through it goes the air when the valve is down.
  const loop = (v: number, way: Parameters<typeof tube>[0]) => pipe(way, r, { key: `v${v}`, cls: "wkey" });
  loop(1, [[V[0], 0.2, -4.45], [13.7, 0.2, -4.45, 1.05], [13.7, 0.2, -6.55, 1.05], [V[0], 0.2, -6.55]]);
  loop(2, [[V[1], 0.8, -4.2], [V[1] - 1, 4.2, -4.7, 1.1], [V[1] - 1, 4.2, -6.9, 1.1], [V[1], 0.8, -6.4]]);
  loop(3, [[V[2], -0.95, -3.85], [39, -0.95, -3.85, 1.05], [39, -0.95, -5.95, 1.05], [V[2], -0.95, -5.95]]);
  // What holds the long tubes together, and the hook for the little finger.
  for (const x of [17, 37.4]) pipe([[x, 1.9, 0], [x, -1.9, 1.9]], 0.3);
  for (const x of [37.4, 40.2]) pipe([[x, 1.9, 0], [x, 1.1, low]], 0.3);
  pipe([[28.2, 1.9, 0.6], [28.2, 1.9, 2.5, 0.8], [30.4, 1.9, 2.5]], 0.24);
  // The keys that let the water out, of the tuning slide and of the third valve's.
  pipe([[42.8, 1.2, -4.85], [44, 1.2, -6.05]], 0.3);
  pipe([[42, 1.2, -6], [42.6, 1.2, -7.1, 0.4], [44.1, 1.2, -6.2, 1.5], [45.1, 1.2, -4.6, 2], [45.7, 1.2, -2.9]], 0.26);
  pipe([[39.3, -0.95, -5.2], [40.7, -0.95, -4.6], [40.9, -0.95, -3.2]], 0.2);
  if (muted) parts.push(part("lacquer", turnedOf("x", [-1.9, 1.9], [[1.6, 47], [4.1, 60.5], [3.7, 61.2]], [1])));
  return figureOf("trumpet", parts, { moves: { v1: [0, 0, -1.6], v2: [0, 0, -1.6], v3: [0, 0, -1.6] }, light: (pitches) => blown(pitches, (p) => valves(longer(p, TRUMPET, SOUNDING))), pitchOf: pressedAt(65) });
}

// -----------------------------------------------------------------------------
// Trombone
// -----------------------------------------------------------------------------

/** Whom one sees for a section (GM 61): trombones, if it goes below the trumpet's last note and not above the trombone's, else trumpets. */
export const brassOf = (low: number, high: number): "trumpet" | "trombone" => (low < 52 && high <= 77 ? "trombone" : "trumpet");

/** For the trombone the seventh of the series is of use, because a slide can stand a little short of its place. */
const SLIDING = [...SERIES, 33.69].sort((a, b) => a - b), TROMBONE = 34;
/** How far out the slide is for so many semitones, in cm: half of what a tube of 2.82 m needs to grow by. Taught are 7 inches for the third position and 23 for the seventh. */
const out = (by: number) => 141 * (2 ** (by / 12) - 1);
const position = (pitch: number) => longer(pitch, TROMBONE, SLIDING);

/**
 * The straight tenor trombone (GM 57): 119 cm with the slide in, bell 20.8 across, the seventh position 58 further out. Measured in the parts
 * picture of Yamaha's manual and in a photograph of the YSL-891Z on Wikipedia. The slide hangs down from the mouthpiece, a little to
 * the left; the bell lies across it, over the left shoulder. In the third position the hand is a little short of the bell, in the
 * fourth a hand's width beyond it.
 */
export function trombone(): Figure {
  const parts: Part[] = [], low = [-2.5, -8.4] as const, side = [-14, -5] as const, hand = 12, end = 83, r = 1.1, half = Math.hypot(...low) / 2;
  const pipe = (way: Parameters<typeof tube>[0], thick: number, to = thick, opts: PartOptions = {}) => parts.push(part("brass", tube(way, thick, to), opts));
  const sleeve = (at: P2, thick: number, from: number, to: number) => parts.push(part("brass", turnedOf("x", at, [[thick, from], [thick, to]])));
  const slide: PartOptions = { key: "slide", cls: "wkey", limb: "slide" };
  parts.push(mouthpiece(1.75, 9, 0.7));
  // What stays: two tubes with a bar between them, and on the lower one the way back over the shoulder.
  pipe([[3.6, 0, 0], [78, 0, 0]], 0.62);
  pipe([[8, ...low], [78, ...low]], 0.62);
  for (const at of [[0, 0], low] as const) parts.push(part("brass", turnedOf("x", at, [[1.05, 6], [1.3, 6.4], [1.3, 11.6], [1.05, 11.9]], [1, 2])));
  pipe([[8, 0, 0], [8, ...low]], 0.4);
  pipe([[7, ...low], [-34, ...low, 5.9], [-34, ...side, 5.9], [-21, ...side]], 0.9, 1.25);
  sleeve(low, 1.2, -1.5, 4.5); sleeve(low, 1.25, -22.5, -20.5); sleeve(side, 1.5, -22.5, -20.5);
  parts.push(...bell("x", side, -21, 33, 10.4, 4, 1.25, { cls: "bell" }));
  // Two bars from there to the bell, by the first of which the left hand carries it, and a third with a weight on it.
  for (const x of [2, -18.5, -28]) pipe([[x, ...low], [x, ...side]], 0.4);
  pipe([[-28, -8.39, -7.18], [-28, -8.11, -6.22]], 2);
  // What the hand takes along: the slide, at its foot the key for the water, and a stub to set it down on.
  pipe([[hand, 0, 0], [end, 0, 0, half], [end, ...low, half], [hand, ...low]], r, r, slide);
  pipe([[hand + 1.2, 0, 0], [hand + 1.2, ...low]], 0.55, 0.55, slide);
  pipe([[end + 0.8, low[0] / 2, low[1] / 2], [end + 1.9, low[0] / 2, low[1] / 2]], 0.6, 0.6, slide);
  pipe([[1.4, 1.04], [2.4, 1.2], [5, 1.14], [8.2, 1.21]].map(([back, down]) => [end - back!, low[0] * down!, low[1] * down!] as const), 0.28, 0.28, slide);
  // Where the hand is in each position: that is what one presses.
  const far = [0, 1, 2, 3, 4, 5, 6].map(out), down: Vec3 = [0, low[0] / (2 * half), low[1] / (2 * half)];
  far.forEach((x, i) => parts.push(cell(`p${i + 1}`, "wkey", [decal([hand + 1.2 + x, low[0] / 2, low[1] / 2], [1, 0, 0], down, "", [((far[i - 1] ?? -8) - x) / 2, -half - 2, ((far[i + 1] ?? 70) - x) / 2, half + 2])])));
  return figureOf("trombone", parts, {
    moves: { slide: [1, 0, 0] }, slide: { at: (pitch) => { const by = position(pitch); return by === null ? null : out(by); }, end: [end + 1.9, ...low] },
    light: (pitches) => blown(pitches, (p) => { const by = position(p); return by === null ? [] : ["slide", `p${Math.ceil(by) + 1}`]; }),
    pitchOf: (key) => (/^p\d$/.test(key) ? 54 - Number(key[1]) : key === "blow" ? 58 : null),
  });
}

// -----------------------------------------------------------------------------
// Tuba
// -----------------------------------------------------------------------------

/**
 * The B flat bass tuba with four valves that are pressed from above (GM 58): 95 cm high, bell 40 across, everything a little
 * wider than what comes before it, for five and a half metres. Read off photographs of Yamaha's YBB-321, from the front on Wikimedia Commons,
 * from behind and close by at Thomann, and made a little smaller. It is made as from the front, the bell's middle at (0, 0), and then turned:
 * somebody who plays has the bell at the right of their face and the valves in front of them, the first beside the bell, where the air comes in.
 */
export function tuba(): Figure {
  const V = [-13.6, -17, -20.4, -23.8] as const, y = 4.4, lips: Vec3 = [16, -0.5, 53], turn = -135;
  const made: Part[] = [], pipe = (way: Parameters<typeof tube>[0], thick: number, to = thick, opts: PartOptions = {}) => made.push(part("brass", tube(way, thick, to), opts));
  made.push(...bell("z", [0, 0], 20.5, 95, 20, 13.3, 4.8, { cls: "bell" }));
  // Down from the bell, round, up, over the top, and down again, ever thinner.
  pipe([[0, 0, 20.8], [0, 0, 4.8, 15.5], [-31, 0, 4.8, 15.5], [-31, 0, 81, 10.2], [-10.6, 0, 81, 10.2], [-10.6, 0, 26]], 4.8, 1.7);
  // Once more, and behind the valves down into the tuning slide, the largest thing that whoever plays has before them; and into the last valve.
  pipe([[-10.6, 0, 27], [-10.6, 0, 15, 7], [-26, 0.5, 15, 7], [-26, 1, 72, 5.4], [-14.7, 1, 72, 5.4], [-14.7, 1, 21.5, 4.05], [-22.8, 1, 21.5, 4.05], [-22.8, 1, 50, 1.6], [V[3], y, 50]], 1.7, 1.25);
  for (const x of [-14.7, -22.8]) made.push(part("brass", turnedOf("z", [x, 1], [[1.6, 33], [1.6, 36]])));
  pipe([[-14.7, 1, 28.5], [-22.8, 1, 28.5]], 0.4);
  // The valves, and before them their slides: that of the second is short.
  ([[-14, -10.4, 30], [-18.15, -15.85, 40], [-22.5, -20.1, 28], [-27.6, -24.45, 28]] as const).forEach(([a, b, foot], i) => {
    const key = `v${i + 1}`, x = V[i]!, round = (b - a) / 2, front = 7.1;
    made.push(...piston(key, [x, y], 1.54, 44, 57, 5));
    pipe([[x - 0.6, y, 49.5], [a, front, 49.5, 1.3], [a, front, foot, round], [b, front, foot, round], [b, front, 49.5, 1.3], [x + 0.6, y, 49.5]], 0.9, 0.9, { key });
  });
  for (const z of [38, 66]) for (const [a, b] of [[-31, -26], [-10.6, 0]] as const) pipe([[a, 0, z], [b, 0, z]], 0.5);
  const spin = (p: Vec3): Vec3 => sub(rotate([{ pts: [p], n: p }], "z", turn, lips)[0]!.pts[0]!, lips);
  const parts = translate(made.map((p) => part(p.mat, rotate(p.faces, "z", turn, lips), p)), scale(lips, -1));
  // From the lips straight ahead, and around the bell to the first valve. It lights with the mouthpiece, for every note goes through it,
  // and with no valve down one would hardly see that a tuba plays. Not so the others: a trumpet's crosses the valves, and one could no longer
  // read which are down; a horn's levers and a trombone's slide say enough.
  parts.push(mouthpiece(2, 10, 0.85), part("brass", tube([[4.2, 0, 0], [13.5, 0, 0, 4], [...spin([-9, 9, 53]), 3], spin([V[0], y + 1, 53])], 0.8, 1.35), { key: "blow", cls: "blow" }));
  const down: Vec3 = [0, 0, -3.8];
  return figureOf("tuba", parts, { moves: { v1: down, v2: down, v3: down, v4: down }, light: (pitches) => blown(pitches, (p) => valves(longer(p, TUBA, SERIES, 10), FOUR)), pitchOf: pressedAt(41) });
}

// -----------------------------------------------------------------------------
// Horn
// -----------------------------------------------------------------------------

/**
 * A double horn is two: one in F, and one in B flat a fourth higher, which the left thumb turns to. The usual
 * choice is the first up to the written G in the middle of the staff, the second from there on, and in the
 * very depth, where the first has nothing. Of the second's series two more are out of tune, and left alone.
 * A valve lengthens whichever sounds by its own slide: `f1` in front, or `b1` behind it.
 */
function horned(pitch: number): string[] {
  const written = pitch + 7, second = written < 42 || written > 67, by = second ? longer(written, 41, [0, 31, 36, 38, 43]) : longer(written, 36);
  return by === null ? [] : [...(second ? ["v4"] : []), ...valves(by).flatMap((v) => [v, (second ? "b" : "f") + v[1]])];
}

/**
 * The double horn (GM 60): 57 cm from the mouthpiece to the edge of the bell, the bell 31 across, the ring 29. Read off a photograph of
 * Yamaha's YHR-667V on Wikimedia Commons, seen from the side of its levers: `a` to the right and `b` up from the middle of the ring; what is
 * what is named in Brian Weidner's "Brass Techniques and Pedagogy". The left hand is on the levers, its thumb inside the ring, its
 * little finger in the hook; the right hand is in the bell, which looks back past the hip. Inferred: which way the thumb pushes
 * (its plate stands across its rod), and where the tubes go under the bell. Left out: what else the horn in F has of tube, and its tuning slides.
 */
export function horn(): Figure {
  const parts: Part[] = [], at = (a: number, b: number, up: number): Vec3 => [20.7 - b, 14 - a, up];
  type Corner = readonly [a: number, b: number, up: number, round?: number];
  const pipe = (way: readonly Corner[], r0: number, r1 = r0, opts: PartOptions = {}) => parts.push(part("brass", tube(way.map(([a, b, up, round]) => [...at(a, b, up), round] as const), r0, r1), opts));
  parts.push(mouthpiece(1.35, 8, 0.6));
  // Once round the ring, under the bell, through the tuning slide and into the first valve.
  pipe([[14, 17.4, 0], [14.3, -14.3, -1, 14.3], [-14.3, -14.3, -2.4, 14], [-14.3, 14.3, -1.8, 14], [5.2, 14.3, -1.7, 2.4], [5.2, 10, -1.7, 1.8], [-3.6, 10, -1.7, 1.05], [-3.6, 7.9, -1.7, 1.05], [6.5, 7.9, -1.5, 1], [6.5, 6, -1.5]], 0.62, 0.8);
  // Out of the fourth, under the bell too, round once more, wider and wider, and into the bell.
  pipe([[6.5, -6, -1.3], [6.5, -12.2, -1.6, 4], [-12.6, -12.2, -2, 11.4], [-12.6, 12.8, 1.2, 12.6], [13.2, 12.8, 1.6, 12.8], [13.2, -1, 1.6]], 0.7, 1.2);
  pipe([[13.2, -1, 1.6], [13.2, -14.8, 1.5, 12.6], [-5.9, -14.8, 1.5, 8], [-9.1, -12.6, 1.5]], 1.2, 2.7);
  const deg = 125, from = at(-8.9, -12.75, 1.5);
  parts.push(...bell("x", [0, 0], 0, 27, 15.5, 3.6, 2.7, { cls: "bell" }).map((p) => translate([part(p.mat, rotate(p.faces, "z", deg, [0, 0, 0]), p)], from)[0]!));
  // The slides of the first three, by a tone, a semitone and three: in front those of the horn in F, behind them the shorter ones of the horn in B flat.
  const slide = (key: string, up: number, way: readonly (readonly [a: number, b: number, round?: number])[]) => pipe(way.map(([a, b, round]) => [a, b, up, round]), 0.5, 0.5, { key });
  slide("f1", 1, [[5.6, 5.95], [-3.4, 5.95, 1.2], [-3.4, 9, 2.4], [-8.3, 9, 2.4], [-8.3, 4.45, 2], [5.6, 4.45]]);
  slide("f3", 1, [[5.6, -1.05], [-8.4, -1.05, 3.6], [-8.4, -9.2, 3.6], [1.8, -9.2, 1.45], [1.8, -6.2, 1.45], [-6.3, -6.2, 1.8], [-6.3, -2.55, 1.8], [5.6, -2.55]]);
  slide("b3", -1.6, [[5.6, -1.05], [-9.4, -1.05, 2.4], [-9.4, -7, 0.74], [-7.9, -7, 0.74], [-7.9, -2.55, 0.9], [5.6, -2.55]]);
  for (const [key, up, b, a] of [["f2", 1, 1.7, -4], ["b1", -1.6, 5.2, -8], ["b2", -1.6, 1.7, -2]] as const) slide(key, up, [[5.6, b + 0.75], [a, b + 0.75, 0.74], [a, b - 0.75, 0.74], [5.6, b - 0.75]]);
  // Four that turn. The fingers' levers turn on a rod and lie over the edge of the ring, with room to go down; the thumb's stands inside it, beside the first, and reaches the fourth from below.
  const keyed = (v: number, limb?: string): PartOptions => ({ key: `v${v}`, cls: "wkey", limb }), thumb = keyed(4, "v4");
  [1.6, -0.4, -2.4].forEach((b, i) => {
    const x = 20.7 - b, round = Array.from({ length: 13 }, (_, k): P2 => { const t = (1 - k / 6) * 1.85; return [x + Math.sin(t), 1 - Math.cos(t)]; });
    parts.push(part("brass", prism([[x - 0.4, 5.2], [x + 0.4, 5.2], ...round], "z", 4.25, 4.65, true), keyed(i + 1, `v${i + 1}`)));
  });
  parts.push(part("brass", rotate(box(16.9, 2.7, -0.6, 17.3, 4.6, 2), "y", 20, at(10.4, 3.6, 0.7)), thumb));
  pipe([[10.5, 3.5, 0.6], [10.2, -6, 0.6, 0.8], [7.4, -5.6, 0.6]], 0.3, 0.3, thumb);
  [5.2, 1.7, -1.8, -5.3].forEach((b, i) => {
    const opts = keyed(i + 1);
    parts.push(part("brass", turnedOf("z", [20.7 - b, 7.5], [[1.55, -2.5], [1.7, -2.4], [1.7, 1.9], [1.3, 2.1], [1.3, 2.3]], [1, 2, 3]), opts));
    if (i < 3) pipe([[9.2, b - 0.7, 3.6], [7.7, b - 0.7, 1.2]], 0.3, 0.3, opts);
  });
  parts.push(part("brass", turnedOf("x", [4.8, 3.75], [[0.5, 15.6], [0.5, 24.4]])));
  // The hook for the little finger.
  pipe([[13, -5.9, 2.4], [13, -5.9, 5.4, 1.1], [15.3, -5.9, 5.4, 1.1], [15.3, -5.9, 4]], 0.34);
  const down: Vec3 = [0, 0, -1.25], press: Record<string, number> = { blow: 60, v1: 58, v2: 59, v3: 49, v4: 65, f1: 58, f2: 59, f3: 49, b1: 63, b2: 64, b3: 61 };
  return figureOf("horn", parts, { moves: { v1: down, v2: down, v3: down, v4: [0.9, 0, 0] }, light: (pitches) => blown(pitches, horned), pitchOf: (key) => press[key] ?? null });
}

// Whoever points at us is a ring. Trumpets and trombones turn aside, as far as shows how long they are; a tuba and a horn show the side of their valves.
export const brass: Instrument[] = [
  { kind: "trumpet", programs: { 56: [62, 74], 59: [62, 74], 61: [62, 74] }, build: trumpet, from: (p) => [p.program === 59], hold: straightAhead(-7), alone: 58, turns: (u) => (u <= 0 ? 54 : -54) },
  { kind: "trombone", programs: { 57: [46, 58] }, build: trombone, hold: straightAhead(-11), alone: 38, turns: (u) => (u <= 0 ? 46 : -46) },
  { kind: "tuba", programs: { 58: [34, 46] }, build: tuba, hold: onTheLap, sits: true, stands: 4, alone: -36, turns: (u) => (u <= 0 ? -12 : -38) },
  { kind: "horn", programs: { 60: [53, 65] }, build: horn, hold: downFromTheLips, alone: 44, turns: (u) => 44 - 12 * u },
];
