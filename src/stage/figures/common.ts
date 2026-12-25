/** @file Stage figures: common (split from src/stage/figures.ts; see its header for conventions). */
import {
  add, box, cross, cylinder, decal, dot, lathe, norm, part, rod, scale, sidesOf, sub, thinned,
  type Axis, type Box3, type Decal, type Face, type Part, type PartOptions, type Vec3,
} from "../solids";
import { fingeringFor, pitchForKey, type FingeringChart } from "../fingerings";

/** What sort of figure it is. Two say more: the letters on "mallets" stand in the middle of their bars, and "drums" is the kit, whose drummer has hands and feet. */
export type FigureKind = string;

export interface Figure {
  kind: FigureKind;
  parts: Part[];
  /** Footprint x, y and height. */
  size: Vec3;
  /** Part keys to light for these sounding pitches. `taken`: strings that still ring with others. `among`: all that begin together, of which these are some. `pressed`: the part that somebody presses, where a note is in more than one place. */
  light(pitches: readonly number[], beside?: { taken?: readonly number[]; among?: readonly number[]; pressed?: string }): string[];
  /** The pitch a pressed part sounds, or null. */
  pitchOf(key: string): number | null;
  /**
   * What a close-up frames: where the hands go (the keys, the first
   * positions of a fingerboard, the tone holes). The whole figure if absent.
   */
  focus?: Box3;
  bowing?: Bowing;
  /** What goes down when it is pressed, by the name of its limb: how far, in centimetres. */
  moves?: Readonly<Record<string, Vec3>>;
  /** Of a trombone: how far out the slide is for a pitch (null: nobody plays it), and where its end is when it is in. */
  slide?: { at(pitch: number): number | null; end: Vec3 };
  /** Of its limb "plectrum": how far from where it is drawn it lies when it has struck string `i`, and from there how far off it falls from. */
  plectrum?: { past(i: number): Vec3; lift: Vec3 };
  /** What it is held or stands by: a violin's button, a cello's spike, the middle of a guitar's back. */
  held?: Vec3;
  /** Of keys that turn on a rod along z, or along `axis`: where it is, and how many degrees they turn when they are pressed. */
  hinges?: ReadonlyMap<string, readonly [at: Vec3, deg: number, axis?: Axis]>;
  /** Of what is struck with mallets: how large their heads are, from the middle. */
  head?: number;
  /** Of a neck: how high the nut and the bridge are, and from the bridge to each stop, as a part of the string. */
  neck?: { nut: number; bridge: number };
  /** Of a bowl: the middle of its rim, how far that is from it, and where it is open to. What is behind the rim shows no name. */
  rim?: readonly [middle: Vec3, r: number, open: Vec3];
}

/** How a bow meets the strings, in the figure's own frame. */
export interface Bowing {
  /** The middle of the hair, as the bow is drawn in the figure. */
  hair: Vec3;
  /** Half of the hair that is used. */
  reach: number;
  /** Which way the frog is: the hand that holds it. */
  frog: 1 | -1;
  /** Where the hair touches string `i`, `near` (cm) from the bridge, and how the arch leans there (degrees). */
  touch(i: number, near: number): { at: Vec3; lean: number };
  /** The nearest and the furthest from the bridge that it is played. */
  lane: readonly [number, number];
}

// -----------------------------------------------------------------------------
// Pitches
// -----------------------------------------------------------------------------

export const NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
export const isBlack = (p: number) => [1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);
/** So many fifths up from C each black key is, as a sharp: F♯, C♯, G♯, D♯, A♯. */
const SHARP: Record<number, number> = { 6: 6, 1: 7, 8: 8, 3: 9, 10: 10 };
/** From so many sharps or flats on, a white key belongs to the scale under the name of the one beside it; a C that is called B♯ is counted an octave lower. */
const BESIDE: Record<number, readonly [number, string, number]> = { 5: [6, "E♯", 0], 0: [7, "B♯", -1], 11: [-6, "C♭", 1], 4: [-7, "F♭", 0] };
/** `fifths`: the key of the piece, sharps or (below zero) flats. In C one says F♯, C♯ and G♯, but B♭ and E♭. */
export function noteName(p: number, fifths = NaN): string {
  const pc = ((p % 12) + 12) % 12, flat = (SHARP[pc] ?? -Infinity) > fifths + 8, [from, name, up] = BESIDE[pc] ?? [NaN, "", 0];
  if (fifths / from >= 1) return `${name}${Math.floor(p / 12) - 1 + up}`;
  return `${flat ? `${NAMES[pc + 1]}♭` : NAMES[pc]}${Math.floor(p / 12) - 1}`;
}

/**
 * The keys to draw for notes spanning low..high: whole octaves C..C, at least
 * two, at most `maxOctaves`; when the notes need more, the range keeps the
 * middle of them.
 */
export function keyRange(low: number, high: number, maxOctaves = 5): [number, number] {
  if (!(low <= high)) [low, high] = [60, 60];
  let lo = 12 * Math.floor(low / 12);
  let hi = 12 * Math.ceil((high + 1) / 12);
  while (hi - lo < 24) {
    if (60 - lo > hi - 60) hi += 12;
    else lo -= 12;
  }
  while (hi - lo > maxOctaves * 12) {
    const mid = (low + high) / 2;
    if (mid - lo > hi - mid) lo += 12;
    else hi -= 12;
  }
  return [Math.max(0, lo), Math.min(127, hi)];
}

/** Bring a pitch into lo..hi by octaves (an out-of-range note still lights a key). */
export function fold(p: number, lo: number, hi: number): number {
  while (p < lo) p += 12;
  while (p > hi) p -= 12;
  return p < lo ? lo : p;
}

// -----------------------------------------------------------------------------
// Shared pieces
// -----------------------------------------------------------------------------

export const WHITE_W = 3.2, WHITE_L = 15, WHITE_H = 1.8, BLACK_W = 1.9, BLACK_L = 9.5, BLACK_H = 1.5;
/** A grand has all 88 keys, A0–C8; a stage keyboard 61, C2–C7, more if the music needs them. */
export const GRAND_RANGE: readonly [number, number] = [21, 108];
export const STAGE_RANGE: readonly [number, number] = [36, 96];

/** Faces of a solid without the ones facing `skip` (to give a drum a separate head). */
export const without = (faces: Face[], ...skip: Vec3[]) =>
  faces.filter((f) => !skip.some((s) => f.n[0] * s[0] + f.n[1] * s[1] + f.n[2] * s[2] > 0.99));

/** A key's name, for whoever writes on it (../words.ts). */
export const named = (name: string) => `<text>${name}</text>`;

/** A keyboard: white keys along +x from (x0, y0) with fronts at y0 + WHITE_L, black keys on top. */
export function keyboard(lo: number, hi: number, x0: number, y0: number, z0: number): { parts: Part[]; width: number; xOf(p: number): number } {
  const parts: Part[] = [], whiteX = new Map<number, number>();
  let whites = 0;
  for (let p = lo; p <= hi; p++) {
    if (isBlack(p)) continue;
    const x = x0 + whites++ * WHITE_W, name = noteName(p);
    whiteX.set(p, x);
    parts.push(pBox("ivory", x + 0.18, y0, z0, x + WHITE_W - 0.18, y0 + WHITE_L, z0 + WHITE_H, {
      key: `k${p}`, decals: [flatDecal([x + WHITE_W / 2, y0 + WHITE_L - 2.2, z0 + WHITE_H], named(p % 12 === 0 ? name : name[0]!))],
    }));
  }
  for (let p = lo; p <= hi; p++) {
    const left = isBlack(p) ? whiteX.get(p - 1) : undefined;
    if (left === undefined) continue;
    const cx = left + WHITE_W;
    parts.push(pBox("ebony", cx - BLACK_W / 2, y0, z0 + WHITE_H, cx + BLACK_W / 2, y0 + BLACK_L, z0 + WHITE_H + BLACK_H, { key: `k${p}` }));
  }
  const xOf = (p: number) => {
    let q = Math.max(lo, Math.min(hi, p));
    while (isBlack(q) && q > lo) q--;
    return whiteX.get(q) ?? x0;
  };
  return { parts, width: whites * WHITE_W, xOf };
}

/** The close-up box over the keys the music uses, a key's width to spare each side. */
export const keysFocus = (kb: { xOf(p: number): number }, lo: number, hi: number, y0: number, y1: number, z0: number, z1: number): Box3 =>
  ({ min: [kb.xOf(lo) - WHITE_W, y0, z0], max: [kb.xOf(hi) + 2 * WHITE_W, y1, z1] });

export const keyboardFigure = (kind: FigureKind, parts: Part[], size: Vec3, lo: number, hi: number, focus?: Box3): Figure =>
  ({ kind, parts, size, ...(focus ? { focus } : {}), light: (pitches) => pitches.map((p) => `k${fold(p, lo, hi)}`), pitchOf: (key) => (/^k\d+$/.test(key) ? Number(key.slice(1)) : null) });

/** How far above their frame's floor instruments without legs are made. */
export const FLOAT = 16;

// -----------------------------------------------------------------------------
// Keyed woodwinds: the silver Boehm flute, the B♭ clarinet
// -----------------------------------------------------------------------------

/** Lights for a keyed woodwind: the breath, and the chart's keys for the top note (none if unverified). */
export const woodwindLight = (chart: FingeringChart) => (pitches: readonly number[]): string[] =>
  pitches.length ? ["blow", ...(fingeringFor(chart, Math.max(...pitches)) ?? [])] : [];

/** Pressing a key or the mouthpiece plays what the chart says it plays (fingerings.ts pitchForKey). */
export const woodwindPitch = (chart: FingeringChart) => (key: string): number | null => pitchForKey(chart, key === "blow" ? "" : key);

// -----------------------------------------------------------------------------
// Shared 2D / 3D geometry, lofts, revolutions, and SVG decals
// -----------------------------------------------------------------------------

export type P2 = readonly [number, number];
export type Pt2 = [number, number];
export type Lin = readonly [number, number];

export const RAD = Math.PI / 180;
export const f2 = (v: number) => (Math.round(v * 100) / 100).toString();
export const axisVec = (axis: Axis, s = 1): Vec3 => (axis === "x" ? [s, 0, 0] : axis === "y" ? [0, s, 0] : [0, 0, s]);
export const lift2 = (axis: Axis, p: P2, at: number): Vec3 => (axis === "z" ? [p[0], p[1], at] : axis === "y" ? [p[0], at, p[1]] : [at, p[0], p[1]]);
export const rect2 = (x0: number, y0: number, x1: number, y1: number): Pt2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
export const v3mid = (pts: readonly Vec3[]): Vec3 => scale(pts.reduce((a, p) => add(a, p), [0, 0, 0] as Vec3), 1 / pts.length);

let surfId = 7_000_000;
export const nextSurfId = () => ++surfId;

export function polyArea(poly: readonly P2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) { const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length]; a += x0 * y1 - x1 * y0; }
  return a / 2;
}

/** Mitred inward offset of a 2D polygon by `d`. */
export function insetPoly(poly: readonly P2[], d: number, minCos = 0.35): Pt2[] {
  const s = Math.sign(polyArea(poly)) || 1, n = poly.length;
  const inN = (a: P2, b: P2): Pt2 => { const ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey) || 1; return [(-s * ey) / l, (s * ex) / l]; };
  return poly.map((p, i) => {
    const n1 = inN(poly[(i - 1 + n) % n], p), n2 = inN(p, poly[(i + 1) % n]);
    const mx = n1[0] + n2[0], my = n1[1] + n2[1], l = Math.hypot(mx, my) || 1;
    const ux = mx / l, uy = my / l, k = d / Math.max(minCos, ux * n1[0] + uy * n1[1]);
    return [p[0] + ux * k, p[1] + uy * k];
  });
}

export const crVal = (a: number, b: number, c: number, d: number, t: number) =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

const crPt = (p0: P2, p1: P2, p2: P2, p3: P2, t: number): Pt2 => [crVal(p0[0], p1[0], p2[0], p3[0], t), crVal(p0[1], p1[1], p2[1], p3[1], t)];

/** Open Catmull-Rom through `pts`, optionally split at `sharp` indices. */
export function smooth2(pts: readonly P2[], sharp: readonly number[] = [], _per = 5): Pt2[] {
  const per = 8;
  const out: Pt2[] = [], cuts = [0, ...sharp.filter((i) => i > 0 && i < pts.length - 1), pts.length - 1];
  for (let c = 0; c + 1 < cuts.length; c++) {
    const seg = pts.slice(cuts[c], cuts[c + 1] + 1), fine: Pt2[] = [];
    for (let i = 0; i + 1 < seg.length; i++)
      for (let s = 0; s < per; s++) fine.push(crPt(seg[Math.max(0, i - 1)], seg[i], seg[i + 1], seg[Math.min(seg.length - 1, i + 2)], s / per));
    fine.push([...seg[seg.length - 1]!]);
    out.push(...thinned(fine).slice(0, -1));
  }
  const last = pts[pts.length - 1];
  return out.push([last[0], last[1]]), out;
}

/** Closed Catmull-Rom spline through `pts`. */
export function closedSpline(pts: readonly P2[], _per = 5): Pt2[] {
  const n = pts.length, out: Pt2[] = [], p = (i: number) => pts[(i + n) % n], half = n >> 1;
  for (let i = 0; i < n; i++) for (let s = 0; s < 8; s++) out.push(crPt(p(i - 1), p(i), p(i + 1), p(i + 2), s / 8));
  return [...thinned(out.slice(0, half * 8 + 1)).slice(0, -1), ...thinned([...out.slice(half * 8), out[0]!]).slice(0, -1)];
}

/** Cubic Bézier from `a` to `d`, `n` samples after `a`. */
export function bez(a: P2, b: P2, c: P2, d: P2, n: number): Pt2[] {
  return Array.from({ length: n }, (_, k) => {
    const t = (k + 1) / n, u = 1 - t, k0 = u * u * u, k1 = 3 * u * u * t, k2 = 3 * u * t * t, k3 = t * t * t;
    return [k0 * a[0] + k1 * b[0] + k2 * c[0] + k3 * d[0], k0 * a[1] + k1 * b[1] + k2 * c[1] + k3 * d[1]];
  });
}

export const mirrorX = (right: readonly P2[]): P2[] => right.concat(right.slice(1, -1).reverse().map(([x, z]) => [-x, z] as P2));

export const move2 = (poly: readonly P2[], dx: number, dy: number, deg = 0): Pt2[] => {
  const a = deg * RAD, c = Math.cos(a), s = Math.sin(a);
  return poly.map(([x, y]) => [x * c - y * s + dx, x * s + y * c + dy]);
};

export function stadium(len: number, wid: number, n = 6): Pt2[] {
  const r = wid / 2, h = len / 2 - r, out: Pt2[] = [];
  for (const [cx, base] of [[h, -Math.PI / 2], [-h, Math.PI / 2]] as const)
    for (let k = 0; k <= n; k++) { const t = base + (Math.PI * k) / n; out.push([cx + r * Math.cos(t), r * Math.sin(t)]); }
  return out;
}

export const ellipse = (a: number, b: number, n = 16): Pt2[] =>
  Array.from({ length: n }, (_, k) => [a * Math.cos((2 * Math.PI * k) / n), b * Math.sin((2 * Math.PI * k) / n)]);

export const svgPath = (pts: readonly P2[], close = true, flipY = false, fixed?: number): string => {
  const fmt = fixed !== undefined ? (v: number) => v.toFixed(fixed) : f2;
  return "M" + pts.map(([x, y]) => `${fmt(x)} ${fmt(flipY ? -y : y)}`).join("L") + (close ? "Z" : "");
};

export const onFront = (y: number, svg: string, rect?: Decal["rect"]): Decal => decal([0, y, 0], [1, 0, 0], [0, 0, -1], svg, rect);
export const decalAt = (o: Vec3, u: Vec3, v: Vec3, px: number, py: number, svg: string): Decal =>
  decal([o[0] + u[0] * px + v[0] * py, o[1] + u[1] * px + v[1] * py, o[2] + u[2] * px + v[2] * py], u, v,
    `<g transform="translate(${(-px).toFixed(2)} ${(-py).toFixed(2)})">${svg}</g>`);
export const svgCirc = (x: number, z: number, r: number, cls: string) => `<circle class="${cls}" cx="${f2(x)}" cy="${f2(-z)}" r="${f2(r)}"/>`;
export const svgLine = (x0: number, z0: number, x1: number, z1: number, cls: string) =>
  `<line class="${cls}" x1="${f2(x0)}" y1="${f2(-z0)}" x2="${f2(x1)}" y2="${f2(-z1)}"/>`;

function quadN(q: Vec3[], ref: Vec3): Vec3 | null {
  let nn = cross(sub(q[1], q[0]), sub(q[3], q[0]));
  if (Math.hypot(...nn) < 1e-9) nn = cross(sub(q[2], q[3]), sub(q[0], q[3]));
  if (Math.hypot(...nn) < 1e-9) return null;
  nn = norm(nn);
  return dot(nn, ref) < 0 ? scale(nn, -1) : nn;
}

/** Solid lofted through cross-sections of equal point count. */
export function loftRings(
  secs: Vec3[][],
  o: { closed?: boolean; caps?: boolean; creases?: readonly number[]; hard?: (i: number) => boolean; capOrder?: "raw" | "outward" } = {},
): Face[] {
  const m = secs.length, n = secs[0].length, creases = o.creases ?? [], cs = secs.map(v3mid), faces: Face[] = [];
  for (let k = 0; k < (o.closed ? m : m - 1); k++) {
    const A = secs[k], B = secs[(k + 1) % m], c = v3mid([cs[k], cs[(k + 1) % m]]), id = nextSurfId();
    const rims = o.closed ? 0 : (k === 0 || creases.includes(k) ? 1 : 0) | (k === m - 2 || creases.includes(k + 1) ? 2 : 0);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, q = [A[i], A[j], B[j], B[i]], nn = quadN(q, sub(v3mid(q), c));
      if (nn) faces.push(o.hard?.(i) ? { n: nn, pts: q } : { n: nn, pts: q, strip: [id, i, n, rims] });
    }
  }
  if (o.caps && !o.closed) {
    if (o.capOrder === "raw") {
      faces.push({ n: norm(sub(cs[0], cs[1])), pts: [...secs[0]] }, { n: norm(sub(cs[m - 1], cs[m - 2])), pts: [...secs[m - 1]] });
    } else {
      for (const [k, other] of [[0, 1], [m - 1, m - 2]] as const) {
        let a: Vec3 = [0, 0, 0];
        for (let i = 0; i < n; i++) a = add(a, cross(secs[k][i], secs[k][(i + 1) % n]));
        if (Math.hypot(...a) < 1e-6) continue;
        let nn = norm(a), pts = secs[k];
        if (dot(nn, sub(cs[k], cs[other])) < 0) { nn = scale(nn, -1); pts = [...pts].reverse(); }
        faces.push({ n: nn, pts });
      }
    }
  }
  return faces;
}

/** Slab between two (x, z) outlines on planes `y = a + b·z`. */
export function loftY(back: readonly P2[], yb: Lin, front: readonly P2[], yf: Lin, o: { smooth?: boolean; backCap?: boolean; frontCap?: boolean } = {}): Face[] {
  const B = back.map(([x, z]) => [x, yb[0] + yb[1] * z, z] as Vec3), F = front.map(([x, z]) => [x, yf[0] + yf[1] * z, z] as Vec3);
  const s = Math.sign(polyArea(front)) || 1, n = B.length, id = nextSurfId(), faces: Face[] = [];
  if (o.frontCap !== false) faces.push({ n: norm([0, 1, -yf[1]]), pts: F });
  if (o.backCap !== false) faces.push({ n: norm([0, -1, yb[1]]), pts: [...B].reverse() });
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ex = front[j][0] - front[i][0], ez = front[j][1] - front[i][1];
    if (Math.hypot(ex, ez) < 1e-9) continue;
    const q = [B[i], B[j], F[j], F[i]], nn = quadN(q, [s * ez, 0, -s * ex]);
    if (nn) faces.push({ n: nn, pts: q, ...(o.smooth ? { strip: [id, i, n] as const } : {}) });
  }
  return faces;
}

/** Solid between two (x, y) cross-sections at heights z0 < z1. */
export function loftZ(z0: number, r0: readonly P2[], z1: number, r1: readonly P2[], flat: readonly number[] = []): Face[] {
  const A = r0.map(([x, y]) => [x, y, z0] as Vec3), B = r1.map(([x, y]) => [x, y, z1] as Vec3);
  const n = A.length, id = nextSurfId(), c = [r0.reduce((s, p) => s + p[0], 0) / n, r0.reduce((s, p) => s + p[1], 0) / n];
  const faces: Face[] = [{ n: [0, 0, -1], pts: A }, { n: [0, 0, 1], pts: B }];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, q = [A[i], A[j], B[j], B[i]];
    const nn = quadN(q, [(A[i][0] + A[j][0]) / 2 - c[0], (A[i][1] + A[j][1]) / 2 - c[1], 0]);
    if (nn) faces.push({ n: nn, pts: q, ...(flat.includes(i) ? {} : { strip: [id, i, n] as const }) });
  }
  return faces;
}

/** Extrude an outline along `axis` with selective smooth edges and optional inward walls. */
export function extrude(
  outline: readonly P2[], axis: Axis, from: number, to: number,
  curved: (i: number) => boolean = () => false, opts: { caps?: boolean; inward?: boolean; skip?: (i: number) => boolean } = {},
): Face[] {
  const lo = outline.map((p) => lift2(axis, p, from)), hi = outline.map((p) => lift2(axis, p, to));
  const up = axisVec(axis), n = lo.length, id = nextSurfId(), faces: Face[] = [];
  let wind = 0;
  for (let i = 0; i < n; i++) wind += dot(cross(lo[i], lo[(i + 1) % n]), up);
  if (opts.caps !== false && !opts.inward) {
    faces.push({ n: up, pts: wind > 0 ? hi : [...hi].reverse() }, { n: scale(up, -1), pts: wind > 0 ? [...lo].reverse() : lo });
  }
  for (let i = 0; i < n; i++) {
    if (opts.skip?.(i)) continue;
    const j = (i + 1) % n, edge = sub(lo[j], lo[i]);
    if (Math.hypot(...edge) < 1e-9) continue;
    let out = norm(wind > 0 ? cross(edge, up) : cross(up, edge));
    if (opts.inward) out = scale(out, -1);
    faces.push({ n: out, pts: [lo[i], lo[j], hi[j], hi[i]], ...(curved(i) ? { strip: [id, i, n + 2] as const } : {}) });
  }
  return faces;
}

/** Point at radius r, angle `deg` round `axis` through `c`, at `s` along it. */
export function atAxis(axis: Axis, c: P2, r: number, deg: number, s: number): Vec3 {
  const p = c[0] + Math.cos(deg * RAD) * r, q = c[1] + Math.sin(deg * RAD) * r;
  return axis === "z" ? [p, q, s] : axis === "y" ? [p, s, q] : [s, p, q];
}

/** Surface of revolution with exact profile-derived normals (supports concave collars). */
export function rev(
  axis: Axis, c: P2, prof: readonly P2[], least = 6,
  creases: readonly number[] = [], quiet: readonly number[] = [], nearOnly: readonly number[] = [],
): Face[] {
  const n = sidesOf(Math.max(...prof.map(([r]) => r)), Math.min(least, 6));
  const A = axisVec(axis), faces: Face[] = [];
  const rings = prof.map(([r, s]) => Array.from({ length: n }, (_, i) => atAxis(axis, c, r, (i / n) * 360, s)));
  for (let k = 0; k + 1 < prof.length; k++) {
    const [ra, sa] = prof[k], [rb, sb] = prof[k + 1];
    if (ra === 0 && rb === 0) continue;
    const dr = rb - ra, ds = sb - sa, id = nextSurfId();
    const rims = quiet.includes(k) ? 0 : (creases.includes(k) ? 1 : 0) | (creases.includes(k + 1) ? 2 : 0);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, rad = atAxis(axis, [0, 0], 1, ((i + 0.5) / n) * 360, 0);
      const r = nearOnly.includes(k) && rad[0] + rad[1] + rad[2] <= 0 ? 0 : rims;
      faces.push({ n: norm([rad[0] * ds - A[0] * dr, rad[1] * ds - A[1] * dr, rad[2] * ds - A[2] * dr]), pts: [rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]], strip: [id, i, n, r] });
    }
  }
  return faces;
}

export function across(d: Vec3): [Vec3, Vec3] {
  const e1 = norm(cross(d, Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  return [e1, cross(d, e1)];
}

export const ring3d = (c: Vec3, e1: Vec3, e2: Vec3, r: number, n: number, ra = r): Vec3[] =>
  Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    return add(add(c, scale(e1, Math.cos(t) * r)), scale(e2, Math.sin(t) * ra));
  });

/** Turned solid along arbitrary direction `d`. */
export function spin(o: Vec3, d: Vec3, prof: readonly P2[], least = 6, creases: readonly number[] = []): Face[] {
  const n = sidesOf(Math.max(...prof.map(([r]) => r)), Math.min(least, 6));
  const [e1, e2] = across(d);
  return loftRings(prof.map(([r, s]) => ring3d(add(o, scale(d, s)), e1, e2, r, n)), { caps: true, creases });
}

/** A turned piece via `rev`, creasing the first and last shoulder rings. */
export const revKnob = (axis: Axis, c: P2, prof: readonly P2[], n = 8) => rev(axis, c, prof, n, [1, prof.length - 2]);
export const revCyl = (axis: Axis, c: P2, r: number, s0: number, s1: number, n = 8) => revKnob(axis, c, [[0, s0], [r, s0], [r, s1], [0, s1]], n);

/** The same part, left for right. */
export function mirrored(p: Part): Part {
  const f = ([x, y, z]: Vec3): Vec3 => [-x, y, z];
  return {
    ...p, box: { min: [-p.box.max[0], p.box.min[1], p.box.min[2]], max: [-p.box.min[0], p.box.max[1], p.box.max[2]] },
    faces: p.faces.map((q) => ({ ...q, pts: q.pts.map(f), n: f(q.n) })), strokes: p.strokes.map((s) => ({ ...s, pts: s.pts.map(f) })),
    // The art is drawn from the other side, so that it still faces out.
    decals: p.decals.map((d) => ({ ...d, o: f(d.o), v: f(d.v), u: scale(f(d.u), -1), svg: `<g transform="scale(-1 1)">${d.svg}</g>`, ...(d.rect ? { rect: [-d.rect[2], d.rect[1], -d.rect[0], d.rect[3]] as const } : {}) })),
  };
}

/**
 * A thin tongue of steel that one plucks: a tine, the tooth of a comb. Its line is drawn, and not found by the ink, so that
 * it stays away where many of them would be a blot, and what is lit is seen from the last row.
 */
export function tongue(key: string, outline: readonly P2[], z0: number, z1: number, name: Decal): Part {
  const at = (z: number) => outline.map(([x, y]): Vec3 => [x, y, z]), top = at(z1);
  const face = (pts: Vec3[], up: number): Face => ({ pts, n: [0, 0, up], strip: [nextSurfId(), 0, 1, 0] });
  return part("silver", [face(top, 1), face(at(z0).reverse(), -1)], { key, strokes: [{ cls: "tine", pts: [...top, top[0]!] }], decals: [name] });
}
/** A name where there is little room, so large (cm). */
export const small = (at: Vec3, size: number, name: string) => flatDecal(at, `<text font-size="${size}">${name}</text>`);
/** A decal-only pressable cell part. */
export const cell = (key: string, cls: string, decals: Decal[]): Part => part("cell", [], { key, cls, decals });
export const pBox = (mat: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, opts?: PartOptions): Part => part(mat, box(x0, y0, z0, x1, y1, z1), opts);
export const pCyl = (mat: string, axis: Axis, c: P2, r0: number, r1: number, from: number, to: number, n = 16, opts?: PartOptions): Part => part(mat, cylinder(axis, c, r0, r1, from, to, n), opts);
export const pRod = (mat: string, a: Vec3, b: Vec3, r0: number, r1 = r0, n = 10, opts?: PartOptions): Part => part(mat, rod(a, b, r0, r1, n), opts);
export const pLathe = (mat: string, axis: Axis, c: P2, prof: readonly P2[], n = 16, creases: readonly number[] = [], opts?: PartOptions): Part => part(mat, lathe(axis, c, prof, n, creases), opts);
export const flatDecal = (o: Vec3, svg: string, rect?: Decal["rect"]): Decal => decal(o, [1, 0, 0], [0, 1, 0], svg, rect);
export const turnedFoot = (c: P2, rBot: number, rTop: number, hMid: number, h: number, s0 = 0): Face[] =>
  revKnob("z", c, [[0, s0], [rBot, s0], [rBot, s0 + hMid], [rTop, s0 + h], [0, s0 + h]], 8);
export const lerpTable = (x: number, pts: readonly P2[]): number => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) return pts[i - 1][1] + ((pts[i][1] - pts[i - 1][1]) * (x - pts[i - 1][0])) / (pts[i][0] - pts[i - 1][0]);
  return pts[pts.length - 1][1];
};
