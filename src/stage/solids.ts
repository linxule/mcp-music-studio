/**
 * @file What the Stage's figures are made of: solids as flat faces with outward normals, line
 * art on their planes, and the parts they are put together from. x to the right, y toward the
 * viewer, z up, in centimetres.
 *
 * Drawing flat shapes on a plane comes from iso-figure (Tolga Cohce, MIT), rounded extrusions
 * from Colorfigures (April Zhu, MIT), the paper-and-ink look from Anatomy (Ryan, MIT). How they
 * are drawn is src/stage/ink.
 */
export type Vec3 = readonly [number, number, number];

export interface Box3 {
  min: Vec3;
  max: Vec3;
}

/** A flat polygon with its outward normal. */
export interface Face {
  pts: Vec3[];
  n: Vec3;
  /**
   * One strip of a curved surface (a cylinder's side, a rounded body's rim):
   * `[surface id, index, count, rims?]`. Strips are not inked one by one —
   * that reads as stripes — but along the surface's rims and its silhouette.
   * `rims` (default 3) says which ends are a rim worth inking: 1 the first
   * edge (pts 0→1), 2 the second (pts 2→3) — a lathe inks only its ends and
   * its creases, not every ring.
   */
  strip?: readonly [number, number, number] | readonly [number, number, number, number];
}

/**
 * SVG drawn flat on a plane: `svg` is in plane units, x along `u`, y along
 * `v` (so `v` should point "down" the picture). Shown only when the plane's
 * normal `u × v` faces the viewer.
 */
export interface Decal {
  o: Vec3;
  u: Vec3;
  v: Vec3;
  svg: string;
  /**
   * What the picture covers, `[x0, y0, x1, y1]` in plane units. Required for
   * a part drawn only as decals: the depth sort trusts a part's box to bound
   * everything it draws, and a dot whose box was its centre point counted as
   * "apart" from the fingerboard under it — which then drew over it.
   */
  rect?: readonly [number, number, number, number];
}

/** A 3D polyline (a string, a stand's leg) drawn with a CSS class. */
export interface Stroke {
  pts: Vec3[];
  cls: string;
}

export interface Part {
  /** What a press on it means: a key, a drum, a string's stop. */
  key?: string;
  /** What it is made of: src/stage/ink/mesh.ts says which ink that is. */
  mat: string;
  faces: Face[];
  decals: Decal[];
  strokes: Stroke[];
  box: Box3;
  /** What it moves with, if not with the whole: "bow". */
  limb?: string;
}

// -----------------------------------------------------------------------------
// Vectors
// -----------------------------------------------------------------------------

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const centroid = (pts: readonly Vec3[]): Vec3 => {
  let x = 0, y = 0, z = 0;
  for (const p of pts) { x += p[0]; y += p[1]; z += p[2]; }
  const k = pts.length || 1;
  return [x / k, y / k, z / k];
};

// -----------------------------------------------------------------------------
// Solids — each returns faces with outward normals
// -----------------------------------------------------------------------------

/** Axis-aligned box between two corners. */
export function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Face[] {
  return [
    { n: [0, 0, 1], pts: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]] },
    { n: [0, 0, -1], pts: [[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]] },
    { n: [1, 0, 0], pts: [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]] },
    { n: [-1, 0, 0], pts: [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]] },
    { n: [0, 1, 0], pts: [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]] },
    { n: [0, -1, 0], pts: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]] },
  ];
}

export type Axis = "x" | "y" | "z";

/** A 2D outline in the plane across `axis`, lifted to 3D at `at` along it. */
function lift(axis: Axis, [p, q]: readonly [number, number], at: number): Vec3 {
  // The outline's (p, q) are (x, y) across z, (x, z) across y, (y, z) across x.
  return axis === "z" ? [p, q, at] : axis === "y" ? [p, at, q] : [at, p, q];
}

function axisVec(axis: Axis, sign: number): Vec3 {
  return axis === "x" ? [sign, 0, 0] : axis === "y" ? [0, sign, 0] : [0, 0, sign];
}

let surfaces = 0;

/** How far (cm) what is made of flat pieces may be from what is really round. From far away nobody sees a millimetre, and there is less to draw. */
let slack = 0.02;
export function madeWithin<T>(cm: number, make: () => T): T {
  const before = slack;
  slack = cm;
  try { return make(); } finally { slack = before; }
}
/** So many times closer than whatever is made around it. */
export const closer = <T>(times: number, make: () => T): T => madeWithin(slack / times, make);
/** How many flat pieces a circle of radius `r` takes. */
export const sidesOf = (r: number, least = 6) => Math.min(72, Math.max(least, Math.ceil(Math.PI / Math.acos(Math.max(0, 1 - slack / Math.max(r, 1e-6))))));
/** The points of a curve that are needed to stay that close to it. Its ends stay. */
export function thinned<T extends readonly [number, number]>(pts: readonly T[]): T[] {
  if (pts.length < 3) return [...pts];
  const [a, b] = [pts[0]!, pts[pts.length - 1]!], [dx, dy] = [b[0] - a[0], b[1] - a[1]], len = Math.hypot(dx, dy);
  let [far, at] = [0, 0];
  for (let i = 1; i + 1 < pts.length; i++) {
    const [px, py] = [pts[i]![0] - a[0], pts[i]![1] - a[1]], d = len > 1e-9 ? Math.abs(px * dy - py * dx) / len : Math.hypot(px, py);
    if (d > far) [far, at] = [d, i];
  }
  return far <= slack ? [a, b] : [...thinned(pts.slice(0, at + 1)).slice(0, -1), ...thinned(pts.slice(at))];
}

/**
 * An outline extruded along `axis` from `from` to `to` (a slab: a guitar
 * body, a piano case). Any simple polygon, convex or not.
 */
export function prism(
  outline: readonly (readonly [number, number])[],
  axis: Axis,
  from: number,
  to: number,
  smooth = false,
): Face[] {
  const lo = outline.map((p) => lift(axis, p, from));
  const hi = outline.map((p) => lift(axis, p, to));
  const up = axisVec(axis, to > from ? 1 : -1);
  const id = ++surfaces;
  // Which way the outline winds, measured in 3D so every axis agrees.
  let wind = 0;
  for (let i = 0; i < lo.length; i++) {
    const a = lo[i], b = lo[(i + 1) % lo.length];
    wind += dot(cross(a, b), up);
  }
  const faces: Face[] = [
    { n: up, pts: wind > 0 ? hi : [...hi].reverse() },
    { n: scale(up, -1), pts: wind > 0 ? [...lo].reverse() : lo },
  ];
  for (let i = 0; i < lo.length; i++) {
    const j = (i + 1) % lo.length;
    const edge = sub(lo[j], lo[i]);
    if (Math.hypot(...edge) < 1e-9) continue;
    // Outward is to the right of the edge for a counter-clockwise outline.
    const out = norm(wind > 0 ? cross(edge, up) : cross(up, edge));
    faces.push({ n: out, pts: [lo[i], lo[j], hi[j], hi[i]], ...(smooth ? { strip: [id, i, lo.length] as const } : {}) });
  }
  return faces;
}

/**
 * A cylinder or frustum along `axis` through centre `c` (its position across
 * the axis, in the same (p, q) order as {@link prism}), radius `r0` at `from`
 * and `r1` at `to`.
 */
export function cylinder(
  axis: Axis,
  c: readonly [number, number],
  r0: number,
  r1: number,
  from: number,
  to: number,
  least = 6,
): Face[] {
  const n = sidesOf(Math.max(r0, r1), Math.min(least, 6));
  const ring = (r: number, at: number) =>
    Array.from({ length: n }, (_, i) => {
      const t = (i / n) * Math.PI * 2;
      return lift(axis, [c[0] + Math.cos(t) * r, c[1] + Math.sin(t) * r], at);
    });
  const lo = ring(r0, from), hi = ring(r1, to);
  const up = axisVec(axis, to > from ? 1 : -1), down = scale(up, -1);
  const faces: Face[] = [];
  if (r1 > 0) faces.push({ n: up, pts: orient(hi, up) });
  if (r0 > 0) faces.push({ n: down, pts: orient(lo, down) });
  const along = axisVec(axis, 1);
  const id = ++surfaces;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const quad = [lo[i], lo[j], hi[j], hi[i]];
    let nrm = norm(cross(sub(quad[1], quad[0]), sub(quad[3], quad[0])));
    const mid = centroid(quad);
    const radial = sub(mid, lift(axis, c, dot(mid, along)));
    if (dot(nrm, radial) < 0) nrm = scale(nrm, -1);
    faces.push({ n: nrm, pts: quad, strip: [id, i, n] });
  }
  return faces;
}

/**
 * A surface of revolution about `axis` through `c` (a bell, a crown, a drum
 * hoop, a tapering head joint): `profile` is `[radius, position along the
 * axis]` from one end to the other. Ends with a radius get caps. The ink
 * follows the outline only — the two ends, the silhouette, and the profile
 * points listed in `creases` (a sharp step, like a ring's edge).
 */
export function lathe(
  axis: Axis,
  c: readonly [number, number],
  profile: readonly (readonly [number, number])[],
  least = 6,
  creases: readonly number[] = [],
): Face[] {
  const n = sidesOf(Math.max(...profile.map(([r]) => r)), Math.min(least, 6));
  const rings = profile.map(([r, at]) => Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    return lift(axis, [c[0] + Math.cos(t) * r, c[1] + Math.sin(t) * r], at);
  }));
  const along = axisVec(axis, 1);
  const first = profile[0], last = profile[profile.length - 1];
  const up = axisVec(axis, last[1] >= first[1] ? 1 : -1), down = scale(up, -1);
  const faces: Face[] = [];
  if (last[0] > 0) faces.push({ n: up, pts: orient(rings[rings.length - 1], up) });
  if (first[0] > 0) faces.push({ n: down, pts: orient(rings[0], down) });
  for (let k = 0; k + 1 < rings.length; k++) {
    if (profile[k][0] === 0 && profile[k + 1][0] === 0) continue;
    const id = ++surfaces;
    const rims = (k === 0 || creases.includes(k) ? 1 : 0) | (k + 2 === rings.length || creases.includes(k + 1) ? 2 : 0);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const quad = [rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]];
      const mid = centroid(quad);
      const radial = sub(mid, lift(axis, c, dot(mid, along)));
      let nrm = norm(cross(sub(quad[1], quad[0]), sub(quad[3], quad[0])));
      if (!isFinite(nrm[0]) || Math.hypot(...cross(sub(quad[1], quad[0]), sub(quad[3], quad[0]))) < 1e-9) {
        nrm = norm(cross(sub(quad[2], quad[3]), sub(quad[0], quad[3])));
      }
      if (dot(nrm, radial) < 0) nrm = scale(nrm, -1);
      faces.push({ n: nrm, pts: quad, strip: [id, i, n, rims] });
    }
  }
  return faces;
}

/**
 * A tube between two points at any angle (a key rod, a bow's stick, a
 * lamp arm), radius `r0` at `a` and `r1` at `b`, capped at both ends.
 */
export function rod(a: Vec3, b: Vec3, r0: number, r1 = r0, least = 5): Face[] {
  const n = sidesOf(Math.max(r0, r1), Math.min(least, 5));
  const d = norm(sub(b, a));
  const u = norm(cross(d, Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  const v = cross(d, u);
  const ring = (p: Vec3, r: number) => Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2, cs = Math.cos(t) * r, sn = Math.sin(t) * r;
    return [p[0] + u[0] * cs + v[0] * sn, p[1] + u[1] * cs + v[1] * sn, p[2] + u[2] * cs + v[2] * sn] as Vec3;
  });
  const A = ring(a, r0), B = ring(b, r1), id = ++surfaces;
  const faces: Face[] = [];
  if (r1 > 0) faces.push({ n: d, pts: orient(B, d) });
  if (r0 > 0) faces.push({ n: scale(d, -1), pts: orient(A, scale(d, -1)) });
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const quad = [A[i], A[j], B[j], B[i]];
    const mid = centroid(quad);
    const axisPt = add(a, scale(d, dot(sub(mid, a), d)));
    let nrm = norm(cross(sub(quad[1], quad[0]), sub(quad[3], quad[0])));
    if (dot(nrm, sub(mid, axisPt)) < 0) nrm = scale(nrm, -1);
    faces.push({ n: nrm, pts: quad, strip: [id, i, n] });
  }
  return faces;
}

/** Order a ring so it winds counter-clockwise seen from the side `n` points to. */
function orient(pts: Vec3[], n: Vec3): Vec3[] {
  let w = 0;
  for (let i = 0; i < pts.length; i++) w += dot(cross(pts[i], pts[(i + 1) % pts.length]), n);
  return w >= 0 ? pts : [...pts].reverse();
}

/** A single flat polygon facing `n` (a rug, a panel). */
export function plate(pts: Vec3[], n: Vec3): Face[] {
  return [{ pts, n }];
}

/** Rotate points and normals by `deg` about `axis` through `pivot`. */
export function rotate(faces: Face[], axis: Axis, deg: number, pivot: Vec3): Face[] {
  const f = rotation(axis, deg, pivot);
  return faces.map((face) => ({ pts: face.pts.map(f.point), n: f.dir(face.n), strip: face.strip }));
}

export function rotation(axis: Axis, deg: number, pivot: Vec3) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const dir = (v: Vec3): Vec3 => {
    const x = v[0], y = v[1], z = v[2];
    if (axis === "x") return [x, y * c - z * s, y * s + z * c];
    if (axis === "y") return [x * c + z * s, y, -x * s + z * c];
    return [x * c - y * s, x * s + y * c, z];
  };
  return { dir, point: (p: Vec3): Vec3 => add(dir(sub(p, pivot)), pivot) };
}

// -----------------------------------------------------------------------------
// Parts
// -----------------------------------------------------------------------------

export interface PartOptions {
  key?: string;
  /** A note for whoever reads the figure; nothing is drawn or chosen by it. */
  cls?: string;
  decals?: Decal[];
  strokes?: Stroke[];
  limb?: string;
}

export function part(mat: string, faces: Face[], opts: PartOptions = {}): Part {
  const pts: Vec3[] = [];
  for (const f of faces) for (const p of f.pts) pts.push(p);
  for (const s of opts.strokes ?? []) pts.push(...s.pts);
  for (const d of opts.decals ?? []) pts.push(...decalCorners(d));
  return {
    mat,
    faces,
    decals: opts.decals ?? [],
    strokes: opts.strokes ?? [],
    box: bounds(pts),
    ...(opts.key ? { key: opts.key } : {}),
    ...(opts.limb ? { limb: opts.limb } : {}),
  };
}

export function bounds(pts: readonly Vec3[]): Box3 {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const p of pts) {
    const x = p[0], y = p[1], z = p[2];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  return { min: [x0, y0, z0], max: [x1, y1, z1] };
}

export function unionBox(boxes: readonly Box3[]): Box3 {
  return bounds(boxes.flatMap((b) => [b.min, b.max]));
}

/** A decal on the plane through `o` spanned by `u` (picture x) and `v` (picture y, "down"). */
export const decal = (o: Vec3, u: Vec3, v: Vec3, svg: string, rect?: Decal["rect"]): Decal =>
  rect ? { o, u, v, svg, rect } : { o, u, v, svg };

/** A decal's covered corners in 3D (just its origin when it declares no rect). */
export function decalCorners(d: Decal): Vec3[] {
  if (!d.rect) return [d.o];
  const [x0, y0, x1, y1] = d.rect;
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([a, b]) => add(d.o, add(scale(d.u, a), scale(d.v, b))));
}

/** Move parts by (dx, dy, dz): faces, strokes, decals and boxes. */
export function translate(parts: Part[], d: Vec3): Part[] {
  const t = (p: Vec3) => add(p, d);
  return parts.map((p) => ({
    ...p,
    faces: p.faces.map((f) => ({ pts: f.pts.map(t), n: f.n, strip: f.strip })),
    strokes: p.strokes.map((s) => ({ cls: s.cls, pts: s.pts.map(t) })),
    decals: p.decals.map((dc) => ({ ...dc, o: t(dc.o) })),
    box: { min: t(p.box.min), max: t(p.box.max) },
  }));
}
