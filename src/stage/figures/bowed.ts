/**
 * @file Stage figures: the violin family (violin, viola, cello, double bass),
 * built the way a luthier builds them, at 1 unit ≈ 1 cm.
 *
 * Frame: x across the instrument (string 0, the lowest, on −x), y out of the
 * top toward the player (+y, the lower-left face in the default view), z up.
 * The strings run straight from bridge to nut in the plane y = S, so the neck,
 * fingerboard, nut, bridge, pegbox and scroll are built in that frame. The
 * body (plates, ribs, f-holes, tailpiece, chinrest, end button) is built flat
 * and then tilted about the bridge feet by the neck angle θ, the way a real
 * neck is set into the body at an angle: the fingerboard then stands off the
 * top by the real overstand at the neck root and climbs away from the top
 * toward its free end, and the strings break down over the bridge to the
 * tailpiece.
 *
 * Dimension table (cm). Sources: violin/viola/cello standard 4/4 patterns
 * (body, bouts, ribs, stop, string length, neck, fingerboard) as given on
 * https://en.wikipedia.org/wiki/Violin#Construction_and_mechanics,
 * https://en.wikipedia.org/wiki/Cello#Construction,
 * https://www.violinist.com (Strad-model plans) and the double-bass 3/4 sizes
 * on https://en.wikipedia.org/wiki/Double_bass#Construction. Values not
 * stated there (rib height at the top, camber radii, frog heights) are
 * workshop norms, marked ~. Measured on photographs instead: the outlines,
 * f-holes and heads on Violin_VL100, Cello_front_side, AGK_bass1_full and
 * Rautmann_Violin_Scroll (Wikimedia Commons), and on a violin by Gragnani and a
 * cello by Forster (Metropolitan Museum); the bridge on legs on Cello_bridge
 * (Commons). Which string has which peg: violinonline.com, and its sisters for
 * viola, cello and bass. A viola has a violin's outline, stretched to the table.
 *
 *                      violin  viola  cello  bass(3/4)
 *   body length         35.5   40.6   75.5   111
 *   upper / C / lower   16.8 / 11 / 20.8 · 18.8/12.8/23.6 · 35.5/22.8/44 · 52/36/66
 *   ribs                 3.1    3.8   12.0   19.5
 *   arching top/back    1.6/1.5 1.8/1.6 2.7/2.7 2.8/flat
 *   string length       32.8   37.5   69.5   105
 *   neck (nut→body)     13.0   15.0   28.5    44
 *   stop (body→bridge)  19.8   22.5   41.0    61
 *   fingerboard         27     30     58      86
 *   fb width nut / end  2.4/4.2 2.5/4.5 3.1/6.3 4.5/10.5
 *   bridge height       3.3    3.6    9.0    15.5   (~ from the arch)
 *   bridge foot width   4.1    4.5    9.3    14
 *   strings at bridge   3.4    3.7    4.7     8.2
 *   strings at nut      1.65   1.8    2.4     3.4
 *   afterlength         string / 6 (tailpiece fret to bridge)
 *   head (nut→scroll)   10.5   11.5   19.5    30
 *   overstand at root   0.6    0.65   2.0     3.0
 *   bow length          74.5   74     72      71
 *   stands at           floats, end button at 95 (a seated player's shoulder) /
 *                       92 · endpin 30 out · endpin 22 out
 *
 * Exaggerations for legibility: the string spread at the nut ×1.15 (violin,
 * viola) and ×1.1 (cello), the fingerboard widened to keep 0.3 of wood
 * outside the outer strings; tailgut and strand thickness ×1.6. Everything
 * else is true to the table. The tailpiece is as long as the afterlength and
 * the saddle leave room for (a little shorter than catalogue lengths).
 *
 * Parts, in the order a luthier assembles them (violin: ~60 solids besides the
 * 4 strings and a cell for each semitone that the fingerboard has):
 *  body   back plate, back arch (2 inset terraces), ribs, top plate with
 *         purfling, top arch (2 terraces, the inner one pinched round the
 *         f-holes), f-holes with eyes and notches, saddle, end button
 *         (or endpin plug, rod, thumbscrew and rubber tip)
 *  neck   neck and heel (one lofted D section), fingerboard (cambered, tapes),
 *         nut, head (two cheeks that run on round the scroll, the wall between
 *         them, the second turn and the eye, which stand out at both sides),
 *         pegs (shaft, collar, thumb piece with pip, tip through the far
 *         cheek) — or, on the bass, capstans, brass plates, gears, worms, keys
 *  setup  bridge (on feet or on legs, heart and two holes; bass: two height
 *         adjusters), tailpiece with its fret, fine tuners (violin and cello
 *         four, viola one), tailgut / tailwire to the button, chinrest (cup with its dish,
 *         foot, two clamp barrels: violin, viola), strings tailpiece → bridge →
 *         nut → peg
 *  bow    hair, stick (cambered), grip and winding, button, frog with its eye,
 *         ferrule, head, ivory tip plate
 */
import {
  add, box, cross, cylinder, decal, lathe, part, prism, rod, rotation, scale, sidesOf, sub, translate, unionBox,
  type Decal, type Face, type Part, type PartOptions, type Vec3,
} from "../solids";
import {
  type Bowing, type Figure, type P2, decalAt, insetPoly, loftRings, mirrorX, mirrored, nextSurfId, pBox, pLathe, pRod, smooth2, spin, svgPath,
} from "./common";
import { type NeckSpec, frontAt, neckFigure, neckFocus, neckParts, stopZ, stringX } from "./necks";
import type { Instrument } from "../instruments";
import { atTheKnees, atTheShoulder, besideOne } from "../hold";

export type BowedKind = "violin" | "viola" | "cello" | "bass";

interface Dims {
  /** Body length, lower bout width, rib height, plate edge thickness, top arch terraces, back edge and terraces, plate overhang. */
  L: number; B: number; rib: number; edge: number; a1: number; a2: number; back: number; b1: number; b2: number; over: number;
  string: number; neck: number; fb: number; fbN: number; fbE: number; fbT: number; camber: number; clr: number;
  bridgeH: number; bridgeW: number; bridgeT: number; spreadN: number; spreadB: number;
  tpW: number; tpB: number; tpT: number; tuners: number[];
  head: number; R0: number; scrollW: number; pbW: number; neckD: readonly [number, number]; overstand: number;
  /** Height of the body's lower edge: a seated player's shoulder, or the endpin's length. */
  Z0: number; endpin: number;
  bow: { len: number; hairW: number; r: readonly [number, number]; gap: readonly [number, number, number]; frog: number; at: number };
  /** Scale for small hardware (pegs, buttons, tuners) relative to the violin. */
  u: number;
  sloped: boolean; machines: boolean; chinrest: boolean;
}

const DIMS: Record<BowedKind, Dims> = {
  violin: {
    L: 35.5, B: 20.8, rib: 3.1, edge: 0.4, a1: 0.6, a2: 0.6, back: 0.4, b1: 0.55, b2: 0.55, over: 0.25,
    string: 32.8, neck: 13, fb: 27, fbN: 2.6, fbE: 4.2, fbT: 0.5, camber: 4.2, clr: 0.45,
    bridgeH: 3.3, bridgeW: 4.1, bridgeT: 0.35, spreadN: 1.65 * 1.15, spreadB: 3.4,
    tpW: 4.0, tpB: 1.8, tpT: 0.6, tuners: [0, 1, 2, 3],
    head: 10.5, R0: 2.1, scrollW: 3.4, pbW: 2.6, neckD: [1.3, 1.55], overstand: 0.6,
    Z0: 95, endpin: 0,
    bow: { len: 74.5, hairW: 0.9, r: [0.43, 0.27], gap: [1.75, 0.55, 1.25], frog: 4.6, at: 2.6 },
    u: 1, sloped: false, machines: false, chinrest: true,
  },
  viola: {
    L: 40.6, B: 23.6, rib: 3.8, edge: 0.42, a1: 0.7, a2: 0.7, back: 0.42, b1: 0.6, b2: 0.6, over: 0.27,
    string: 37.5, neck: 15, fb: 30, fbN: 2.75, fbE: 4.5, fbT: 0.52, camber: 4.5, clr: 0.5,
    bridgeH: 3.6, bridgeW: 4.5, bridgeT: 0.38, spreadN: 1.8 * 1.15, spreadB: 3.7,
    tpW: 4.3, tpB: 1.9, tpT: 0.65, tuners: [3],
    head: 11.5, R0: 2.3, scrollW: 3.7, pbW: 2.75, neckD: [1.4, 1.65], overstand: 0.65,
    Z0: 92, endpin: 0,
    bow: { len: 74, hairW: 1.0, r: [0.45, 0.28], gap: [1.8, 0.6, 1.3], frog: 4.8, at: 2.9 },
    u: 1.1, sloped: false, machines: false, chinrest: true,
  },
  cello: {
    L: 75.5, B: 44, rib: 12, edge: 0.65, a1: 1.0, a2: 1.0, back: 0.65, b1: 1.0, b2: 1.0, over: 0.4,
    string: 69.5, neck: 28.5, fb: 58, fbN: 3.3, fbE: 6.3, fbT: 0.8, camber: 7.5, clr: 0.65,
    bridgeH: 9, bridgeW: 9.3, bridgeT: 0.55, spreadN: 2.4 * 1.1, spreadB: 4.7,
    tpW: 7.2, tpB: 3.0, tpT: 1.0, tuners: [0, 1, 2, 3],
    head: 19.5, R0: 3.9, scrollW: 5.0, pbW: 3.6, neckD: [2.0, 2.5], overstand: 2.0,
    Z0: 32.5, endpin: 30,
    bow: { len: 72, hairW: 1.15, r: [0.5, 0.32], gap: [2.2, 0.7, 1.55], frog: 5.2, at: 5.5 },
    u: 1.9, sloped: false, machines: false, chinrest: false,
  },
  bass: {
    L: 111, B: 66, rib: 19.5, edge: 0.8, a1: 1.0, a2: 1.0, back: 0.8, b1: 0, b2: 0, over: 0.5,
    string: 105, neck: 44, fb: 86, fbN: 4.5, fbE: 10.5, fbT: 1.2, camber: 11.5, clr: 0.85,
    bridgeH: 15.5, bridgeW: 14, bridgeT: 0.9, spreadN: 3.4, spreadB: 8.2,
    tpW: 11, tpB: 4.5, tpT: 1.5, tuners: [],
    head: 30, R0: 5.5, scrollW: 7.5, pbW: 5.6, neckD: [3.0, 3.8], overstand: 3.0,
    Z0: 26, endpin: 22,
    bow: { len: 71, hairW: 1.4, r: [0.55, 0.36], gap: [2.6, 0.8, 1.8], frog: 6.0, at: 8.5 },
    u: 2.6, sloped: true, machines: true, chinrest: false,
  },
};

/** Up to how many semitones above the nut its fingerboard goes. */
const stopsOn = ({ string, fb }: { string: number; fb: number }) => Math.floor(12 * Math.log2(string / (string - fb)));

/**
 * First-position fingering, the way a beginner is taught: which finger stops
 * the string k semitones up (0 = open). Violin and viola: a whole tone per
 * finger, low/high 2 and 3. Cello: a semitone per finger from a whole tone
 * up, with a backward extension. Double bass: 1-2-4, and the first finger
 * again where the next position begins. Past the hand's reach the dot shows
 * ↑ — shift up a position. Tapes go where a beginner's go.
 * `lift`: how high the body's lower edge floats (0: it stands on its endpin).
 * `hand`: so far (cm) it reaches along a string: a tenth on a violin is 11 to 12,
 * an octave on a cello, from the thumb to the third finger, 15.5 where A2 A3 is.
 */
export const BOWED: Record<BowedKind, { tuning: number[]; lift: number; fingers: string; tapes: number[]; hand: number }> = {
  violin: { tuning: [55, 62, 69, 76], lift: DIMS.violin.Z0, fingers: "011223344", tapes: [2, 4, 5, 7], hand: 14 },
  viola: { tuning: [48, 55, 62, 69], lift: DIMS.viola.Z0, fingers: "011223344", tapes: [2, 4, 5, 7], hand: 14 },
  cello: { tuning: [36, 43, 50, 57], lift: 0, fingers: "0112344", tapes: [2, 3, 4, 5], hand: 16 },
  bass: { tuning: [28, 33, 38, 43], lift: 0, fingers: "011241", tapes: [2, 4, 5], hand: 14 },
};

// -----------------------------------------------------------------------------
// Outlines (violin template, cm; scaled per instrument)
// -----------------------------------------------------------------------------

const VIOLIN_RIGHT: P2[] = [
  [0, 0], [2, 0.08], [4.2, 0.35], [6.3, 0.95], [8.3, 2.3], [9.6, 4.3], [10.25, 6.4], [10.4, 8.2], [10.15, 10], [9.45, 12], [9, 13.2], [9.05, 14], [9.3, 14.6],
  [8.3, 14.75], [7.3, 15.3], [6.6, 16], [6, 17.1], [5.7, 18.3], [5.6, 19.6], [5.65, 20.8], [6, 21.9], [6.9, 22.6], [7.95, 22.75],
  [7.65, 23.6], [7.6, 24.6], [7.95, 26.2], [8.35, 28.2], [8.35, 29.6], [8, 30.9], [7.2, 32.3], [5.85, 33.8], [4, 34.85], [2, 35.4], [0, 35.5],
];
/** The double bass keeps the violin's corners but slopes its shoulders, like a viol. */
const BASS_RIGHT: P2[] = [
  ...VIOLIN_RIGHT.slice(0, 23),
  [7.75, 23.6], [7.85, 25], [8.1, 26.8], [8.05, 28.6], [7.4, 30.4], [6, 32.1], [4.4, 33.4], [2.9, 34.35], [1.7, 34.95], [1.1, 35.45], [0, 35.5],
];
const CORNERS = [12, 22];

/** The head from the side, in a violin's centimetres: [up from the nut, behind the strings]. The pegbox before and behind, and round the scroll, from the throat over the front to the back. */
const FRONT: P2[] = [[0.6, 0.6], [1.6, 0.68], [3.2, 0.75], [4.4, 1.15], [5.6, 1.95], [6.6, 2.95], [7.25, 3.35], [7.95, 3.45]];
const BACK: P2[] = [[0.1, 3.5], [1, 3.2], [2.5, 3], [3.7, 3.4], [4.9, 4.1], [6, 4.75], [7.3, 5.1], [8.7, 5.05]];
const TURN: P2[] = [[7.95, 3.45], [7.3, 2.9], [6.95, 2.1], [7.2, 1.15], [8, 0.55], [9, 0.5], [10, 1], [10.6, 2.15], [10.45, 3.55], [9.85, 4.5], [8.7, 5.05]];
/** Half a bridge from the middle of its arch round the foot to where the strings begin: in a violin's centimetres, over the belly. */
const FEET: P2[] = [[0, 0.9], [0.6, 0.78], [1, 0.45], [1.15, 0.12], [1.15, 0], [2.05, 0], [2.05, 0.22], [1.86, 0.6], [1.78, 1.05], [1.62, 1.35], [1.42, 1.62], [1.5, 1.88], [1.78, 2.05], [2, 2.22], [2.08, 2.5]];
const LEGS: P2[] = [[0, 1.8], [0.6, 1.72], [0.86, 1.52], [1.09, 1.15], [1.15, 0.7], [0.9, 0.42], [0.9, 0], [2.05, 0], [2.05, 0.4], [1.64, 0.66], [1.64, 1.48], [1.72, 1.75], [1.15, 2.04], [1.52, 2.36]];

const mirror = mirrorX;
const inset = (poly: readonly P2[], d: number) => insetPoly(poly, d, 0.5);
const path = (pts: readonly P2[], close = true) => svgPath(pts, close, false, 2);
const loft = (rings: Vec3[][], hard: (i: number) => boolean = () => false): Face[] =>
  loftRings(rings, { caps: true, hard, capOrder: "raw" });

// -----------------------------------------------------------------------------
// The builder
// -----------------------------------------------------------------------------

/** Violin-family instrument, upright: on its endpin, or (violin, viola) floating at the shoulder. `far`: the left hand goes up beyond the neck. */
export function bowed(kind: BowedKind, far = false): Figure {
  const spec = BOWED[kind];
  const D = DIMS[kind];
  const u = D.u;
  const sx = D.B / 20.8, sz = D.L / 35.5;
  const Z0 = D.Z0;
  const stop = D.string - D.neck;
  const bridgeZ = Z0 + D.L - stop;
  const nutZ = bridgeZ + D.string;
  const bodyTop = Z0 + D.L;

  // ---- Heights through the body (y), before the neck angle.
  const rib = D.rib;
  const topFace = rib + D.edge;
  const archTop = topFace + D.a1 + D.a2;
  const S = archTop + D.bridgeH; // the string plane
  const yRibMid = rib / 2;

  // ---- The fingerboard: tilting away from the strings toward its free end (the relief a player feels).
  const fbEnd = nutZ - D.fb;
  const fbHalf = (z: number) => (D.fbN + (D.fbE - D.fbN) * (nutZ - z) / D.fb) / 2;
  const fbSlope = (D.clr - 0.1) / D.fb;
  const fbTop = (z: number) => S - 0.1 - fbSlope * (nutZ - z);
  const drop = (w: number) => D.camber - Math.sqrt(D.camber * D.camber - w * w);
  const fbBottom = (z: number) => fbTop(z) - drop(fbHalf(z)) - D.fbT;

  // ---- The neck angle: the body tilts about the bridge feet until the top's edge at the neck root sits the overstand below the fingerboard.
  const target = fbBottom(bodyTop) - D.overstand - archTop;
  let theta = 0;
  for (let i = 0; i < 3; i++) theta = Math.asin(Math.max(0, Math.min(Math.sin(Math.PI / 18), (target + (D.a1 + D.a2) * Math.cos(theta)) / stop)));
  const R = rotation("x", (-theta * 180) / Math.PI, [0, archTop, bridgeZ]);
  const tilt = (faces: Face[]): Face[] => faces.map((f) => ({ ...f, pts: f.pts.map(R.point), n: R.dir(f.n) }));
  const tiltDecal = (d: Decal): Decal => decal(R.point(d.o), R.dir(d.u), R.dir(d.v), d.svg, d.rect);
  const bodyPart = (mat: string, faces: Face[], opts: PartOptions = {}) =>
    part(mat, tilt(faces), {
      ...opts,
      ...(opts.decals ? { decals: opts.decals.map(tiltDecal) } : {}),
      ...(opts.strokes ? { strokes: opts.strokes.map((s) => ({ cls: s.cls, pts: s.pts.map(R.point) })) } : {}),
    });

  const parts: Part[] = [];

  // ---------------------------------------------------------------------------
  // Body: ribs between two plates, each arched as it is carved: flat in the channel along the edge, highest along the middle.
  // ---------------------------------------------------------------------------
  const right = smooth2((D.sloped ? BASS_RIGHT : VIOLIN_RIGHT).map(([x, z]) => [x * sx, Z0 + z * sz] as P2), CORNERS);
  const outline = mirror(right), ribs = inset(outline, D.over), length = D.L;
  /** Half the body's width at a height, and how far the arching stands above the edge at (x, z). */
  const halfAt = (z: number) => { let w = 0; for (let i = 0; i + 1 < right.length; i++) { const [a, b] = [right[i]!, right[i + 1]!]; if (Math.min(a[1], b[1]) <= z && z <= Math.max(a[1], b[1])) w = Math.max(w, Math.abs(b[1] - a[1]) < 1e-9 ? Math.max(a[0], b[0]) : a[0] + ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1])); } return w; };
  // The arching knows nothing of the corners: as wide as the body is all round a height, and evened out.
  const LEVELS = 160, REACH = 9, halves = Array.from({ length: LEVELS + 1 }, (_, i) => halfAt(Z0 + (length * i) / LEVELS));
  const near = (all: readonly number[], i: number, of: (some: number[]) => number) => of(all.slice(Math.max(0, i - REACH), i + REACH + 1));
  const least = halves.map((_, i) => near(halves, i, (some) => Math.min(...some))), arch = least.map((_, i) => near(least, i, (some) => some.reduce((a, b) => a + b, 0) / some.length));
  const archAt = (z: number) => { const t = Math.min(LEVELS - 1e-6, Math.max(0, ((z - Z0) / length) * LEVELS)), i = Math.floor(t); return arch[i]! + (arch[i + 1]! - arch[i]!) * (t - i); };
  const bulge = (x: number, z: number) => {
    const across = Math.min(1, Math.abs(x) / Math.max(0.1, archAt(z))), end = Math.min(1, Math.min(z - Z0, Z0 + length - z) / (length * 0.3));
    return ((1 + Math.cos(Math.PI * across)) / 2) * (1 - (1 - end) ** 2.4);
  };
  const plateFaces = (y: number, high: number, out: 1 | -1): Face[] => {
    const edge = right.filter(([, z], i) => right.slice(0, i).every((q) => q[1] < z - 1e-6));
    const rows = edge.flatMap((p, i) => { const q = edge[i + 1], m = q ? Math.ceil((q[1] - p[1]) / (length / 28)) : 1; return Array.from({ length: m }, (_, k): P2 => { const z = q ? p[1] + ((q[1] - p[1]) * k) / m : p[1]; return k ? [halfAt(z), z] : p; }); });
    const id = nextSurfId(), n = Math.max(8, Math.ceil(sidesOf(D.B) / 4)), faces: Face[] = [];
    const at = ([w, z]: P2, k: number): Vec3 => { const x = 0.965 * w * Math.sin((Math.PI / 2) * (2 * (k / n) - 1)); return [x, y + out * high * bulge(x, z), z]; };
    for (let r = 0; r + 1 < rows.length; r++) for (let k = 0; k < n; k++) {
      const pts = [at(rows[r]!, k), at(rows[r]!, k + 1), at(rows[r + 1]!, k + 1), at(rows[r + 1]!, k)];
      const [a, b] = [sub(pts[2]!, pts[0]!), sub(pts[3]!, pts[1]!)], nn = cross(a, b), l = Math.hypot(...nn);
      if (l > 1e-9) faces.push({ pts, n: scale(nn, (Math.sign(nn[1]) * out || 1) / l), strip: [id, r * n + k, 1e6, 0] });
    }
    return faces;
  };
  const archTopH = D.a1 + D.a2, archBackH = D.b1 + D.b2;
  /** Drawn on a plate, over its arching: a line along the edge, or an f-hole. */
  const onTop = ([x, z]: P2): Vec3 => [x, topFace + archTopH * bulge(x, z) + 0.09 * u, z];
  const edgeLine = (y: number) => [0.42, 0.62].map((d) => { const line = inset(outline, d * u); return { cls: "purfling", pts: [...line, line[0]!].map(([x, z]) => [x, y, z] as Vec3) }; });
  const slab = (pts: readonly P2[], y0: number, y1: number) => prism(pts, "y", y0, y1, true);
  parts.push(
    bodyPart("wood", [...slab(outline, -D.back, 0), ...plateFaces(-D.back, archBackH, -1)], { strokes: edgeLine(-D.back - 0.03) }),
    bodyPart("wood", slab(ribs, 0, rib)),
    bodyPart("spruce", [...slab(outline, rib, topFace), ...plateFaces(topFace, archTopH, 1)], { strokes: edgeLine(topFace + 0.03) }),
  );

  // The f-holes (template: right side, relative to the bridge line): stem, eyes, and the notches the bridge feet line up with.
  const zb = (bridgeZ - Z0) / sz;
  const fhole = (side: 1 | -1): Face[] => {
    const P = ([x, z]: P2): P2 => [side * x * sx, Z0 + (zb + z) * sz];
    const stem = smooth2([[2.14, 2.85], [2.45, 3.27], [2.95, 3.4], [3.4, 3.05], [3.65, 2.35], [3.85, 1], [3.93, 0], [4.03, -1], [4.25, -2], [4.72, -2.95], [5.3, -3.35], [5.9, -3.1], [6.25, -2.55]]).flatMap((p, i, all) => { const q = all[i + 1], n = q ? Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.3) : 1; return Array.from({ length: n }, (_, k) => (q ? [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n] : p) as P2); });
    const w = (i: number) => 0.08 + 0.21 * Math.sin((Math.PI * i) / (stem.length - 1)) ** 1.3;
    const edge = (sgn: number) => stem.map((p, i) => {
      const a = stem[Math.max(0, i - 1)], b = stem[Math.min(stem.length - 1, i + 1)];
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      return [p[0] - (dz / l) * w(i) * sgn, p[1] + (dx / l) * w(i) * sgn] as P2;
    });
    const [l, r] = [edge(1), edge(-1)], shapes: P2[][] = stem.slice(1).map((_, i) => [l[i]!, l[i + 1]!, r[i + 1]!, r[i]!]);
    for (const [c, radius] of [[[2.35, 2.65], 0.29], [[5.92, -2.3], 0.46]] as const) { const k = sidesOf(radius * sx, 8); shapes.push(Array.from({ length: k }, (_, i) => [c[0] + radius * Math.cos((2 * Math.PI * i) / k), c[1] + radius * Math.sin((2 * Math.PI * i) / k)] as P2)); }
    for (const dx of [1, -1]) shapes.push([[3.93, -0.05], [3.93 + dx * 0.42, -0.05], [3.93 + dx * 0.42, 0.05], [3.93, 0.05]]);
    return shapes.map((pts) => ({ pts: pts.map(P).map(onTop), n: [0, 1, 0] as Vec3 }));
  };
  parts.push(bodyPart("hollow", [...fhole(1), ...fhole(-1)]));

  // The saddle at the lower edge, and end button / endpin on the bottom rib.
  const saddleW = 1.6 * D.tpB, saddleL = 0.7 * u, saddleTop = topFace + 0.25 * u, endZ = Z0 + D.over, plugDepth = D.endpin ? 2.6 * (u / 1.9) : 1.0;
  parts.push(bodyPart("ebony", box(-saddleW / 2, rib, Z0 - 0.02, saddleW / 2, saddleTop, Z0 + saddleL)));
  if (D.endpin) {
    const r = 0.75 * u;
    parts.push(bodyPart("ebony", lathe("z", [0, yRibMid], [[r, endZ], [r, endZ - 0.25 * u], [r * 0.82, endZ - 0.32 * u], [r * 0.7, endZ - plugDepth + 0.2], [r * 0.55, endZ - plugDepth]], 16, [1, 2])));
    parts.push(bodyPart("metal", lathe("x", [yRibMid, endZ - plugDepth * 0.55], [[0.18 * u, r * 0.7], [0.18 * u, r * 0.7 + 0.35 * u], [0.32 * u, r * 0.7 + 0.35 * u], [0.32 * u, r * 0.7 + 0.6 * u]], 10, [1])));
  } else {
    parts.push(bodyPart("ebony", lathe("z", [0, yRibMid], [[0.55, endZ], [0.55, endZ - 0.15], [0.32, endZ - 0.22], [0.32, endZ - 0.45], [0.5, endZ - 0.55], [0.5, endZ - 0.8], [0.22, endZ - 0.95], [0, endZ - 1.0]], 14, [1, 2, 4])));
  }
  /** The endpin goes on along the body, down to the floor. */
  const pinTop = R.point([0, yRibMid, endZ - plugDepth]), up = R.dir([0, 0, 1]), tip = add(pinTop, scale(up, -pinTop[2] / up[2]));
  if (D.endpin) {
    const pr = 0.26 * u, tipR = 0.55 * u, high = 2.6 * (u / 1.9);
    parts.push(pRod("metal", pinTop, add(tip, scale(up, high)), pr, pr * 0.9, 10), part("felt", spin(tip, up, [[tipR * 0.7, 0], [tipR, 0.3 * u], [tipR, high * 0.85], [pr, high]], 14, [1])));
  }

  // ---------------------------------------------------------------------------
  // Tailpiece, its fret, fine tuners, and the tailgut over the saddle to the button.
  // ---------------------------------------------------------------------------
  const after = D.string / 6, tpBot = Z0 + saddleL + 0.45 * u, tpTopZ = bridgeZ - after, tpLen = tpTopZ - tpBot;
  const tpY0 = archTop + 0.15 * D.bridgeH, tpY1 = tpY0 + D.tpT, tw = D.tpW / 2, bw = D.tpB / 2;
  const tpRight: P2[] = [[0, 0], [bw * 0.85, 0.02 * tpLen], [bw, 0.07 * tpLen], [bw + (tw - bw) * 0.35, 0.45 * tpLen], [bw + (tw - bw) * 0.78, 0.8 * tpLen], [tw, 0.93 * tpLen], [tw * 0.86, 0.985 * tpLen], [tw * 0.45, tpLen + 0.08 * u], [0, tpLen + 0.1 * u]];
  parts.push(bodyPart("ebony", prism(mirror(smooth2(tpRight.map(([x, z]) => [x, tpBot + z] as P2))), "y", tpY0, tpY1, true)));
  const fretZ0 = tpTopZ - 0.75 * u, fretZ1 = tpTopZ - 0.15 * u, fretY = tpY1 + 0.3 * u;
  parts.push(bodyPart("ebony", box(-tw * 0.84, tpY1, fretZ0, tw * 0.84, fretY, fretZ1)));
  const neckStub = (): NeckSpec => ({ tuning: spec.tuning, frets: stopsOn(D), nutZ, bridgeZ, nutHalf: D.spreadN / 2, bridgeHalf: D.spreadB / 2, y: S - 0.4, camber: D.camber, fretted: false, hand: spec.hand, bows: kind !== "bass", tail: () => [0, 0, 0], head: () => [0, 0, 0] });
  const tailX = (i: number) => stringX({ ...neckStub(), bridgeZ, nutZ }, i, bridgeZ) * 0.84;
  // A screw's head is narrower than the strings are apart: on a cello too the four stand clear of each other.
  const headR = Math.min(0.42 * u, 0.55);
  for (const i of D.tuners) {
    const x = tailX(i), zs = fretZ0 - 1.15 * u;
    parts.push(bodyPart("metal", [
      ...box(x - 0.28 * u, tpY1, fretZ0 - 2.1 * u, x + 0.28 * u, tpY1 + 0.32 * u, fretZ0 - 0.05),
      ...lathe("y", [x, zs], [[0.16 * u, tpY1 + 0.32 * u], [0.16 * u, tpY1 + 0.95 * u], [headR, tpY1 + 0.95 * u], [headR, tpY1 + 1.3 * u], [headR * 0.71, tpY1 + 1.38 * u]], 12, [1, 2, 3]),
    ]));
  }
  const gutR = 0.1 * Math.max(1, u * 0.7), gut: Face[] = [];
  for (const sd of [-1, 1]) {
    const a: Vec3 = [sd * 0.35 * u, (tpY0 + tpY1) / 2, tpBot + 0.1], b: Vec3 = [sd * 0.35 * u, saddleTop + gutR, Z0 + saddleL * 0.5];
    const c: Vec3 = D.endpin ? [sd * 0.3 * u, yRibMid + 0.75 * u, endZ - 0.15 * u] : [sd * 0.22, yRibMid + 0.32, endZ - 0.33];
    gut.push(...rod(a, b, gutR), ...rod(b, c, gutR));
  }
  parts.push(bodyPart("metal", gut));

  // ---------------------------------------------------------------------------
  // Chinrest (violin, viola): a cup on the bass side of the tailpiece, its foot on the edge, two barrels clamping the ribs.
  // ---------------------------------------------------------------------------
  if (D.chinrest) {
    const cx = -5.4 * sx, cz = Z0 + 3 * sz, rx = 4.3 * sx, rz = 2.8 * sz, cupY0 = archTop + 0.3 * u, cupY1 = cupY0 + 0.6 * u;
    const cup: P2[] = Array.from({ length: 28 }, (_, i) => {
      const a = (i / 28) * Math.PI * 2, dent = 0.22 * Math.max(0, Math.cos(a)) ** 3;
      return [cx + rx * Math.cos(a) * (1 - dent), cz + rz * Math.sin(a)] as P2;
    });
    const dish = cup.map(([x, z]) => [cx + (x - cx) * 0.62, -(cz + (z - cz) * 0.6)] as P2);
    parts.push(bodyPart("ebony", prism(cup, "y", cupY0, cupY1, true), { decals: [decalAt([0, cupY1, 0], [1, 0, 0], [0, 0, -1], cx, -cz, `<path class="ring" d="${path(dish)}"/>`)] }));
    const foot = smooth2([[-3.7 * sx, Z0 - 0.1], [-3.7 * sx, Z0 + 1.0 * sz], [-2.6 * sx, Z0 + 1.25 * sz], [-1.5 * sx, Z0 + 1.0 * sz], [-1.5 * sx, Z0 - 0.1]], [], 3);
    parts.push(bodyPart("ebony", prism(foot, "y", topFace, cupY0, true)));
    for (const x of [-3.2 * sx, -1.0 * sx]) parts.push(bodyPart("metal", cylinder("y", [x, Z0 - 0.3], 0.24, 0.24, -D.back, topFace, 10)));
  }

  // ---------------------------------------------------------------------------
  // Neck: one lofted D section from the heel (on the body's top end, down to the back's button) to the nut.
  // ---------------------------------------------------------------------------
  const nutL = 0.6 * u, D_RING = sidesOf(D.fbN);
  const dRing = (z: number, a: number, depth: number, yFront: number, zAt: (y: number) => number = () => z): Vec3[] =>
    Array.from({ length: D_RING + 1 }, (_, j) => { const phi = (Math.PI * j) / D_RING, y = yFront - depth * Math.sin(phi); return [a * Math.cos(phi), y, zAt(y)] as Vec3; });
  const pTop = R.point([0, topFace, bodyTop]), pBack = R.point([0, -D.back, bodyTop]);
  const topAt = (y: number) => pTop[2] + ((y - pTop[1]) * (pBack[2] - pTop[2])) / (pBack[1] - pTop[1]);
  const heelZ = Math.max(pTop[2], pBack[2]), yF0 = fbBottom(heelZ), heelDepth = yF0 - pBack[1];
  const aHeel = fbHalf(bodyTop) * 0.92, aNut = D.fbN / 2, hs = D.head / 10.6, CURVE = Math.ceil(sidesOf(u * 2) / 3) + 2;
  /** Where the neck's back runs out in a hollow curve into something deeper: the heel, and at its other end the pegbox's chin, where `slant` is how the pegbox begins. */
  const hollow = (from: number, high: number, half: number, deep: number, deeper: number, slant = 0) => Array.from({ length: CURVE + 1 }, (_, k) => {
    const t = (k / CURVE) ** 2, z = from + high * t, y0 = fbBottom(z);
    return dRing(z, half, deep + (deeper - deep) * (1 - Math.sqrt(t * (2 - t))), y0, (y) => z + slant * (y - y0 + deeper));
  });
  const neckRings = [
    dRing(heelZ, aHeel, heelDepth, yF0, (y) => topAt(y) - D.over * (D.sloped ? 2 : 1)),
    ...hollow(heelZ + 0.9 * u, (heelDepth - D.neckD[1]) * 0.4, aHeel, D.neckD[1], heelDepth),
    ...hollow(nutZ + 0.1 * hs, -1.1 * hs, aNut, D.neckD[0], fbBottom(nutZ) - S + 3.5 * hs, 0.172).reverse(),
  ];
  parts.push(part("wood", loft(neckRings)));

  // Fingerboard: cambered on top, flat beneath, the tapes where a beginner's go.
  const fbRing = (z: number): Vec3[] => {
    const h = fbHalf(z), top = fbTop(z), m = 8, phi = Math.asin(h / D.camber);
    const arc = Array.from({ length: m + 1 }, (_, j) => { const p = phi - (2 * phi * j) / m; return [D.camber * Math.sin(p), top - D.camber + D.camber * Math.cos(p), z] as Vec3; });
    return [[h, fbBottom(z), z], ...arc, [-h, fbBottom(z), z]];
  };
  const tapes = spec.tapes.map((k) => ({ cls: "tape", pts: fbRing(stopZ(neckStub(), k)).slice(1, -1).map(([x, y, z]): Vec3 => [x, y + 0.03, z]) }));
  parts.push(part("ebony", loft([fbRing(fbEnd), fbRing(nutZ)], (i) => i === 0 || i >= 9), { strokes: tapes }));
  parts.push(pBox("ebony", -aNut, fbBottom(nutZ), nutZ, aNut, S, nutZ + nutL));

  // ---------------------------------------------------------------------------
  // Pegbox and scroll.
  // ---------------------------------------------------------------------------
  const hw = D.pbW / 2, cheekT = 0.42 * u, H = ([z, y]: P2): P2 => [S - y * hs, nutZ + z * hs];
  const front = smooth2(FRONT.map(H)), back = smooth2(BACK.map(H)), turn = smooth2(TURN.map(H));
  /** Narrower and narrower toward the top of the scroll. */
  const narrow = (z: number) => 1 - 0.5 * Math.max(0, (z - nutZ) / D.head) ** 2.2;
  const between = (shape: P2[], x0: number, x1: number) => prism(shape, "x", x0, x1, true).map((f) => ({ ...f, pts: f.pts.map(([x, y, z]): Vec3 => [x * narrow(z), y, z]) }));
  const eye: P2 = H([8.5, 2.2]), inW = hw - cheekT, backs = [...back].reverse();
  const second = Array.from({ length: 28 }, (_, i): P2 => { const a = 2.8 - (i * Math.PI) / 16, r = (1.4 - i / 60) * hs; return [eye[0] - r * Math.sin(a), eye[1] + r * Math.cos(a)]; });
  parts.push(part("wood", [
    ...[-1, 1].flatMap((s) => between([...front, ...turn.slice(1), ...backs.slice(1)], s * inW, s * hw)),
    ...between([...turn, ...backs.slice(1), ...back.map(([y, z]): P2 => [y + 0.45 * u, z])], -inW, inW),
    ...prism(second, "x", -0.34 * D.scrollW, 0.34 * D.scrollW, true), ...cylinder("x", eye, 0.48 * hs, 0.48 * hs, -0.57 * D.scrollW, 0.57 * D.scrollW),
  ]));

  // Pegs (or machines): from the nut up the lowest string, the highest, the second and the third; each peg has its head on its string's side.
  const yAt = (line: readonly P2[], z: number) => { const k = line.findIndex((p) => p[1] > z), [a, b] = [line[k - 1]!, line[k]!]; return a[0] + ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]); };
  const PEGS = [[1.6, 0], [5.2, 0.28], [6.5, 0], [3.1, 0.15]] as const, pegZ = (i: number) => nutZ + PEGS[i]![0] * hs, pegY = (i: number) => (yAt(back, pegZ(i)) + yAt(front, pegZ(i))) / 2 - PEGS[i]![1] * hs, sideOf = (i: number) => (i < 2 ? -1 : 1);
  const shaftR = (D.machines ? 0.25 : 0.28) * u;
  for (let i = 0; i < 4; i++) {
    const z = pegZ(i), y = pegY(i), s = sideOf(i), out = hw * narrow(z);
    parts.push(part(D.machines ? "metal" : "ebony", cylinder("x", [y, z], shaftR, shaftR, -out - 0.06 * u, out + 0.06 * u, 10)));
    if (D.machines) {
      // A wheel on the shaft, and under it the worm that turns it, whose key stands out behind.
      const gx = s * (out + 0.37 * u), wz = z - 1.05 * u, ky = yAt(back, wz) - 0.9 * u;
      const key = smooth2([[ky, wz - 0.25 * u], [ky - 0.6 * u, wz - 0.75 * u], [ky - 1.6 * u, wz - 0.6 * u], [ky - 1.9 * u, wz], [ky - 1.6 * u, wz + 0.6 * u], [ky - 0.6 * u, wz + 0.75 * u], [ky, wz + 0.25 * u]], [], 3);
      parts.push(
        part("brass", prism([[y - 1.1 * u, wz - 0.4 * u], [y + 0.8 * u, wz - 0.4 * u], [y + 0.8 * u, z + 0.3 * u], [y - 1.1 * u, z + 0.3 * u]], "x", s * (out - 0.2 * u), s * (out + 0.12 * u))),
        part("brass", cylinder("x", [y, z], 0.9 * u, 0.9 * u, s * out, gx, 16), { decals: [decal([gx, y, z], [0, -s, 0], [0, 0, -1], `<circle class="ring" r="${(0.55 * u).toFixed(2)}"/>`)] }),
        pRod("metal", [gx, y + 0.9 * u, wz], [gx, ky, wz], 0.2 * u, 0.2 * u, 10),
        part("metal", prism(key, "x", gx - s * 0.11 * u, gx + s * 0.11 * u, true)),
      );
    } else {
      const x0 = s * (out + 0.75 * u), x1 = s * (out + 2.75 * u), at = (f: number) => x0 + (x1 - x0) * f;
      const thumb = smooth2([[at(0), z - 0.3 * u], [at(0.3), z - 0.6 * u], [at(0.66), z - 0.72 * u], [at(0.92), z - 0.5 * u], [at(1), z], [at(0.92), z + 0.5 * u], [at(0.66), z + 0.72 * u], [at(0.3), z + 0.6 * u], [at(0), z + 0.3 * u]], [], 3);
      parts.push(
        pLathe("ebony", "x", [y, z], [[0.26 * u, -s * out], [0.24 * u, -s * (out + 0.3 * u)], [0.15 * u, -s * (out + 0.36 * u)]], 10, []),
        pLathe("ebony", "x", [y, z], [[0.32 * u, s * out], [0.32 * u, s * (out + 0.22 * u)], [0.48 * u, s * (out + 0.25 * u)], [0.48 * u, s * (out + 0.42 * u)], [0.33 * u, s * (out + 0.5 * u)], [0.36 * u, s * (out + 0.75 * u)]], 12, [1, 2, 3, 4]),
        part("ebony", prism(thumb, "y", y - 0.22 * u, y + 0.22 * u, true), { decals: [decal([at(0.66), y + 0.22 * u, z], [1, 0, 0], [0, 0, -1], `<circle class="inlay" r="${(0.16 * u).toFixed(2)}"/>`)] }),
      );
    }
  }

  // ---------------------------------------------------------------------------
  // The bridge: standing on the crown between the f-hole notches, its top at the strings.
  // ---------------------------------------------------------------------------
  const bsx = D.bridgeW / 4.1, bsy = D.bridgeH / 3.3, bz0 = bridgeZ - D.bridgeT / 2, bz1 = bridgeZ + D.bridgeT / 2;
  // A violin's stands low on two feet, a cello's and a bass's high on two legs. The heart, and the hole at each side of it, go through.
  const [side, top, heart, hole] = D.endpin ? [LEGS, 1.44, 2.3, [0.85, 2.15, 0.24, 0.2]] as const : [FEET, 2.04, 2.05, [0.92, 1.28, 0.3, 0.16]] as const;
  const bridgeRight: P2[] = [...side, ...[1, 0.9, 0.7, 0.5, 0.3, 0.12, 0].map((t): P2 => [top * t, (D.bridgeH - drop(top * t * bsx)) / bsy])];
  const at2 = (x: number, y: number) => `${(x * bsx).toFixed(2)} ${(y * bsy).toFixed(2)}`;
  const holes = `<path class="fdot" d="M${at2(0, heart)}C${at2(-0.4, heart + 0.2)} ${at2(-0.3, heart + 0.57)} ${at2(0, heart + 0.43)}C${at2(0.3, heart + 0.57)} ${at2(0.4, heart + 0.2)} ${at2(0, heart)}Z"/>` +
    [-1, 1].map((sd) => `<ellipse class="fdot" cx="${(sd * hole[0] * bsx).toFixed(2)}" cy="${(hole[1] * bsy).toFixed(2)}" rx="${(hole[2] * bsx).toFixed(2)}" ry="${(hole[3] * bsy).toFixed(2)}"/>`).join("");
  parts.push(part("maple", prism(mirror(bridgeRight.map(([x, y]) => [x * bsx, archTop + y * bsy] as P2)), "z", bz0, bz1, false), {
    decals: [decal([0, archTop, bz1], [1, 0, 0], [0, 1, 0], holes), decal([0, archTop, bz0], [-1, 0, 0], [0, 1, 0], holes)],
  }));
  if (D.machines) for (const sd of [-1, 1]) {
    const x = sd * 1.37 * bsx, y0 = archTop + 0.95 * bsy, y1 = y0 + 0.35 * u;
    parts.push(pLathe("metal", "y", [x, bridgeZ], [[0.3 * u, y0 - 0.2 * u], [0.3 * u, y0], [1.0 * u, y0 + 0.03], [1.0 * u, y1 - 0.03], [0.3 * u, y1], [0.3 * u, y1 + 0.2 * u]], 16, [1, 2, 3, 4]));
  }

  // ---------------------------------------------------------------------------
  // The strings and their stops.
  // ---------------------------------------------------------------------------
  const neck: NeckSpec = {
    ...neckStub(),
    finger: (stopN) => spec.fingers[stopN] ?? "↑",
    tail: (i) => R.point([tailX(i), fretY, (fretZ0 + fretZ1) / 2]),
    head: (i) => [sideOf(i) * inW * 0.45, pegY(i) + shaftR, pegZ(i)],
  };
  parts.push(...neckParts(neck));

  // ---------------------------------------------------------------------------
  // The bow, resting across the strings between the bridge and the fingerboard,
  // frog toward the player's right hand. It moves (CSS) while a note sounds.
  // ---------------------------------------------------------------------------
  const W = D.bow, bu = W.hairW / 0.9, hairLen = W.len - 8.5 * bu, contact = bridgeZ + W.at, hairY = S + 0.3;
  const xF = -hairLen / 2, xT = hairLen / 2, xW = xF + 9 * bu;
  const gapAt = (x: number) => {
    if (x <= xW) return W.gap[0];
    const t = (x - xW) / (xT - xW);
    if (t < 0.45) { const s = t / 0.45; return W.gap[1] + (W.gap[0] - W.gap[1]) * (1 - 3 * s * s + 2 * s * s * s); }
    const s = Math.min(1, (t - 0.45) / 0.55);
    return W.gap[1] + (W.gap[2] - W.gap[1]) * (3 * s * s - 2 * s * s * s);
  };
  const radAt = (x: number) => (x <= xW ? W.r[0] : W.r[0] + ((W.r[1] - W.r[0]) * (x - xW)) / (xT - xW));
  const bowOpts = (extra: Partial<PartOptions> = {}): PartOptions => ({ key: "bow", limb: "bow", ...extra });
  const bowFrom = parts.length;
  // Hair and stick have a stroke of their own as well, which nobody sees before they are thinner than a dot: neither is ever less than one, and the stick's is the nearer.
  parts.push(pBox("hair", xF, hairY, contact - W.hairW / 2, xT - 0.35 * bu, hairY + 0.06, contact + W.hairW / 2, bowOpts({ strokes: [-1, 1].map((side) => ({ cls: "bow-hair", pts: [[xF, hairY, contact + (side * W.hairW) / 4], [xT - 0.35 * bu, hairY, contact + (side * W.hairW) / 4]] })) })));
  const BENDS = Math.ceil(sidesOf(30) / 4), SIDES = sidesOf(W.r[0], 6);
  const stickRings = Array.from({ length: BENDS + 1 }, (_, i) => {
    const x = xW + ((xT - 0.6 * bu - xW) * i) / BENDS, gy = hairY + gapAt(x), r = radAt(x);
    return Array.from({ length: SIDES }, (_, j) => [x, gy + r * Math.cos((j * 2 * Math.PI) / SIDES), contact + r * Math.sin((j * 2 * Math.PI) / SIDES)] as Vec3);
  });
  const yS = hairY + W.gap[0], rF = W.r[0], xFrogBack = xF - W.frog;
  parts.push(part("pernambuco", [
    ...loft(stickRings),
    ...lathe("x", [yS, contact], [[rF, xFrogBack - 0.3 * bu], [rF, xF], [rF + 0.07, xF + 0.02], [rF + 0.07, xF + 2.4 * bu], [rF + 0.04, xF + 2.45 * bu], [rF + 0.04, xW - 0.05], [rF, xW]], 10, [1, 2, 3, 4, 5]),
    ...lathe("x", [yS, contact], [[rF * 0.95, xFrogBack - 0.3 * bu], [rF * 1.05, xFrogBack - 0.4 * bu], [rF * 1.05, xFrogBack - 0.75 * bu], [rF * 0.8, xFrogBack - 0.8 * bu], [rF * 0.8, xFrogBack - 1.6 * bu], [rF * 1.05, xFrogBack - 1.65 * bu], [rF * 1.05, xFrogBack - 1.9 * bu], [rF * 0.5, xFrogBack - 2.0 * bu]], 10, [1, 2, 3, 4, 5, 6]),
  ], bowOpts({ strokes: [{ cls: "bow-stick", pts: [[xFrogBack, yS, contact], ...Array.from({ length: BENDS + 1 }, (_, i): Vec3 => { const x = xW + ((xT - 0.6 * bu - xW) * i) / BENDS; return [x, hairY + gapAt(x), contact]; })] }] })));
  const frogTop = yS - rF, fw = W.hairW / 2 + 0.14 * bu;
  const frog = smooth2([[xF, hairY - 0.05], [xF, frogTop], [xFrogBack, frogTop], [xFrogBack, frogTop - 0.45 * bu], [xFrogBack + 0.6 * bu, hairY + 0.35 * bu], [xFrogBack + 1.6 * bu, hairY - 0.25 * bu], [xF - 0.9 * bu, hairY - 0.3 * bu], [xF - 0.25 * bu, hairY - 0.2 * bu]], [0, 1, 2], 3);
  parts.push(part("ebony", prism(frog, "z", contact - fw, contact + fw, true), bowOpts({ decals: [decal([xF - 2.3 * bu, (hairY + frogTop) / 2, contact + fw], [1, 0, 0], [0, 1, 0], `<circle class="inlay" r="${(0.3 * bu).toFixed(2)}"/>`)] })));
  parts.push(pBox("metal", xF - 0.6 * bu, hairY - 0.3 * bu, contact - fw - 0.04, xF + 0.03, hairY + 0.22 * bu, contact + fw + 0.04, bowOpts()));
  const yHs = hairY + W.gap[2], rT = W.r[1];
  const head = smooth2([[xT - 1.0 * bu, yHs + rT], [xT + 0.55 * bu, yHs + rT * 1.25], [xT + 1.1 * bu, yHs - 0.2 * bu], [xT + 1.2 * bu, hairY - 0.05], [xT - 0.35 * bu, hairY - 0.05], [xT - 0.6 * bu, hairY + 0.4 * bu], [xT - 1.0 * bu, yHs - rT]], [3, 4], 3);
  parts.push(part("pernambuco", prism(head, "z", contact - rT * 1.15, contact + rT * 1.15, true), bowOpts()));
  parts.push(part("ivory", prism([[xT + 1.1 * bu, yHs - 0.2 * bu], [xT + 1.32 * bu, yHs - 0.24 * bu], [xT + 1.42 * bu, hairY - 0.05], [xT + 1.2 * bu, hairY - 0.05]], "z", contact - rT * 1.15, contact + rT * 1.15), bowOpts()));

  // A violinist's right hand is on the side of the high strings, a cellist's on that of the low ones.
  const frogSide: 1 | -1 = D.chinrest ? 1 : -1;
  if (frogSide > 0) parts.push(...parts.splice(bowFrom).map(mirrored));

  // ---------------------------------------------------------------------------
  // Frame: footprint from (0, 0), everything inside it.
  // ---------------------------------------------------------------------------
  const all = unionBox(parts.map((p) => p.box));
  const at: Vec3 = [-all.min[0], -all.min[1], 0];
  const placed = translate(parts, at);
  const size: Vec3 = [all.max[0] - all.min[0], all.max[1] - all.min[1], all.max[2]];
  const figure = neckFigure("bowed", placed, size, neck, at, ["bow"]);
  const bowing: Bowing = {
    hair: [at[0], at[1] + hairY, contact], reach: hairLen / 2 - 5, frog: frogSide, lane: [D.bow.at * 0.45, D.bow.at * 1.7],
    touch: (i, near) => { const z = bridgeZ + near, x = stringX(neck, i, z); return { at: [at[0] + x, at[1] + frontAt(neck, x) + 0.08, z], lean: (Math.asin(x / D.camber) * 180) / Math.PI }; },
  };
  const held: Vec3 = D.endpin ? add(at, tip) : [at[0], at[1] + yRibMid, endZ - 0.8];
  return { ...figure, focus: neckFocus(neck, at, far ? neck.frets : 9), bowing, held, pitchOf: (key) => (key === "bow" ? null : figure.pitchOf(key)) };
}

/** The f-holes, and all of its length, are toward whoever listens. */
const across = (u: number) => 30 - 14 * u;
export const strings: Instrument[] = [
  { kind: "violin", programs: { 40: [67, 81], 110: [67, 81] }, build: () => bowed("violin"), hold: atTheShoulder, alone: 28, turns: across, swing: 0.13 },
  { kind: "viola", programs: { 41: [55, 67] }, build: () => bowed("viola"), hold: atTheShoulder, alone: 28, turns: across, swing: 0.15 },
  { kind: "cello", programs: { 42: [41, 55] }, build: (far: boolean) => bowed("cello", far), from: ({ high }) => [high > 66], hold: atTheKnees, sits: true, alone: 10, swing: 0.24 },
  { kind: "bass", programs: { 43: [29, 43], 32: [29, 43] }, build: (far: boolean) => bowed("bass", far), from: ({ high }) => [high > 52], hold: besideOne, large: 34, stands: 2, alone: 8, turns: (u) => -14 * u, under: true, swing: 0.36 },
];
/** These say how strings are played, or that there are many, and not which: tremolo, pizzicato, the ensembles, the synthesizers' strings. */
export const SECTIONS = [44, 45, 48, 49, 50, 51];
const ALL = ["violin", "viola", "cello", "bass"] as const;
/**
 * Of a section one sees what its part is called after, if that goes down to its lowest note. Otherwise the smallest that has both
 * the part's lowest and its highest note; if none has, the smallest that goes down to the lowest.
 */
export const sectionOf = (low: number, high: number, called: number | null = null): BowedKind => {
  const from = ALL.filter((kind) => low >= BOWED[kind].tuning[0]!), own = from.find((kind) => ALL.indexOf(kind) + 40 === called);
  return own ?? from.find((kind) => high <= BOWED[kind].tuning[3]! + stopsOn(DIMS[kind])) ?? from[0] ?? "bass";
};
