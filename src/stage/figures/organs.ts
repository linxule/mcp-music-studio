/**
 * @file Stage figures: the organs. x to the right of whoever plays, y toward them, z up; the low keys are at the left.
 *
 * The church organ is one for a house or a choir. Its console is that of the American Guild of Organists (Standard
 * Console Specifications): two manuals of 61 keys, 32 pedals 6.35 cm apart in a fan and a hollow of 259 cm radius, the lower
 * manual 74.9 over them, the upper one 6.4 higher and 10.8 further back. Before it stand the 61 pipes of a Principal 4′: 122 cm
 * for the lowest C, half of that for each octave, 7.8 wide, and half of that for every sixteen (Töpfer); C, D, E at the left and
 * C♯, D♯, F at the right, as on a chest. They are the lower manual's, and the pipe of a key that is down speaks.
 *
 * The Hammond B-3 is 124 × 73 × 97.5 cm, its Leslie 122 is 74 × 52 × 104 (Hammond's service manual and pages; the rest from
 * photographs). How high its keys are is measured on a photograph and good for three centimetres. The twelve keys in reversed
 * colours at the left choose a setting and sound nothing; B is down, with which the percussion and the second nine drawbars sound.
 *
 * The reed organ is an American one for a parlour, F to f‴, measured by the width of its keys on photographs of a Kansas
 * Organ Co. (up to the lid) and a Mason & Hamlin (the high back, here without its carving).
 */
import { atTheKeys } from "../hold";
import type { Instrument } from "../instruments";
import { box, decal, part, rotate, translate, type Part, type Vec3 } from "../solids";
import { bez, extrude, flatDecal, fold, isBlack, keyRange, keysFocus, mirrorX, pBox, pCyl, pLathe, type Figure, type P2 } from "./common";
import { pianoKeys } from "./piano";

/** What a manual's first and last key sound with an 8′ stop. */
const LOW = 36, HIGH = 96;
/** The upper manual is so much higher and further back than the lower. */
const UP = 6.4, BACK = 10.8;

/**
 * Two manuals; the lower one's keys end at `y` and are `z` high. From the note `split` on the music is on the upper one. Its keys are
 * `k`, the same notes on the other manual `u`. Those light when somebody presses them, but do not go down: with both manuals and the
 * pedals there would be more to move than the renderer has room for (127 poses, src/stage/ink/ink.ts).
 */
function manuals(x: number, y: number, z: number, split: number) {
  const [lower, upper] = [0, 1].map((up) => pianoKeys(LOW, HIGH, x, y - 15 - up * BACK, z - 2.2 + up * UP)), of = (keys: Part[], up: boolean) =>
    keys.map((p) => { const n = p.key!.slice(1); return Number(n) >= split === up ? p : { ...p, key: `u${n}` }; });
  return { ...lower!, parts: [...of(lower!.parts, false), ...of(upper!.parts, true)] };
}

/** Pedals from C up, away from the player to `y`, `z` high in the middle; `hollow`: 1 if they are higher at both sides. */
function pedals(count: number, x: number, y: number, z: number, long: number, hollow: 0 | 1): Part[] {
  const white = Array.from({ length: count }, (_, i) => i).filter((i) => !isBlack(i));
  return Array.from({ length: count }, (_, i) => {
    const black = isBlack(i), turn = (white.filter((w) => w < i).length - (black ? 0.5 : 0) - (white.length - 1) / 2) * 1.405, top = z + (hollow * (turn * 4.52) ** 2) / 518;
    const solid = black ? box(x - 1.2, y, top - 3, x + 1.2, y + 16.5, top + 3.4) : box(x - 1.2, y, top - 4, x + 1.2, y + long, top), key = `q${LOW + i}`;
    return part(black ? "ebony" : "ivory", rotate(solid, "z", turn, [x, y + 275.5, 0]), { key, limb: key });
  });
}
const moves = Object.fromEntries(Array.from({ length: 32 }, (_, i): [string, Vec3] => [`q${LOW + i}`, [0, 0, -1.3]]));

/**
 * With pedals: what is lower than the manual is the pedal an octave above it, with a 16′ stop; what is higher is the key an octave
 * below it, with a 4′ stop. Whoever presses a pedal, or a key where the music is not, plays that one. `speaks`: what sounds with a key.
 */
const played = (kind: string, size: Vec3, parts: Part[], focus: Figure["focus"], speaks: (p: number) => string[]): Figure => ({
  kind, size, parts, focus, moves,
  light: (pitches, { pressed = "" } = {}) => (/^[uq]/.test(pressed) ? [pressed] : pitches.map((p) => fold(p, 24, HIGH)).flatMap((p) => [p < LOW ? `q${p + 12}` : `k${p}`, ...speaks(p)])),
  pitchOf: (key) => { const [, row, n] = /^([kupq])(\d+)$/.exec(key) ?? []; return row ? Number(n) - (row === "q" ? 12 : 0) : key === "horn" ? 60 : null; },
});

type Block = [x0: number, y0: number, z0: number, x1: number, y1: number, z1: number];
const across = (mat: string, side: readonly P2[], x0: number, x1: number, round: (i: number) => boolean = () => false): Part => part(mat, extrude(side, "x", x0, x1, round));

export function churchOrgan(lo: number, hi: number): Figure {
  const W = 204, X = W / 2, CASE = 55, KEYS = 93.5, Z = 88, CHEST = 104, BOARD = KEYS - 15 - BACK, parts: Part[] = [];
  const kb = manuals(X - 42.3, KEYS, Z, Infinity), wood = (...at: Block) => parts.push(pBox("wood", ...at));
  const panels = [6, W - 30].map((x) => `<rect class="gp-trim" x="${x}" y="8" width="24" height="80"/>`).join("");
  parts.push(pBox("wood", 0, 0, 0, W, CASE, CHEST - 4, { decals: [decal([0, CASE, CHEST - 4], [1, 0, 0], [0, 0, -1], panels)] }));
  wood(-1.5, -1.5, CHEST - 4, W + 1.5, CASE + 1.5, CHEST);
  // The console on two brackets: the board with the stops, what the keys lie on, and its cheeks; on it the desk.
  wood(X - 64, CASE, 80, X + 64, BOARD, CHEST + 0.5);
  wood(X - 46, BOARD, 80, X + 46, KEYS + 1, 85.6);
  wood(X - 42.3, BOARD, 85.6, X + 42.3, KEYS - 16, Z + UP - 2.3);
  for (const s of [-1, 1]) {
    const x = X + s * 44.4;
    parts.push(across("wood", [[BOARD, 85.6], [KEYS + 1, 85.6], [KEYS + 1, 89], [KEYS - 5, 91], [KEYS - 11, 97], [BOARD, 99]], x - 1.9, x + 1.9), across("wood", [[CASE, 80], [KEYS - 3, 80], [KEYS - 3, 77], [CASE, 50]], x - 1.9, x + 1.9));
    for (const at of [51.5, 58.5]) for (let i = 0; i < 4; i++) parts.push(pLathe("ebony", "y", [X + s * at, 84.5 + i * 5], [[0.7, 0], [0.7, 2.8], [1.7, 3.4], [1.7, 4.8], [0, 5.2]].map(([r, y]): P2 => [r!, BOARD + y!]), 6, [1, 3]));
  }
  wood(X - 34, CASE + 6, CHEST + 0.5, X + 34, CASE + 11, CHEST + 2);
  parts.push(part("wood", rotate(box(X - 34, CASE + 6, CHEST + 0.5, X + 34, CASE + 7.6, CHEST + 24), "x", 14, [0, CASE + 6, CHEST + 0.5])));
  // The pipes, from both ends to the middle. The small ones have thinner lines, or from afar they would be one dark spot.
  const y = CASE - 6;
  for (let i = 0, ends = [4.1, 4.1]; i <= HIGH - LOW; i++) {
    const wide = 7.8 * 2 ** (-i / 16), r = wide / 2, from = (ends[i % 2]! += wide + 0.4) - r, x = i % 2 ? W - from : from, small = i > 26, mouth = CHEST + 20 + i / 4, top = mouth + 122 * 2 ** (-i / 12);
    const lips = small ? "" : `<path class="g-tick" d="M${-r * 0.6} 0L0 ${-r * 2.6}L${r * 0.6} 0"/>`;
    parts.push(pLathe(small ? "steel" : "metal", "z", [x, y], [[r * 0.3, CHEST], [r, mouth], [r, top]], 6, [], { key: `p${LOW + i}`, decals: [
      decal([x, y + r, mouth + r * 0.9], [1, 0, 0], [0, 0, -1], `<rect class="mouth" x="${-r * 0.6}" y="0" width="${r * 1.2}" height="${r * 0.45}"/>${lips}`),
      flatDecal([x, y, top], `<circle class="hole" r="${r * 0.85}"/>`),
    ] }));
  }
  // The pedals come out from under the case and end on a board that is as hollow as they are. Between E and F, the shoe of the swell.
  const hollow = Array.from({ length: 9 }, (_, i): P2 => { const x = (i - 4) * 13; return [X + x, 13.6 + (x * 1.25) ** 2 / 518]; });
  parts.push(...pedals(32, X, CASE, 13, 68.6, 1), part("wood", extrude([...hollow, [X + 52, 0], [X - 52, 0]], "y", 122, 129.5, (i) => i < 8)));
  parts.push(part("ebony", rotate(box(X - 1, CASE + 8, 22, X + 8, CASE + 10, 48), "x", 41, [0, CASE + 10, 22])));
  // The bench is open: one sees the pedals under it.
  for (const s of [-1, 1]) wood(X + s * 59 - 2, 99, 0, X + s * 59 + 2, 131, 61);
  wood(X - 64, 98, 61, X + 64, 132, 65);
  return played("pipe organ", [W, 132, CHEST + 142], [...parts, ...kb.parts], keysFocus(kb, lo, hi, BOARD - 4, KEYS + 2, Z - 4, Z + 12), (p) => (p < LOW ? [] : [`p${p}`]));
}

/** How far out each of the nine drawbars is, 0 to 8: for a round tone, for the clicks of the percussion, and all that there is. */
const DRAWN: Readonly<Record<number, string>> = { 16: "888800000", 17: "888000000", 18: "888888888" };
/** The two that are lower than the key are brown, octaves are white, fifths and thirds black. */
const BARS = ["wood", "wood", "ivory", "ivory", "ebony", "ivory", "ebony", "ebony", "ivory"];

/**
 * Two hands have a manual each, with middle C between them. One hand has the upper one, and so has all that is played with the
 * percussion, which only that one has. The percussive organ stands without a Leslie.
 */
export function drawbarOrgan(program: number, twoHands: boolean, lo: number, hi: number): Figure {
  const W = 124, X = W / 2, C = 31, KEYS = 71, Z = 82, drawn = DRAWN[program]!, leslie = program !== 17, parts: Part[] = [];
  const kb = manuals(C, KEYS, Z, twoHands && leslie ? 60 : 0), put = (mat: string, ...at: Block) => parts.push(pBox(mat, ...at));
  const legs = (xs: number[], ys: number[], profile: readonly P2[]) => { for (const x of xs) for (const y of ys) parts.push(pLathe("wood", "z", [x, y], profile, 6, [2, 4])); };
  // The case: two sides that come forward as arms, the works between them, four turned legs.
  const arm: P2[] = [[0, 54], [73, 54], [73, 85], ...bez([73, 85], [66, 85], [64, 87], [62, 91], 5), ...bez([62, 91], [60, 95], [56, 95.5], [50, 95.5], 5), [0, 95.5]];
  for (const x of [0, W - 4]) parts.push(across("wood", arm, x, x + 4, (i) => i > 1 && i < 12));
  for (const x of [3, W - 3]) for (const y of [4, 69]) put("wood", x - 3.5, y - 4, 46, x + 3.5, y + 4, 54);
  legs([3, W - 3], [4, 69], [[1.8, 0], [2.6, 5], [2.2, 8], [3.6, 38], [2.4, 43], [3.4, 46]]);
  put("wood", 4, 0, 54, W - 4, 45, 89); put("wood", 4, 45, 72, W - 4, KEYS + 0.5, 79.6);
  put("wood", 4, 0, 89, W - 4, 33, 95.5); put("wood", -1, -1, 95.5, W + 1, 32, 97.5);
  // Black: what the drawbars lie on, what is under the upper keys, and both ends of the manuals.
  put("lacquer", 4, 33, 89, W - 4, 45, 90); put("lacquer", 4, 45, 79.6, W - 4, KEYS - BACK - 1.5, Z + UP - 2.3);
  for (const [y, z] of [[KEYS, Z], [KEYS - BACK, Z + UP]] as const) {
    put("lacquer", 4, y - 15, z - 2.3, C - 16.6, y, z + 0.8); put("lacquer", C + 84.8, y - 15, z - 2.3, W - 4, y, z + 0.8);
    for (const p of pianoKeys(24, 35, C - 16.45, y - 15, z - 2.2).parts) parts.push(...translate([{ ...p, key: undefined, decals: [], mat: p.mat === "ivory" ? "ebony" : "ivory" }], [0, 0, p.key === "k35" ? -0.9 : 0]));
  }
  // Nine drawbars twice for each manual, two between them for the pedals; tablets for the vibrato at the left and the percussion at the right.
  const bar = (x: number, out: number, mat: string) => { const y = 35.3 + out * 0.7; parts.push(across(mat, [[34, 90], [y + 1.5, 90], [y + 1.5, 93.4], [y, 93.4], [y, 91.4], [34, 91.4]], x, x + 1.1)); };
  for (const x of [35, 50, 71.5, 86.5]) BARS.forEach((mat, i) => bar(x + i * 1.4, Number(drawn[i]), mat));
  bar(66, 6, "wood"); bar(67.6, 6, "wood");
  for (const x of [12, 15.5, 19, 103, 106.5, 110, 113.5]) put("ivory", x, 38, 90, x + 2.6, 43, 91);
  parts.push(pCyl("ebony", "z", [25, 40.5], 1.7, 1.5, 90, 92.4));
  // 25 pedals, not hollow, under a bar on two feet; behind them the shoe for loud and soft. The bench over them.
  parts.push(...pedals(25, X, 33, 8, 62, 0), part("ebony", rotate(box(80, 33, 11, 89, 35, 36), "x", 35, [0, 33, 11])));
  put("wood", X - 48, 27, 0, X + 48, 33, 11); put("wood", X - 40, 86, 8.6, X + 40, 90, 12);
  for (const x of [X - 34, X + 32]) put("ebony", x, 85.6, 0, x + 2, 90.4, 8.6);
  put("wood", X - 52, 86, 50, X + 52, 118, 57); legs([X - 48, X + 48], [90, 114], [[1.6, 0], [2.4, 5], [2, 8], [3.2, 40], [2.2, 44], [3, 50]]);
  parts.push(...kb.parts);
  // From close by one sees the drawbars too, and floor beside it to press on and go away.
  const focus = keysFocus(kb, lo, hi, 34, KEYS + 2, Z - 16, Z + 18);
  if (!leslie) return played("organ", [W, 118, 97.5], parts, focus, () => []);
  // The Leslie at the left. A horn turns behind its upper slots, a drum behind the lower ones, and there comes out what is played: in front and at both sides.
  const OFF = 92, slots = [10, 14, 18, 22, 90, 94].flatMap((z) => [box(-0.1, 6, z, 74.1, 46, z + 1.7), ...(z > 50 ? [[6, 35], [39, 68]] : [[6, 68]]).map(([a, b]) => box(a!, 40, z, b!, 52.1, z + 1.7))].flat());
  const cabinet = [pBox("wood", 0, 0, 6, 74, 52, 102), pBox("wood", -1, -1, 102, 75, 53, 104), pBox("wood", -1.5, -1.5, 1, 75.5, 53.5, 6), pBox("ebony", 4, 4, 0, 70, 48, 1), part("hollow", slots, { key: "horn" })];
  return played("organ", [OFF + W, 118, 104], [...cabinet, ...translate(parts, [OFF, 0, 0])], { min: [focus.min[0] + OFF, focus.min[1], focus.min[2]], max: [focus.max[0] + OFF, focus.max[1], focus.max[2]] }, () => ["horn"]);
}

/** What is above its keys, or below them, is the nearest octave: it has 4′ and 16′ reeds too. */
export function reedOrgan(lo: number, hi: number): Figure {
  const W = 120, X = W / 2, KEYS = 60, Z = 72, parts: Part[] = [], kb = pianoKeys(29, 89, X - 42.3, KEYS - 15, Z - 2.2);
  const wood = (...at: Block) => parts.push(pBox("wood", ...at));
  const side: P2[] = [[2, 0], [54, 0], [54, 6], [40, 10], [38, 48], [KEYS + 1, 56], [KEYS + 1, Z + 3], [52, Z + 5], ...bez([52, Z + 5], [42, Z + 8], [44, 92], [34, 104], 6), [34, 112], [2, 112]];
  for (const x of [0, W - 4]) parts.push(across("wood", side, x, x + 4, (i) => i > 7 && i < 14));
  // Under the keys the case is open in the middle, for the feet.
  wood(4, 4, 6, W - 4, 10, 112);
  wood(4, 10, 6, 40, 34, 56); wood(W - 40, 10, 6, W - 4, 34, 56); wood(40, 10, 34, W - 40, 34, 56);
  wood(4, 10, 56, W - 4, KEYS, Z - 2.4); wood(4, KEYS, 58, W - 4, KEYS + 1.5, Z - 1);
  wood(4, 10, Z - 2.4, W - 4, KEYS - 15, Z + 1.6);
  for (const s of [-1, 1]) wood(X + s * 49.2 - 6.8, KEYS - 15, Z - 2.4, X + s * 49.2 + 6.8, KEYS, Z + 1.6);
  // The board with the stops, the desk over it, the lid.
  parts.push(pBox("lacquer", 4, 10, Z + 1.6, W - 4, 40, Z + 13));
  for (let i = -5; i <= 5; i++) parts.push(pLathe("ivory", "y", [X + i * 8, Z + 7.5], [[0.8, 40], [0.8, 42], [1.7, 42.2], [1.7, 43.2], [0, 43.4]], 6, [1, 3]));
  wood(4, 10, Z + 13, W - 4, 34, 112); wood(X - 32, 34, Z + 13, X + 32, 44, Z + 14.2); wood(-2, 0, 112, W + 2, 38, 115);
  parts.push(part("wood", rotate(box(X - 32, 40, Z + 14, X + 32, 41.4, Z + 36), "x", 14, [0, 40, Z + 14])));
  // The high back: a glass under a gable, and a shelf on a post at each side.
  const gable = mirrorX([[0, 181], ...bez([0, 181], [16, 181], [18, 166], [38, 164], 8), [38, 158], [50, 158], [50, 115], [0, 115]]).map(([x, z]): P2 => [X + x, z]);
  parts.push(part("wood", extrude(gable, "y", 4, 9), { decals: [decal([X, 9, 115], [1, 0, 0], [0, 0, -1], `<rect class="gp-open" x="-24" y="-41" width="48" height="33"/>`)] }));
  for (const s of [-1, 1]) {
    const x = X + s * 46, at = X + s * 8.6;
    parts.push(pLathe("wood", "z", [x, 12], [[2.4, 115], [1.4, 118], [2, 136], [1.4, 152], [2.4, 156]], 6, [1, 3])); wood(x - 6, 9.2, 156, x + 6, 17, 158);
    // Two treadles for the bellows, and what the knees push outward: at the left all the reeds at once, at the right the swell.
    parts.push(part("felt", rotate(box(at - 7.8, 14, 2, at + 7.8, 46, 4), "x", -32, [0, 46, 3])));
    wood(X + s * 13 - 1.6, 46, 42, X + s * 13 + 1.6, 48, 56);
  }
  wood(X - 19, 44, 0, X + 19, 50, 4);
  // A stool that one screws up and down.
  const Y = KEYS + 30;
  parts.push(pLathe("seat", "z", [X, Y], [[16, 45], [17, 46], [17, 48.6], [15, 50], [0, 50]], 6, [1, 2]), pLathe("wood", "z", [X, Y], [[3, 14], [4.5, 18], [2, 26], [3.4, 38], [2.2, 43], [7, 45]], 6, [1, 4]));
  for (const turn of [45, 135, 225, 315]) parts.push(part("wood", rotate(extrude([[0, 20], [0, 15], [15, 5], [19, 0], [22, 0], [18, 8], [8, 17]].map(([y, z]): P2 => [Y + y!, z!]), "x", X - 1.4, X + 1.4), "z", turn, [X, Y, 0])));
  return { ...played("reed organ", [W, Y + 20, 181], [...parts, ...kb.parts], keysFocus(kb, lo, hi, KEYS - 24, KEYS + 3, Z - 4, Z + 12), () => []), light: (pitches) => pitches.map((p) => `k${fold(p, 29, 89)}`) };
}

const stands = { hold: atTheKeys(-0.95), large: 40, stands: -2.7, alone: -24, turns: (u: number) => (u <= 0 ? -44 : 40), together: true } as const;
export const organs: Instrument[] = [
  { kind: "organ", programs: { 16: [40, 79], 17: [55, 84], 18: [40, 79] }, build: drawbarOrgan, from: (p) => [p.program, p.low < 48, ...keyRange(p.low, p.high, 4)], ...stands },
  { kind: "pipe organ", programs: { 19: [36, 84] }, build: churchOrgan, from: (p) => keyRange(p.low, p.high, 4), ...stands },
  { kind: "reed organ", programs: { 20: [48, 79] }, build: reedOrgan, from: (p) => keyRange(p.low, p.high, 4), ...stands },
];
