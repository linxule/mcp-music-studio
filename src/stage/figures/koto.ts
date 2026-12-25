/**
 * @file Stage figures: the koto, 182 cm long, on the two trestles that it has in a concert (47 high). One sees it as whoever plays
 * it does: they sit at its right end, the head, and pluck there. The first string is the furthest from them, and the lowest.
 *
 * Its body is measured on "Musashino", H 46-117 (National Museum of Japanese History, Bulletin 166, table 2), its bridges (ji) are as
 * large as they are now. All strings are equally thick and tight, so where a bridge stands says what its string sounds: 21,600 cm / Hz
 * from the ridge at the head, 24 cm for A5 and 110 for G3, as in a maker's drawing of a tuned one (Umeya) and on photographs.
 *
 * Whoever plays puts the bridges where the piece needs them. A note in between is the string below it, which the left hand presses down
 * about 15 cm beyond its bridge (Kawai, a koto shop): a little for a semitone, ヲ in the tablature, and hard for a whole tone, オ. That
 * is one place; here they are beside each other, so that one can play both.
 */
import { decal, lathe, part, rod, type Part, type Vec3 } from "../solids";
import { cell, extrude, fold, loftRings, pBox, ring3d, type Figure, type P2 } from "./common";
import type { Instrument } from "../instruments";
import { atTheKeys } from "../hold";

const NAMES = "一二三四五六七八九十斗為巾", LONG = 182, WIDE = 28;
/** The ridges, from the end of the head; how high they are, and a bridge. */
const HEAD = 10, TAIL = 162, RIDGE = 1.6, JI = 5.6;
/** The middle of the stool: whoever sits there has the ridge at their right hand. */
const SEAT = [LONG - 32, WIDE + 30] as const;
/** The lowest and the highest that a string is tuned to. Below the third there is no room to press it. */
const LOW = 50, HIGH = 86, PRESSED = 52;
const rings = (p: number) => 21600 / (440 * 2 ** ((p - 69) / 12));

/** What the strings are tuned to for these notes: whatever is played most is open, the rest can be pressed. */
export function tuned(notes: readonly { pitch: number }[], fifths = 0): number[] {
  const uses = new Map<number, number>(), known = new Map<string, { cost: number; open: number[] }>();
  for (const { pitch } of notes) { const p = fold(pitch, LOW, HIGH + 2); uses.set(p, (uses.get(p) ?? 0) + 1); }
  const want = [...uses.keys()].sort((a, b) => a - b), middle = want.length ? (want[0]! + want.at(-1)!) / 2 : 69, has = new Set(want.map((p) => p % 12));
  /** The best for all from the `i`th on, over a string that is there already, with so many left. */
  const best = (i: number, below: number, left: number): { cost: number; open: number[] } => {
    const p = want[i], id = `${i} ${below} ${left}`;
    if (p === undefined) return { cost: 0, open: [] };
    let way = known.get(id);
    if (way) return way;
    const { cost, open } = best(i + 1, below, left), up = p - below;
    way = { cost: cost + uses.get(p)! * (up < 3 && below >= PRESSED ? up : 9), open };
    if (left && p <= HIGH) { const own = best(i + 1, p, left - 1); if (own.cost <= way.cost) way = { cost: own.cost, open: [p, ...own.open] }; }
    known.set(id, way);
    return way;
  };
  const open = best(0, 0, 13).open;
  // The others go on with the same notes, or with the five of the key.
  const far = (p: number) => Math.abs(p - middle) + (has.has(p % 12) ? 0 : [0, 2, 4, 7, 9].includes((p + fifths * 5 + 60) % 12) ? 99 : 999);
  const more = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i).filter((p) => !uses.has(p)).sort((a, b) => far(a) - far(b));
  return [...open, ...more.slice(0, 13 - open.length)].sort((a, b) => a - b);
}

/** Across the body, `s` from the head: half its width, its lower edge, and the arch of its top, or of what is `lift` above it. */
const at = (s: number, lift = 0) => {
  const t = s / 100, half = 12 - 0.7 * t, low = 45.9 + t * (10.4 + t * (1.2 * t - 8.5)), crown = 3.4 - 0.33 * t * t, r = (half * half + crown * crown) / 2 / crown;
  return { half, low, r: r + lift, mid: low + 4 + crown - r };
};
const over = (s: number, y: number, lift = 0): Vec3 => { const { r, mid } = at(s, lift); return [LONG - s, WIDE / 2 + y, mid + Math.sqrt(r * r - y * y)]; };
const arch = (s: number, half: number, lift = 0) => Array.from({ length: 13 }, (_, i) => over(s, half * (1 - i / 6), lift));
const between = (a: Vec3, b: Vec3, k: number) => a.map((v, i) => v + (b[i]! - v) * k) as unknown as Vec3;

export function koto(...open: number[]): Figure {
  const parts: Part[] = [], put = (mat: string, ...a: [Parameters<typeof part>[1], Parameters<typeof part>[2]?]) => parts.push(part(mat, ...a));
  /** All round it, `grow` larger. */
  const slice = (s: number, grow = 0): Vec3[] => { const { half, low } = at(Math.max(0, s)), w = half + grow, x = LONG - s; return [[x, WIDE / 2 - w, low - grow], [x, WIDE / 2 + w, low - grow], ...arch(Math.max(0, s), half).map(([, y, z]): Vec3 => [x, WIDE / 2 + ((y - WIDE / 2) * w) / half, z + grow])]; };
  const body = { caps: true, hard: (i: number) => i < 2 || i === 14 };
  put("wood", loftRings(Array.from({ length: 15 }, (_, i) => slice(i * 13)), body));
  // The cloth over its head.
  put("ivory", loftRings([slice(-0.5, 0.5), slice(8, 0.5)], body));
  for (const s of [HEAD, TAIL]) put("ebony", extrude([...arch(s, 13.4, RIDGE), ...arch(s, 13.4, -0.2).reverse()].map(([, y, z]): P2 => [y, z]), "x", LONG - s - 0.6, LONG - s + 0.6, (i) => i % 13 !== 12));
  // What is left of the strings is coiled on the tail.
  for (const y of [-4.9, 4.9]) put("ivory", loftRings(Array.from({ length: 24 }, (_, i) => { const a = (i * Math.PI) / 12; return ring3d(over(172 - 4.2 * Math.cos(a), y + 4.2 * Math.sin(a), 0.5), [Math.cos(a), Math.sin(a), 0], [0, 0, 1], 0.55, 6); }), { closed: true }));

  open.forEach((p, i) => {
    const key = `s${i}`, long = rings(p), s = HEAD + long, a = over(HEAD, (i - 6) * 1.7, RIDGE), b = over(TAIL, (i - 6) * 1.57, RIDGE);
    // A bridge stands on both feet, and so leans as the wood does: the outer strings go further out there.
    const lean = Math.asin((between(a, b, long / (TAIL - HEAD))[1] - WIDE / 2) / at(s, RIDGE).r), foot = over(s, at(s).r * Math.sin(lean)), top = over(s, at(s, JI).r * Math.sin(lean), JI);
    // The second line is for a string that is pressed: it rings up to its bridge all the same.
    put("silk", [], { key, strokes: [{ cls: "wire w1", pts: [over(8, (i - 6) * 1.7, 0.1), a, top, b, over(166, (i - 6) * 1.5, 0.6)] }, { cls: "fhole", pts: [a, top] }] });
    const side = (x: number) => [[-2.6, 0], [-1.8, 0], [-1.5, 1.4], [0, 2.1], [1.5, 1.4], [1.8, 0], [2.6, 0], [1.1, 3], [0.35, JI], [-0.35, JI], [-1.1, 3]].map(([u, h]): Vec3 => [foot[0] + x * (0.65 - h! * 0.06), foot[1] + u! * Math.cos(lean) + h! * Math.sin(lean), foot[2] - u! * Math.sin(lean) + h! * Math.cos(lean)]);
    put("ivory", loftRings([side(-1), side(1)], { caps: true, hard: () => true }), { key });
    const mark = (k: number, o: Vec3, says: string) => parts.push(cell(`${key}f${k}`, "cell", [decal(o, [1, 0, 0], [0, 1, 0], `<circle class="dot" r="0.8"/><text class="fing" font-size="1">${says}</text>`, [-1.5, -0.8, 1.5, 0.8])]));
    for (const k of p < PRESSED ? [0] : [0, 1, 2]) {
      mark(k, between(a, top, 3.2 / long), NAMES[i]!);
      if (k) mark(k, between(top, b, (10.5 + 3 * k) / (TAIL - s)), "ヲオ"[k - 1]!);
    }
  });

  for (const s of [13, 143]) {
    const x = LONG - s, { low } = at(s);
    parts.push(pBox("steel", x - 2, 1, low - 2.5, x + 2, WIDE - 1, low));
    for (const y of [3, WIDE - 3]) for (const [p, q, r] of [[[x - 1.6, y, low - 2.5], [x - 11, y, 0], 1.3], [[x + 1.6, y, low - 2.5], [x + 11, y, 0], 1.3], [[x - 8, y, 13], [x + 8, y, 13], 0.9]] as const) put("steel", rod(p, q, r));
  }
  // The strings are too high for somebody who kneels, and too low for somebody who stands.
  const [x, y] = SEAT;
  put("seat", lathe("z", [x, y], [[14, 38], [15, 38.8], [15, 41.2], [14, 42], [0, 42]], 22, [1, 2]));
  for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) put("steel", rod([x + dx * 9, y + dy * 9, 38.4], [x + dx * 12, y + dy * 12, 0], 1.3));
  return {
    kind: "koto", parts, size: [LONG, y + 15, 62], focus: { min: [LONG - Math.min(TAIL, HEAD + rings(open[0]!) + 18), 2, 50], max: [LONG - 4, WIDE - 2, 62] },
    light(pitches) {
      const taken = new Set<number>();
      return [...new Set(pitches.map((p) => fold(p, LOW, HIGH + 2)))].flatMap((p) => {
        for (const octave of [0, 12, -12, 24, -24]) for (const k of [0, 1, 2]) {
          const i = open.indexOf(p + octave - k);
          if (i >= 0 && !taken.has(i) && (!k || open[i]! >= PRESSED)) { taken.add(i); return [`s${i}`, `s${i}f${k}`]; }
        }
        return [];
      });
    },
    pitchOf(key) { const [, i, k = 0] = /^s(\d+)(?:f(\d))?$/.exec(key) ?? []; return i === undefined ? null : open[Number(i)]! + Number(k); },
  };
}

export const kotos: Instrument = { kind: "koto", programs: { 107: [55, 81] }, build: koto, from: (p) => tuned(p.notes, p.fifths), hold: atTheKeys(-1.1), large: 8, stands: -2.3, turns: (u) => (u <= 0 ? -30 : 30), swing: 0.4 };
