/**
 * @file Stage figures: the sitar of Ravi Shankar's school: seven strings to play, eleven that ring with them, two gourds.
 * 124 cm long, 34 wide, 31 deep, 88 from the nut to the bridge, the neck 9 wide (Metropolitan Museum 1999.399; its outlines
 * measured on four photographs of another at Thomann, which gives its measures). The pegs, the posts and the way of each
 * string: Jan Kraus, "Sitar taraf pegs layout" (Wikimedia Commons), and the photograph at kksongs.org/sitar.
 *
 * It has twenty frets, bent, tied on and movable. Up to the key note, Sa, there is one for each semitone; after it Re and
 * Dha have one each, put where the raga wants it, and so has every note above the high Sa (kksongs.org; counted on three
 * pictures). What has no fret is played on the one below it, the string pulled aside until it is high enough: there its dot
 * is, beside the string. How far that is follows from the tension of a steel string of 0.3 mm.
 *
 * If Sa is C, the strings are C2 G2 C3 F3, the last the melody's, and the drones G3 C4 C5 (joerizzo.com; Pyramid's strings
 * for this tuning). Players have Sa anywhere from C to D: which it is, and where the movable frets are, the notes of the
 * piece say (`sitarFor`).
 * Not settled: how the gourd curves below and behind; and on which strings a chord lies, which players are not asked for.
 */
import { gripped, seen, toward, type Hold } from "../hold";
import { moved } from "../ink/space";
import type { Instrument } from "../instruments";
import { box, decal, part, sidesOf, type Face, type Part, type PartOptions, type Vec3 } from "../solids";
import { cell, crVal, fold, loftRings, onFront, pBox, pRod, rev, ring3d, spin, type Figure, type P2 } from "./common";

const NUT = 99, BRIDGE = 11, LONG = NUT - BRIDGE, WIDE = 4.5, MELODY = 3;
/** Each string: what it sounds open if Sa is C, where it lies at the nut and over the bridge, how far over the nut its peg is, how heavy its line. The last two set out from posts below the nut. */
const STRINGS = [[36, -2.9, -2.7, 14.4, 1], [43, -1.95, -1.9, 21.8, 2], [48, -1, -1.1, 20, 2], [53, 0.75, 0.1, 9.6, 0], [55, -4.9, -3.1, 7, 3], [60, -3.9, -3.45, -15.8, 3, 79.3], [72, -4.7, -3.8, -7.8, 3, 51.7]] as const;
/** How far below the nut are the pegs of those that ring by themselves. */
const TARAF = [20.2, 24.1, 27.7, 31, 37.9, 43.1, 45.5, 48, 50.5, 54.3, 58.6];
/** Semitones over the open melody string: the frets that stay; where Re, Dha, and over the high Sa Re, Ga and Ma may be; the highest it is pulled. */
const STAY = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14, 17, 18, 19], MOVE = [[9, 8], [16, 15], [21, 20], [23, 22], [24, 25]] as const, HIGHEST = 29;

/** How somebody tunes for these notes: how many semitones over C Sa is, and the movable frets. As few notes as can be have no fret; and then Sa is what the piece comes back to. */
export function sitarFor(pitches: readonly number[]): number[] {
  const ways = [0, 2, 1].map((sa) => {
    const over = pitches.map((p) => fold(p, 36 + sa, 53 + sa + HIGHEST) - 53 - sa), count = (k: number) => over.filter((o) => o === k).length;
    return { way: [sa, ...MOVE.map(([a, b]) => (count(b) > count(a) ? b : a))], cost: MOVE.reduce((sum, [a, b]) => sum + Math.min(count(a), count(b)), 0) - over.filter((o) => (o + 5) % 12 === 0).length / 1e6 };
  });
  return ways.reduce((a, b) => (b.cost < a.cost ? b : a)).way;
}

const placeOf = (k: number) => BRIDGE + LONG * 2 ** (-k / 12);
const over = (s: number, z = STRINGS[s]![5] ?? NUT): Vec3 => { const [, x, to, , , from = NUT] = STRINGS[s]!; return [x + ((to - x) * (from - z)) / (from - BRIDGE), 3.3 - (z - BRIDGE) * 0.011, z]; };
/** So far aside a string on the fret `k` is pulled for `n` semitones more. */
const pulled = (k: number, n: number) => { const b = placeOf(k) - BRIDGE; return Math.sqrt((0.74 * (2 ** (n / 6) - 1) * b * (LONG - b)) / LONG); };

/** The gourd and the wooden cowl over it, up to the neck: height, half the width, how deep behind, how round in front. */
const BODY = [[0, 0, 0, 0], [0, 7.5, 13, 0.2], [1.2, 11, 17, 0.4], [3.5, 13.8, 20.4, 0.7], [7, 16, 23, 0.9], [11, 17.2, 24, 1], [14.5, 17.1, 23.4, 1], [18, 15.8, 21, 0.9], [21, 13.4, 17.6, 0.7], [24, 10.4, 13.6, 0.5], [27, 7.6, 10, 0.3], [30, 5.5, 7.4, 0.2], [33, 4.6, 5.9, 0.1], [36, WIDE, 5.4, 0.05]];
const HALF = Array.from({ length: 21 }, (_, i) => (Math.PI * i) / 20);
const round = (z: number, w: number, d: number) => HALF.map((a): Vec3 => [w * Math.cos(a), d * Math.sin(a), z]);

export function sitar(sa: number, ...movable: number[]): Figure {
  const frets = [...STAY, ...movable].sort((a, b) => a - b);
  const parts: Part[] = [], put = (mat: string, faces: Face[], opts?: PartOptions) => parts.push(part(mat, faces, opts));
  // The body: behind it the gourd, in front the board, a little round.
  const rows = Array.from({ length: 37 }, (_, j) => { const i = Math.min(11, Math.floor(j / 3)); return [0, 1, 2, 3].map((c) => crVal(BODY[i]![c]!, BODY[i + 1]![c]!, BODY[i + 2]![c]!, (BODY[i + 3] ?? BODY[13]!)[c]!, j / 3 - i)); }) as [number, number, number, number][];
  const sheet = (rings: Vec3[][]) => loftRings([round(0, 0, 0), ...rings]).filter((f) => f.strip![1] < 20);
  put("wood", [...sheet(rows.map(([z, w, d]) => round(z, w, -d))), ...sheet(rows.map(([z, w, , a]) => round(z, w, a)))], { strokes: [
    { cls: "gp-bass", pts: HALF.map((a) => { const s = 3.4 * Math.sin(a); return [(10.4 + 1.1 * s) * Math.cos(a), -(14 + 1.3 * s) * Math.sin(a), 24 - s]; }) },
    ...[1, -1].map((x) => ({ cls: "purfling", pts: rows.slice(0, 32).map(([z, w, , a]): Vec3 => [x * Math.max(0, w - 1.3), a * 0.4 + 0.05, z + 1]) })),
  ] });
  // The neck is hollow, and round behind; the second gourd hangs on it.
  put("rosewood", loftRings([round(36, WIDE, -5.4), round(124, WIDE, -5.4)], { caps: true, hard: (i) => i === 20 }), { decals: [onFront(0, '<rect class="g-bind" x="-3.6" y="-122.5" width="7.2" height="18.5"/>')] });
  put("rosewood", rev("y", [0, NUT - 1], [[2, -4.7], [2.6, -6.2], [6.4, -7.6], [9, -11], [9.4, -14.4], [8, -18.4], [5, -20.8], [0, -21.4]]));
  // Two bridges for the strings at each end: bone, the large one on feet of ebony.
  parts.push(
    pBox("ivory", -6, 0, NUT - 0.3, WIDE, 2.3, NUT + 0.3), pBox("ivory", -WIDE, 0, NUT + 2.5, WIDE, 1.6, NUT + 3), pBox("ivory", -4.1, 2.6, 9.4, 4.1, 3.2, 12.6), pBox("ivory", -2.4, 0.5, 14.8, 2.4, 1.6, 17.2),
    pBox("ebony", -3.9, 0.4, 9.7, -2.4, 2.6, 12.3), pBox("ebony", 2.4, 0.4, 9.7, 3.9, 2.6, 12.3), pBox("brass", -1.7, -1.6, -0.4, 1.7, 0.9, 0.2),
    ...[5, 6].map((s) => pRod("ivory", [-4, -0.3, over(s)[2]], over(s), 0.3)),
  );
  // The frets, bent so that a string can be pulled along them. From afar each is one line, and what sounds is drawn over it.
  const near = sidesOf(9) > 30;
  for (const k of frets) {
    const out = Array.from({ length: 9 }, (_, i): Vec3 => { const a = (i / 4 - 1) * 0.81; return [Math.sin(a), Math.cos(a), 0]; }), way = out.map(([x, y]): Vec3 => [x * 6.5, y * 6.5 - 4.5, placeOf(k)]);
    put("brass", near ? loftRings(way.map((p, i) => ring3d(p, out[i]!, [0, 0, 1], 0.24, 6)), { caps: true }) : [], near ? {} : { strokes: [{ cls: "g-knot", pts: way }] });
  }

  /** A peg, `k` times as large as those of the strings that are played. */
  const peg = (at: Vec3, d: Vec3, k = 1) => {
    const turned = (mat: string, ...way: P2[]) => put(mat, spin(at, d, way.map(([r, s]): P2 => [r * k, s * k])));
    turned("maple", [0.8, 0], [0.65, 3.4]); turned("ebony", [0.9, 3.4], [0.9, 3.9], [1.6, 4.5], [1.9, 5.6], [1.5, 6.8], [0.5, 7.4], [0, 7.4]);
  };
  // Those that ring by themselves go under the frets into the neck. Of those that are played the melody's is the last: it lies over all lines.
  put("metal", [], { strokes: TARAF.map((z, i) => {
    peg([-WIDE, -1.6, NUT - z], [-1, 0, 0], 0.55);
    return { cls: "fl-edge", pts: [[(i - 5) * 0.12, 0.6, 0], [2 - i * 0.4, 1.65, 16], [0.9 - i * 0.32, 0.05, NUT - z]] };
  }) });
  for (const s of [0, 1, 2, 4, 5, 6, MELODY]) {
    const [, x, , up, line] = STRINGS[s]!, front = s === 2 || s === MELODY, at: Vec3 = front ? [s * 1.2 - 3, 0, NUT + up] : [-WIDE, -1.2, NUT + up];
    peg(at, front ? [0, 1, 0] : [-1, 0, 0]);
    put("metal", [], { key: `s${s}`, strokes: [{ cls: `wire w${line}${line ? "" : " g-heavy"}`, pts: [[(s - MELODY) * 0.35, 0.8, 0], over(s, BRIDGE), over(s), ...(s < 4 ? [[x, 1.65, NUT + 2.75] as Vec3] : []), front ? [at[0], 1.2, at[2]] : [-5.3, -0.35, at[2]]] }] });
  }

  const stop = (s: number, k: number, aside: number, z: number, r: number, wide: number, up: number, down: number) => {
    const [x, y] = over(s, z);
    parts.push(cell(`s${s}f${k}`, "cell", [decal([x + aside, y + 0.1, z], [1, 0, 0], [0, 0, -1], `<circle class="dot${k ? "" : " open"}" r="${r}"/>`, [-wide / 2, -up, wide / 2, down])]));
  };
  // The melody's own stops are wider: at a chat's largest 1 cm of the close-up is 4.4 px, and what is under 5.5 is not pressed before one sits down.
  STRINGS.forEach((_, s) => stop(s, 0, 0, over(s)[2] + 1.4, 0.4, s === MELODY ? 1.3 : 0.8, 1.3, 1));
  for (let s = 0; s <= MELODY; s++) for (let k = 1; k <= HIGHEST; k++) {
    const i = frets.findLastIndex((f) => f <= k), low = placeOf(frets[i]!), gap = placeOf(frets[i - 1] ?? 0) - low, up = Math.min(1.3, gap * 0.42), n = k - frets[i]!;
    if (!n || s === MELODY) stop(s, k, pulled(frets[i]!, n), low + up, Math.min(n ? 0.8 : 1, gap * 0.4), n > 1 ? 0.45 : n || s < MELODY ? 0.95 : 1.3, gap - up, up);
  }

  return {
    kind: "sitar", parts, size: [34, 34, 124], held: [0, -10, 0], neck: { nut: NUT, bridge: BRIDGE }, focus: { min: [-8, 0, 20], max: [6, 3, NUT + 4] },
    // The highest note has the melody's string. What sounds with it is a drone, or on a string beside it, within reach of the hand.
    light(pitches) {
      const free = new Set(STRINGS.keys()), hand: number[] = [];
      return [...new Set(pitches.map((p) => fold(p, 36 + sa, 53 + sa + HIGHEST)))].sort((a, b) => b - a).flatMap((p) => {
        const to = (s: number) => p - sa - STRINGS[s]![0], first = free.size === 7;
        const s = [4, 5, 6].find((s) => !first && free.has(s) && !to(s)) ?? [3, 2, 1, 0].find((s) => free.has(s) && to(s) >= 0);
        if (s === undefined) return [];
        const k = to(s), all = k ? [...hand, k] : hand;
        if (!first && k && (Math.max(...all) - Math.min(...all) > 5 || !frets.includes(k))) return [];
        hand.splice(0, 9, ...all); free.delete(s);
        return [`s${s}`, `s${s}f${k}`];
      });
    },
    pitchOf(key) { const [, s, k = 0] = /^s(\d)(?:f(\d+))?$/.exec(key) ?? []; return s === undefined ? null : STRINGS[Number(s)]![0] + sa + Number(k); },
  };
}

/** On a low cushion, the legs crossed: the gourd at the left foot, the neck over the right knee and up to the left hand. */
const crossLegged: Hold = (figure) =>
  seen(figure, gripped(figure, [-34, -12, 11.6], toward(86, 47), toward(-4, 4)), [{ parts: [part("page", box(-44, -30, 0, 44, 30, 5))], pose: moved(0, -4, 0) }], [0.19, 1, -0.27]);

export const sitars: Instrument = {
  kind: "sitar", programs: { 104: [60, 72] }, build: sitar, from: (p) => sitarFor(p.notes.map((n) => n.pitch)), hold: crossLegged, sits: true, alone: 6, swing: 0.5,
};
