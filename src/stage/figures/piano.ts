/** @file Stage figures: piano — the grand and the stage keyboard (see src/stage/figures.ts for conventions). */
import {
  box,
  decal,
  part,
  plate,
  prism,
  rotate,
  rotation,
  translate,
  unionBox,
  type Decal,
  type Face,
  type Part,
  type Vec3,
} from "../solids";
import {
  GRAND_RANGE, STAGE_RANGE, bez, extrude, f2, flatDecal, insetPoly, isBlack, keyRange, keyboardFigure, keysFocus,
  lift2, nextSurfId, noteName, pBox, pCyl, pLathe, pRod, svgPath, named, type Figure, type P2, type Pt2 as Pt,
} from "./common";
import type { Instrument } from "../instruments";
import { atTheKeys } from "../hold";
import { labelOf } from "../labels";

// -----------------------------------------------------------------------------
// Plan geometry helpers
// -----------------------------------------------------------------------------

const inset = (poly: readonly P2[], d: number) => insetPoly(poly, d, 0.3);
const lift = lift2;
const pathD = (pts: readonly P2[], close = true) => svgPath(pts, close, false);

/** Keep the part of a polygon where a·x + b·y + c ≥ 0. */
function clip(poly: readonly P2[], [a, b, c]: readonly [number, number, number]): Pt[] {
  const out: Pt[] = [], f = (p: P2) => a * p[0] + b * p[1] + c;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], fp = f(p), fq = f(q);
    if (fp >= 0) out.push([p[0], p[1]]);
    if (fp >= 0 !== fq >= 0) { const t = fp / (fp - fq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  }
  return out;
}

/** The half-plane left of p→q (facing q), at least `off` from the line. */
const leftOf = (p: P2, q: P2, off: number): [number, number, number] => {
  const dx = q[0] - p[0], dy = q[1] - p[1];
  return [-dy, dx, dy * p[0] - dx * p[1] - off * Math.hypot(dx, dy)];
};

/** Where a ray from `o` along `d` leaves a polygon (o inside). */
function exit(poly: readonly P2[], o: P2, d: P2): Pt {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ey = b[1] - a[1], den = d[0] * ey - d[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - o[0]) * ey - (a[1] - o[1]) * ex) / den, s = ((a[0] - o[0]) * d[1] - (a[1] - o[1]) * d[0]) / den;
    if (t > 1e-6 && s >= 0 && s <= 1 && t < best) best = t;
  }
  return [o[0] + d[0] * best, o[1] + d[1] * best];
}

/** A board or a panel across the keyboard: its outline seen from the treble end, and which of its edges are round. */
const across = (mat: string, outline: readonly P2[], x0: number, x1: number, round?: (i: number) => boolean, decals?: Decal[]): Part => part(mat, extrude(outline, "x", x0, x1, round), { decals });

/** A flat band between an outline and its inset at height z (a rim's top), shaded as one surface. */
function band(outer: readonly P2[], inner: readonly P2[], z: number): Face[] {
  const id = nextSurfId(), n = outer.length;
  return outer.map((_, i) => {
    const j = (i + 1) % n;
    return { n: [0, 0, 1] as Vec3, pts: [lift("z", outer[i], z), lift("z", outer[j], z), lift("z", inner[j], z), lift("z", inner[i], z)], strip: [id, i, n] as const };
  });
}

// -----------------------------------------------------------------------------
// Keys at their real size
// -----------------------------------------------------------------------------

/**
 * Real key dimensions (cm): white 2.35 wide (an octave is 16.5), 15 visible,
 * 2.2 thick above its neighbours' slots; black 1.3 wide at the base, tapering,
 * 9.5 long, standing 1.2 above the whites. Blacks are not centred on the
 * white joints: C♯/D♯ split C–E into fifths, F♯/G♯/A♯ split F–B into
 * sevenths, as on a real action.
 */
const KW = 2.35, KL = 15, KH = 2.2, BW = 1.3, BL = 9.5, BH = 1.2, KGAP = 0.06;
/** Where in its octave a key is, in white keys: a white one its left edge, a black one its middle. */
const PLACE = [0, 0.9, 1, 2.1, 2, 3, 3 + 6 / 7, 4, 5, 5, 3 + 22 / 7, 6];

/** Keys `lo`..`hi` from the left, their backs at y0 and their bed at z0. */
export function pianoKeys(lo: number, hi: number, x0: number, y0: number, z0: number) {
  const place = (p: number) => 7 * Math.floor(p / 12) + PLACE[p % 12]!, at = (p: number) => x0 + KW * (place(p) - place(lo)), zt = z0 + KH, white: Part[] = [], black: Part[] = [];
  for (let p = lo; p <= hi; p++) {
    const x = at(p), name = noteName(p), h = BW / 2, t = h - 0.17, key = `k${p}`;
    if (isBlack(p)) black.push(part("ebony", prism([[x - h, zt], [x + h, zt], [x + t, zt + BH], [x - t, zt + BH]], "y", y0, y0 + BL), { key }));
    else white.push(pBox("ivory", x + KGAP, y0, z0, x + KW - KGAP, y0 + KL, zt, { key, decals: [flatDecal([x + KW / 2, y0 + KL - 1.7, zt], named(p % 12 === 0 ? name : name[0]!))] }));
  }
  const xOf = (p: number) => at(Math.max(lo, Math.min(hi, isBlack(p) ? p - 1 : p)));
  return { parts: [...white, ...black], width: at(hi) + KW - x0, xOf, top: zt + BH };
}

// -----------------------------------------------------------------------------
// Grand piano
// -----------------------------------------------------------------------------
/*
 * A parlour grand built like one (Yamaha C3 / Steinway A class).
 *
 * Dimension table (cm; 1 unit = 1 cm in plan). Sources: Yamaha C3X spec
 * (149 W × 186 L × 101 H), Steinway model A (188 × 147), keyboard 88 keys =
 * 52 whites × 2.35 = 122.2 (piano tech references, e.g. pianobuyer.com,
 * Reblitz "Piano Servicing, Tuning and Rebuilding").
 *   case width W ............ 144.2  (keys 122.2 + two 11 cheeks)
 *   overall length .......... 186    (key slip front to tail)
 *   case body, front wall→tail 157
 *   case depth (bottom→rim) . 37     real; rim top 63 here
 *   rim thickness ........... 4      (visible rim top)
 *   lid ..................... 2.5 thick, front flap 28 folded back on it,
 *                             short stick: 16° open, stick ~42
 *   keybed / keys ........... keybed and key frame 8 thick, key 15 visible, slip 1.7;
 *                             the white tops 72 off the floor, as pianists measure them
 *   fallboard ............... 16 high, open: it ends 9 below the rim, and one looks over it,
 *                             under the desk, at the tuning pins (photograph of a C3)
 *   music desk .............. 80 × 27, tilted back 12°, on a board from rim to rim
 *   plate ................... 5.5 below the rim top, 4 struts, 4 round holes
 *   strings ................. 88 drawn (`w60`, one per note) from their pins on, bass 20 overstrung
 *   legs .................... 3, tapered, block on top, brass caster
 *   lyre .................... 2 curved arms, pedal box, 3 pedals 6.5 apart,
 *                             2 brace rods to the case bottom
 *   bench ................... 76 × 36
 * Heights are true: a real keybed is ~62 cm off the floor (LEG). (An early
 * contract test pinned the keybed at z 26–30 and forced a ×0.43 squash below
 * it; the test now finds the keybed by what it is, the case part the keys
 * rest on.)
 *
 * Parts (bottom up): 3 legs, 3 leg blocks, 3 caster cups, 3 wheels; lyre
 * top block, 2 lyre arms, pedal box, 3 pedals, 2 braces; keybed, key slip,
 * 2 cheek arms, 88 keys, fallboard; case walls + rim top, inner walls,
 * soundboard, plate (struts, holes, bridges, hitch pins), tenor/treble
 * strings with their tuning pins, overstrung bass strings, dampers; desk panel,
 * desk rest; lid, folded flap, 3 hinges, stick cup, stick, stick block;
 * bench seat, apron, 4 legs, 2 stretchers, 2 height knobs.
 */

/** Keybed underside = case bottom, off the floor; everything in the case is measured from it. */
const LEG = 62;
/** What the keys rest on: the keybed, and their frame on it. */
const KEYBED = LEG + 8;
/** Case depth 37: rim top ~99 (a C3 is 101 with the lid shut). */
const RIM = LEG + 37;
/** Of the fallboard, and of the low wall behind it. */
const FALL = RIM - 9;
/** Bench seat height (an adjustable bench at its usual setting). */
const SEAT = 50;
const CH = 11;
const FRONT = -12;
const LID_DEG = 16;
const LID_FRONT = -38;
const FLAP = 28;

/** The case seen from above: straight spine at x = 0 (bass), bentside curving in on the treble side, round tail. */
function caseOutline(W: number): { pts: Pt[]; curved: (i: number) => boolean } {
  const pts: Pt[] = [[0, FRONT], [W, FRONT], [W, -48]];
  const p3: P2 = [0.37 * W, -142];
  pts.push(...bez([W, -48], [W, -86], [0.5 * W, -92], p3, 14));
  pts.push(...bez(p3, [0.31 * W, -164], [0.08 * W, -172], [0, -150], 10));
  const first = 2, last = pts.length - 1;
  return { pts, curved: (i) => i >= first && i < last };
}

/** A grand piano with all 88 keys; `lo`..`hi` (the octaves the music uses) is what its close-up frames. */
export function grandPiano(lo: number, hi: number): Figure {
  const [from, to] = GRAND_RANGE, kb = pianoKeys(from, to, CH, 0, KEYBED);
  const W = kb.width + 2 * CH;
  const { pts: outline, curved } = caseOutline(W);
  const inner = inset(outline, 4);
  const parts: Part[] = [];

  // --- Case: outer walls with the rim's top, the far inner walls, the soundboard.
  const skip = (i: number) => i === 0;
  parts.push(
    part("lacquer", [...extrude(outline, "z", LEG, RIM, curved, { caps: false, skip }), ...band(outline, inner, RIM)]),
    part("lacquer", extrude(inner, "z", RIM - 12, RIM, curved, { inward: true, skip })),
    part("spruce", extrude(inner, "z", RIM - 13.5, RIM - 12, curved)),
  );

  // --- The cast-iron plate: openings between four struts, round holes, bridges, hitch pins. Lacquered bronze, and so grey: white, with its pins, it
  // was a second keyboard under the desk.
  const PZ = RIM - 7;
  const plateOut = inset(outline, 5.5);
  for (const i of [0, 1]) plateOut[i]![1] = FRONT - 1;
  const hitch = inset(outline, 8);
  const N = to - from + 1, BASS = 20;
  const pinX = (i: number) => 9 + (i * (W - 18)) / (N - 1);
  const strings = Array.from({ length: N }, (_, i) => {
    const lean = i < BASS ? 0.26 + 0.004 * i : -0.3 + (0.3 * (i - BASS)) / (N - 1 - BASS);
    const d: P2 = [lean / Math.hypot(lean, 1), -1 / Math.hypot(lean, 1)];
    const o: P2 = [pinX(i), -25];
    return { o, d, end: exit(hitch, o, d), bass: i < BASS };
  });
  const base = clip(inset(outline, 11), [0, -1, -42]);
  const struts: [P2, P2][] = [[[0.2 * W, -42], [0.15 * W, -152]], [[0.45 * W, -42], [0.27 * W, -150]], [[0.7 * W, -42], [0.4 * W, -136]]];
  const SW = 1.8;
  const openings = [0, 1, 2, 3].map((k) => {
    let poly: Pt[] = base;
    if (k > 0) poly = clip(poly, leftOf(struts[k - 1][0], struts[k - 1][1], SW));
    if (k < 3) poly = clip(poly, leftOf(struts[k][1], struts[k][0], SW));
    return poly;
  }).filter((p) => p.length > 2);
  const bridge = (sel: (s: (typeof strings)[number]) => boolean) =>
    strings.filter(sel).map(({ end, d }) => [end[0] - d[0] * 7, end[1] - d[1] * 7] as P2);
  const plateSvg =
    openings.map((p) => `<path class="gp-open" d="${pathD(p)}"/>`).join("") +
    [0.17, 0.39, 0.61, 0.83].map((f) => `<circle class="gp-hole" cx="${f2(f * W)}" cy="-37.5" r="2.1"/>`).join("") +
    [bridge((s) => !s.bass), bridge((s) => s.bass)].map((b) => `<path class="gp-bridge" d="${pathD(b, false)}"/>`).join("") +
    strings.map(({ end }) => `<circle class="gp-hitch" cx="${f2(end[0])}" cy="${f2(end[1])}" r="0.45"/>`).join("");
  parts.push(part("plate", plate(plateOut.map((p) => lift("z", p, PZ)), [0, 0, 1]), {
    decals: [flatDecal([0, 0, PZ], plateSvg)],
  }));
  // Each with its tuning pins, from there to the hitch pin: wide enough to be seen when it is red, so in a quiet ink, but not so pale that it is lost where the plate lies in shadow; and twice, because from afar a wide line fades. The bass strings lie over the others.
  for (const i of [...strings.keys()].sort((a, b) => Number(strings[a]!.bass) - Number(strings[b]!.bass))) {
    const { o, d, end, bass } = strings[i]!, z = PZ + (bass ? 2.8 : 1.5), start: Vec3 = [...o, z], pin: P2 = [o[0], -15.6];
    parts.push(part("cell", [], {
      key: `w${from + i}`, strokes: (bass ? ["wire w1"] : ["wire w0 gp-wire", "gp-wire"]).map((cls) => ({ cls, pts: [[...pin, PZ + 0.4], start, [...end, z]] })),
      // Where it is pressed, as wide as there is room for it, and the pins.
      decals: [
        decal(start, [...d, 0], [-d[1], d[0], 0], "", [0, -0.7, Math.hypot(end[0] - o[0], end[1] - o[1]), 0.7]),
        flatDecal([...pin, PZ + 0.05], `<circle class="gp-pin" r="0.42"/><circle class="gp-pin" cx="${i % 2 ? 0.5 : -0.5}" cy="-3" r="0.42"/>`),
      ],
    }));
  }
  const damp = strings.slice(0, 66).map(({ o }) => `<rect class="gp-damp" x="${f2(o[0] - 0.55)}" y="-31.5" width="1.1" height="3.6" rx="0.2"/>`).join("");
  parts.push(part("felt", [], { decals: [flatDecal([0, 0, PZ + 4.5], damp, [4, -32, W - 4, -27])] }));

  // --- Keyboard end: keybed (the case part the keys rest on), key slip, cheek arms, fallboard.
  parts.push(pBox("lacquer", CH, FRONT, LEG, W - CH, 15.3, KEYBED), pBox("lacquer", CH, 15.3, LEG, W - CH, 17, KEYBED + 1.6));
  const arm: Pt[] = [[FRONT, LEG], [17, LEG], [17, LEG + 14], [16.4, LEG + 15.2], [15, LEG + 15.6], ...bez([5, LEG + 15.6], [-3, LEG + 15.6], [-12, LEG + 23], [FRONT, RIM], 8)];
  for (const [x0, x1] of [[0, CH], [W - CH, W]]) parts.push(across("lacquer", arm, x0!, x1!, (i) => i > 1 && i < arm.length - 1));
  // The fallboard stands open behind the keys, a low wall behind it, and over them the board that carries the desk, whose top is the rim's. The wall goes up to the plate, as a pin block does: under it one would see the soundboard.
  const fA: P2 = [1.4, kb.top + 0.2], fD: P2 = [-4.6, FALL];
  const fl = Math.hypot(fA[0] - fD[0], fA[1] - fD[1]), fv: Vec3 = [0, (fA[0] - fD[0]) / fl, (fA[1] - fD[1]) / fl], FW = W - 2 * CH;
  parts.push(
    across("lacquer", [fA, [-0.2, fA[1]], [-5.6, FALL - 1.6], [FRONT, FALL - 1.6], [FRONT, FALL], fD], CH, W - CH, undefined,
      [decal([CH, fD[0], fD[1]], [1, 0, 0], fv, `<path class="gp-trim" d="M0 ${f2(fl * 0.42)}H${f2(FW)}"/><rect class="gp-lock" x="${f2(FW / 2 - 1.2)}" y="2" width="2.4" height="1.1" rx="0.4"/>`)]),
    pBox("lacquer", 4, FRONT - 1, KEYBED, W - 4, FRONT, PZ), part("lacquer", box(4, FRONT - 4, RIM - 1.4, W - 4, FRONT, RIM).filter((f) => f.n[2] < 1)),
  );

  // --- Music desk on the rim's front edge: a panel tilted back, on its rest.
  const DX0 = W / 2 - 40, DX1 = W / 2 + 40, tilt = rotation("x", 12, [0, -15, RIM + 1.4]);
  parts.push(part("lacquer", rotate(box(DX0, -15.6, RIM + 1.4, DX1, -14.4, RIM + 27), "x", 12, [0, -15, RIM + 1.4]), {
    decals: [decal(tilt.point([DX0, -14.4, RIM + 27]), tilt.dir([1, 0, 0]), tilt.dir([0, 0, -1]),
      `<rect class="gp-trim" x="2.5" y="2" width="75" height="21" rx="1"/><path class="gp-trim" d="M8 7.5H72M8 12H72"/>`)],
  }));
  parts.push(across("lacquer", [[-14.4, RIM], [-11.2, RIM], [-11.2, RIM + 3.2], [-11.9, RIM + 3.2], [-11.9, RIM + 1.4], [-14.4, RIM + 1.4]], DX0 - 1, DX1 + 1));

  // --- The lid on hinges along the spine, the front flap folded back on it, propped on the short stick.
  const lidOut = clip(outline, [0, -1, LID_FRONT]), flapOut = clip(lidOut, [0, 1, -(LID_FRONT - FLAP)]), pivot: Vec3 = [0, 0, RIM];
  for (const [leaf, z0, z1] of [[lidOut, RIM, RIM + 2.5], [flapOut, RIM + 2.5, RIM + 4.3]] as const) parts.push(part("lacquer", rotate(extrude(leaf, "z", z0, z1, (i) => i > 1 && i < leaf.length - 2), "y", -LID_DEG, pivot)));
  for (const y of [-58, -100, -138]) parts.push(pCyl("brass", "y", [-0.8, RIM], 0.8, 0.8, y - 3.5, y + 3.5, 10));
  const lidRot = rotation("y", -LID_DEG, pivot), SY = -45, cup: Vec3 = [W - 2, SY, RIM], xu = (W - 12) / Math.cos((LID_DEG * Math.PI) / 180);
  parts.push(
    pLathe("brass", "z", [cup[0], cup[1]], [[1.5, RIM], [2.0, RIM + 0.4], [2.0, RIM + 1.4], [1.4, RIM + 1.4]], 14, [1, 2]),
    pRod("lacquer", [cup[0], cup[1], RIM + 0.8], lidRot.point([xu, SY, RIM]), 0.9, 0.75, 10),
    part("lacquer", rotate(box(xu - 4, SY - 1.6, RIM - 1.4, xu + 1.5, SY + 1.6, RIM), "y", -LID_DEG, pivot)),
  );

  // --- Legs: a block under the case, a tapered leg, a brass caster.
  for (const [x, y] of [[5.5, 3], [W - 5.5, 3], [0.29 * W, -148]] as P2[]) {
    parts.push(
      pBox("lacquer", x - 5.8, y - 5.8, LEG - 3, x + 5.8, y + 5.8, LEG),
      pLathe("lacquer", "z", [x, y], [[2.8, 4.4], [3.3, 5.2], [4.6, LEG - 4.4], [5.2, LEG - 4], [5.2, LEG - 3]], 16, [1, 3]),
      pLathe("brass", "z", [x, y], [[1.6, 3.2], [2.5, 3.6], [2.5, 4.4]], 14, [1]),
      pCyl("felt", "x", [y, 1.6], 1.6, 1.6, x - 0.9, x + 0.9, 14),
    );
  }

  // --- The lyre under the keybed: two curved arms, the pedal box, three pedals, two braces.
  const LX = W / 2;
  parts.push(pBox("lacquer", LX - 9, 2, LEG - 2.5, LX + 9, 8, LEG));
  for (const s of [-1, 1]) {
    const c = [[LX + s * 7.5, LEG - 2.5] as Pt, ...bez([LX + s * 7.5, LEG - 2.5], [LX + s * 11.5, LEG * 0.69], [LX + s * 10.5, LEG * 0.42], [LX + s * 7, 7.5], 8)];
    const outl: Pt[] = [...c.map(([x, z]) => [x - 0.85, z] as Pt), ...c.reverse().map(([x, z]) => [x + 0.85, z] as Pt)];
    parts.push(part("lacquer", extrude(outl, "y", 4, 6, (i) => i !== c.length - 1 && i !== outl.length - 1)));
    parts.push(pRod("brass", [LX + s * 7, 1.4, 5.5], [LX + s * 12, -40, LEG - 0.5], 0.45, 0.45, 10));
  }
  parts.push(pBox("lacquer", LX - 11, 2, 3.5, LX + 11, 8, 7.5));
  for (const x of [LX - 6.5, LX, LX + 6.5])
    parts.push(part("brass", extrude([[x - 1, 8], [x + 1, 8], [x + 1.6, 16.5], [x + 1.3, 18.6], [x - 1.3, 18.6], [x - 1.6, 16.5]], "z", 4.6, 5.6, (i) => i >= 1 && i <= 4)));

  // --- The bench: padded seat on an apron, four tapered legs, stretchers, height knobs.
  const BZ = SEAT, BX = W / 2, BY0 = 37, BY1 = 73;
  parts.push(
    across("seat", [[BY0, BZ - 2.6], [BY1, BZ - 2.6], [BY1, BZ - 0.8], [BY1 - 0.8, BZ], [BY0 + 0.8, BZ], [BY0, BZ - 0.8]], BX - 38, BX + 38, (i) => i >= 2 && i <= 4),
    pBox("lacquer", BX - 36.5, BY0 + 1.5, BZ - 6.6, BX + 36.5, BY1 - 1.5, BZ - 2.6),
  );
  for (const x of [BX - 34, BX + 34]) {
    for (const y of [BY0 + 3.5, BY1 - 3.5]) parts.push(pLathe("lacquer", "z", [x, y], [[1.25, 0], [1.4, 0.6], [2.0, BZ - 7.6], [2.3, BZ - 6.6]], 12, [1]));
    parts.push(pRod("lacquer", [x, BY0 + 3.5, 10], [x, BY1 - 3.5, 10], 0.7, 0.7, 10));
  }
  for (const s of [-1, 1]) {
    const x0 = BX + s * 36.5;
    parts.push(pLathe("lacquer", "x", [(BY0 + BY1) / 2, BZ - 4.6], [[1.0, x0], [1.9, x0 + s * 0.7], [1.9, x0 + s * 2.2], [1.2, x0 + s * 3]], 14, [1, 2]));
  }

  parts.push(...kb.parts);
  const Y0 = -Math.min(...outline.map((p) => p[1]));
  const all = translate(parts, [0, Y0, 0]);
  const figure = keyboardFigure("grand", all, unionBox(all.map((p) => p.box)).max, from, to, keysFocus(kb, lo, hi, Y0 - 6, Y0 + 20, LEG, kb.top + 8));
  return { ...figure, light: (pitches) => figure.light(pitches).flatMap((k) => [k, `w${k.slice(1)}`]), pitchOf: (key) => figure.pitchOf(key.replace("w", "k")) };
}

// -----------------------------------------------------------------------------
// Stage keyboard (synth, and any melody without a figure of its own)
// -----------------------------------------------------------------------------
/*
 * A stage piano / synth (Nord Stage, Yamaha MODX6, Roland Juno class) on two
 * crossed legs, with a stool, and on its screen what it plays. It has as many
 * keys as the music needs, of the sizes that are made (Nord's specifications:
 * 73 from E to E, 76 from E to G, 88 from A to C; 61 from C to C), so that the
 * key that lights is the one that sounds.
 *
 * Dimension table (cm). Sources: Yamaha MODX6 spec 98.4 W × 30.4 D × 11.8 H;
 * Nord Stage 3 HP76 / Roland Juno-DS61 (≈ 100 × 30 × 10); keys as on the
 * grand (2.35 × 15, blacks 1.3 × 9.5).
 *   end cheeks ........ 2.2 thick, full depth, rounded top
 *   wheel block ....... 11 wide at the left: pitch and mod wheels Ø6 × 1.6
 *   control panel ..... 11 deep behind the keys: screen 22 × 5.5, 5 knobs
 *                       Ø3.4, 6 buttons, a volume slider
 *   felt strip ........ along the back of the keys
 *   key slip / lip .... 2 deep in front of the keys
 *   chassis ........... keys' top at 76.7 (a stand at 70)
 *   stool ............. round seat Ø30 at 50, column, four-star base
 * Exaggerations: none beyond the knobs (×1.3, so a close-up reads them).
 *
 * Parts: chassis tray, panel deck, felt strip, key slip, wheel deck, 2 end
 * cheeks, 2 wheels, 2 wheel slots, screen, 5 knobs, 6 buttons, slider cap,
 * keys, the stand; stool seat, seat pan, column, collar, 4 legs, 4 glides.
 */

type Range = readonly [lo: number, hi: number];
/** 61, 73, 76 and 88 keys. */
const SIZES: Range[] = [STAGE_RANGE, [28, 100], [28, 103], GRAND_RANGE];
/** The first that has all of a part's notes, and the octaves that a close-up of it frames. */
const sizeFor = ({ low, high }: { low: number; high: number }, sizes = SIZES) => [...(sizes.find(([lo, hi]) => lo <= low && high <= hi) ?? sizes[sizes.length - 1]!), ...keyRange(low, high, 4)];

/** A round seat on a column with four feet. */
function stool(cx: number, cy: number): Part[] {
  const SZ = 50;
  return [
    pLathe("seat", "z", [cx, cy], [[14, SZ - 4], [15, SZ - 3.2], [15, SZ - 1.2], [14, SZ], [0, SZ]], 22, [1, 2]),
    pLathe("metal", "z", [cx, cy], [[3, SZ - 6], [11, SZ - 4.6], [11, SZ - 4]], 18, [1]),
    pCyl("metal", "z", [cx, cy], 2.2, 2.2, 9, SZ - 6, 14),
    pLathe("metal", "z", [cx, cy], [[2.2, 30], [3.2, 30.6], [3.2, 33], [2.2, 33.6]], 14, [1, 2]),
    ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].flatMap(([dx, dy]) => {
      const fx = cx + dx! * 17, fy = cy + dy! * 17;
      return [pRod("metal", [cx, cy, 10], [fx, fy, 2.4], 1.1, 0.8, 10), pCyl("felt", "z", [fx, fy], 1.4, 1.4, 0, 2.4, 10)];
    }),
  ];
}

/** Four legs under a case, spread to the sides and to the front and back. */
const splayed = (mat: string, W: number, D: number, z: number, r0: number, r1 = r0): Part[] =>
  [11, W - 11].flatMap((x) => [8, D - 8].map((y) => pRod(mat, [x, y, z], [x + (x < W / 2 ? -10 : 10), y + (y < D / 2 ? -12 : 12), 0], r0, r1)));

/** A stage keyboard with the keys `from`..`to`; its close-up frames `lo`..`hi`. */
export function standKeys(from: number, to: number, lo: number, hi: number, name = ""): Figure {
  const ECH = 2.2, WH = 11, PANEL = 11, LIP = 2, Z0 = 70, TRAY = 4.5, DECK = Z0 + 10;
  const kb = pianoKeys(from, to, ECH + WH, PANEL, Z0 + TRAY);
  const KX1 = ECH + WH + kb.width;
  const W = KX1 + 3 + ECH, D = PANEL + KL + LIP;
  const BED = Z0 + TRAY, WD = Z0 + 7.4, KX0 = ECH + WH, END = KX1 + 3;
  const parts: Part[] = [
    // Chassis: the tray under everything, the raised panel deck, the felt strip, the key slip.
    pBox("body", ECH, 0, Z0, W - ECH, D, BED),
    pBox("body", ECH, 0, BED, W - ECH, PANEL - 0.6, DECK, { decals: [flatDecal([ECH + 1.6, 5, DECK], `<rect class="sk-slot" width="7.8" height="0.6"/>`)] }),
    pBox("felt", KX0, PANEL - 0.6, BED, END, PANEL, BED + 3.4), pBox("body", KX0, PANEL + KL, BED, END, D, BED + 1.4), pBox("body", KX1, PANEL - 0.6, BED, END, PANEL + KL, BED + 2.2),
    // The wheel deck at the left, two wheels showing through their slots.
    pBox("body", ECH, PANEL - 0.6, BED, KX0, D, WD, { decals: [flatDecal([ECH, PANEL, WD], [2, 6.2].map((x) => `<rect class="sk-slot" x="${x}" y="3.2" width="2.4" height="7.6"/>`).join(""))] }),
  ];
  for (const x of [2.4, 6.6]) parts.push(pCyl("ebony", "x", [PANEL + 7, WD - 1.3], 3, 3, ECH + x, ECH + x + 1.6));
  // End cheeks: full depth, rounded top front and back.
  const cheek: Pt[] = [[0, Z0], [D, Z0], [D, Z0 + 6], ...bez([D, Z0 + 6], [D, Z0 + 8.4], [D - 1.5, Z0 + 9], [D - 4, Z0 + 9], 4), [6, DECK + 1.2], ...bez([6, DECK + 1.2], [3, DECK + 1.6], [0, DECK + 1.6], [0, DECK - 1], 4)];
  for (const x of [0, W - ECH]) parts.push(across("body", cheek, x, x + ECH, (i) => i >= 2 && i !== 6));
  // The panel: a screen, knobs to its left, buttons to its right, a volume slider.
  const SX = W / 2;
  parts.push(pBox("screen", SX - 11, 2.5, DECK, SX + 11, 8, DECK + 0.4, { decals: [flatDecal([SX, 5.25, DECK + 0.4], named(name))] }));
  for (let i = 0; i < 5; i++) {
    const x = SX - 16 - i * 6.2, y = 5.4;
    parts.push(pLathe("metal", "z", [x, y], [[1.7, DECK], [1.7, DECK + 0.5], [1.35, DECK + 0.7], [1.25, DECK + 2.0], [1.05, DECK + 2.2]], 14, [1, 2], {
      decals: [flatDecal([x, y, DECK + 2.2], `<path class="sk-tick" d="M0 0L${f2(-0.7 + i * 0.35)} -0.8"/>`, [-1.1, -1.1, 1.1, 1.1])],
    }));
  }
  for (let i = 0; i < 6; i++) {
    const x = SX + 14 + i * 3.6;
    parts.push(pBox("body", x, 4.2, DECK, x + 2.4, 6.6, DECK + 0.6));
  }
  parts.push(pBox("body", ECH + 4.4, 4.4, DECK, ECH + 6.6, 6.2, DECK + 1.2), ...kb.parts);
  // Two crossed legs at each end, and a bar between them.
  for (const x of [ECH + 9, W - ECH - 12]) {
    parts.push(pRod("steel", [x, 1, Z0 - 2], [x + 1.6, D - 1, 2], 1.5), pRod("steel", [x + 3.2, D - 1, Z0 - 2], [x + 1.6, 1, 2], 1.5),
      pRod("steel", [x - 1.4, -3, Z0 - 1.2], [x - 1.4, D + 3, Z0 - 1.2], 1.3), pRod("steel", [x + 1.6, -5, 1.3], [x + 1.6, D + 5, 1.3], 1.3));
  }
  parts.push(pRod("steel", [ECH + 10, D / 2, Z0 / 2], [W - ECH - 10, D / 2, Z0 / 2], 1.1), ...stool(W / 2, D + 30));
  return keyboardFigure("keys", parts, [W, D + 50, DECK + 2.4], from, to, keysFocus(kb, lo, hi, PANEL - 4, D + 3, Z0, Z0 + 14));
}

// -----------------------------------------------------------------------------
// Electric piano, clavinet
// -----------------------------------------------------------------------------
/*
 * A Rhodes Mark I Stage: 73 keys, E to E, or 88 if the music needs them. 117 wide, 57 deep,
 * 86 high (Metropolitan Museum, 815064). The rest from photographs, from the front, from above and
 * from the bass end (Wikimedia Commons, "Rhodes MkI Stage 88 1970" and "1975 Rhodes Mark I Stage Piano
 * 73-key"; fenderrhodes.com, Mark I): a black case whose sides fall to the front, a silver rail behind the
 * keys with a plate, the jack and two knobs at the bass end, a black cover curved over the hammers,
 * blocks at both ends of the keys, four splayed legs, two braces to the ones at the back, and one
 * pedal a little to the right with a rod up into the case.
 */
export function electricPiano(from: number, to: number, lo: number, hi: number): Figure {
  const SIDE = 8, D = 57, Z = 63, BED = Z + 7.8, kb = pianoKeys(from, to, SIDE, 39.2, BED), W = kb.width + 2 * SIDE, PX = W / 2 + 5;
  const top: P2 = [34.4, Z + 17], edge: P2 = [33.4, Z + 21.2];
  const parts = [
    across("lacquer", [[0, Z], [D, Z], [D, Z + 8.6], [54.6, Z + 8.6], [54.6, BED], [0, BED]], 2, W - 2),
    ...[0, W - 2].map((x) => across("lacquer", [[0, Z], [D, Z], [D, Z + 8.6], [53, Z + 8.6], [18, Z + 17], [0, Z + 17]], x, x + 2)),
    ...[2, W - 7.9].map((x) => pBox("ebony", x, 39.2, BED, x + 5.9, 54.5, Z + 12)),
    across("metal", [[39.2, BED], [39.2, Z + 11.3], top, [34.4, BED]], 2, W - 2, undefined, [
      decal([2, ...top], [1, 0, 0], [0, 0.64, -0.77], `<path class="gp-trim" d="${[2.2, 4.6].map((y) => `M26 ${y}H${f2(W / 2 - 6)}M${f2(W / 2 + 2)} ${y}H${f2(W - 4)}`).join("")}"/><rect class="gp-lock" x="3" y="1" width="21" height="5.2"/><rect class="sk-slot" x="${f2(W / 2 - 6)}" y="1.6" width="8" height="3.6"/><circle class="sk-slot" cx="11" cy="3.6" r="0.6"/>`),
    ]),
    ...[17.5, 23].map((x) => pRod("ebony", [x, 36.7, Z + 14.2], [x, 38.1, Z + 15.4], 1.4)),
    across("lacquer", [[34.4, BED], top, edge, ...bez(edge, [30, Z + 24.8], [16, Z + 25.2], [1.5, Z + 17.6], 9), [1.5, BED]], 3, W - 3, (i) => i > 1 && i < 12),
    ...splayed("silver", W, D, Z, 1.2),
    ...[-1, 1].map((s) => pRod("silver", [W / 2 + s * (W / 2 - 3.8), -0.9, 18], [W / 2 + s * 14, 24, Z], 0.7)),
    // The pedal, its lever to the player, and the rod to the dampers.
    across("lacquer", [[20, 0], [47, 0], [47, 3.6], [44, 5.6], [24, 7], [20, 5]], PX - 3.8, PX + 3.8), across("silver", [[44, 5.7], [47, 3.6], [57, 2.2], [57, 3.2], [47, 5.6]], PX - 1.9, PX + 1.9), pRod("silver", [PX, 24, 6], [PX, 24, Z], 0.5),
    ...stool(W / 2, D + 30), ...kb.parts,
  ];
  return keyboardFigure("epiano", parts, [W, D + 50, Z + 23.7], from, to, keysFocus(kb, lo, hi, 33, D + 3, Z, Z + 14));
}

/*
 * A Hohner Clavinet D6: 60 keys, F1 to E6 (its owner's manual, clavinet.com), and what is lower or higher
 * is an octave off, as it has no such keys. 119 wide and 38 deep on legs of 60 (Hohner's catalogue of 1973). The
 * rest from photographs, from above and from the front (Wikimedia Commons, "Clavinet d6", "Hohner Clavinet D6"): a
 * black case, its top of wood with two slots for the desk; left of the keys six tablets in a row and the volume
 * before them, right of them the slide that mutes the strings. The catalogue's 15 for the height I take to be with its cover on.
 */
const D6: Range = [29, 88];
export function clavinet(lo: number, hi: number): Figure {
  const W = 119, D = 38, Z = 60, KX = 20, BED = Z + 7.8, TOP = Z + 10.8, kb = pianoKeys(...D6, KX, 20.4, BED), END = KX + kb.width;
  const parts = [
    pBox("lacquer", 1.2, 0, Z, W - 1.2, D - 2.4, BED), pBox("lacquer", 1.2, D - 2.4, Z, W - 1.2, D, Z + 8.8),
    ...[0, W - 1.2].map((x) => across("lacquer", [[0, Z], [D, Z], [D, Z + 8.8], [D - 3, TOP + 0.2], [20, Z + 12.8], [0, Z + 12.8]], x, x + 1.2)),
    pBox("wood", 1.2, 0, BED, W - 1.2, 20.3, Z + 12.6, { decals: [flatDecal([W / 2, 0, Z + 12.6], `<path class="gp-trim" d="M-29 9H25M-34 13H31"/>`)] }),
    pBox("wood", 1.2, 20.3, BED, KX - 0.1, D - 2.4, TOP), pBox("wood", END + 0.1, 20.3, BED, W - 1.2, D - 2.4, TOP, { decals: [flatDecal([106, 22, TOP], `<rect class="sk-slot" x="-0.3" width="0.6" height="10"/>`)] }),
    pBox("ebony", 3.2, 21.6, TOP, 17.8, 27.8, TOP + 0.3), ...[0, 1, 2, 3, 4, 5].map((i) => pBox("ivory", 3.7 + i * 2.3, 22.1, TOP + 0.3, 5.7 + i * 2.3, 27.3, TOP + 1)),
    pCyl("ivory", "z", [11, 31.4], 1.6, 1.4, TOP, TOP + 1.7), pBox("ivory", 105, 27.6, TOP, 107, 29.6, TOP + 1.2),
    ...splayed("lacquer", W, D, Z, 1.6, 0.9), ...stool(W / 2, D + 30), ...kb.parts,
  ];
  return keyboardFigure("clavinet", parts, [W, D + 50, Z + 12.8], ...D6, keysFocus(kb, lo, hi, 16, D + 3, Z, Z + 13));
}

const PLAYED: Omit<Instrument, "kind" | "programs" | "build"> = { hold: atTheKeys(-0.95), large: 24, stands: -2.6, alone: -24, turns: (u) => (u <= 0 ? -44 : 40), together: true };
export const pianos: Instrument[] = [
  { ...PLAYED, kind: "grand", programs: { 0: [48, 72], 1: [48, 72], 2: [48, 72] }, build: grandPiano, from: (p) => keyRange(p.low, p.high, 4), large: 20, stands: -3, alone: -68, turns: () => -46 },
  { ...PLAYED, kind: "epiano", programs: { 4: [48, 72] }, build: electricPiano, from: (p) => sizeFor(p, [SIZES[1]!, GRAND_RANGE]) },
  { ...PLAYED, kind: "clavinet", programs: { 7: [41, 65] }, build: clavinet, from: (p) => keyRange(p.low, p.high, 4) },
  { ...PLAYED, kind: "keys", programs: { 5: [48, 72] }, build: standKeys, from: (p) => [...sizeFor(p), labelOf(p.program)] },
];
