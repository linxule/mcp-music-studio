/**
 * @file Stage figures: guitars — the classical one, the steel-string dreadnought, the hollow jazz
 * guitar, the solid electric, the electric bass with and without frets. Each stands upright, its top
 * toward the audience (+y), low string on the left and the nut at the top: a chord chart.
 *
 * Dimensions (cm; 1 unit = 1 cm, real unless marked ×):
 *
 * | | classical | steel (dreadnought) | jazz (ES-175) | electric (S-type) | bass (J-type) |
 * |---|---|---|---|---|---|
 * | scale (nut → saddle) | 65.0 | 64.5 (25.4") | 62.9 (24.75") | 64.8 (25.5") | 86.4 (34") |
 * | body length | 49 | 50.8 (20") | 51.8 | 45.7 (horn tip) | 52.6 (horn tip) |
 * | lower / waist / upper bout | 36.6 / 24 / 28.4 | 39.8 / 27.2 / 29.2 | 41.2 / 24.4 / 29.5 | 32.4 wide | 32.8 wide |
 * | body depth, tail → neck | 10 → 9.2 | 12.4 → 9.8 | 8.6 | 4.45, edges rounded | 4.45 |
 * | neck meets body at | 12th fret | 14th | 14th, treble side cut away to the 19th | 17th; treble side the 21st | 16th; treble side the 19th |
 * | frets | 19 | 20 | 20 | 21 | 20 |
 * | nut width / outer-string spread | 5.2 / 4.3 → ×1.2 | 4.4 / 3.6 → ×1.2 | 4.3 / 3.6 → ×1.2 | 4.2 / 3.5 → ×1.2 | 3.8 / 2.9 → ×1.2 |
 * | string spread at saddle | 5.8 → ×1.2 | 5.4 → ×1.2 | 5.25 → ×1.2 | 5.25 → ×1.2 | 5.7 → ×1.1 |
 * | headstock | 19, slotted, back 12°, rollers 3.6 apart | 15.6, back 15°, 3 + 3 | 17.2, back 17°, 3 + 3 | 20, flat, 6 in line | 21.6, flat, 4 in line |
 * | soundhole | Ø 8.6, centre 15.3 below the neck joint | Ø 10.2, 14.75 below | two f-holes | — | — |
 * | bridge | tie block behind the saddle | belly 15.5 wide, six pins | stands loose, tailpiece behind | 6 saddles on a trem plate | 4 saddles, plate + rear lip |
 * | pickups, from the saddle | — | — | 4.2, 14.8 | 4.1, 9.8, 15.8 | 6.2, 15.5 |
 *
 * ×1.2 across the neck only (the playing surface: frets, cells, strings); everything else, scale
 * lengths and fret spacing (equal temperament) included, is true.
 *
 * Sources. Classical: plans after Ramírez and Torres; which string goes to which roller: photographs at
 * classicalguitarshed.com and of a Ramírez at thomann.co.uk. Steel: outline, soundhole, bridge, guard and head measured on
 * a 14-fret Martin dreadnought (commons.wikimedia.org, Martin-dreadnought-shapes.jpg, scale from its frets); depth from
 * guitarchalk.com. Jazz: the same way on a 1963 ES-175 (commons, 1963_Gibson_ES-175DN.jpg), width, depth and scale from
 * en.wikipedia.org. Inferred there: the horn is rounded, as on an L-5, and of the arch only the edge is made. Electric and bass: scales,
 * nuts, frets and saddles from fender.com; body, guard, pickups and controls from a full-size template and photographs, measured against
 * the frets; neck plate 5.1 × 6.35 (stewmac.com), spring cover 9.2 × 14.4 (thomann.co.uk).
 */
import { decal, part, prism, rotate, rotation, translate, unionBox, type Part, type Vec3 } from "../solids";
import {
  FLOAT, RAD, closedSpline, ellipse, f2, insetPoly, loftRings, loftY, loftZ, mirrorX, mirrored, move2, onFront, pBox, pCyl, pLathe,
  pRod, rect2, smooth2, stadium, svgCirc, svgLine, svgPath, type Figure, type P2,
} from "./common";
import { type NeckSpec, bodyOutline, liftNeck, neckFigure, neckParts, stopZ, stringX } from "./necks";
import type { Instrument } from "../instruments";
import { onItsStrap, onTheThigh } from "../hold";

const inset = insetPoly;
const move = move2;
const openSpline = (pts: readonly P2[], per = 5) => smooth2(pts, [], per);
const rectXY = (hw: number, y0: number, y1: number) => rect2(-hw, y0, hw, y1);
const pathOf = (poly: readonly P2[], close = true) => svgPath(poly, close, true);
const circ = svgCirc;
const line = svgLine;
/** Seen from behind. */
const onBack = (y: number, svg: string) => decal([0, y, 0], [-1, 0, 0], [0, 0, -1], svg);

/** A neck's section: flat under the board at `y`, a rounded back `d` deep. */
const neckSection = (hw: number, y: number, d: number): P2[] =>
  Array.from({ length: 10 }, (_, k) => [hw * Math.cos((Math.PI * k) / 9), y - d * Math.sin((Math.PI * k) / 9)] as P2);

/** Points evenly spaced along a closed outline (screws round a pickguard). */
function along(poly: readonly P2[], count: number): P2[] {
  const seg = poly.map((p, i) => Math.hypot(poly[(i + 1) % poly.length][0] - p[0], poly[(i + 1) % poly.length][1] - p[1]));
  const total = seg.reduce((a, b) => a + b, 0), out: P2[] = [];
  let i = 0, acc = 0;
  for (let k = 0; k < count; k++) {
    const want = (total * (k + 0.5)) / count;
    while (acc + seg[i] < want) acc += seg[i++];
    const t = (want - acc) / seg[i], a = poly[i], b = poly[(i + 1) % poly.length];
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return out;
}

const knob = (x: number, z: number, y0: number, mat: string, h = 1.8, r = 1.05): Part =>
  pLathe(mat, "y", [x, z], [[r, y0], [r, y0 + 0.22], [r * 0.9, y0 + 0.28], [r * 0.8, y0 + h - 0.15], [r * 0.5, y0 + h - 0.02], [0, y0 + h]], 16, [1, 2, 3]);

/** A strap button: a turned peg out of the body's end along ±z. */
const strapButton = (x: number, y: number, z: number, dir: 1 | -1): Part =>
  pLathe("metal", "z", [x, y], [[0.45, z], [0.3, z + dir * 0.35], [0.7, z + dir * 0.65], [0.55, z + dir * 0.95]], 12, [1, 2]);

/** The dots a hand finds its way by, in the middle between two frets. */
function inlays(n: NeckSpec, cls: string): string {
  const mid = (k: number) => (stopZ(n, k - 1) + stopZ(n, k)) / 2;
  return [3, 5, 7, 9, 15, 17, 19, 21].filter((k) => k <= n.frets).map((k) => circ(0, mid(k), 0.38, cls)).join("") + [-1.1, 1.1].map((x) => circ(x, mid(12), 0.38, cls)).join("");
}

/** Shared fretboard + frets + inlay dots + ivory nut builder. */
function fretboardParts(neck: NeckSpec, boardEnd: number, y0: number, y1: number, frontY: number, nutEndZ: number, hw: (z: number) => number, mat: string, dots = ""): Part[] {
  const frets = Array.from({ length: neck.frets }, (_, k) => { const z = stopZ(neck, k + 1); return line(-hw(z) + 0.05, z, hw(z) - 0.05, z, "fret"); }).join("");
  return [
    part(mat, loftZ(boardEnd, rectXY(hw(boardEnd), y0, y1), neck.nutZ, rectXY(hw(neck.nutZ), y0, y1), [0, 1, 2, 3]), { decals: [onFront(y1, dots + frets)] }),
    pBox("ivory", -hw(neck.nutZ), y0, neck.nutZ, hw(neck.nutZ), frontY, nutEndZ),
  ];
}

/**
 * A tuning machine on the left of a `head` whose face is at `y`: the post that the string goes round, up to `top`,
 * the housing behind, and the button out past the edge.
 */
function machine([x, z]: P2, head: readonly P2[], y: number, top: number, r = 0.3): Part[] {
  const w = r > 0.4 ? 1.15 : 0.72;
  const edge = 0.3 + Math.min(...head.flatMap(([x0, a], i) => { const [x1, b] = head[(i + 1) % head.length]!; return a !== b && (a - z) * (b - z) <= 0 ? [x0 + ((x1 - x0) * (z - a)) / (b - a)] : []; }));
  return [
    pLathe("metal", "y", [x, z], [[r + 0.2, y], [r + 0.2, y + 0.18], [r, y + 0.18], [r, top + 0.3], [r * 0.7, top + 0.4], [0, top + 0.42]], 12, [1, 2, 3]),
    pBox("metal", edge, y - 2.6, z - 0.75, x + 0.6, y - 1.4, z + 0.75),
    pLathe("metal", "x", [y - 2.0, z], [[0.22, edge], [0.22, edge - 0.8], [w * 0.65, edge - 0.9], [w, edge - 1.6], [w * 0.8, edge - 2.3], [0, edge - 2.45]], 12, [1, 2]),
  ];
}

// -----------------------------------------------------------------------------
// Hollow bodies: the classical, the steel-string and the jazz guitar
// -----------------------------------------------------------------------------

const STANDARD = [40, 45, 50, 55, 59, 64];
/** Of every hollow one: where the neck meets the body, the face of the head and the underside of the board, and the plane of the strings. */
const JOIN = 56, FACE = 4.6, FRONT = FACE + 1.2;

interface HollowSpec {
  /** Its outline (x, z), and how deep its rim is at the tail and at the neck. */
  body: readonly P2[];
  deep: readonly [number, number];
  /** An arched top: how far below the board it lies, how much higher than its rim, and how far in from there. */
  arch?: readonly [number, number, number];
  /** What is drawn on the top. */
  top: string;
  scale: number;
  join: number;
  frets: number;
  /** Half of the board at the nut and at the join, half of the strings at the nut and at the saddle. */
  board: readonly [number, number];
  strings: readonly [number, number];
  dots?: boolean;
  /** How far the head leans back (degrees), and what is on it, made upright from `up`. */
  lean: number;
  head(up: number): Part[];
  /** Where string i ends on it, and, its place on the saddle given, behind the bridge. */
  peg(i: number, up: number): Vec3;
  tail(x: number, bridgeZ: number): Vec3;
  bridge(neck: NeckSpec, bridgeZ: number): Part[];
}

function hollow(g: HollowSpec): Figure {
  const nutZ = JOIN + g.scale * (1 - 2 ** (-g.join / 12)), bridgeZ = nutZ - g.scale, up = nutZ + 0.6;
  const hw = (z: number) => g.board[0] + ((g.board[1] - g.board[0]) * (nutZ - z)) / (nutZ - JOIN);
  const foot: Vec3 = [0, FACE, up], back = rotation("x", g.lean, foot);
  const neck: NeckSpec = {
    tuning: STANDARD, frets: g.frets, nutZ, bridgeZ, nutHalf: g.strings[0], bridgeHalf: g.strings[1], y: FRONT - 0.4, fretted: true, wire: "g-gut",
    tail: (i) => g.tail(stringX(neck, i, bridgeZ), bridgeZ),
    head: (i) => back.point(g.peg(i, up)),
  };
  const [low, rise, lip] = g.arch ?? [0, 0.35, 0], face = FACE - low, plain = inset(g.body, lip);
  const butt = Math.min(...g.body.map(([, z]) => z)), [tail, heel] = g.deep, slope = (tail - heel) / (JOIN - butt);
  const parts: Part[] = [
    part("wood", loftY(g.body, [face - tail - slope * butt, slope], g.body, [face - rise, 0], { smooth: true, frontCap: false })),
    part("spruce", loftY(g.body, [face - rise, 0], plain, [face, 0], { smooth: true, backCap: false }), { decals: [onFront(face, [0.3, 0.6].map((d) => `<path class="g-bind" d="${pathOf(inset(plain, d))}"/>`).join("") + g.top)] }),
    ...g.bridge(neck, bridgeZ),
    // The neck, rounded behind, and its heel, which narrows to a tip on the back.
    part("wood", loftZ(JOIN - 0.5, neckSection(hw(JOIN), FACE, 2.25), up, neckSection(hw(up), FACE, 1.75), [9])),
    part("wood", loftRings([[1.6, 8.5, 2.6], [2.6, 6, 2.5], [3.6, 3.9, 2.35], [5.4, 2.2, 2], [7.4, 1.3, 1.6], [low + heel - 0.05, 0.9, 1.2]].map(([d, z, w]) =>
      Array.from({ length: 10 }, (_, k): Vec3 => [w! * Math.cos((Math.PI * k) / 9), FACE - d!, JOIN - 0.05 + z! * Math.sin((Math.PI * k) / 9)])), { caps: true })),
    ...fretboardParts(neck, stopZ(neck, g.frets) - 0.5, FACE, FACE + 0.8, FRONT, up, hw, "ebony", g.dots ? inlays(neck, "inlay") : ""),
    ...g.head(up).map((p) => part(p.mat, rotate(p.faces, "x", g.lean, foot), { decals: p.decals.map((d) => ({ ...d, o: back.point(d.o), u: back.dir(d.u), v: back.dir(d.v) })) })),
    ...neckParts(neck),
  ];
  const lift: Vec3 = [21, 16, FLOAT];
  return neckFigure("guitar", translate(parts, lift), [42, 32, Math.ceil(unionBox(parts.map((p) => p.box)).max[2]) + 1 + FLOAT], liftNeck(neck), lift);
}

function classical(): Figure {
  const hole = JOIN - 15.3, ROLLERS = [5.4, 9.0, 12.6];
  const ticks = Array.from({ length: 72 }, (_, k) => {
    const a = (2 * Math.PI * k) / 72, c = Math.cos(a), s = Math.sin(a);
    return line(5.3 * c, hole + 5.3 * s, 6.3 * c, hole + 6.3 * s, "g-tick");
  }).join("");
  return hollow({
    body: bodyOutline(
      [[0, 0], [0.5, 6], [2, 10.6], [5, 14.8], [9, 17.6], [12.5, 18.3], [16, 17.8], [20, 15.9], [24, 13.3], [27.5, 12.0], [30, 12.0],
        [33, 12.7], [37, 13.9], [40, 14.2], [43, 13.6], [45.5, 12.0], [47.4, 9.2], [48.6, 5.5], [49, 0]],
      JOIN - 49,
    ),
    deep: [10, 9.2],
    top: circ(0, hole, 4.3, "hole") + [4.75, 5.0, 5.3, 6.3, 6.6, 6.85].map((r) => circ(0, hole, r, "rosette")).join("") + ticks,
    scale: 65,
    join: 12,
    frets: 19,
    board: [3.12, 3.72],
    strings: [2.6, 3.5],
    lean: 12,
    // Slotted: bottom bar, two cheeks and a centre bar round the slots, the crown; three rollers across each slot, their buttons behind.
    head: (up) => {
      const wood = (o: readonly P2[], smooth = false) => part("wood", prism(move(o, 0, up), "y", FACE - 1.9, FACE, smooth));
      const crown = wood(openSpline([[3.25, 14.8], [3.25, 16.9], [2.5, 17.5], [1.5, 18.1], [0.7, 18.95], [0, 19.3], [-0.7, 18.95], [-1.5, 18.1], [-2.5, 17.5], [-3.25, 16.9], [-3.25, 14.8]], 3), true);
      const right = [
        ...ROLLERS.flatMap((s) => [
          pCyl("ivory", "x", [FACE - 0.95, up + s], 0.5, 0.5, 0.55, 1.95, 12),
          pRod("metal", [3.32, FACE - 1.75, up + s], [3.32, FACE - 3.1, up + s], 0.13, 0.13, 10),
          pRod("ivory", [3.32, FACE - 3.1, up + s], [3.32, FACE - 4.7, up + s], 0.55, 0.45, 10),
        ]),
        pBox("metal", 3.25, FACE - 1.75, up + 4, 3.4, FACE - 0.15, up + 14),
      ];
      return [
        wood(rect2(-3.25, 0, 3.25, 3.2)), ...[[-3.25, -1.95], [-0.55, 0.55], [1.95, 3.25]].map(([a, b]) => wood(rect2(a!, 3.2, b!, 14.8))),
        { ...crown, decals: [decal([0, FACE, up], [1, 0, 0], [0, 0, -1], line(-2.6, 15.4, 2.6, 15.4, "g-edge"))] }, ...right, ...right.map(mirrored),
      ];
    },
    // Into the slots, round a roller: the E strings to those nearest the nut, D and G past them to the furthest.
    peg: (i, up) => [i < 3 ? -1.55 + i * 0.3 : 0.95 + (i - 3) * 0.3, FACE - 0.45, up + ROLLERS[Math.min(i, 5 - i)]!],
    // Through the tie block's holes behind the saddle (and tied over it).
    tail: (x, zb) => [x, FACE + 0.95, zb - 0.75],
    // Wings glued to the top, the saddle bed, the tie block behind with its mosaic, a bone saddle, the knots.
    bridge: (neck, zb) => {
      const wings: P2[] = [[-4.3, zb + 0.9], [4.3, zb + 0.9], [8.8, zb + 0.35], [9.35, zb - 0.35], [8.8, zb - 1.05], [4.3, zb - 1.6], [4.3, zb - 2.0],
        [-4.3, zb - 2.0], [-4.3, zb - 1.6], [-8.8, zb - 1.05], [-9.35, zb - 0.35], [-8.8, zb + 0.35]];
      const xs = neck.tuning.map((_, i) => stringX(neck, i, zb)), y = FACE + 1.08;
      const tiles = Array.from({ length: 15 }, (_, k) => `<rect class="g-tile" x="${f2(-4.05 + k * 0.54)}" y="${f2(-(zb - 1.15))}" width="0.5" height="0.5"/>`).join("");
      return [
        part("wood", loftY(wings, [FACE, 0], wings, [FACE + 0.45, 0], { backCap: false })),
        pBox("wood", -4.3, FACE + 0.45, zb - 0.75, 4.3, FACE + 0.85, zb + 0.9),
        pBox("wood", -4.3, FACE + 0.45, zb - 2.0, 4.3, FACE + 1.05, zb - 0.75, {
          decals: [onFront(FACE + 1.05, tiles), decal([0, 0, zb - 0.75], [1, 0, 0], [0, 1, 0], xs.map((x) => `<circle class="g-hole" cx="${f2(x)}" cy="${f2(FACE + 0.95)}" r="0.16"/>`).join(""))],
        }),
        pBox("ivory", -4.0, FACE + 0.85, zb - 0.15, 4.0, FRONT, zb + 0.15),
        part("nylon", [], { strokes: xs.map((x) => ({ pts: [[x, y, zb - 2.0], [x + 0.32, y, zb - 1.45], [x - 0.22, y, zb - 1.05], [x + 0.05, y, zb - 0.8]] as Vec3[], cls: "g-knot" })) }),
      ];
    },
  });
}

/** A solid head with three machines on each side; `half`: the right half of its outline, up from the nut; `black`: its face. The first of them take the two E strings. */
const pegHead = (half: readonly P2[], first: number, step: number, black = false, x = 2.05): Pick<HollowSpec, "head" | "peg"> => ({
  head: (up) => {
    const out = move(mirrorX(half), 0, up), left = [0, 1, 2].flatMap((k) => machine([-x, up + first + step * k], out, FACE, FACE + 0.6));
    return [part("wood", prism(out, "y", FACE - 1.4, FACE, true)), ...(black ? [part("ebony", prism(out, "y", FACE, FACE + 0.1, true))] : []), ...left, ...left.map(mirrored)];
  },
  peg: (i, up) => [(i < 3 ? 1 : -1) * (0.3 - x), FACE + 0.6, up + first + step * Math.min(i, 5 - i)],
});

/** The steel-string guitar: a dreadnought. */
export function steelGuitar(): Figure {
  const hole = JOIN - 14.75, round = [-68, -45, -20, 10, 38].map((a): P2 => [6.9 * Math.cos(a * RAD), hole + 6.9 * Math.sin(a * RAD)]);
  // The guard follows the rosette and widens toward the bridge.
  const guard = closedSpline([...round, [7.7, hole + 4], [10.5, hole + 1.4], [11.9, hole - 3.6], [12.4, hole - 8.2], [11.8, hole - 11.4], [10, hole - 12.9], [6.8, hole - 13], [4.1, hole - 12.1], [2.8, hole - 9.4]]);
  return hollow({
    body: bodyOutline(
      [[0, 0], [0.3, 6.6], [1, 9.6], [2.2, 12.9], [4.4, 15.9], [7.5, 18.3], [10.7, 19.5], [14.5, 19.9], [18.4, 19.3], [22.7, 17.8], [27, 15.7], [30.4, 14.4], [34.5, 13.6], [38, 13.9],
        [41.5, 14.5], [43.8, 14.6], [46, 14.2], [47.8, 13.3], [49.4, 11.3], [50.2, 8.6], [50.7, 4.5], [50.8, 0]],
      JOIN - 50.8,
    ),
    deep: [12.4, 9.8],
    top: circ(0, hole, 5.1, "hole") + [5.6, 5.9, 6.5].map((r) => circ(0, hole, r, "rosette")).join("") + `<path class="hole" d="${pathOf(guard)}"/>`,
    scale: 64.5,
    join: 14,
    frets: 20,
    board: [2.6, 3.35],
    strings: [2.15, 3.2],
    dots: true,
    lean: 15,
    ...pegHead([[0, 0], [2.6, 0], [3, 1.4], [3.2, 2.6], [3.7, 14.9], [3.4, 15.5], [0, 15.6]], 4.1, 3.85),
    // Each string goes into the top, held by its pin.
    tail: (x, zb) => [x, FACE + 0.75, zb - 1.3],
    bridge: (neck, zb) => {
      const wood = mirrorX([[0, zb - 2.9], [4.1, zb - 2.9], [5.4, zb - 1.9], [7.75, zb - 1.9], [7.75, zb + 0.6], [0, zb + 0.6]]);
      return [
        part("ebony", prism(wood, "y", FACE, FACE + 0.7), { decals: [onFront(FACE + 0.7, neck.tuning.map((_, i) => circ(stringX(neck, i, zb), zb - 1.3, 0.3, "g-screw")).join(""))] }),
        pBox("ivory", -3.7, FACE + 0.7, zb - 0.15, 3.7, FRONT, zb + 0.15),
      ];
    },
  });
}

/** The jazz guitar: hollow and arched, with two f-holes, a bridge that only stands on it and a tailpiece at its end. */
export function jazzGuitar(): Figure {
  const butt = JOIN - 51.8, face = FACE - 0.4, shape = (pts: readonly P2[]) => closedSpline(move(pts, 0, butt));
  const f = shape([[9.6, 31.6], [11, 30.2], [12.2, 27.7], [12.9, 25.1], [13.4, 22.7], [13.9, 20.2], [14.8, 18.6], [14.6, 17.8], [13.1, 19.7], [12, 22.1], [11.4, 24.7], [10.8, 27.3], [10.2, 29.8], [9.4, 31.1]]);
  const bout: P2[] = [[7, 0.8], [12.6, 3.4], [17.1, 7.8], [19.9, 12.6], [20.6, 17], [19.9, 21.2], [17.5, 25.6]], guard = shape([[4.7, 43.2], [6.9, 43.2], [7.7, 40.2], [11.9, 32.9], [13.1, 30], [13.1, 28], [11.9, 26.4], [9.8, 25.5], [7.6, 26], [5.6, 26.3], [4.7, 27.6], [4.7, 34]]);
  return hollow({
    body: shape([[0, 0], ...bout, [14.4, 29.4], [12.4, 32.6], [12, 35], [12.9, 38.2], [14, 41.2], [14.3, 44], [13.7, 46.4], [12.4, 47.8],
      [10.9, 47.5], [9.9, 46], [8.7, 44.6], [7.1, 44], [5.2, 44.5], [3.8, 46], [3.2, 48.5], [3, 51.6], [0, 51.8], [-4, 51.7], [-9.2, 50.8], [-12.6, 49], [-14.6, 46.2], [-15, 43], [-14.2, 39.2],
      [-12.8, 36], [-12.3, 33.8], [-12.9, 31.8], [-14.7, 29], ...bout.map(([x, z]): P2 => [-x, z]).reverse()]),
    deep: [8.6, 8.6],
    arch: [0.4, 0.7, 0.6],
    top: [1, -1].map((k) => `<path class="hole" d="${pathOf(f.map(([x, z]) => [k * x, z]))}"/>` + circ(k * 9.1, butt + 30.9, 0.75, "hole") + circ(k * 15.2, butt + 18.1, 0.95, "hole")).join(""),
    scale: 62.9,
    join: 14,
    frets: 20,
    board: [2.55, 3.3],
    strings: [2.15, 3.15],
    dots: true,
    lean: 17,
    ...pegHead([[0, 0], [2.55, 0], [3.5, 2.4], [3.3, 9], [3.75, 16], [2.7, 16.5], [1.5, 17.2], [0, 16.7]], 5.2, 3.9, true),
    tail: (x) => [x * 0.95, face + 1.4, butt + 13.6],
    bridge: (neck, zb) => [
      pBox("ebony", -7, face, zb - 0.8, 7, face + 0.7, zb + 0.8), pBox("ebony", -3.9, face + 0.7, zb - 0.35, 3.9, FRONT, zb + 0.35),
      // Two pickups under covers, each with a row of poles away from the other.
      ...[[38.6, 1], [28, -1]].flatMap(([z, k]) => [
        pBox("ebony", -4.4, face, butt + z! - 2.3, 4.4, face + 0.35, butt + z! + 2.3),
        pBox("metal", -3.5, face + 0.35, butt + z! - 1.9, 3.5, face + 1.1, butt + z! + 1.9, { decals: [onFront(face + 1.1, neck.tuning.map((_, i) => circ(stringX(neck, i, butt + z!), butt + z! + k!, 0.24, "g-pole")).join(""))] }),
      ]),
      part("ebony", prism(guard, "y", face, face + 0.35, true)),
      ...[[9.4, 21.4], [15.6, 21.4], [12.4, 15.6], [17.4, 15.4]].map(([x, z]) => knob(x!, butt + z!, face, "ivory")),
      pLathe("ivory", "y", [-9, butt + 44.6], [[0.9, face], [0.9, face + 0.2], [0.24, face + 0.2], [0.42, face + 1.3], [0, face + 1.4]], 10, [1, 2]),
      // The tailpiece: a bar for the strings on two legs, hinged at the rim.
      pBox("metal", -4.6, face + 0.8, butt + 12.4, 4.6, face + 1.4, butt + 14.2), pBox("metal", -2.2, face - 3.5, butt - 0.2, 2.2, face + 0.35, butt + 0.2),
      ...[-1, 1].map((k) => pRod("metal", [k * 3.4, face + 1.1, butt + 12.6], [k * 1.6, face + 0.25, butt + 0.1], 0.28)),
    ],
  });
}

// -----------------------------------------------------------------------------
// Solid bodies: the electric guitar and the electric bass
// -----------------------------------------------------------------------------

interface SolidSpec {
  kind: "guitar" | "ebass";
  tuning: number[];
  scale: number;
  /** Body outline (x, z from the butt), how far up from there the saddles stand, the neck pocket's edge, the bass horn's tip. */
  body: P2[];
  saddles: number;
  pocket: number;
  horn: P2;
  fretsDrawn: number;
  fretted?: boolean;
  nutHalf: number;
  bridgeHalf: number;
  /** Board half-width at the nut and at the last fret. */
  board: readonly [number, number];
  boardMat: string;
  dots: string;
  neckDepth: number;
  /** Headstock outline (x, s up from the nut), post spacing, the first post, the strings a tree holds. */
  head: P2[];
  posts: { s0: number; step: number; x0: number; dx: number; r: number };
  tree: { s: number; strings: number[] };
  guard: P2[];
  pickups: { z: number; deg: number; len: number; wid: number; poles: number; onGuard: boolean }[];
  saddleZ: number;
  extras: (ctx: Ctx) => Part[];
}

interface Ctx { yT: number; yB: number; Z0: number; bridgeZ: number; front: number; neck: NeckSpec }

function solidBody(spec: SolidSpec): Figure {
  const Z0 = 7, yT = 2.2, yB = yT - 4.45, yMid = (yT + yB) / 2;
  const pocket = Z0 + spec.pocket;
  const bridgeZ = Z0 + spec.saddles;
  const nutZ = bridgeZ + spec.scale;
  const neckY = yT + 0.5, boardTop = yT + 1.0, front = boardTop + 0.4;
  const strings = spec.tuning.length;
  const lastFret = stopZ({ nutZ, bridgeZ } as NeckSpec, spec.fretsDrawn);
  const hwb = (z: number) => spec.board[0] + ((spec.board[1] - spec.board[0]) * (nutZ - z)) / (nutZ - lastFret);
  const headZ = nutZ + 0.5;
  const postAt = (k: number): [number, number] => [spec.posts.x0 + spec.posts.dx * k, headZ + spec.posts.s0 + spec.posts.step * k];
  const postTop = neckY + (spec.posts.r > 0.4 ? 0.9 : 0.75);
  const neck: NeckSpec = {
    tuning: spec.tuning,
    frets: spec.fretsDrawn,
    nutZ,
    bridgeZ,
    nutHalf: spec.nutHalf,
    bridgeHalf: spec.bridgeHalf,
    y: boardTop,
    fretted: spec.fretted ?? true,
    wire: strings === 4 ? "g-heavy" : "g-steel",
    // From the bridge's back (through-body ferrules or the rear lip), over the saddles.
    tail: (i) => [stringX(neck, i, bridgeZ), yT + 0.9, bridgeZ - spec.saddleZ],
    // Round its post, the low string nearest the nut.
    head: (i) => { const [x, z] = postAt(i); return [x + spec.posts.r, postTop, z]; },
    // The treble strings run under the string tree.
    via: (i) => {
      if (!spec.tree.strings.includes(i)) return [];
      const [px, pz] = postAt(i), z = headZ + spec.tree.s, x0 = stringX(neck, i, nutZ);
      return [[x0 + ((px + spec.posts.r - x0) * (z - nutZ)) / (pz - nutZ), neckY + 0.5, z]];
    },
  };
  const ctx: Ctx = { yT, yB, Z0, bridgeZ, front, neck };
  const parts: Part[] = [];

  // Body: the slab, and its front edge rounded over (a bevel to an inset rim).
  const out = closedSpline(spec.body.map(([x, z]) => [x, Z0 + z] as P2), 4);
  parts.push(part("body", loftY(out, [yB, 0], out, [yT - 0.5, 0], { smooth: true, frontCap: false })));
  parts.push(part("body", loftY(out, [yT - 0.5, 0], inset(out, 0.55), [yT, 0], { smooth: true, backCap: false })));
  // Behind: the plate that four bolts hold the neck with, and what the maker has there besides.
  parts.push(pBox("metal", -2.54, yB - 0.15, pocket - 7, 2.54, yB, pocket - 0.7, { decals: [onBack(yB - 0.15, [-1.9, 1.9].flatMap((x) => [6.4, 1.3].map((d) => circ(x, pocket - d, 0.42, "g-screw"))).join(""))] }));
  parts.push(strapButton(0, yMid, Z0, -1), strapButton(spec.horn[0], yMid, Z0 + spec.horn[1], 1));

  // Pickguard, screwed down round its edge.
  const guard = closedSpline(spec.guard.map(([x, z]) => [x, Z0 + z] as P2), 3);
  const gTop = yT + 0.25;
  const guardScrews = along(inset(guard, 0.55), strings === 6 ? 11 : 9).map(([x, z]) => circ(x, z, 0.2, "g-screw")).join("");
  const puScrews: string[] = [];
  for (const pu of spec.pickups) {
    const zc = Z0 + pu.z, base = pu.onGuard ? gTop : yT, a = (pu.deg * Math.PI) / 180;
    const outline = move(stadium(pu.len, pu.wid), 0, zc, -pu.deg);
    const poles = spec.tuning.flatMap((_, i) => {
      const lx = stringX(neck, i, zc) / Math.cos(a);
      const offs = pu.poles > strings ? [-0.32, 0.32] : [0];
      return offs.map((o) => { const [[x, z]] = move([[lx + o, 0]], 0, zc, -pu.deg); return circ(x, z, 0.24, "g-pole"); });
    }).join("");
    parts.push(part("ivory", loftY(outline, [base, 0], outline, [base + 0.75, 0], { smooth: true, backCap: false }), { decals: [onFront(base + 0.75, poles)] }));
    for (const sd of [-1, 1]) { const [[x, z]] = move([[sd * (pu.len / 2 + 0.4), 0]], 0, zc, -pu.deg); puScrews.push(circ(x, z, 0.18, "g-screw")); }
  }
  parts.push(part("guard", loftY(guard, [yT, 0], guard, [gTop, 0], { smooth: true, backCap: false }), { decals: [onFront(gTop, guardScrews + puScrews.join(""))] }));

  // Neck: its heel in the pocket, the rounded neck from the pocket to the head, the board.
  const boardEnd = lastFret - 0.6, heelLow = boardEnd - 0.4, dn = spec.neckDepth - 0.5;
  parts.push(part("maple", loftZ(heelLow, rectXY(hwb(heelLow), yT, neckY), pocket, rectXY(hwb(pocket), yT, neckY), [0, 1, 2, 3])));
  parts.push(part("maple", loftZ(pocket, neckSection(hwb(pocket), neckY, dn), headZ, neckSection(hwb(headZ), neckY, dn * 0.92), [9])));
  parts.push(...fretboardParts(neck, boardEnd, neckY, boardTop, front, headZ, hwb, spec.boardMat, inlays(neck, spec.dots)));

  // Headstock, flat, a little below the board; posts in line along the bass side.
  const headOut = openSpline(spec.head.map(([x, s]) => [x, headZ + s] as P2), 4);
  parts.push(part("maple", loftY(headOut, [neckY - 1.4, 0], headOut, [neckY, 0], { smooth: true }), { decals: [onFront(neckY, circ(0, headZ + 1.0, 0.3, "g-hole"))] }));
  for (let k = 0; k < strings; k++) parts.push(...machine(postAt(k), headOut, neckY, postTop, spec.posts.r));
  const treeZ = headZ + spec.tree.s;
  const tx = spec.tree.strings.map((i) => neck.via!(i)[0][0]).reduce((a, b) => a + b, 0) / spec.tree.strings.length;
  parts.push(pCyl("metal", "y", [tx, treeZ], 0.15, 0.15, neckY, neckY + 0.55, 8));
  parts.push(pCyl("metal", "y", [tx, treeZ], 0.55, 0.55, neckY + 0.55, neckY + 0.7, 12));

  parts.push(...spec.extras(ctx));
  parts.push(...neckParts(neck));
  const lift: Vec3 = [20, 16, FLOAT];
  const topZ = Math.max(...headOut.map(([, z]) => z));
  return neckFigure(spec.kind, translate(parts, lift), [40, 32, Math.ceil(topZ) + 1 + FLOAT], liftNeck(neck), lift);
}

/** Saddles on a bridge plate, each with its intonation screw back to the plate's rear flange. */
function saddles(c: Ctx, len: number, flangeZ: number, mat = "metal"): Part[] {
  const parts: Part[] = [];
  const n = c.neck.tuning.length, gap = (2 * c.neck.bridgeHalf) / (n - 1), hs = gap * 0.45;
  for (let i = 0; i < n; i++) {
    const x = stringX(c.neck, i, c.bridgeZ), z0 = c.bridgeZ - len + 0.3, y0 = c.yT + 0.2;
    parts.push(pBox(mat, x - hs, y0, z0, x + hs, c.front, c.bridgeZ + 0.3, { decals: [onFront(c.front, circ(x - hs * 0.5, z0 + 0.5, 0.15, "g-screw") + circ(x + hs * 0.5, z0 + 0.5, 0.15, "g-screw"))] }));
    parts.push(pRod("metal", [x, y0 + 0.35, flangeZ], [x, y0 + 0.35, z0], 0.11, 0.11, 10));
  }
  return parts;
}

export function guitar(electric: boolean): Figure {
  if (!electric) return classical();
  return solidBody({
    kind: "guitar",
    tuning: [40, 45, 50, 55, 59, 64],
    scale: 64.8,
    body: [[0, 0], [7, 0.8], [12.5, 4], [15.6, 9], [16.1, 13], [15.0, 16.6], [13.4, 19.6], [12.3, 22.6], [12.2, 25.4], [12.9, 29.4], [13.9, 33.2], [14.3, 36.2], [13.7, 38.4], [12.4, 39.4],
      [11.0, 38.7], [10.2, 36.8], [9.2, 35.0], [7.4, 33.8], [5.2, 33.4], [3.8, 34.0], [3.2, 35.4], [3.1, 36.6], [0, 37], [-3.3, 37], [-5.0, 38], [-6.6, 41.5], [-7.6, 44.6], [-9.6, 45.7], [-11.6, 44.6], [-12.6, 41],
      [-12.9, 36.5], [-13.8, 31.5], [-12.6, 25.5], [-13.0, 22], [-15.6, 17], [-16.2, 12], [-15.4, 7], [-12.4, 3], [-7, 0.6]],
    saddles: 13.7,
    pocket: 37,
    horn: [-9.6, 45.7],
    fretsDrawn: 21,
    nutHalf: 2.1,
    bridgeHalf: 3.15,
    board: [2.5, 3.35],
    boardMat: "maple",
    dots: "g-dot",
    neckDepth: 2.1,
    head: [[2.3, 0], [2.6, 2], [2.2, 5], [2.0, 8.5], [2.6, 12], [3.6, 15.5], [3.8, 17.8], [2.9, 19.6], [1.0, 20.2], [-1.2, 19.8], [-2.6, 18.6], [-3.0, 16.5],
      [-3.0, 6], [-2.7, 2.5], [-2.3, 0]],
    posts: { s0: 4.3, step: 2.55, x0: -1.9, dx: 0, r: 0.3 },
    tree: { s: 8, strings: [4, 5] },
    guard: [[-2.8, 34.9], [-4.6, 35.6], [-5.5, 34.8], [-5.1, 32.1], [-4.8, 29.5], [-5.1, 26.1], [-6.3, 23], [-7.2, 20.5], [-7.5, 18.2], [-7.1, 15.9], [-5.9, 14.1], [-4.6, 13.6], [-4.5, 15.15], [0, 15.2],
      [4.5, 15.15], [4.6, 13.6], [6.3, 13.4], [8.4, 12.8], [10.1, 11.5], [12.3, 9.7], [13.6, 9.3], [14.6, 10.1], [14.7, 11.3], [14.0, 14.1], [12.4, 17.8], [10.8, 21.4], [10.2, 24.5], [10.7, 27.7], [12.0, 30.8],
      [12.7, 34], [12.5, 35.9], [11.7, 37.2], [11.2, 36.3], [10.5, 34.4], [9.1, 32.8], [6.0, 31.5], [4.0, 32], [2.8, 32.5], [0, 32.6], [-2.8, 32.7]],
    pickups: [
      { z: 29.5, deg: 0, len: 8.3, wid: 1.8, poles: 6, onGuard: true },
      { z: 23.5, deg: 0, len: 8.3, wid: 1.8, poles: 6, onGuard: true },
      { z: 17.8, deg: 10, len: 8.3, wid: 1.8, poles: 6, onGuard: true },
    ],
    saddleZ: 2.1,
    extras: (c) => {
      const { yT, yB, Z0, bridgeZ: zb } = c, gTop = yT + 0.25;
      // The cover over the tremolo's springs, with a hole for each string.
      const parts: Part[] = [pBox("ivory", -4.6, yB - 0.15, zb - 3.5, 4.6, yB, zb + 10.9, { decals: [onBack(yB - 0.15, [-2.75, -1.65, -0.55, 0.55, 1.65, 2.75].map((x) => circ(x, zb - 0.8, 0.36, "g-hole")).join("") + [-4.1, 4.1].flatMap((x) => [-3, 3.7, 10.4].map((d) => circ(x, zb + d, 0.22, "g-screw"))).join(""))] })];
      // Tremolo bridge: plate with six pivot screws, the rear flange, saddles, the arm.
      parts.push(pBox("metal", -4.3, yT, zb - 2.6, 4.3, yT + 0.2, zb + 1.4, { decals: [onFront(yT + 0.2, Array.from({ length: 6 }, (_, k) => circ(-3.6 + k * 1.44, zb + 0.95, 0.17, "g-screw")).join(""))] }));
      parts.push(pBox("metal", -4.3, yT + 0.2, zb - 2.6, 4.3, yT + 0.95, zb - 2.35));
      parts.push(...saddles(c, 2.1, zb - 2.35));
      const sock: Vec3 = [4.0, yT + 0.2, zb - 1.7], bend: Vec3 = [4.0, yT + 1.4, zb - 1.7], arm: Vec3 = [5.4, yT + 2.2, zb - 6.5], tip: Vec3 = [5.8, yT + 2.3, zb - 8.4];
      parts.push(pRod("metal", sock, bend, 0.2, 0.2, 10));
      parts.push(pRod("metal", bend, arm, 0.12, 0.12, 10));
      parts.push(pRod("ivory", arm, tip, 0.3, 0.26, 10));
      for (const [x, z] of [[5.9, 16.9], [9.4, 14.9], [12.5, 11.9]]) parts.push(knob(x, Z0 + z, gTop, "ivory"));
      const sw: P2 = [9.65, Z0 + 19.2];
      parts.push(pLathe("ivory", "y", sw, [[0.24, gTop], [0.24, gTop + 0.7], [0.42, gTop + 0.8], [0.42, gTop + 1.3], [0, gTop + 1.38]], 10, [1, 2, 3], { decals: [onFront(gTop, `<path class="g-slot" d="${pathOf(move(stadium(2.6, 0.38), sw[0], sw[1], -48))}"/>`)] }));
      const jack: P2 = [9.3, Z0 + 8.8], jOv = move(ellipse(3.4, 1.35), jack[0], jack[1], -35);
      parts.push(part("metal", loftY(jOv, [yT, 0], jOv, [yT + 0.1, 0], { smooth: true, backCap: false })));
      parts.push(pLathe("metal", "y", jack, [[0.62, yT + 0.1], [0.62, yT + 0.5]], 6, [], { decals: [onFront(yT + 0.5, circ(jack[0], jack[1], 0.32, "g-hole"))] }));
      return parts;
    },
  });
}

/** Without frets it has their lines, and one stops a string on them. */
export function bassGuitar(fretless = false): Figure {
  return solidBody({
    kind: "ebass",
    tuning: [28, 33, 38, 43],
    scale: 86.4,
    body: [[0, 0], [7, 0.7], [13, 3.8], [16.0, 9], [16.4, 14.5], [15, 20], [12.2, 24.5], [11.9, 28.5], [12.9, 33.5], [13.8, 38.5], [13.9, 42.0], [12.9, 44.9], [11.0, 45.9], [9.4, 44.6], [8.6, 42.0],
      [7.2, 40.0], [5.2, 39.2], [3.9, 39.9], [3.35, 41.6], [3.2, 44.0], [0, 44.5], [-3.1, 44.5], [-4.8, 45.2], [-6.4, 48.0], [-7.6, 51.2], [-9.4, 52.6], [-11.2, 51.6],
      [-12.4, 47.5], [-12.8, 42], [-13.8, 36], [-13.0, 29.5], [-13.6, 24.5], [-15.6, 19], [-16.4, 13.5], [-15.6, 8], [-12.6, 3.4], [-7, 0.6]],
    saddles: 10.2,
    pocket: 44.5,
    horn: [-9.4, 52.6],
    fretsDrawn: 20,
    fretted: !fretless,
    nutHalf: 1.75,
    bridgeHalf: 3.15,
    board: [2.3, 3.55],
    boardMat: "ebony",
    dots: "inlay",
    neckDepth: 2.2,
    head: [[2.0, 0], [2.3, 2], [2.0, 6], [2.1, 10], [3.1, 14.5], [3.6, 18], [3.1, 20.6], [1.4, 21.6], [-0.8, 21.3], [-2.4, 20.2], [-3.1, 17.5], [-3.1, 6],
      [-2.6, 2.5], [-2.0, 0]],
    posts: { s0: 5.0, step: 4.2, x0: -2.0, dx: 0, r: 0.45 },
    tree: { s: 7.2, strings: [2, 3] },
    guard: [[-3.1, 41.4], [-4.8, 43.3], [-5.5, 42.4], [-5.1, 35.7], [-6.2, 32.4], [-7.8, 29], [-8.1, 26], [-6.8, 23.3], [-3.5, 22.3], [1, 21.2], [5.3, 20.3], [6.6, 21.8], [8.6, 24.2], [10.2, 25.6],
      [10.9, 30.3], [12.1, 35], [12.8, 39.7], [12.4, 42], [11.3, 43.3], [10.6, 42.2], [9.9, 40.6], [8.6, 38.8], [6.3, 37.4], [3.8, 38.1], [0, 38.2], [-3, 38.4]],
    pickups: [
      { z: 25.7, deg: 0, len: 9.6, wid: 2.0, poles: 8, onGuard: true },
      { z: 16.4, deg: 0, len: 9.6, wid: 2.0, poles: 8, onGuard: false },
    ],
    saddleZ: 3.3,
    extras: (c) => {
      const { yT, Z0, bridgeZ: zb } = c, gTop = yT + 0.25;
      const parts: Part[] = [];
      // Bridge: plate (three screws), the rear lip the ball ends hook on, four saddles.
      parts.push(pBox("metal", -3.9, yT, zb - 3.6, 3.9, yT + 0.18, zb + 1.0, { decals: [onFront(yT + 0.18, [-2.8, 0, 2.8].map((x) => circ(x, zb + 0.6, 0.17, "g-screw")).join(""))] }));
      parts.push(pBox("metal", -3.9, yT + 0.18, zb - 3.6, 3.9, yT + 1.25, zb - 3.3));
      parts.push(...saddles(c, 2.7, zb - 3.3));
      const cp: P2 = [10.2, Z0 + 17.9], deg = 122, a = (deg * Math.PI) / 180;
      const plate = move(stadium(11.2, 3.2), cp[0], cp[1], deg);
      const pAt = (t: number): P2 => [cp[0] + t * Math.cos(a), cp[1] + t * Math.sin(a)];
      const screws = [-5.0, 5.0].map((t) => { const [x, z] = pAt(t); return circ(x, z, 0.18, "g-screw"); }).join("");
      parts.push(part("metal", loftY(plate, [yT, 0], plate, [yT + 0.15, 0], { smooth: true, backCap: false }), { decals: [onFront(yT + 0.15, screws)] }));
      for (const t of [3.9, 1.2, -1.5]) { const [x, z] = pAt(t); parts.push(knob(x, z, yT + 0.15, "metal", 1.4, 0.95)); }
      const [jx, jz] = pAt(-3.9);
      parts.push(pLathe("metal", "y", [jx, jz], [[0.62, yT + 0.15], [0.62, yT + 0.55]], 6, [], { decals: [onFront(yT + 0.55, circ(jx, jz, 0.32, "g-hole"))] }));
      // Finger rest on the treble side, below the strings.
      const rest = move(stadium(4.6, 0.9), 5.4, Z0 + 31, 90);
      parts.push(part("ebony", loftY(rest, [gTop, 0], rest, [gTop + 1.0, 0], { smooth: true, backCap: false })));
      return parts;
    },
  });
}

export const guitars: Instrument[] = [
  // One sits to play what is hollow, and stands with a solid body on its strap.
  { kind: "guitar", programs: { 24: [48, 64], 25: [48, 64], 26: [48, 64] }, build: (program: number) => (program === 25 ? steelGuitar() : program === 26 ? jazzGuitar() : guitar(false)), from: (p) => [[25, 26].includes(p.program) ? p.program : 24], hold: onTheThigh, alone: 6 },
  { kind: "electric", programs: { 27: [48, 64], 28: [48, 64], 29: [48, 64], 30: [48, 64], 31: [48, 64] }, build: () => guitar(true), hold: onItsStrap, alone: 6 },
  { kind: "ebass", programs: { 33: [29, 43], 34: [29, 43], 35: [29, 43], 36: [29, 43], 37: [29, 43], 38: [29, 43], 39: [29, 43] }, build: bassGuitar, from: (p) => [p.program === 35], hold: onItsStrap, alone: 6, under: true },
];
