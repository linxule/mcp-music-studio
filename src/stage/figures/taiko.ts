/**
 * @file Stage figure: the taiko (GM 116), a nagado-daiko of 1.6 shaku with its two sticks.
 *
 * A barrel with a skin nailed over each end, upright on a square frame, whoever plays behind it (cm):
 *   skin      Ø 48, the barrel 60 long and Ø 56.4 in its middle
 *   tacks     two rows of 62 at each end, Ø 1.8, 3.5 and 4.9 from the edge, those of one between those of the other
 *   rings     two, Ø 7.9, each on a plate 16.4 across, halfway up, one to the audience and one to the player
 *   frame     45 × 45 × 6, a wooden corner on each corner, between which the drum stands: the skin is 66 up
 *   sticks    (bachi) Ø 2.5 × 40, straight
 *
 * Two places sound: the middle of the skin (don) and its edge, where there is wood under it (ka). A score for one
 * drum has low notes and high ones, so the edge has what is an octave or more over the lowest note of the part, and
 * the middle all the rest. (The recordings have no edge: every note of theirs is a skin struck in the middle.)
 *
 * Sources: skin and barrel, taiko-shop.com/products/nagado-daiko-buna-bu-series; belly, tacks, plates and rings
 * measured in the photographs of its nagado-daiko-keyaki-kei; the frame, how the drum stands on it and how one stands
 * behind it, item.rakuten.co.jp/taiko-center/s28td-ns02; the sticks, taiko-shop.com/blogs/learn/
 * types-material-of-bachi-sticks; don and ka, campusgroups.rit.edu/wdk/glossary.
 * Not settled: how far in the edge goes (4.5 here), where on it one strikes (at the player's side, each hand on its
 * own), and which way the rings look. The skin is cut straight under the tacks; on many drums it ends in loops.
 */
import { box, lathe, part, prism, type Face, type Part, type Vec3 } from "../solids";
import { atAxis, cell, flatDecal, loftRings, rev, spin, type Figure, type P2 } from "./common";
import { seen, type Hold } from "../hold";
import { moved, put, turned } from "../ink/space";
import type { Instrument } from "../instruments";

const LONG = 60, HEAD = 24, BELLY = 28.2, STAND = 6, SKIN = 0.45, EDGE = 19.5, TACKS = 62;
const TOP = STAND + LONG, MID = STAND + LONG / 2, C: P2 = [BELLY + 0.5, BELLY + 0.5], W = 2 * C[0];
/** The barrel's radius so far above or below its middle. */
const barrel = (s: number) => BELLY - (BELLY - HEAD) * (s / (LONG / 2)) ** 2;
/** Its side from one height to another, or what lies so thick on it. */
const side = (from: number, to: number, thick = 0, n = 3): P2[] => Array.from({ length: n + 1 }, (_, i) => { const s = from + ((to - from) * i) / n; return [barrel(s) + thick, MID + s]; });

function taiko(low: number): Figure {
  const parts: Part[] = [], add = (mat: string, faces: Face[], key?: string) => parts.push(part(mat, faces, key ? { key } : {}));
  const round = (prof: readonly P2[], creases: readonly number[] = [], quiet: readonly number[] = []) => rev("z", C, prof, 6, creases, quiet);

  // The middle reaches a little under the edge: the two rings have not the same number of sides.
  parts.push(part("skin", round([[EDGE + 0.2, TOP - 0.04], [0, TOP - 0.04]], [], [0]), { key: "don", decals: [flatDecal([C[0], C[1], TOP], `<circle class="kd-groove" r="${EDGE}"/>`)] }));
  // Somebody who presses "ka" presses it here, at the player's side: in the middle of its ring there is something else.
  parts.push(cell("ka", "", [flatDecal([C[0], C[1] + 21.7, TOP], "", [-9, -1.9, 9, 1.9])]));
  add("skin", round([...side(27.4, 28.7, SKIN, 1), [HEAD + 0.3, TOP - 0.6], [HEAD - 0.6, TOP], [EDGE, TOP]], [3], [3]), "ka");
  add("skin", round([[barrel(22), MID + 22], ...side(22, 27.4, SKIN)], [1]));
  add("skin", round([[0, STAND], [HEAD - 0.6, STAND], [HEAD + 0.3, STAND + 0.6], ...side(-28.7, -22, SKIN), [barrel(22), MID - 22]], [1, 6]));
  add("lacquer", round(side(-22, 22, 0, 12)));
  for (const up of [1, -1]) add("lacquer", [26.5, 25.1].flatMap((s, row) => Array.from({ length: TACKS }, (_, i) => {
    const deg = ((i + row / 2) * 360) / TACKS;
    return spin(atAxis("z", C, barrel(s) + SKIN - 0.3, deg, MID + up * s), atAxis("z", [0, 0], 1, deg, up * 0.25), [[0.9, 0.32], [0, 0.6]]);
  })).flat());

  for (const f of [1, -1]) {
    const on = (x: number, z: number, thick: number): Vec3 => [C[0] + x, C[1] + f * (Math.sqrt(barrel(z) ** 2 - x * x) + thick), MID + z], n: Vec3 = [0, f, 0];
    const rim = ([[1, 0], [0, -1], [-1, 0], [0, 1]] as const).flatMap(([c, s]) => ([[0, 8.2], [2.5, 5.7], [2, 4], [4, 2], [5.7, 2.5]] as const).map(([x, z]): P2 => [x * c - z * s, x * s + z * c]));
    const [back, face] = [0, 0.55].map((thick) => rim.map(([x, z]) => on(x, z, thick))) as [Vec3[], Vec3[]];
    add("wood", [...face.map((p, i): Face => ({ n, pts: [on(0, 0, 0.6), p, face[(i + 1) % rim.length]!] })), ...loftRings([back, face], { hard: () => true })]);
    add("metal", spin(on(0, 0, 0.5), n, [[1.5, 0], [1.5, 0.6], [1.1, 1.9], [0, 2.3]], 8, [1]));
    add("metal", rev("y", [C[0], MID - 3.4], Array.from({ length: 13 }, (_, i): P2 => [3.4 + 0.55 * Math.cos((i * Math.PI) / 6), on(0, -3.4, 1.9)[1] + 0.55 * Math.sin((i * Math.PI) / 6)])));
  }

  const [a, b] = [C[0] - 22.5, C[0] + 22.5];
  for (const t of [a, b - 6]) { add("wood", box(a, t, 1.2, b, t + 6, STAND)); add("wood", box(t, a + 6, 1.2, t + 6, b - 6, STAND)); }
  for (const [x, u] of [[a, 1], [b, -1]] as const) for (const [y, v] of [[a, 1], [b, -1]] as const) {
    add("wood", prism([[x, y], [x + 5 * u, y], [x + 5 * u, y + 5 * v], [x, y + 5 * v]], "z", 0, 1.2));
    add("wood", prism([[x, y], [x + 9 * u, y], [x, y + 9 * v]], "z", STAND, STAND + 1.6));
  }
  return {
    kind: "taiko", parts, size: [W, W, TOP],
    focus: { min: [2, 2, 44], max: [W - 2, W - 2, TOP + 8] },
    light: (pitches) => [...new Set(pitches.map((p) => (p < low + 12 ? "don" : "ka")))],
    pitchOf: (key) => (key === "don" ? low : key === "ka" ? low + 12 : null),
  };
}

const bachi = () => [part("hickory", lathe("x", [0, 0], [[0, 0], [1, 0.15], [1.25, 0.6], [1.25, 39.4], [1, 39.85], [0, 40]], 10, [1, 4]))];

/** Whoever plays stands behind it and looks at us. Close by one looks over their shoulder at the skin. */
const behindIt: Hold = (figure) => seen(figure, put(turned("z", 180), moved(-W / 2, W / 2, 0)), [], [-0.25, -1, -0.95]);

export const taikos: Instrument = {
  kind: "taiko", programs: { 116: [36, 48] }, build: taiko, from: (p) => [p.low], hold: behindIt,
  // The left stick left of the middle, the right one right of it.
  struck: { with: bachi, most: 2, at: (_, key, hand) => { const s = hand ? 1 : -1; return key === "don" ? [C[0] + 4 * s, C[1] + 2, TOP - 0.35] : [C[0] + 17 * s, C[1] + 14.5, TOP - 0.35]; } },
  stands: 2.8, alone: -14, turns: () => -10, together: true, under: true,
};
