/**
 * @file Stage figures: a piano accordion with 41 keys and 120 basses, its bellows half open.
 *
 * Measured on photographs of a Supreme, a Victoria and a Hohner Morino V 120 (Wikimedia Commons) against the makers' sizes:
 * Scandalli's Super VI is 48.5 high, 19.5 deep and closed 44 wide, 24 white keys of a Borsini are 48.5. Sixteen folds, as the
 * Supreme has. The grille is four slots, whatever a maker cuts there; the shoulder straps are left out.
 *
 * It is made lying on its back: x from the chin, where the low keys are, to the floor, y toward the right hand, z to the
 * audience. The left hand opens the bellows more above than below: its side turns about their lower end.
 *
 * What is lower than the keys is the left hand's. From the bellows outward its rows are thirds, roots, and major, minor, seventh
 * and diminished chords. Up a row it goes in fifths, C the tenth of twenty, and each row is a little nearer to the chin than the
 * one before (Wikimedia's 120-button Stradella chart; Wikibooks, "Accordion/Left hand"). A bass sounds in several octaves at
 * once: its button is every note of that name. What a player might take on the row of thirds is shown on the roots, too.
 */
import type { Instrument } from "../instruments";
import { laid, seat, seen, type Hold } from "../hold";
import { box, decal, norm, part, rotation, translate, unionBox, type Face, type Part, type PartOptions, type Vec3 } from "../solids";
import { across, cell, extrude, flatDecal, fold, isBlack, keyRange, loftRings, named, noteName, pBox, spin, stadium, type Figure, type P2 } from "./common";

/** A bellows of `n` folds: `at` is a place on it, so much of the way from its one end to its other; `edge` goes round it, so far in. */
export const folds = (n: number, edge: (into: number) => readonly P2[], at: (way: number, p: P2) => Vec3): Face[] =>
  loftRings(Array.from({ length: 2 * n + 1 }, (_, k) => edge(k % 2 ? 0 : 1.6).map((p) => at(k / (2 * n), p))), { hard: () => true });

/** A strap over the back of a hand, `over` as high, from 0 to `long`: its two edges, for a band as thick as this. */
export const strap = (long: number, over: number): P2[] =>
  [0.35, 0].flatMap((thick) => { const arc = Array.from({ length: 13 }, (_, i): P2 => [(long * i) / 12, thick + over * Math.sin((Math.PI * i) / 12) ** 0.7]); return thick ? arc : arc.reverse(); });

/** The name of a note on its button, whose top is there and looks `out`: it is read when the button sounds or comes next. */
export const label = (p: number, top: Vec3, out: Vec3): Part => { const [u, v] = across(out); return cell(`b${p}`, "cell", [decal(top, u, v, `<text class="fing" font-size="1.05">${noteName(p).slice(0, -1)}</text>`)]); };

/** What is made anywhere, on its own footprint. */
export function settled(parts: Part[], held: Vec3): Pick<Figure, "parts" | "size" | "held"> & { by: Vec3 } {
  const { min, max } = unionBox(parts.map((p) => p.box)), by: Vec3 = [-min[0], -min[1], -min[2]];
  return { by, parts: translate(parts, by), size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], held: [held[0] + by[0], held[1] + by[1], held[2] + by[2]] };
}

const LOW = 53, HIGH = 93;
/** Where the keys of an octave are, in white keys: a white one's side, a black one's middle. */
const KEYS = [0, 0.9, 1, 2.1, 2, 3, 3.86, 4, 5, 5, 6.14, 6];
const place = (p: number) => 14 * Math.floor(p / 12) - 62 + 2 * KEYS[p % 12]!;
/** How far the bellows are open: so wide below, and so many degrees. */
const BELOW = 6.7, FAN = 20;

/** A case as long as the keyboard, its ends rounded to the front and to the left: its outline from above, y and z. */
const body = (outline: readonly P2[]): Face[] =>
  loftRings([[-1, 2.2], [-0.4, 0.9], [0.8, 0], [47.2, 0], [48.4, 0.9], [49, 2.2]].map(([x, d]) => outline.map(([y, z]): Vec3 => [x!, y < -10 ? y + d! : y, z > 11 ? z - d! : z])), { caps: true });

/** A close-up shows the keys from `lo` to `hi`, or, if there are basses to play, all of it. */
export function accordion(lo?: number, hi = HIGH): Figure {
  const parts: Part[] = [], moves: Record<string, Vec3> = {};
  const put = (mat: string, faces: Face[], opts?: PartOptions) => parts.push(part(mat, faces, opts));
  // The right hand's side: a grille that slopes down to the switches and the keys. Its slots look into the dark.
  put("lacquer", body([[0, 0], [0, 19.5], [3.5, 19.5], [12.5, 15.5], [15, 11.6], [15, 0]]));
  put("bell", [-3.1, -1, 1.1, 3.2].map((s) => ({ n: norm([0.98, 0.4, 1]), pts: stadium(44, 1).map(([a, b]): Vec3 => [24 + a, 8.04 + (s + b) * 0.914, 17.58 - (s + b) * 0.406]) })));
  for (let i = 0; i < 11; i++) put("ebony", extrude([[12.2, 15], [15.4, 10.4], [16.2, 11.6], [13.4, 16.2]], "x", 7.6 + 3 * i, 10.2 + 3 * i));
  put("lacquer", extrude([[15, 3], [27.4, 3], [27.4, 6.4], [15, 7.4]], "x", -1, 49));
  for (const x of [-1, 48.1]) put("lacquer", box(x, 15, 7, x + 0.9, 27.4, 11));
  for (let p = LOW; p <= HIGH; p++) {
    const x = place(p), key = `k${p}`, name = noteName(p);
    parts.push(isBlack(p) ? pBox("ebony", x - 0.55, 15, 10.4, x + 0.55, 22.6, 11.6, { key })
      : pBox("ivory", x + 0.05, 15, 8.6, x + 1.95, 27, 10.4, { key, decals: [flatDecal([x + 1, 25.4, 10.4], named(p % 12 ? name[0]! : name))] }));
  }

  // The bellows, with the quiet lines of a page: from far away sixteen folds in ink are a grey blot.
  put("page", folds(16, (d) => [[49 - d / 2, 0.2 + d], [49 - d / 2, 19.3 - d], [d - 1, 19.3 - d], [d - 1, 0.2 + d]], (u, [x, z]) => rotation("z", FAN * u, [50, -BELOW * u, 0]).point([x, -BELOW * u, z])));

  // The left hand's side: a board that slopes away to the left, and the strap that the hand goes through.
  const { point, dir } = rotation("z", FAN, [50, -BELOW, 0]), S = Math.SQRT1_2, out: Vec3 = [0, -S, S];
  const left = (mat: string, faces: Face[], opts?: PartOptions) => put(mat, faces.map((f) => ({ ...f, pts: f.pts.map(point), n: dir(f.n) })), opts);
  const board = (x: number, down: number, up = 0): Vec3 => [x, -BELOW - 3.5 - (down + up) * S, 19.5 - (down - up) * S];
  left("lacquer", body([[-BELOW, 0], [-BELOW - 11, 0], [-BELOW - 11, 12], [-BELOW - 3.5, 19.5], [-BELOW, 19.5]]));
  left("ivory", [{ n: out, pts: [board(4, 0.7, 0.06), board(44, 0.7, 0.06), board(44, 9.9, 0.06), board(4, 9.9, 0.06)] }]);
  for (let row = 0; row < 6; row++) for (let i = 0; i < 20; i++) {
    // The twelve roots round C, each once.
    const p = row === 1 && i > 3 && i < 16 ? LOW - 12 + ((i * 7 + 4) % 12) : 0, key = `b${p}`, at = (up: number) => board(41.5 - 1.6 * i - 0.94 * row, 2 + 1.3 * row, up);
    left("page", spin(at(0), out, [[0.6, 0], [0.6, 0.7], [0.44, 0.95]], 6, [1]), p ? { key, limb: key } : {});
    if (p) { moves[key] = dir([0, 0.35, -0.35]); parts.push(label(p, point(at(0.6)), dir(out))); }
  }
  left("felt", extrude(strap(42, 3.4).map(([x, y]): P2 => [x + 3, -BELOW - 11 - y]), "z", 2.5, 8, (i) => i % 13 < 12));

  const { by, ...made } = settled(parts, [24, 6, 0]);
  return {
    kind: "accordion", ...made, moves, ...(lo ? { focus: { min: [place(lo) + by[0] - 1, by[1] + 14, 8], max: [place(hi) + by[0] + 3, by[1] + 28, 12] } } : {}),
    light: (pitches) => pitches.map((p) => (p < LOW ? `b${fold(p, LOW - 12, LOW - 1)}` : `k${fold(p, LOW, HIGH)}`)),
    pitchOf: (key) => (/^[kb]\d+$/.test(key) ? Number(key.slice(1)) : null),
  };
}

/** On its straps before the chest, its keys to the right hand, and as low as the thighs of whoever sits. */
const onTheChest: Hold = (figure, { sits }) => seen(figure, laid(figure.held!, [-2, -13, sits ? 86 : 112], norm([-0.16, 0, -1]), [0, -1, 0]), sits ? seat() : [], [figure.focus ? 0.2 : -0.2, 1, -0.2]);

export const accordions: Instrument = {
  kind: "accordion", programs: { 21: [48, 79] }, build: accordion, hold: onTheChest, together: true,
  from: ({ low, high }) => { const [lo, hi] = keyRange(low, high, 3); return low < LOW ? [] : [Math.max(LOW, lo), Math.min(HIGH, hi)]; },
  // Both hands are seen from a little to the left of whoever plays.
  alone: -20, turns: (u) => -18 - 10 * u,
};
