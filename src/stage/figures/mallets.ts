/**
 * @file Stage figures: what is struck with mallets and laid out like a keyboard. One table of makes: marimba,
 * xylophone, vibraphone, glockenspiel. In centimetres, the player at +y, the low bars at their left.
 *
 *   marimba       A2–C7 is the usual size, C2–C7 the large one (Wikipedia, "Marimba"). Bars: C2 58.7 long, C3 44.1, C4 36.7, C5 30.9,
 *                 C6 24, C7 19.5 (lafavre.us, "marimba bars": every bar of five octaves). His outer rails are straight but
 *                 for the bass, where they turn outward; ours do so at C3, and each bar is as long as its place between
 *                 them, 1.1 from his at the most. Width 8.0 at C2 to 4.1 (Yamaha YM-6100, 80 to 41 mm; Adams 67 to 40 from A2), 2 to 2.5 thick. The
 *                 accidentals lie 4 higher (Vienna Symphonic Library), and 1 over the naturals.
 *   xylophone     F4–C8, in most orchestras also C4–C8; 38 to 13.5 long (VSL), all 3.8 wide and 2.2 thick (Musser M50).
 *   vibraphone    F3–F6, the next size from C3 (VSL). Aluminium, 5.7 to 3.9 wide and 1.3 thick (Yamaha YV-3910), both rows
 *                 level, so that one damper bar under their inner ends stops both. The pedal takes it down. The length of the
 *                 bars is worked out from the frame of a Musser M55, 76 deep in the bass and 39 in the treble. A motor
 *                 at the treble end turns the discs in the mouths of the tubes; often it is off, and here they stand still.
 *   glockenspiel  G5–C8, also C5–C8. Steel, 3.1 wide and 0.8 thick (Yamaha YG-1210), in a flat case, 81 long, 53 deep in the bass and 28
 *                 in the treble (Musser M645), which gives the length of its bars. Each has one screw through it at its outer
 *                 node, and insulated pins beside it at the inner one (M645's parts list and photograph). No tubes. The stand is ours.
 *
 * All: a bar rests at 0.224 of its length from either end, where it does not swing, on a cord between posts.
 * Its lower edge is hollowed out between them. Under it is a tube a quarter of its wave long, less 0.61 of
 * the tube's radius (c = 343 m/s). What would reach the floor is bent upward again, as Yamaha's are. Bars at 88 above the floor.
 */
import { decal, part, prism, rod, rotate, thinned, box, type Face, type Part, type Vec3 } from "../solids";
import { bez, extrude, flatDecal, isBlack, keyboardFigure, keyRange, mirrorX, noteName, pBox, pCyl, pRod, named, type Figure, type P2 } from "./common";
import { tube } from "./brass";
import type { Instrument } from "../instruments";
import { atTheKeys } from "../hold";
import { malletOf } from "../sticks";

interface Make {
  mat: string;
  /** Its sizes, the usual one first: the lowest and the highest bar. */
  sizes: readonly P2[];
  /** How long the bars of some notes are; between them the rails are straight. */
  long: readonly P2[];
  wide(p: number): number;
  thick: number;
  gap: number;
  /** How deep a bar is hollowed out, as a part of its thickness. */
  hollow: number;
  /** How much higher the accidentals lie, and how far over the naturals. */
  up: number;
  over: number;
  /** The mallets' heads, from their middle. */
  head: number;
}
const MAKES = {
  marimba: { mat: "rosewood", sizes: [[45, 96], [36, 96]], long: [[36, 58.7], [48, 44.1], [96, 19.5]], wide: (p) => 4.1 + 3.9 * 2 ** ((36 - p) / 14), thick: 2.3, gap: 0.9, hollow: 0.5, up: 4, over: 1, head: 1.6 },
  xylophone: { mat: "rosewood", sizes: [[65, 108], [60, 108]], long: [[60, 38], [108, 13.5]], wide: () => 3.8, thick: 2.2, gap: 0.9, hollow: 0.3, up: 4, over: 1, head: 1.2 },
  vibraphone: { mat: "metal", sizes: [[53, 89], [48, 89]], long: [[48, 37.6], [89, 17]], wide: (p) => 5.7 - (p - 48) / 22.8, thick: 1.3, gap: 1, hollow: 0.3, up: 0, over: -1.4, head: 1.6 },
  glockenspiel: { mat: "metal", sizes: [[79, 108], [72, 108]], long: [[72, 26.5], [108, 11.5]], wide: () => 3.1, thick: 0.8, gap: 0.9, hollow: 0, up: 1.6, over: 0.6, head: 1.2 },
} satisfies Record<string, Make>;
export type Bars = keyof typeof MAKES;
const PROGRAMS: Record<number, Bars> = { 9: "glockenspiel", 11: "vibraphone", 13: "xylophone" };

/**
 * What stands there for a part from `low` to `high`: the smallest size that has all of it. A part that none of them has is
 * played in other octaves, all of it; a glockenspiel's is usually written two lower than it sounds. For `mallets`.
 */
export function barsFor(program: number, low: number, high: number): Required<Parameters<typeof mallets>> {
  const make = PROGRAMS[program] ?? "marimba", { sizes } = MAKES[make], [from, to] = keyRange(low, high, 4);
  let [[lo, hi], up, least] = [sizes[0]!, 0, Infinity];
  for (const by of [0, ...(make === "glockenspiel" ? [24] : []), 12, -12, 24, -24, 36, -36]) for (const size of sizes) {
    const without = Math.max(0, size[0] - low - by) + Math.max(0, high + by - size[1]);
    if (without < least) [[lo, hi], up, least] = [size, by, without];
  }
  const within = (p: number) => Math.max(lo, Math.min(hi, p + up));
  return [lo, hi, make, up, within(from), within(to)];
}

const NODE = 0.224, TOP = 88;

/** The bars `lo`..`hi`. In the part each is called `up` semitones lower. `from`..`to`: where the hands go. */
export function mallets(lo: number, hi: number, make: Bars = "marimba", up = 0, from = lo, to = hi): Figure {
  const made: Make = MAKES[make], { long, wide, thick, gap } = made, bells = make === "glockenspiel", vibes = make === "vibraphone";
  /** How thick the frame is at its ends. */
  const FT = bells ? 2 : 6.5;
  const parts: Part[] = [], add = (mat: string, faces: Face[], opts?: Parameters<typeof part>[2]) => void parts.push(part(mat, faces, opts));

  // The naturals side by side from the bass end, the accidentals over the gaps between them.
  const middles = new Map<number, number>(), all = Array.from({ length: long.at(-1)![0] - long[0]![0] + 1 }, (_, i) => long[0]![0] + i);
  let x = 0;
  for (const p of all) if (!isBlack(p)) { middles.set(p, x + wide(p) / 2); x += wide(p) + gap; }
  const start = FT + 3 + wide(lo) / 2 - middles.get(lo)!;
  const at = (p: number): number => (isBlack(p) ? (at(p - 1) + wide(p - 1) / 2 + at(p + 1) - wide(p + 1) / 2) / 2 : middles.get(p)! + start);
  const W = at(hi) + wide(hi) / 2 + 3 + FT;

  // How long a bar is at x. Where the two rows meet the ends are in line; the outer ones come in.
  const ends = long.map(([p, l]): P2 => [at(p), l]), bend = ends.at(-2)![0];
  const len = (x: number) => { const k = x < bend ? 1 : ends.length - 1, [a, la] = ends[k - 1]!, [b, lb] = ends[k]!; return la + ((lb - la) * (x - a)) / (b - a); };
  const meet = len(0) - made.over + 4, D = meet + len(0) + 4;
  const rows = [
    { bars: all.filter((p) => p >= lo && p <= hi && !isBlack(p)), side: 1, end: meet, z: TOP },
    { bars: all.filter((p) => p > lo && p < hi && isBlack(p)), side: -1, end: meet + made.over, z: TOP + made.up },
  ];
  const beam = TOP - thick / 2 - 0.9, floor = beam - (bells ? 2 : 8);

  for (const { bars, side, end, z } of rows) {
    /** So far along the bars, from where the rows meet. */
    const y = (x: number, f: number) => end + side * f * len(x);
    const line = (f: number) => [FT, ...(bend > FT ? [bend] : []), W - FT].map((x): P2 => [x, y(x, f)]);
    const strip = (mat: string, f: number, half: number, z0: number, z1: number) => { const l = line(f); add(mat, prism([...l.map(([x, y]): P2 => [x, y - half]), ...l.reverse().map(([x, y]): P2 => [x, y + half])], "z", z0, z1)); };
    const under = z - thick / 2;
    for (const f of [NODE, 1 - NODE]) {
      strip("body", f, 1.1, bells ? floor : under - 4.4, under - 0.9);
      strip("felt", f, 0.8, under - 0.9, bells ? under : under - 0.5);
      if (bells && f > NODE) continue;
      // A post between every two bars, and the cord from one to the next.
      const edges = bars.map((p) => [at(p) - wide(p) / 2, at(p) + wide(p) / 2] as const);
      const posts = [edges[0]![0] - 1.5, ...edges.slice(1).map((e, i) => (edges[i]![1] + e[0]) / 2), edges.at(-1)![1] + 1.5];
      add("metal", posts.flatMap((x) => box(x - 0.2, y(x, f) - 0.2, under - 0.5, x + 0.2, y(x, f) + 0.2, bells ? z + 0.2 : z + 0.4)));
      if (!bells) add("cord", [], { strokes: [{ pts: posts.flatMap((x, i): Vec3[] => [[x, y(x, f), z + 0.25], ...(edges[i] ?? []).map((x): Vec3 => [x, y(x, f), z])]), cls: "mb-cord" }] });
    }

    for (const p of bars) {
      const x = at(p), w = wide(p) / 2, l = len(x), a = end - Number(side < 0) * l, b = a + l, name = noteName(p - up);
      const arch = thinned(Array.from({ length: 9 }, (_, i): P2 => [b - (0.26 + 0.06 * i) * l, under + thick * made.hollow * Math.sin((Math.PI * i) / 8)]));
      const decals = bells ? [flatDecal([x, y(x, 1 - NODE), z + thick / 2], `<circle class="mb-bolt" r="0.5"/>`)]
        : [NODE, 1 - NODE].map((f) => decal([x + w, y(x, f), z], [0, -1, 0], [0, 0, -1], `<circle class="mb-hole" r="0.32"/>`));
      if (side > 0) decals.push(flatDecal([x, a + (bells ? 0.55 : 0.72) * l, z + thick / 2], named(p % 12 ? name[0]! : name)));
      add(made.mat, extrude([[a, z + thick / 2], [b, z + thick / 2], [b, under], ...arch, [a, under]], "x", x - w, x + w, (i) => i > 2 && i < arch.length + 2), { key: `k${p - up}`, decals });
    }

    if (bells) continue;
    // The tubes, and what holds them; on a vibraphone it is the shaft of the discs.
    const top = under - 3, shaft = top - (vibes ? 1.5 : 4), tubes: Face[] = [], mouths = [];
    for (const p of bars) {
      const c: P2 = [at(p), y(at(p), 0.5)], r = wide(p) / 2 - 0.2, deep = 19.5 * 2 ** ((69 - p) / 12) - 0.61 * r;
      const round = r + 0.5, low = 15 + r, out = c[1] + side * 2 * round;
      tubes.push(...tube([[...c, top], ...(deep < top - 7.5 ? [[...c, top - Math.max(5, deep)] as const]
        : [[...c, low, round], [c[0], out, low, round], [c[0], out, deep - Math.PI * round - top + 2 * (low + round)]] as const)], r));
      mouths.push(flatDecal([...c, top], `<circle class="mb-mouth" r="${(r - 0.2).toFixed(2)}"/>${vibes ? `<rect class="mb-bolt" x="${1 - r}" y="-0.2" width="${2 * r - 2}" height="0.4"/>` : ""}`));
    }
    const l = line(0.5);
    add("metal", [...tubes, ...l.slice(1).flatMap(([x, y], i) => rod([...l[i]!, shaft], [x, y, shaft], 0.35))], { decals: mouths });
    if (vibes) add("ebony", [], { strokes: [{ pts: [[W - FT - 1.2, l.at(-1)![1], shaft + 2], [W - FT - 1.2, meet, floor], [W - FT - 1.2, l.at(-1)![1], shaft - 2]], cls: "mb-cord" }] });
  }

  const edge = (x: number, side: number) => (side > 0 ? meet + len(x) + 2 : meet + made.over - len(x) - 2);
  if (bells) {
    // The open case, dark inside, on a stand with crossed legs.
    const tray = (mat: string, by: number, z0: number, z1: number) => add(mat, prism([[by, edge(0, -1) + by], [W - by, edge(W, -1) + by], [W - by, edge(W, 1) - by], [by, edge(0, 1) - by]], "z", z0, z1));
    tray("body", 0, floor - 6, floor);
    tray("felt", 1.2, floor, floor + 0.1);
    const z = floor - 7.2, x0 = W * 0.2, x1 = W * 0.8;
    add("metal", [-13, 13].flatMap((y) => [...[z, 1.2].flatMap((z) => rod([x0 - 6, meet + y, z], [x1 + 6, meet + y, z], 1.2)), ...[x0, x1].flatMap((x) => rod([x + y / 11, meet - y, 1.2], [x + y / 11, meet + y, z], 1.1))]));
  } else {
    // At either end a beam, higher under the raised row, on two legs that can be drawn out, and a foot on casters.
    for (const x of [0, W - FT]) {
      const [y0, y1] = [edge(x && W, -1), edge(x && W, 1)];
      parts.push(pBox("body", x, y0, floor, x + FT, y1, beam), pBox("body", x + 0.5, y0 - 2, 9.5, x + FT - 0.5, y1 + 2, 13));
      if (made.up) parts.push(pBox("body", x, y0, beam, x + FT, meet - 1, beam + made.up));
      for (const y of [y0, y1 - 4]) parts.push(pBox("body", x + 1.2, y, 44, x + 5.3, y + 4, floor), pBox("metal", x + 1.9, y + 0.6, 13, x + 4.6, y + 3.4, 44));
      for (const y of [y0 - 0.5, y1 + 0.5]) parts.push(pBox("metal", x + 1.9, y - 1.4, 5, x + 4.6, y + 1.4, 9.5), pCyl("felt", "y", [x + 3.25, 3.6], 3.6, 3.6, y - 1.1, y + 1.1));
    }
    // From foot to foot, and up to the beams, so that it does not sway.
    parts.push(pCyl("metal", "x", [meet, 11.2], 1.3, 1.3, FT - 0.5, W - FT + 0.5));
    for (const x of [0, W]) parts.push(pRod("metal", [x ? W - FT : FT, meet, floor + 3], [x ? W * 0.72 : W * 0.28, meet, 11.2], 0.7));
  }
  if (vibes) {
    // The damper bar under both rows, the strap in the middle and the pedal, which take it down; and the motor.
    const c = meet + made.over / 2, z = TOP - thick / 2, limb = "pedal", front = meet + 1.4;
    for (const [mat, w, y0, y1, z0, z1] of [["felt", 0, c - 2.5, c + 2.5, z - 1, z], ["metal", 0, c - 2.5, c + 2.5, z - 2.6, z - 1], ["ebony", 1.2, front, front + 0.4, 8, z - 2.6], ["metal", 1.6, meet - 0.8, meet + 0.8, 8, 11.5]] as const)
      parts.push(pBox(mat, w ? W / 2 - w : FT, y0, z0, w ? W / 2 + w : W - FT, y1, z1, { limb }));
    add("ebony", rotate(prism(mirrorX([[0, -2], [4, -2], ...bez([4, 0], [4.5, 14], [10, 20], [21, 21], 6), [21, 25], [0, 28]]).map(([x, y]): P2 => [W / 2 + x, meet + y]), "z", 7.5, 8.4), "x", -8, [0, meet, 8]), { limb });
    parts.push(pBox("lacquer", W - FT - 11, c - 4.5, floor - 5, W - FT, c + 4.5, floor + 4));
  }

  const figure = keyboardFigure("mallets", parts, [W, D, TOP + made.up + 2], lo - up, hi - up, {
    min: [at(from) - wide(from), edge(at(from), -1), TOP - 4], max: [at(to) + wide(to), edge(at(from), 1), TOP + made.up + 2],
  });
  return { ...figure, head: made.head, ...(vibes ? { moves: { pedal: [0, 0, -1.6] }, light: (pitches) => [...figure.light(pitches), ...(pitches.length ? ["pedal"] : [])] } : {}) };
}

export const bars: Instrument = { kind: "mallets", programs: { 9: [84, 100], 11: [60, 77], 12: [45, 72], 13: [72, 96] }, build: mallets, from: (p) => barsFor(p.program, p.low, p.high), hold: atTheKeys(-1.05), struck: { with: (f) => malletOf(f.head!), most: 4 }, large: 40, stands: -2.2, alone: -16, turns: (u) => (u <= 0 ? -44 : 40), together: true };
