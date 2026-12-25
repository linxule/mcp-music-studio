/**
 * @file Stage figures: the voices. No singer is drawn, as nobody else is: one sees over their shoulder, as over a
 * pianist's, what they have before them: a microphone, and on a desk clamped to its stand the notes of their voice.
 *
 * What sounds lights the microphone, and the note on the page. A line is sung by whoever's voice it lies in, one in GM 53,
 * a section in unison in a choir (GM 52); chords by women, by men, or by all four, each with the note that lies best for them.
 * The high voices of a choir are at its left for the audience (Vocal Area Network; Wikipedia, "Choir"), so here, from behind, at the right.
 *
 * In centimetres: the RCA 77-DX, 29.2 high, 9.5 wide, 6.4 deep (Radiomuseum), its bands and its fork from photographs
 * (coutant.org); the desk K&M 11505, 48.5 by 24, its lip 4.2, 18.5 to 26.5 from the stand; two pages A4; a foot of 27.5.
 * The voices are those of the New Harvard Dictionary of Music (Yale University Library). How high a mouth is, is my guess.
 */
import type { Instrument } from "../instruments";
import { atTheKeys, type Hold } from "../hold";
import { cross, decal, norm, part, rod, sub, type Face, type Part, type PartOptions, type Vec3 } from "../solids";
import { inChords, type Player } from "../stage-model";
import { fold, loftRings, noteName, rev, ring3d, smooth2, type Figure, type P2 } from "./common";

/** Bass, baritone, tenor, alto, mezzo, soprano: the lowest and the highest note, what the lowest line of the clef sounds, and how high the mouth is. */
const VOICES: Record<string, readonly [low: number, high: number, line: number, mouth: number]> = {
  B: [40, 60, 43, 157], R: [43, 64, 43, 156], T: [47, 67, 52, 154], A: [53, 74, 64, 146], M: [57, 77, 64, 145], S: [60, 81, 64, 143],
};
const middle = (voice: string) => (VOICES[voice]![0] + VOICES[voice]![1]) / 2;

/** On which line a note is written says its letter alone. */
const step = (name: string) => 7 * Number(name.slice(-1)) + "CDEFGAB".indexOf(name[0]!);
/** In spaces of the staff, up from its lowest line. */
const TREBLE: readonly P2[] = [[0.1, 0.9], [0.55, 1.35], [0.95, 0.85], [0.5, 0.1], [-0.35, 0.05], [-1, 0.95], [-0.55, 2.2], [0.35, 3.3], [0.7, 4.6], [0.35, 5.6], [-0.05, 4.7], [0.1, 3], [0.55, -0.6], [0.15, -1.5], [-0.45, -1.2]];
const BASS: readonly P2[] = [[-1, 2.75], [-0.75, 3.7], [0.1, 4], [0.8, 3.3], [0.55, 1.9], [-0.3, 0.8], [-1.1, 0.4]];
const corners = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
/** How much room each takes before a note, and its strokes, in centimetres from the middle of the note's head. */
const SIGNS: Record<string, readonly [wide: number, strokes: P2[][]]> = {
  "♯": [1.1, [corners(-1.74, -1.1, -1.6, 1), corners(-1.4, -1, -1.26, 1.1), corners(-2, -0.5, -1, -0.24), corners(-2, 0.24, -1, 0.5)]],
  "♭": [0.9, [corners(-1.8, -0.6, -1.66, 1.8), [[-1.8, 0.4], [-1.35, 0.62], [-1.32, 0.42], [-1.66, 0.22]], [[-1.35, 0.62], [-1, 0.3], [-1.22, 0.2], [-1.32, 0.42]], [[-1, 0.3], [-1.3, -0.24], [-1.42, -0.1], [-1.22, 0.2]], [[-1.3, -0.24], [-1.8, -0.6], [-1.66, -0.32], [-1.42, -0.1]]]],
  "♮": [0.75, [corners(-1.65, -0.5, -1.51, 1.4), corners(-1.14, -1.4, -1, 0.5), corners(-1.65, -0.5, -1, -0.24), corners(-1.65, 0.24, -1, 0.5)]],
};
const SPACE = 1.3, WIDE = 21, HIGH = 29.7;
/** The desk leans back by 35 degrees: so far back and so far up for each centimetre of the page. */
const BACK = 0.574, UP = 0.819;

/** Something round that is bent, in a plane across `side`. */
export function bent(way: readonly Vec3[], side: Vec3, r: number): Face[] {
  return loftRings(way.map((p, i) => ring3d(p, side, cross(side, norm(sub(way[Math.min(i + 1, way.length - 1)]!, way[Math.max(0, i - 1)]!))), r, 10)), { caps: true });
}

/** Somebody's place, at `o`, turned to the conductor. */
function place(parts: Part[], string: number, voice: string, fifths: number, o: readonly [number, number], turn: number): void {
  const [low, high, line, mouth] = VOICES[voice]!, right: Vec3 = [Math.cos(turn), Math.sin(turn), 0], near: Vec3 = [-right[1], right[0], 0];
  const at = (x: number, y: number, z: number): Vec3 => [o[0] + right[0] * x + near[0] * y, o[1] + right[1] * x + near[1] * y, z];
  /** On the desk: to the right, up the page, and off it. */
  const on = (x: number, up: number, off = 0): Vec3 => at(x, 27 - up * BACK + off * UP, mouth - 50 + up * UP + off * BACK);
  const face = sub(on(0, 0, 1), on(0, 0)), down = sub(on(0, 0), on(0, 1));
  const put = (mat: string, faces: Face[], opts?: PartOptions) => { parts.push(part(mat, faces, opts)); };

  put("lacquer", rev("z", o, [[0, 0], [13.8, 0], [13.8, 1.4], [12.8, 2.2], [1.6, 2.6], [1.6, 5], [1.15, 5], [1.15, 88], [1.6, 88], [1.6, 94], [0.8, 94], [0.8, mouth - 28.6], [1.5, mouth - 28.6], [1.5, mouth - 25.6], [0, mouth - 25.6]], 6, [2, 3, 5, 8, 9, 12, 13]));
  put("lacquer", rod(at(0, 0, mouth - 40), on(0, 12, -1), 0.7));
  for (const [from, to, thick] of [[0, 24, -0.6], [-0.3, 0, 4.2]] as const) put("lacquer", loftRings([-1, thick].map((off) => corners(-24.2, from, 24.2, to).map(([x, up]) => on(x, up, off))), { caps: true, hard: () => true }));
  for (const x of [-WIDE, 0.05]) put("paper", [{ n: face, pts: corners(x, 0, x + WIDE - 0.05, HIGH).map(([x, up]) => on(x, up)) }]);

  // The microphone, from its lower end up, both ends round.
  const foot = mouth - 23.6, round = (z: number, more = 0) => { const q = Math.min(1, Math.max(0, 4.75 - z, z - 24.45) / 4.75), k = Math.max(0.08, Math.sqrt(1 - q * q)); return ring3d(at(0, 0, foot + z), right, near, 4.75 * k + more, 32, 3.2 * k + more); };
  const shell = (mat: string, zs: readonly number[], more = 0, opts?: PartOptions) => put(mat, loftRings(zs.map((z) => round(z, more)), { caps: true }), opts);
  shell("silver", [0, 0.3, 1, 2.2, 4.75, 10.3]); shell("felt", [10.2, 18], 0.15); shell("silver", [12.8, 15.4], 0.3);
  shell("silver", [17.9, 24.45, 25.6, 26.7, 27.7, 28.5, 29, 29.2], 0, {
    key: `s${string}`, strokes: Array.from({ length: 32 }, (_, i) => ({ cls: "gp-str", pts: [18.2, 19.4, 20.6, 21.8, 23, 24.2, 25.4, 26.6, 27.6].map((z, k) => round(z, 0.05)[(i * 2 + (i < 16 ? k : 32 - k)) % 32]!) })),
  });
  put("silver", bent([[-6.4, 18] as P2, ...Array.from({ length: 13 }, (_, i): P2 => [-6.4 * Math.cos((Math.PI * i) / 12), 5 - 7 * Math.sin((Math.PI * i) / 12)]), [6.4, 18] as P2].map(([x, z]) => at(x, 0, foot + z)), near, 0.45));
  for (const s of [-1, 1]) put("silver", rod(at(s * 4.6, 0, foot + 18), at(s * 7.6, 0, foot + 18), 1));

  // Two pages of two lines each, in each line half an octave.
  const ink = (shapes: readonly (readonly P2[])[], opts?: PartOptions) => put("hollow", shapes.map((pts) => ({ n: face, pts: pts.map(([x, up]) => on(x, up, 0.02)) })), opts);
  const head = (x: number, y: number, a: number, b = a) => Array.from({ length: 14 }, (_, i): P2 => { const p = Math.cos((i * Math.PI) / 7) * a, q = Math.sin((i * Math.PI) / 7) * b; return [x + p * 0.94 - q * 0.34, y + p * 0.34 + q * 0.94]; });
  /** What is written before a note. Straight after an E♭ an E needs its natural, or one goes on singing E♭. */
  const sign = (p: number) => { const [name, before] = [noteName(p, fifths), noteName(p - 1, fifths)]; return name.length > 2 ? name[1]! : p > low && before[0] === name[0] ? "♮" : ""; }, wide = (p: number) => SIGNS[sign(p)]?.[0] ?? 0;
  for (let k = 0; k < 4; k++) {
    const notes = [0, 1, 2, 3, 4, 5].map((i) => low + 6 * k + i).filter((p) => p <= high), left = k < 2 ? 0.9 - WIDE : 0.9, end = left + WIDE - 1.8, base = k % 2 ? 4.6 : 19;
    const drawn = (lines: readonly (readonly P2[])[]) => put("paper", [], { strokes: lines.map((pts) => ({ cls: "gp-bass", pts: pts.map(([x, y]) => on(x, y, 0.02)) })) });
    drawn([0, 1, 2, 3, 4].map((i) => [[left, base + i * SPACE], [end, base + i * SPACE]]));
    // A tenor reads an octave higher than he sings: an 8 under his clef.
    if (line === 52) drawn([0.42, 0.5].map((r, i) => { const o = head(left + 1.5, base - 2.5 - i * 0.9, r); return [...o, o[0]!]; }));
    const clef = smooth2(line === 43 ? BASS : TREBLE).map(([x, y]): P2 => [left + 1.3 + x * SPACE, base + y * SPACE]);
    const edge = (i: number, s: number): P2 => { const p = clef[Math.max(0, i - 1)]!, q = clef[Math.min(clef.length - 1, i + 1)]!, l = Math.hypot(q[0] - p[0], q[1] - p[1]) * s; return [clef[i]![0] - (q[1] - p[1]) / l, clef[i]![1] + (q[0] - p[0]) / l]; };
    ink([...clef.slice(1).map((_, i) => [edge(i, 6), edge(i + 1, 6), edge(i + 1, -6), edge(i, -6)]), ...(line === 43 ? [head(left + 0.4, base + 2.9 * SPACE, 0.4), head(left + 2.8, base + 3.5 * SPACE, 0.22), head(left + 2.8, base + 2.5 * SPACE, 0.22)] : [])]);
    let x = left + 3.2;
    const room = (end - x - notes.reduce((sum, p) => sum + 1.64 + wide(p), 0)) / 6;
    for (const p of notes) {
      const from = x - room / 2, c = x + wide(p) + 0.82, name = noteName(p, fifths), lines = (step(name) - step(noteName(line))) / 2, y = base + lines * SPACE, key = `s${string}f${p - low}`;
      x = c + 0.82 + room;
      ink([
        head(c, y, 0.84, 0.64), lines < 2 ? corners(c + 0.61, y, c + 0.8, y + 4.2) : corners(c - 0.8, y - 4.2, c - 0.61, y),
        ...[-3, -2, -1, 5, 6].filter((l) => (l < 0 ? l >= lines : l <= lines)).map((l) => corners(c - 1.15, base + l * SPACE - 0.06, c + 1.15, base + l * SPACE + 0.06)),
        ...(SIGNS[sign(p)]?.[1] ?? []).map((pts) => pts.map(([a, b]): P2 => [c + a, y + b])),
      ], { key });
      put("cell", [], { key, decals: [decal(on(c, y, 0.03), right, down, `<circle class="dot" r="0.95"/>`, [from - c, y - (k % 2 ? 14.6 : 29.4), x - room / 2 - c, y - (k % 2 ? 0.2 : 15)])] });
    }
  }
}

/** `who`: a letter for each place, from the left. Those of one voice sing as one. `fifths`: the key of the piece, which says whether one reads C♯ or D♭. */
export function singers(who: string, fifths = 0): Figure {
  const parts: Part[] = [], n = who.length, voices = [...new Set(who)], APART = 58, FAR = 300;
  [...who].forEach((voice, i) => { const x = (i - (n - 1) / 2) * APART, turn = -Math.asin(x / FAR); place(parts, voices.indexOf(voice), voice, fifths, [x + (n * APART) / 2, 14 + FAR * (Math.cos(turn) - 1)], turn); });
  const lowest = VOICES[voices[0]!]![0], highest = VOICES[voices.at(-1)!]![1];
  /** Who takes which note of a chord, from the lowest up: nobody two, and all as near the middle of their voices as can be. */
  const share = (ps: readonly number[], from = 0): { off: number; by: number[] } => {
    let best = { off: ps.length ? Infinity : 0, by: [] as number[] };
    for (let i = from; i <= voices.length - ps.length && ps.length; i++) {
      const [low, high] = VOICES[voices[i]!]!, rest = ps[0]! >= low && ps[0]! <= high && share(ps.slice(1), i + 1), off = rest ? rest.off + Math.abs(middle(voices[i]!) - ps[0]!) : Infinity;
      if (rest && off < best.off) best = { off, by: [i, ...rest.by] };
    }
    return best;
  };
  return {
    kind: "singers", parts, size: [n * APART, 43, 6 + Math.max(...voices.map((voice) => VOICES[voice]![3]))], focus: { min: [5, 12, 95], max: [n * APART - 5, 41, 128] },
    light(pitches) {
      const ps = [...new Set(pitches.map((p) => fold(p, lowest, highest)))].sort((a, b) => a - b), { off, by } = share(ps);
      // More notes than voices, or all of them high: a voice divides.
      return ps.flatMap((p, k) => { const i = off < Infinity ? by[k]! : share([p]).by[0]!; return [`s${i}`, `s${i}f${p - VOICES[voices[i]!]![0]}`]; });
    },
    pitchOf(key) { const [, i, k] = /^s(\d+)(?:f(\d+))?$/.exec(key) ?? [], voice = voices[Number(i)]; return voice ? (k ? VOICES[voice]![0] + Number(k) : Math.round(middle(voice))) : null; },
  };
}

/** Who it takes for this part: for a line whoever it lies best for, in a choir three of them; for chords a women's choir, a men's or a mixed one. */
export function whoSings({ low, high, notes }: Pick<Player, "low" | "high" | "notes">, choir: boolean): string {
  const beyond = (voice: string) => Math.max(0, VOICES[voice]![0] - low) + Math.max(0, high - VOICES[voice]![1]), aside = (voice: string) => Math.abs(2 * middle(voice) - low - high);
  const best = Object.keys(VOICES).sort((a, b) => beyond(a) - beyond(b) || aside(a) - aside(b))[0]!;
  return inChords(notes) || (choir && beyond(best)) ? (low >= VOICES.A![0] ? "AMS" : high <= VOICES.T![1] ? "BRT" : "BTAS") : best.repeat(choir ? 3 : 1);
}

/** Close by one sees the microphones too; whoever sings along, the notes. */
const hold: Hold = (figure, how) => {
  const [all, notes] = [figure.size[2], figure.focus!.max[2]].map((top) => atTheKeys(-0.65)({ ...figure, focus: { min: figure.focus!.min, max: [figure.focus!.max[0], figure.focus!.max[1], top] } }, how));
  return { ...all!, hands: notes!.near };
};
const singing = { build: singers, hold, turns: (u: number) => (u <= 0 ? -30 : 28), alone: -16 };
export const voices: Instrument[] = [
  { ...singing, kind: "voice", programs: { 53: [60, 76] }, from: (p) => [whoSings(p, false), p.fifths ?? 0] },
  { ...singing, kind: "choir", programs: { 52: [48, 72] }, from: (p) => [whoSings(p, true), p.fifths ?? 0], large: 30, stands: -1.6 },
];
