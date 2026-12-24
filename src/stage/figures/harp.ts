/**
 * @file Stage figures: the concert harp, 188 cm high and 86 deep, 47 strings from C1 to G7. Measured on a photograph of a
 * double-action pedal harp (Museum für Kunst und Gewerbe, Hamburg, 1995.245) and made as high as a grand is today.
 *
 * It is made as it is played, its strings upright: x to the player's left, y away from them, z up, the pillar in front.
 * The strings are tuned in C♭. A pedal turns a disc on each string of its name, and a second one: each stops it a
 * semitone shorter. So a string has three places: open it is flat, at the first disc natural, at the second sharp.
 * The lowest C and D and the highest G have no discs, and are tuned natural (Wikipedia, "Pedal harp").
 */
import { decal, part, rod, rotate, type Face, type Part, type Vec3 } from "../solids";
import { cell, extrude, fold, insetPoly, lerpTable, loftRings, noteName, rev, smooth2, type Figure, type P2 } from "./common";
import { wires } from "./keywork";

const STRINGS = 47;
const bare = (i: number) => i < 2 || i === STRINGS - 1;
/** What a string sounds with its pedal up. */
const open = Array.from({ length: STRINGS }, (_, i) => 23 + 12 * Math.floor(i / 7) + [0, 2, 4, 5, 7, 9, 11][i % 7]! + Number(bare(i)));
/** The neck's edges and the middle of the soundboard, as seen from the player's left, y and z. */
const OVER: readonly P2[] = [[70, 187.5], [64, 186.6], [45, 177], [34.5, 161], [27, 140], [19.5, 133], [8, 140], [0.5, 137], [-0.5, 128]];
const UNDER: readonly P2[] = [[8.8, 131], [18.9, 124.4], [31.2, 123.5], [39.4, 130.4], [45.5, 146], [53.6, 160.2], [70, 170.1]];
const board = (y: number) => 26 + (64.5 - y) * 1.752;

/** `fifths`: the key of the piece. */
export function harp(_program = 46, fifths = 0): Figure {
  const parts: Part[] = [], over = smooth2(OVER), under = smooth2(UNDER), neck = [...over, ...under];
  parts.push(part("rosewood", extrude(neck, "x", -5, -1.2, () => true)), part("silver", extrude(insetPoly(neck, 1.3), "x", -1.2, -0.8)));
  // The box: a flat board in front, the wood behind it round, wide below and narrow at the shoulder.
  const across = (y: number, w: number, deep: number, end?: number) => Array.from({ length: 17 }, (_, i): Vec3 => { const a = (Math.PI * i) / 16, d = Math.sin(a) * deep; return [Math.cos(a) * w, y - d * 0.87, end ?? board(y) - d * 0.5]; });
  const box = (mat: string, ...rings: Vec3[][]) => parts.push(part(mat, loftRings(rings, { caps: true, hard: (i) => i === 16 })));
  box("maple", across(4, 4, 6), across(6, 6, 7), across(35, 15, 13), across(63, 24, 17));
  box("rosewood", across(63, 24, 17), across(63, 24, 17, 16));
  parts.push(part("spruce", rod([0, 63, board(63) + 0.2], [0, 6, board(6) + 0.2], 0.8)));
  // The pillar and its crown, on the foot in which the seven pedals are: D C B at the left, E F G A at the right.
  parts.push(part("rosewood", rev("z", [0, 72.3], [[7, 17], [6, 22], [3.8, 28], [3.2, 34], [3, 150], [4.2, 151], [4.2, 155], [3.3, 157], [4.2, 166], [6, 180], [7.2, 181], [7.2, 187], [5, 188], [0, 188]], 6), {
    strokes: Array.from({ length: 10 }, (_, i) => ({ cls: "purfling", pts: [36, 148].map((z): Vec3 => [Math.cos(i * 0.628) * 3.15, 72.3 + Math.sin(i * 0.628) * 3.15, z]) })),
  }));
  const foot: Vec3 = [0, 48, 0], level = (p: Face[]) => rotate(p, "x", 5.2, foot);
  parts.push(part("rosewood", level(extrude([[-22, 46], [22, 46], [19, 66], [9, 84], [-9, 84], [-19, 66]], "z", 2.5, 18))));
  for (let i = 0; i < 7; i++) { const x = (i < 4 ? i - 4 : i - 3) * 4.6; parts.push(part("silver", level(wires([[x, 47, 8], [x * 1.15, 38, 6.5], [x * 1.18, 33, 6.5]], 0.7)))); }

  for (let i = 0; i < STRINGS; i++) {
    const y = 62.5 - 1.4 * i + 0.0056 * i * i, low = board(y), hole = lerpTable(y, under) + 1, nut = low + (hole - low) * 2 ** ((bare(i) ? 1 : 2) / 12), wide = 1.3 - i * 0.006, name = "cdefgab"[i % 7]!;
    parts.push(part("metal", [], { key: `s${i}`, cls: "str", strokes: [{ pts: [[0, y, low - 0.6], [0, y, low], [0, y, nut], [-0.6, y - 0.5, nut + 3]], cls: `wire w${Math.min(3, i >> 3)} ${name === "c" || name === "f" ? name : "gut"}` }] }));
    // Its three places: where it is plucked, and where its discs are.
    for (const [k, at, up, down] of [[1, low + (hole - low) * 0.42, (hole - low) * 0.57, (hole - low) * 0.42], [0, nut, 1.6, 1], [2, hole, 1, 1]] as const) {
      if (k === 1 || !bare(i)) parts.push(cell(`s${i}f${bare(i) ? 0 : k}`, "cell", [decal([0.1, y, at], [0, -1, 0], [0, 0, -1], `<circle class="dot" r="${wide * 0.45}"/>` + (k === 1 ? "" : `<circle class="g-screw" r="${wide * 0.3}"/>`), [-wide / 2, -up, wide / 2, down])]));
    }
  }
  return {
    kind: "harp", parts, size: [48, 88, 189], held: foot,
    // Where the hands are: near enough that each string can be pressed.
    focus: { min: [-2, 8, 84], max: [2, 50, 156] },
    // D♭ is on the D string and C♯ on the C string, as the note is called in this key. Two notes that would need one string: one takes the string beside.
    light(pitches) {
      const taken = new Set<number>();
      return [...new Set(pitches.map((p) => (p === 25 ? 37 : fold(p, 24, 103))))].flatMap((p) => {
        for (const k of [1, ...(noteName(p, fifths)[1] === "♭" ? [0, 2] : [2, 0])]) {
          const i = open.indexOf(p - k);
          if (i >= 0 && !taken.has(i) && !(k && bare(i))) { taken.add(i); return [`s${i}`, `s${i}f${k}`]; }
        }
        return [];
      });
    },
    pitchOf(key) { const [, i, k] = /^s(\d+)(?:f(\d))?$/.exec(key) ?? []; return i === undefined ? null : open[Number(i)]! + Number(k ?? !bare(Number(i))); },
  };
}
