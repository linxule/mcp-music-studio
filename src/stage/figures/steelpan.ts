/**
 * @file Stage figures: the steel pan. A tenor (or lead): the end of a drum, sunk to a bowl, with 29 notes hammered into it
 * in three rings, an octave from ring to ring. Round a ring each note is a fifth above the one before it, C nearest to
 * whoever plays and G at their right.
 *
 * Which note is where: "Steel pan notes.svg" (Wikimedia Commons) and the diagram of a tenor at percussion.byu.edu agree on
 * every one, and US 8,299,343 says it in words: C nearest to the player, fifths anticlockwise. The high tenor, from D4 up,
 * after Rossing, Hampton and Hansen, "Music from oil drums" (Physics Today, March 1996), figure 2.
 * Measures: 22 inches across the bowl, a skirt of its radius / 1.83 (US 8,299,343); 23.5 inches with the rim, a stand of up
 * to 39 (Panyard C-20); 7.5 inches deep, sticks 8 inches long, of half-inch tube with rubber round the tip, a skirt that
 * vibrates along (Physics Today). The stand's form is from a photograph, on which its tubes are square; round ones, as another
 * photograph has them, are ours, because their lines hold from afar. The low notes are U-shaped, the others round or oval
 * (Wesleyan University, "Tenor Pan"). The hands stay low, over the notes (CJ Menge, "Teaching strategies for beginner
 * steelband", Percussive Arts Society).
 * It is drawn level and then tipped toward whoever plays, about the line between its cords. How far is ours: from the
 * audience, who see it from the player's side, the bowl's near wall hides ten of the usual notes at 15 degrees, and C4 and F4
 * at 30; at 36 still these two if it stands alone, because the camera is nearer then. At 42 all show. No source found says it
 * in degrees; players change it by where the cords go through the skirt (steelpan-steeldrums-information.com, "Modifications
 * to the Skirt of a Tenor Pan").
 * Not settled: how large each note is in centimetres (they have the proportions of those drawings), and how far the high
 * tenor is turned round.
 */
import { add, cross, decal, dot, lathe, norm, part, rod, rotation, scale, sidesOf, sub, type Face, type Part, type Vec3 } from "../solids";
import { RAD, keyboardFigure, nextSurfId, noteName, rev, type Figure, type P2 } from "./common";
import type { Instrument } from "../instruments";
import { atTheKeys } from "../hold";

const R = 28, DEEP = 19, RIM = 92, SKIRT = RIM - 15.3;
/** The bowl is a piece of a ball: its radius, and its middle. */
const BALL = (R * R + DEEP * DEEP) / (2 * DEEP), MID: Vec3 = [36, 30, RIM - DEEP + BALL], C: P2 = [MID[0], MID[1]];
/** A place in the bowl, seen from above: `r` from the middle, `deg` round from whoever plays to their right. */
const on = (r: number, deg: number): Vec3 => [C[0] + r * Math.sin(deg * RAD), C[1] + r * Math.cos(deg * RAD), MID[2] - Math.sqrt(BALL * BALL - r * r)];

const TIP = 42, tipped = rotation("x", -TIP, [...C, RIM - 5]), level = rotation("x", TIP, [0, 0, 0]);
/** The close-up looks along its middle line: how, and what is upward there, as long as it is level. */
const STEEP = -1 / Math.tan(TIP * RAD), DOWN = norm(level.dir([0.16, -1, STEEP])), UP = level.dir([0, 0, 1]), OVER = norm(sub(UP, scale(DOWN, dot(UP, DOWN))));

/** A note within its edge, each point so far from the middle of the bowl and so many degrees from its own line. */
function field(p: number, deg: number, at: number, size: number, edge: readonly P2[]): Part {
  const middle = on(at, deg), up = norm(sub(MID, middle)), top = add(middle, scale(up, 0.5)), rim = edge.map(([r, d]) => on(r, deg + d)), id = nextSurfId();
  // On the slope, a centimetre upward as the close-up sees it. The name is a little nearer than the middle to whoever plays: the dot that says "next" (../words.ts) lies in here too, right over it.
  const away = sub(OVER, scale(DOWN, dot(OVER, up) / dot(DOWN, up)));
  return part("metal", rim.map((a, i): Face => { const b = rim[(i + 1) % rim.length]!, n = norm(cross(sub(b, a), sub(top, a))); return { pts: [a, b, top], n: dot(n, up) < 0 ? scale(n, -1) : n, strip: [id, i, rim.length, 1] }; }), {
    key: `k${p}`, decals: [decal(sub(top, scale(away, size * 0.22)), [1, 0, 0], scale(away, -0.54), `<text font-size="${size}">${noteName(p, 0).slice(0, -1)}</text>`)],
  });
}

/** `lo`: 60, or 62 for the high tenor. */
export function steelpan(lo = 60): Figure {
  const parts: Part[] = [], n = Math.max(12, sidesOf(4)), W = 13.4;
  /** So many points, `a` going half round in `n` of them. */
  const along = (count: number, at: (a: number) => P2) => Array.from({ length: count }, (_, i) => at((i / n) * Math.PI));
  /** So long toward the rim, and so wide across. */
  const oval = (p: number, deg: number, at: number, size: number, long: number, wide: number) =>
    parts.push(field(p, deg, at, size, along(n, (a) => { const x = Math.sin(2 * a) * wide, y = at - Math.cos(2 * a) * long; return [Math.hypot(x, y), Math.atan2(x, y) / RAD]; })));
  for (let k = 0; k < 12; k++) {
    const p = lo + k, deg = ((p * 7) % 12) * 30, less = k / 11;
    // The large ones go up to the rim, and are round toward the middle.
    parts.push(field(p, deg, 21.8, 2.7, [...[-1, -0.6, -0.2, 0.2, 0.6, 1].map((w): P2 => [R - 0.8, w * W]), ...along(n + 1, (a) => [21.5 - (5.5 - 1.8 * less) * Math.sin(a), W * Math.cos(a)])]));
    oval(p + 12, deg, 12, 2.1, 3.2 - 0.5 * less, 2.85 - 0.4 * less);
  }
  [0, 2, 4, 1, 3].forEach((up, i) => oval(lo + 24 + up, (lo - 60) * 24 + i * 72, 5.6, 1.8, 2.75 - 0.08 * up, 2.75 - 0.08 * up));

  // The bowl under them; and round it the rim, the skirt and the bowl's other side.
  const arc = (r: number, from: number, to: number, x = 0, z = MID[2]): P2[] => Array.from({ length: 13 }, (_, i) => { const a = (from + ((to - from) * i) / 12) * RAD; return [x + r * Math.sin(a), z - r * Math.cos(a)]; });
  parts.push(part("metal", rev("z", C, arc(BALL + 0.35, 68, 0))));
  parts.push(part("chrome", rev("z", C, [...arc(BALL + 0.8, 0, 66), [28.6, SKIRT], [29, SKIRT], ...arc(0.75, 30, 260, 28.7, RIM)], 6, [13, 14, 15])));

  parts.forEach((p, i) => { parts[i] = part(p.mat, p.faces.map((f) => ({ ...f, pts: f.pts.map(tipped.point), n: tipped.dir(f.n) })), { key: p.key, decals: p.decals.map((d) => decal(tipped.point(d.o), tipped.dir(d.u), tipped.dir(d.v), d.svg)) }); });

  // It hangs from two uprights, by cords that go through its skirt, clear of the rim. They carry it: in the quiet ink of a chair, or with
  // edges, which are too close together to be drawn from afar, it would float.
  for (const s of [-1, 1]) {
    const x = C[0] + s * 33.5, y = C[1];
    parts.push(...([[[x, y, 1.2], [x, y, RIM + 9]], [[x, y - 29, 1.2], [x, y + 29, 1.2]], [[3.6, y + s * 15, 1.2], [68.4, y + s * 15, 1.2]]] as const).map(([from, to]) => part("chrome", rod(from, to, 1.2))));
    for (const t of [-1, 1]) parts.push(part("chrome", rod([x, y + t * 23, 2.4], [x, y + t, 27], 0.9)));
    parts.push(part("cord", [-1, 1].flatMap((t) => rod([x - s, y, RIM + 7], tipped.point([C[0] + s * 28.1, y + t * 2.6, RIM - 5]), 0.3))));
  }
  return { ...keyboardFigure("steelpan", parts, [72, 60, RIM + 19], lo, lo + 28, { min: [C[0] - 29, C[1] - 23, RIM - 21], max: [C[0] + 29, C[1] + 25, RIM + 18] }), rim: [tipped.point([...C, RIM + 0.75]), 28.7, tipped.dir([0, 0, 1])] };
}

/** Lying along +x, its tip at the origin. */
const beater = (): Part[] => [
  part("yarn", lathe("x", [0, 0], [[0.5, -1], [0.95, -0.7], [0.95, 2.6], [0.64, 2.8]], 10, [1, 2])),
  part("hickory", lathe("x", [0, 0], [[0.64, 2.8], [0.64, 19.3]], 8)),
];

export const steelpans: Instrument = {
  kind: "steelpan", programs: { 114: [60, 84] }, build: steelpan, from: (p) => [p.low > 61 && p.high > 88 ? 62 : 60],
  hold: atTheKeys(STEEP), together: true,
  struck: {
    with: beater, most: 2,
    // On the note's name, the stick on it with its side: half its thickness inward, less what every head is held higher (sticks.ts).
    at: ({ parts }, key) => { const o = parts.find((p) => p.key === key)!.decals[0]!.o; return add(o, sub(norm(sub(tipped.point(MID), o)), [0, 0, 1.5])); },
    home: (hand) => tipped.point([C[0] + (hand ? 9 : -9), C[1] + 30, RIM + 17]),
  },
};
