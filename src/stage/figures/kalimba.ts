/**
 * @file Stage figures: the kalimba, a board with a sound hole and 17 steel tines, 18.5 cm long, 11.7 wide at the far end
 * and 13.6 at the player's. Tines, bar, bridge and hole measured on a maker's photograph from above (Gecko K17M; its
 * outside as sellers of it and of Stagg's KALI-PRO17 give it); a tine is as long as one over the root of its frequency, which the
 * photograph confirms to 3 mm. They are a little wider here than their 4.3 mm.
 *
 * The longest tine is in the middle and the scale goes out from it, left and right in turn: D left, E right, F left. The
 * stickers on the photograph and Kalimba Magic's chart say so; a page that has them the other way round is wrong.
 * Music below the middle C has the one of 21 tines, from the F under it. The tines are tuned to the key of the piece, and
 * one that the piece leaves free to a note outside of it, as players do with a small hammer.
 *
 * What cannot be played so, a C and a C sharp of one octave, has a chromatic one with a second row. On a maker's photograph from
 * above (Hluru, 34 tines) nearly every tine has the one a semitone higher right above it, F over E and C over B too, 3.2 tines'
 * distance further back; its four in the middle go on downwards instead, which is left out here. Seeds' of 41 has the range of the
 * larger one here, F3 to F6. How far the rows are one above the other is ours. Hugh Tracey's has the second row on its back, where
 * nobody would see it.
 *
 * Both hands hold it from the sides and the thumbs push the tips down and slide off. As with keys we see it from its player's side.
 */
import { moved, put, turned } from "../ink/space";
import { seen } from "../hold";
import type { Instrument } from "../instruments";
import type { Player } from "../stage-model";
import { part, prism } from "../solids";
import { RAD, flatDecal, fold, noteName, pBox, pCyl, pRod, small, tongue, type Figure, type P2 } from "./common";

/** Of all white keys the one of this number, and the number of the highest tine, an E. */
const white = (i: number) => 12 * Math.floor(i / 7) + [0, 2, 4, 5, 7, 9, 11][i % 7]!, LAST = 51;
/**
 * The note as this instrument has it: octaves nearer if it is beyond the ends. The ends are the white keys of the outermost tines
 * even where these are tuned a semitone inwards: in D major a C beside the lowest, a C sharp, must not light the C an octave up.
 */
const within = (p: number, tines: readonly number[], second = false) => fold(p, Math.min(white(LAST + 1 - tines.length), tines[0]!), Math.max(white(LAST), tines.at(-1)!) + Number(second));

/** What is written on tine `i` when it is tuned to `p`. Two semitones from its white key is always another white one. */
const nameOf = (i: number, p: number) => { const sign = ["♭", "", "♯"][p - white(i) + 1]; return sign === undefined ? noteName(p)[0]! : "CDEFGAB"[i % 7]! + sign; };

/** What a key wants tine `i` to be: F C G D A E B is the order in which it makes notes sharp, and the other way round flat. Without a key (NaN) none is. */
const inKey = (i: number, fifths: number) => { const turn = [1, 3, 5, 0, 2, 4, 6][i % 7]!; return white(i) + Number(turn < fifths) - Number(turn >= 7 + fifths); };

/** What the tines are tuned to, from the longest on: each to a white key, or a semitone beside it. And before that, whether it takes a second row over the white keys. */
export function tuning({ low, fifths = NaN, notes }: Pick<Player, "low" | "fifths" | "notes">): [second: boolean, ...tines: number[]] {
  const n = low < 60 ? 21 : 17, tines = Array.from({ length: n }, (_, k) => inKey(LAST + 1 - n + k, fifths));
  const wanted = new Set(notes.map((n) => within(n.pitch, tines)));
  for (const p of wanted) if (!tines.includes(p)) {
    const free = [p - 1, p + 1].filter((q) => tines.includes(q) && !wanted.has(q)).map((q) => tines.indexOf(q));
    // Of two the one that has the note's letter: in D major the C sharp becomes a C, and not the B a B sharp.
    const best = free.find((k) => nameOf(LAST + 1 - n + k, p) === noteName(p, fifths).slice(0, -1)) ?? free[0];
    if (best === undefined) return [true, ...tines.map((_, k) => white(LAST + 1 - n + k))];
    tines[best] = p;
  }
  return [false, ...tines];
}

const PITCH = 0.66, WIDE = 0.52, THICK = 0.13, TOP = 3.4, UNDER = 4.4, BRIDGE = 5.6;
/** The second row: so much further back, and so much higher, where it is clear of the bar that holds the first. */
const BACK = 2.1, UP = 0.95;

/**
 * `fifths`: the key of the piece. A tine that is only as the key wants it has its own name, and one tuned for the piece the note's, as the caption says it.
 * `second`: with a second row, a semitone higher; the first is in C then, and all are called as in the caption.
 */
export function kalimba(fifths: number, second: boolean, ...tines: number[]): Figure {
  const n = tines.length, more = (n - 17) * 0.32, W = 13.6 + 2 * more, L = 18.5 + more, mid = W / 2;
  /** Half its width, so far from the end where the tines are held. */
  const half = (y: number) => 5.85 + more + (y / L) * 0.95;
  const corner = (x: number, y: number, from: number): P2[] => [0, 30, 60, 90].map((a) => [x + Math.cos((from + a) * RAD), y + Math.sin((from + a) * RAD)]);
  const hole = 12.6 + more, end = (n * PITCH) / 2 + 0.14;
  const parts = [
    part("wood", prism([...corner(mid + half(1) - 1, 1, -90), ...corner(mid + half(L) - 1, L - 1, 0), ...corner(mid - half(L) + 1, L - 1, 90), ...corner(mid - half(1) + 1, 1, 180)], "z", 0, TOP, true), {
      decals: [flatDecal([mid, hole, TOP], `<circle class="hole" r="1.55"/><circle class="rosette" r="2.5"/>`)],
    }),
    // The two bars under the tines are of another wood, which does not sing: between the tines one would see it as red notes.
    pBox("rosewood", mid - end, 1.3, TOP, mid + end, 2.3, UNDER), pBox("rosewood", mid - end, BRIDGE - 0.35, TOP, mid + end, BRIDGE + 0.35, UNDER - 0.3),
    pRod("silver", [mid - end, BRIDGE, UNDER - 0.2], [mid + end, BRIDGE, UNDER - 0.2], 0.2), pRod("silver", [mid - end - 0.2, 3.5, UNDER + THICK + 0.24], [mid + end + 0.2, 3.5, UNDER + THICK + 0.24], 0.24),
    ...[-1, 1].map((s) => pCyl("silver", "z", [mid + s * end, 3.5], 0.22, 0.22, TOP, UNDER + THICK + 0.7)),
  ];
  if (second) {
    parts.push(pRod("silver", [mid - end, BRIDGE - BACK, UNDER + UP - 0.2], [mid + end, BRIDGE - BACK, UNDER + UP - 0.2], 0.2), pRod("silver", [mid - end - 0.2, 1.5, UNDER + UP + THICK + 0.24], [mid + end + 0.2, 1.5, UNDER + UP + THICK + 0.24], 0.24));
    for (const s of [-1, 1]) for (const y of [1.5, 3.5]) parts.push(pCyl("silver", "z", [mid + s * end, y], 0.22, 0.22, TOP, UNDER + UP + THICK + (y < 2 ? 0.7 : 0)));
  }
  const row = (key: string, back: number, up: number, semitone: number) => {
    const names = tines.map((p, k) => { const i = LAST + 1 - n + k; return !second && p === inKey(i, fifths) ? nameOf(i, p) : noteName(p + semitone, fifths).slice(0, -1); });
    // With signs they are wider than a tine: neighbours stand at two heights in turn.
    const signs = names.some((name) => name.length > 1);
    tines.forEach((tine, k) => {
      // The middle one, and then left and right in turn. Of two rows one sees the tips, and their names are there.
      const p = tine + semitone, x = mid + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * PITCH, r = WIDE / 2, tip = BRIDGE - back + 5.2 * 2 ** ((60 - p) / 24) - r, z = UNDER + up, odd = signs && Math.ceil(k / 2) % 2;
      parts.push({ ...tongue(key + p, [[x - r, 0.8 - up / 2], [x + r, 0.8 - up / 2], ...[0, 45, 90, 135, 180].map((a): P2 => [x + r * Math.cos(a * RAD), tip + r * Math.sin(a * RAD)])], z, z + THICK, small([x, second ? tip - (odd ? 1.4 : 0.25) : odd ? 5.12 : 4.55, z + THICK], 0.5, names[k]!)), limb: key + p });
    });
  };
  row("k", 0, 0, 0);
  if (second) row("u", BACK, UP, 1);
  return {
    kind: "kalimba", parts, size: [W, L, second ? 6.2 : 5], focus: { min: [mid - end, 3, TOP], max: [mid + end, hole, second ? 6 : 5] },
    hinges: new Map(tines.flatMap((p) => [[`k${p}`, [[0, BRIDGE, UNDER], 5, "x"]], [`u${p + 1}`, [[0, BRIDGE - BACK, UNDER + UP], 5, "x"]]] as const)),
    light: (pitches) => pitches.map((p) => within(p, tines, second)).flatMap((p) => (tines.includes(p) ? [`k${p}`] : second ? [`u${p}`] : [])),
    pitchOf: (key) => Number(key.slice(1)),
  };
}

export const kalimbas: Instrument = {
  kind: "kalimba", programs: { 108: [60, 84] }, build: kalimba, from: (p) => [p.fifths ?? NaN, ...tuning(p)], plucked: true, together: true, alone: -14, turns: (u) => -14 - 14 * u,
  hold: (figure) => seen(figure, put(moved(0, 0, 112), turned("x", 42), moved(-figure.size[0] / 2, figure.size[1] / 2, 0)), [], [0.12, 1, -1.1]),
};
