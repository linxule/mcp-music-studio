/**
 * @file Stage figures: timpani. Four kettles round whoever plays, and a fifth, the piccolo, if the part goes above A3.
 *
 * Measures: 32, 29, 26 and 23 inches across (20 the piccolo), the skins 85 cm high (the manual of Adams' Professional and
 * Yamaha's TP-7300R agree), a skin 5 cm wider than its bowl (Adams). That a bowl is 0.57 as deep as it is wide, its four forked
 * struts and the eight rods between them were measured on a photograph of a set by Hardtke, taken from the audience's side;
 * Ludwig has six rods on the smaller ones. The foot on castors with the pedal toward the player is Ludwig's.
 *
 * The largest is at the player's left, as in America, Britain and France; in Germany it is at the right. All stand equally far
 * from whoever plays (a clinic for beginners by the USAF Band of Mid America), and are struck 10 cm from the edge (Yamaha, Wikipedia). How far that is
 * no source says: with 58 cm to where they strike, the four are half a circle, as the Vienna Symphonic Library describes them.
 *
 * Which note is where: the ranges are Adams'; Yamaha's begin with the same notes, and three of them end a semitone lower.
 * C2 and C♯2 are below both; the Vienna Symphonic Library gives C2 to its largest. Where two could play a note, no pedal
 * has to go quickly if another kettle can help it. Then each note is as near as it can be to the middle of a range, where a
 * kettle sounds best, and rather on the 29 and the 26, the usual pair. So F♯2 comes to the 32, B♭2 and B2 to the 29, and
 * E♭3 and E3 to the 26: the 29 sounds best from G2 to C3, the 23 not below E3 (freepercussionlessons.com), and a school's
 * course (Saline) has every A on the 29 and every D and E on the 26.
 *
 * Left out: the gauges and the stool. The pedals stand still, also where a kettle has two notes.
 */
import type { Instrument } from "../instruments";
import { seen } from "../hold";
import { moved, put, turned } from "../ink/space";
import { add, cylinder, lathe, norm, part, rod, rotate, rotation, scale, sub, translate, unionBox, type Face, type Part, type Vec3 } from "../solids";
import { RAD, atAxis, bez, cell, extrude, f2, flatDecal, move2, noteName, rev, stadium, type Figure, type P2 } from "./common";

/** How wide in inches, from which note to which, and which is best, in the middle: about that it is tuned if the part has no note for it. */
const KETTLES = [[32, 36, 47, 41], [29, 41, 50, 46], [26, 45, 53, 49], [23, 48, 57, 53], [20, 52, 60, 57]] as const;
const HIGH = 85;

/** By octaves, into what they can play. */
const near = (pitch: number) => { while (pitch < 36) pitch += 12; while (pitch > 60) pitch -= 12; return pitch; };
/** How far a kettle is from being the right one for a note. */
const strain = (k: number, pitch: number) => { const [, low, high, best] = KETTLES[k]!; return pitch < low || pitch > high ? Infinity : ((pitch - best) / 9) ** 2 + (k === 1 || k === 2 ? 0 : 0.1); };

/** The notes of a part, given to the kettles once for the whole piece: to each its own, the lower ones to the larger. */
export function tuningOf(notes: readonly { pitch: number; start: number }[]): string[] {
  const all = notes.map((n) => near(n.pitch)), pitches = [...new Set(all)].sort((a, b) => a - b);
  /** The best way to give the first so many pitches to the kettles so far. */
  let best = [{ cost: 0, has: [] as string[] }, ...pitches.map(() => ({ cost: Infinity, has: [] as string[] }))];
  for (let k = 0; k < (pitches.at(-1)! > 57 ? 5 : 4); k++) best = best.map((_, to) => best.slice(0, to + 1).map(({ cost, has }, from) => {
    const own = pitches.slice(from, to);
    for (const p of own) cost += strain(k, p);
    // To tune it again costs the more, the less time there is between its two notes.
    if (cost < Infinity) all.flatMap((p, i) => (own.includes(p) ? [i] : [])).reduce((a, b) => { if (all[a] !== all[b]) cost += 1 / ((notes[b]!.start - notes[a]!.start) ** 2 + 1e-4); return b; }, all.indexOf(own[0]!));
    return { cost, has: [...has, own.join(" ")] };
  }).reduce((a, b) => (b.cost < a.cost ? b : a)));
  return best.at(-1)!.has;
}

/** `fifths`: the key of the piece, by which the notes have their names. */
export function kettles(fifths: number, ...tuning: string[]): Figure {
  const parts: Part[] = [], has = tuning.map((own) => own.split(" ").filter(Boolean).map(Number)), used = has.flat();
  /** What each sounds when nobody says which note: its lowest, or one of the key that no other has. */
  const plain = has.map(([p], k) => { if (p === undefined) for (p = KETTLES[k]![3]; used.includes(p) || (p * 7 + 85 - fifths) % 12 > 6; ) p++; used.push(p); return p; });
  // Hoop beside hoop, and from whoever plays, who is at the origin, as far to one as to the next.
  const REACH = has.length > 4 ? 76 : 58, sizes = has.map((_, k) => KETTLES[k]![0] * 1.27), turns: number[] = [];
  sizes.forEach((r, k) => { const s = sizes[k - 1], a = REACH - 10 + r, b = REACH - 10 + s!; turns.push(s ? turns[k - 1]! + Math.acos((a * a + b * b - (r + s + 13) ** 2) / (2 * a * b)) / RAD : 0); });

  has.forEach((own, k) => {
    const r = sizes[k]!, C: P2 = [0, 10 - REACH - r], round = rotation("z", turns[k]! - turns.at(-1)! / 2, [0, 0, 0]), under = HIGH - 1.14 * r;
    const make = (mat: string, faces: Face[], key?: string) => parts.push(part(mat, faces.map((f) => ({ ...f, pts: f.pts.map(round.point), n: round.dir(f.n) })), key ? { key } : {}));
    /** Round the kettle, 90 degrees being toward the player. */
    const at = (deg: number, out: number, z = 0) => atAxis("z", C, out, deg, z), lathed = (mat: string, creases: number[], prof: P2[], key?: string) => make(mat, rev("z", C, prof, 6, creases), key);
    lathed("skin", [1], [[r + 1.9, HIGH - 1.6], [r, HIGH], [0, HIGH]], `d:${k}`);
    lathed("chrome", [1, 2, 3], [[r + 0.4, HIGH - 4.2], [r + 3.3, HIGH - 4.2], [r + 3.3, HIGH - 1], [r + 1.9, HIGH - 1], [r + 1.9, HIGH - 1.6]]);
    lathed("wood", [], [[0, under], ...bez([0, under], [r * 0.72, under], [r, HIGH - 0.62 * r], [r, HIGH - 0.36 * r], 14), [r, HIGH - 4.2]]);
    // The foot, and what stands on it.
    lathed("ebony", [2, 3], [[0, 11], [r * 0.54, 11], [r * 0.64, 14], [r * 0.64, 18], [3.4, 22], [3.4, under + 1]]);
    for (const a of [45, 135, 225, 315]) {
      const fork = at(a, r + 2.4, HIGH - 20);
      make("ebony", [-13, 13].flatMap((b) => rod(at(a + b, r + 1.9, HIGH - 3.8), fork, 1.3)).concat(rod(at(a, r + 2.5, HIGH - 18.6), at(a, r * 0.5, 17), 1.7)));
      make("ebony", [...rod(at(a, r * 0.4, 14), at(a, r * 0.95, 9.5), 2, 1.6), ...rod(at(a, r * 0.95 - 1.4, 4), at(a, r * 0.95 + 1.4, 4), 4)]);
    }
    for (let a = 22.5; a < 360; a += 45) {
      const [x, y] = at(a, r + 4.1);
      make("chrome", [...rev("z", [x, y], [[1.2, HIGH - 6], [1.2, HIGH - 1.4], [0.8, HIGH + 0.6], [0, HIGH + 0.6]], 6, [1, 2]), ...rod(at(a, r + 4.1, HIGH - 5.8), at(a, r * 0.64, 16.5), 0.5)]);
    }
    // The pedal, its heel toward the player.
    make("chrome", rotate(extrude(move2(stadium(30, 9), 0, C[1] + r * 0.5 + 15, 90), "z", 13, 14.6, () => true), "x", -19, [0, C[1] + r * 0.6, 14]));
    // The names of its notes, side by side on the skin.
    const [x, y] = round.point([0, C[1], 0]), wide = Math.min(13, (1.7 * r) / own.length);
    own.forEach((p, i) => parts.push(cell(`k${p}`, "cell", [flatDecal([x + (i - (own.length - 1) / 2) * wide, y, HIGH + 0.05], `<text font-size="${f2(Math.min(9, wide * 0.7))}">${noteName(p, fifths).slice(0, -1)}</text>`, [-wide / 2, -7, wide / 2, 7])])));
  });
  const { min, max } = unionBox(parts.map((p) => p.box)), size = sub(max, min);
  return {
    kind: "timpani", parts: translate(parts, [-min[0], -min[1], 0]), size: [size[0], size[1], max[2]], focus: { min: [0, 0, HIGH - 1], max: [size[0], size[1], HIGH] }, held: [-min[0], -min[1], 0],
    // Whoever plays another note than the piece has takes the kettle that is best for it.
    light: (pitches) => [...new Set(pitches.map(near).flatMap((p) => {
      const k = has.findIndex((own) => own.includes(p)), free = plain.indexOf(p);
      return k >= 0 ? [`d:${k}`, `k${p}`] : [`d:${free >= 0 ? free : has.reduce((a, _, b) => (strain(b, p) < strain(a, p) ? b : a), 0)}`];
    }))],
    pitchOf: (key) => (key[0] === "k" ? Number(key.slice(1)) : plain[Number(key.slice(2))] ?? null),
  };
}

/** A stick of 35 cm, its head of felt. */
const beater = (): Part[] => [
  part("yarn", lathe("x", [0, 0], [[0, -2.1], [1.2, -1.8], [2, -0.9], [2.2, 0.1], [2, 1.2], [1.2, 2], [0.5, 2.2]])),
  part("hickory", cylinder("x", [0, 0], 0.42, 0.55, 2, 33)),
];
/** 10 cm from the edge, on the player's side, one hand beside the other. */
const spot = ({ parts, held }: Figure, key: string, hand: number): Vec3 => {
  const { min, max } = parts.find((p) => p.key === key)!.box, [x, y] = scale(add(min, max), 0.5), way = norm(sub(held!, [x, y, 0])), out = (max[0] - min[0]) / 2 - 12, side = hand * 12 - 6;
  return [x + way[0] * out + way[1] * side, y + way[1] * out - way[0] * side, HIGH + 0.6];
};

export const timpani: Instrument = {
  kind: "timpani", programs: { 47: [41, 50] }, build: kettles, from: (p) => [p.fifths ?? 0, ...tuningOf(p.notes)], struck: { with: beater, most: 2, at: spot, round: true },
  // Whoever plays looks at us over the kettles. Close by one looks over their shoulder.
  hold: (figure) => seen(figure, put(turned("z", 180), moved(-figure.size[0] / 2, figure.size[1] / 2, 0)), [], [-0.2, -1, -1]),
  large: 70, stands: 2.5, alone: -14, turns: () => -10, together: true, under: true,
};
