/**
 * @file Stage figures: the pan flute as it is made in Romania (nai): a row of tubes, closed below, bent round whoever plays it.
 *
 * Measured on Plaschke's photographs of one with 22 tubes, against the 34 cm that Hofmann gives for the width of theirs. The sizes are
 * those of the shops: in G from G4 (22 tubes), D4 (25) or G3 (29), in C from middle C (22). The long tubes are at the player's right.
 * What lies between two tubes is played on the upper one: its foot goes away from the body, and the lip covers more of its mouth.
 * A tube is a quarter of a wave long and a little more, for the wax in it. Not settled: how wide the lowest are, for which I found no measures.
 */
import { part, type Part, type Vec3 } from "../solids";
import type { Instrument } from "../instruments";
import { atTheLips } from "../hold";
import { fold, loftRings, nextSurfId, rev, ring3d, type Figure } from "./common";

/** The lowest tube and the highest, and on which note its key is built. */
const SIZES = [[67, 103, 7], [62, 103, 7], [60, 96, 0], [55, 103, 7]] as const;
/** The smallest on which a part can be played. Every tube goes down a semitone, the lowest too. */
export const panFluteFor = (low: number, high: number): number => (SIZES.find(([from, to]) => low >= from - 1 && high <= to) ?? SIZES[3])[0];

/** How far round it goes from its middle, in radians. */
const BEND = 0.75;

export function panFlute(lowest = 67): Figure {
  const [from, to, home] = SIZES.find(([low]) => low === lowest)!, parts: Part[] = [], tubes: number[] = [], wood: Vec3[][] = [];
  for (let p = from; p <= to; p++) if ([0, 2, 4, 5, 7, 9, 11].includes((p + 12 - home) % 12)) tubes.push(p);
  const wide = (p: number) => 2.4 - (p - 67) * 0.039, long = (p: number) => 3 + 19.3 * 2 ** ((67 - p) / 12);
  const R = tubes.reduce((sum, p) => sum + wide(p), 0) / 2 / BEND, back = R * Math.cos(BEND) - 2, top = long(from) + 5.6;
  /** So far along the row, and so far in front of it. */
  const at = (along: number, by: number, z: number): Vec3 => { const a = along / R - BEND; return [R * Math.sin(BEND) + (R + by) * Math.sin(a), (R + by) * Math.cos(a) - back, z]; };
  let s = 0;
  tubes.forEach((p, i) => {
    const r = wide(p) / 2, foot = top - long(from + ((to - from) * i) / (tubes.length - 1)), key = `t${p}`, a = (s + r) / R - BEND, c = at(s + r, 0, top + 0.02);
    const mouth = ring3d(c, [Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], r * 0.72, 24), n: Vec3 = [0, 0, 1];
    parts.push(
      part("cane", rev("z", [c[0], c[1]], [[r - 0.04, foot], [r - 0.04, top - r * 0.35], [r * 0.85, top], [0, top]]), { key }),
      // The mouth; and the half of it that the lip covers.
      part("hollow", [{ n, pts: mouth.slice(0, 13) }], { key: `${key}o` }), part("hollow", [{ n, pts: [...mouth.slice(12), mouth[0]!] }], { key: `${key}b` }),
    );
    // The wood in which they stand goes along under them, deepest where they are long.
    for (const t of i === 0 ? [-0.3, r] : p === to ? [s + r, s + 2 * r + 0.3] : [s + r]) {
      const by = 0.75 + r * 0.65, low = foot - 1.7 - 3.8 * Math.exp(-t / 4);
      wood.push([at(t, -by, low), at(t, by, low), at(t, by, foot + 0.9), at(t, -by, foot + 0.9)]);
    }
    s += 2 * r;
  });
  const sides = [0, 1, 2, 3].map(nextSurfId);
  parts.push(part("rosewood", loftRings(wood, { caps: true }).map((q, k) => (q.strip ? { ...q, strip: [sides[k % 4]!, k >> 2, wood.length + 1, 0] as const } : q))));
  const has = new Set(tubes);
  return {
    kind: "panflute", parts, size: [2 * R * Math.sin(BEND), R - back + 2, top], held: at(s * 0.45, -1.2, top),
    light: (pitches) => pitches.map((p) => fold(p, from - 1, to)).flatMap((p) => (has.has(p) ? [`t${p}`] : [`t${p + 1}`, `t${p + 1}b`])),
    pitchOf: (key) => { const [, p, flat] = /^t(\d+)(b?)o?$/.exec(key) ?? []; return p ? Number(p) - (flat ? 1 : 0) : null; },
  };
}

export const panFlutes: Instrument = { kind: "panflute", programs: { 75: [67, 84] }, build: panFlute, from: (p) => [panFluteFor(p.low, p.high)], oneByOne: true, hold: atTheLips([0, 0, 1], [0, -1, 0], [-0.16, 1, -0.9]), alone: 12 };
