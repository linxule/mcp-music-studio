/** @file Stage figures: the brass. Made lying along +x, the mouthpiece's rim at the origin, what is up when it is played toward +z, the player's right hand toward +y. */
import { add, box, cross, decal, dot, lathe, norm, part, rotate, scale, sidesOf, sub, thinned, translate, unionBox, type Face, type Part, type PartOptions, type Vec3 } from "../solids";
import { across, atAxis, axisVec, cell, loftRings, rev, ring3d, type Figure, type P2 } from "./common";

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

/** The lowest note of a series is one that trumpets do not play. */
const TUBA = 22, TRUMPET = 46, SOUNDING = SERIES.slice(1);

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
 * The B flat trumpet (GM 56, 59 with a mute, and 61 for the section): 48 cm without its mouthpiece, bell 12.3 across, three
 * valves 2.26 apart. Its proportions are Yamaha's own drawing's (trumpet fingering chart, 2021). The tubes are drawn
 * a third thicker than they are, or they would be wires.
 */
export function trumpet(muted = false): Figure {
  const r = 0.82, low = -4.9, V = [21.3, 23.75, 26.2] as const, parts: Part[] = [];
  const pipe = (way: Parameters<typeof tube>[0], thick = r) => parts.push(part("brass", tube(way, thick)));
  const sleeve = (y: number, z: number, from: number, to: number, thick = r + 0.24) => parts.push(part("brass", turnedOf("x", [y, z], [[thick, from], [thick, to]])));
  parts.push(mouthpiece(1.4, 8, 0.62));
  // From the mouth past the valves on the right, round the tuning slide, and back into the third valve.
  pipe([[3, 0.05, 0], [16, 1.9, 0, 40], [43.7, 1.9, 0, low / -2], [43.7, 1.2, low, low / -2], [V[2], 0.4, low]]);
  sleeve(0.6, 0, 6, 8.4, r + 0.12); sleeve(1.9, 0, 32.5, 34); sleeve(1.25, low, 34, 35.5);
  // Out of the first valve to the left, round behind, and forward into the bell.
  pipe([[V[0], -0.4, low], [7.2, -1.2, low, 3.4], [7.2, -1.9, 1.9, 3.4], [14, -1.9, 1.9]]);
  parts.push(...bell("x", [-1.9, 1.9], 13.8, 55.5, 6.2, 2.9, r, { cls: "bell" }));
  // The slides of the first, the third and the second valve.
  pipe([[V[0], -0.3, -1.4], [15, -0.3, -1.4, 0.95], [15, -0.3, -3.3, 0.95], [V[0], -0.3, -3.3]], 0.62);
  pipe([[V[2], -0.5, -1.2], [36.5, -0.5, -1.2, 1.05], [36.5, -0.5, -3.3, 1.05], [V[2], -0.5, -3.3]], 0.66);
  parts.push(part("brass", tube([[V[1], 0.8, -2.4], [V[1], 4.2, -2.4]], 0.7)));
  for (const [i, x] of V.entries()) parts.push(...piston(`v${i + 1}`, [x, 0], 1.08, -8.8, 2.4, 2.1));
  // What holds the two long tubes together, and the hook for the little finger.
  for (const x of [17, 38]) parts.push(part("brass", tube([[x, 1.9, 0], [x, -1.9, 1.9]], 0.3)));
  parts.push(part("brass", tube([[28.2, 1.9, 0.6], [28.2, 1.9, 2.5, 0.8], [30.4, 1.9, 2.5]], 0.24)));
  if (muted) parts.push(part("lacquer", turnedOf("x", [-1.9, 1.9], [[1.6, 47], [4.1, 60.5], [3.7, 61.2]], [1])));
  return figureOf("trumpet", parts, { moves: { v1: [0, 0, -1.6], v2: [0, 0, -1.6], v3: [0, 0, -1.6] }, light: (pitches) => blown(pitches, (p) => valves(longer(p, TRUMPET, SOUNDING))), pitchOf: pressedAt(65) });
}

// -----------------------------------------------------------------------------
// Trombone
// -----------------------------------------------------------------------------

/** For the trombone the seventh of the series is of use, because a slide can stand a little short of its place. */
const SLIDING = [...SERIES, 33.69].sort((a, b) => a - b), TROMBONE = 34;
/** How far out the slide is for so many semitones, in cm: half of what a tube as long as the sound of the low B flat (2.94 m) needs to grow by. */
const out = (by: number) => 147 * (2 ** (by / 12) - 1);
const position = (pitch: number) => longer(pitch, TROMBONE, SLIDING);

/**
 * The tenor trombone (GM 57): 115 cm with the slide in, bell 20.8 across, the seventh position 61 further out. The slide
 * hangs down from the mouthpiece, a little to the left; the bell lies across it, over the left shoulder. In the third position the hand
 * is a little short of the bell, in the fourth a little beyond it.
 */
export function trombone(): Figure {
  const parts: Part[] = [], low = [-2.5, -8.4] as const, side = [-14, -5] as const, hand = 12, end = 87, r = 0.95, half = Math.hypot(...low) / 2;
  const pipe = (way: Parameters<typeof tube>[0], thick: number, to = thick, opts: PartOptions = {}) => parts.push(part("brass", tube(way, thick, to), opts));
  const slide: PartOptions = { key: "slide", cls: "wkey", limb: "slide" };
  parts.push(mouthpiece(1.75, 9, 0.7));
  // What stays: two tubes with a bar between them, and on the lower one the way back over the shoulder.
  pipe([[3.6, 0, 0], [82, 0, 0]], 0.62);
  pipe([[8, ...low], [82, ...low]], 0.62);
  for (const [y, z] of [[0, 0], low]) parts.push(part("brass", turnedOf("x", [y, z], [[1.05, 6], [1.3, 6.4], [1.3, 9.4], [1.05, 9.8]], [1, 2])));
  pipe([[8, 0, 0], [8, ...low]], 0.4);
  pipe([[7, ...low], [-28, ...low, 5.9], [-28, ...side, 5.9], [-17, ...side]], 0.9, 1.25);
  parts.push(part("brass", turnedOf("x", low, [[1.2, -4], [1.2, 1]])), part("brass", turnedOf("x", side, [[1.5, -18.5], [1.5, -16.5]])));
  pipe([[-9, ...low], [-9, ...side]], 0.4);
  parts.push(...bell("x", side, -17, 32, 10.4, 4, 1.25, { cls: "bell" }));
  // What the hand takes along.
  pipe([[hand, 0, 0], [end, 0, 0, half], [end, ...low, half], [hand, ...low]], r, r, slide);
  pipe([[hand + 1.2, 0, 0], [hand + 1.2, ...low]], 0.55, 0.55, slide);
  // Where the hand is in each position: that is what one presses.
  const far = [0, 1, 2, 3, 4, 5, 6].map(out), down: Vec3 = [0, low[0] / (2 * half), low[1] / (2 * half)];
  far.forEach((x, i) => parts.push(cell(`p${i + 1}`, "wkey", [decal([hand + 1.2 + x, low[0] / 2, low[1] / 2], [1, 0, 0], down, "", [((far[i - 1] ?? -8) - x) / 2, -half - 2, ((far[i + 1] ?? 70) - x) / 2, half + 2])])));
  return figureOf("trombone", parts, {
    moves: { slide: [1, 0, 0] }, slide: { at: (pitch) => { const by = position(pitch); return by === null ? null : out(by); }, end: [end, ...low] },
    light: (pitches) => blown(pitches, (p) => { const by = position(p); return by === null ? [] : ["slide", `p${Math.ceil(by) + 1}`]; }),
    pitchOf: (key) => (/^p\d$/.test(key) ? 54 - Number(key[1]) : key === "blow" ? 58 : null),
  });
}

// -----------------------------------------------------------------------------
// Tuba
// -----------------------------------------------------------------------------

/**
 * The B flat bass tuba with four valves that are pressed from above (GM 58): 95 cm high, bell 40 across, everything a little
 * wider than what comes before it, for five and a half metres. Read off a photograph of Yamaha's YBB-321, seen from the side of its valves.
 * It is made as in that photograph, the bell's middle at (0, 0), and then turned: somebody who plays has the bell at the left
 * of their face and the valves in front of them.
 */
export function tuba(): Figure {
  const V = [-23.8, -20.4, -17, -13.6] as const, r = 1.35, lips: Vec3 = [16, -0.5, 53], turn = -135;
  const made: Part[] = [], pipe = (way: Parameters<typeof tube>[0], thick = r, to = thick) => made.push(part("brass", tube(way, thick, to)));
  made.push(...bell("z", [0, 0], 20.5, 95, 20, 13.3, 4.8, { cls: "bell" }));
  // Down from the bell, round, up, over the top, and down again, ever thinner.
  pipe([[0, 0, 20.8], [0, 0, 4.8, 15.5], [-31, 0, 4.8, 15.5], [-31, 0, 81, 10.2], [-10.6, 0, 81, 10.2], [-10.6, 0, 26]], 4.8, 1.7);
  pipe([[-10.6, 0, 27], [-10.6, 0, 15, 7], [-26, 1, 15, 7], [-26, 1.6, 72, 5.4], [-15.4, 2.6, 72, 5.3], [-15.4, 4, 56]], 1.7, r);
  // The valves, and before them their slides.
  for (const [i, x] of V.entries()) made.push(...piston(`v${i + 1}`, [x, 4.4], 1.6, 29, 57, 5));
  pipe([[-23.8, 4.4, 51], [-27.6, 5.4, 51, 1.6], [-27.6, 5.4, 25, 1.5], [-24.4, 5.4, 25, 1.5], [-24.4, 5.4, 34]], 1.1);
  pipe([[-20.2, 7.1, 46], [-20.2, 7.1, 36, 1.5], [-17.1, 7.1, 36, 1.5], [-17.1, 7.1, 46]], 1.1);
  pipe([[-13.6, 4.4, 51], [-10, 5.4, 51, 1.6], [-10, 5.4, 21, 1.5], [-13.1, 5.4, 21, 1.5], [-13.1, 5.4, 36]], 1.1);
  for (const z of [38, 66]) pipe([[-31, 0, z], [0, 0, z]], 0.5);
  const spin = (p: Vec3): Vec3 => sub(rotate([{ pts: [p], n: p }], "z", turn, lips)[0]!.pts[0]!, lips);
  const parts = translate(made.map((p) => part(p.mat, rotate(p.faces, "z", turn, lips), p)), scale(lips, -1));
  // From the lips straight ahead, and around the bell to the first valve.
  parts.push(mouthpiece(2, 10, 0.85), part("brass", tube([[4.2, 0, 0], [13.5, 0, 0, 4], [...spin([-9, 9, 53]), 3], spin([-13.5, 5.4, 53])], 0.8, r)));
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
 */
function horned(pitch: number): string[] {
  const written = pitch + 7, second = written < 42 || written > 67, by = second ? longer(written, 41, [0, 31, 36, 38, 43]) : longer(written, 36);
  return by === null ? [] : [...(second ? ["v4"] : []), ...valves(by)];
}

/**
 * The double horn (GM 60): 57 cm from the mouthpiece to the edge of the bell, the bell 31 across, the ring 29. Read off a photograph of
 * Yamaha's YHR-667V, seen from the side of its levers: `a` to the right and `b` up from the middle of the ring. The left
 * hand is on the levers, the right hand in the bell, which looks back past the hip.
 */
export function horn(): Figure {
  const parts: Part[] = [], at = (a: number, b: number, up: number): Vec3 => [20.7 - b, 14 - a, up];
  type Corner = readonly [a: number, b: number, up: number, round?: number];
  const pipe = (way: readonly Corner[], r0: number, r1 = r0) => parts.push(part("brass", tube(way.map(([a, b, up, round]) => [...at(a, b, up), round] as const), r0, r1)));
  parts.push(mouthpiece(1.35, 8, 0.6));
  // Once round the ring and into the valves.
  pipe([[14, 17.4, 0], [14.3, -14.3, 0, 14.3], [-14.3, -14.3, -0.8, 14], [-14.3, 14.3, -1.6, 14], [6.5, 14, -1.6, 5], [6.5, 6, 0]], 0.62, 0.8);
  // Out of them behind the bell, round once more, wider and wider, and into the bell.
  pipe([[-13.2, -8.5, 0.6], [-13.2, 12.8, 1.2, 13], [12.8, 12.8, 1.5, 12.8], [13, -14.8, 1.5, 12.6], [-5.9, -14.8, 1.5, 8], [-9.1, -12.6, 1.5]], 0.7, 2.7);
  const deg = 125, from = at(-8.9, -12.75, 1.5);
  parts.push(...bell("x", [0, 0], 0, 27, 15.5, 3.6, 2.7, { cls: "bell" }).map((p) => translate([part(p.mat, rotate(p.faces, "z", deg, [0, 0, 0]), p)], from)[0]!));
  // The loops of the valves, long ones behind and short ones in front.
  pipe([[6.5, 9.4, -0.6], [-8.5, 9.4, -0.6, 3.1], [-8.5, 3, -0.6, 3.1], [5, 3, -0.6]], 0.6);
  pipe([[6.5, -7.6, -0.6], [-7, -7.6, -0.6, 2], [-7, -3.4, -0.6, 2], [5, -3.4, -0.6]], 0.6);
  for (const [b, a] of [[5.2, -5.5], [1.7, -8], [-1.8, -4]] as const) pipe([[5.6, b + 0.75, 1], [a, b + 0.75, 1, 0.74], [a, b - 0.75, 1, 0.74], [5.6, b - 0.75, 1]], 0.5);
  // Four that turn, and the levers that turn them: three for the fingers, the fourth for the thumb.
  ([[1, 5.2, 4.2], [2, 1.7, 1.9], [3, -1.8, -0.4], [4, -5.3, -5]] as const).forEach(([v, b, lever]) => {
    const key = `v${v}`, [x, y] = at(6.5, b, 0), [lx, ly] = at(v === 4 ? 10.6 : 12, lever, 0), long = v === 4 ? 1.5 : 2.4;
    parts.push(part("brass", box(lx - 0.95, ly - long, 3.1, lx + 0.95, ly + long, 3.5), { key, cls: "wkey", limb: key }));
    parts.push(part("brass", tube([[lx, ly + long, 3.2], [x, y - 0.4, 2.7]], 0.3), { key, cls: "wkey", limb: key }));
    parts.push(part("brass", turnedOf("z", [x, y], [[1.55, -1], [1.7, -0.9], [1.7, 1.9], [1.3, 2.1], [1.3, 2.3]], [1, 2, 3]), { key, cls: "wkey" }));
  });
  const down: Vec3 = [0, 0, -1.3], press: Record<string, number> = { blow: 60, v1: 58, v2: 59, v3: 49, v4: 65 };
  return figureOf("horn", parts, { moves: { v1: down, v2: down, v3: down, v4: down }, light: (pitches) => blown(pitches, horned), pitchOf: (key) => press[key] ?? null });
}
