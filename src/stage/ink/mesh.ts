/**
 * @file A figure's solids as what the ink renderer (`ink.ts`) draws: triangles that hide
 * what is behind them, and the edges where form may end. Whether an edge is a line is
 * decided for each picture, by the two faces that meet in it and where the eye is.
 *
 * Figures are drawn in a left-handed frame (x right, y toward the viewer, z up). Here and in
 * space y is turned round, so that a pose is a rotation: x right, y away, z up, in centimetres.
 */
import { atOnce } from "../pace";
import { add, cross, dot, norm, scale, sub, type Decal, type Face, type Part, type Vec3 } from "../solids";
import { outermost } from "./space";

/** The inks: paper, varnished wood, what is really dark, what lies open; then lines from strong to faint, those on what is dark, and those of what only stands there; last a bow's hair, and its lines. */
export const INKS = ["paper", "wood", "dark", "open", "hi", "mid", "lo", "faint", "vein", "still", "stick", "red", "hair", "bow"] as const;
export type Ink = (typeof INKS)[number];
const ink = (name: Ink) => INKS.indexOf(name);

/** What a line is. An edge of a curved surface is one only as an outline. */
export const CREASE = 0, SMOOTH = 1, FLAT = 2, STRING = 3;

export interface Mesh {
  parts: readonly Part[];
  /** Each vertex: position (3 × f32), normal (3 × i8) and lift, part (u16), ink (u8), and whether its part is closed (u8): then one never sees a triangle of it that turns away. */
  fill: ArrayBuffer;
  /** Three of them for each triangle, counterclockwise as seen from outside, those of the largest parts first. */
  index: Uint32Array;
  /** How many of `index`, and of the lines, are worth drawing where a pixel is this many centimetres. */
  worth(cm: number): { corners: number; lines: number };
  /** Each edge: two ends (6 × f32), two normals (i8 × 3) with kind and weight, part (u16), room (u16), ink, two places along a string. */
  line: ArrayBuffer;
  lines: number;
  /** Corners that hold the whole figure, for framing it: the outermost. */
  hull: Vec3[];
}
/** Centimetres in a pixel from which on no more lines are left out, and so many are always drawn: whoever is thin everywhere, like a flute or a tin whistle, would lose all of them at once. */
const FURTHEST = 2.4, FEW = 600;
export const FILL_STRIDE = 20, LINE_STRIDE = 40;

/** What one has to see fly: dark on paper, and in the dark as light as the wood it is made of. A bow's stick is no ebony, only its frog is. */
const STICK = new Set(["hickory", "yarn", "pernambuco"]);
const DARK = new Set(["lacquer", "ebony", "felt", "seat", "screen", "hollow"]);
/** Furniture is there, and says little. */
const QUIET = new Set(["cushion", "steel", "page"]);
const WOOD = new Set(["wood", "spruce", "maple", "rosewood", "plate"]);
/**
 * A bow's hair is white beside its stick, which covers most of it: a line on either would lie on what is left. So these lines go
 * altogether where there is no room for them, and that is half the hair's width, which is that of the box along the strings.
 */
const BOW = new Set(["hair", "pernambuco"]);
/** Which ink a part's faces have. */
export const toneOf = (part: Part): number => ink(part.mat === "hair" ? "hair" : STICK.has(part.mat) ? "stick" : DARK.has(part.mat) ? "dark" : WOOD.has(part.mat) ? "wood" : "paper");
/** Faces that meet at less than this are one surface. */
const SOFT = Math.cos((32 * Math.PI) / 180);

/** Line art: what is filled, what is drawn, and how strong (in hundredths of a pixel). */
const STYLES: Record<string, { fill?: Ink; line?: Ink; w?: number; /** Of a stroke: how far it is to the next (cm). */ room?: number }> = {
  purfling: { line: "lo", w: 60 }, fdot: { fill: "dark" }, fhole: { line: "mid", w: 90 }, inlay: { fill: "faint" }, tape: { line: "lo", w: 70 },
  ring: { line: "mid", w: 70 }, rosette: { line: "mid", w: 60 }, hole: { fill: "dark" }, tonehole: { fill: "dark" }, cuphole: { fill: "dark" }, mouth: { fill: "dark" },
  fret: { line: "lo", w: 80 }, "kd-ring": { line: "mid", w: 70 }, "kd-patch": { line: "lo", w: 60 }, "kd-groove": { line: "faint", w: 50 }, "kd-welt": { line: "lo", w: 60 },
  "gp-open": { fill: "open", line: "lo", w: 50 }, "gp-hole": { fill: "open", line: "mid", w: 50 }, "gp-bolt": { fill: "mid" }, "gp-hitch": { fill: "mid" }, "gp-pin": { fill: "mid" },
  "gp-bridge": { line: "mid", w: 120 }, "gp-trim": { line: "lo", w: 50 }, "gp-lock": { fill: "open", line: "mid", w: 50 }, "gp-damp": { fill: "dark" },
  "gp-str": { line: "lo", w: 35 }, "gp-wire": { line: "still", w: 70 }, "gp-bass": { line: "mid", w: 60 },
  "sk-slot": { fill: "dark" }, "sk-tick": { line: "hi", w: 70 }, "sk-led": { fill: "faint" },
  "fl-point": { fill: "wood", line: "mid", w: 50 }, "fl-bore": { fill: "dark" }, "fl-edge": { line: "faint", w: 50 },
  "clar-rim": { line: "lo", w: 70 }, "clar-top": { line: "mid", w: 50 }, "clar-edge": { line: "mid", w: 50 },
  "g-bind": { line: "lo", w: 50 }, "g-tick": { line: "lo", w: 40 }, "g-tile": { fill: "open", line: "lo", w: 40 }, "g-screw": { fill: "paper", line: "mid", w: 50 },
  "bow-stick": { line: "stick", w: 100 }, "bow-hair": { line: "hair", w: 140 },
  "g-pole": { fill: "open", line: "hi", w: 45 }, "g-dot": { fill: "dark" }, "g-hole": { fill: "dark" }, "g-slot": { fill: "dark", line: "mid", w: 40 }, "g-edge": { line: "mid", w: 50 }, "g-knot": { line: "mid", w: 90 },
  tine: { line: "mid", w: 80, room: 0.9 },
  "mb-cord": { line: "mid", w: 60 }, "mb-bolt": { fill: "open", line: "mid", w: 50 }, "mb-mouth": { fill: "dark", line: "mid", w: 40 }, "mb-hole": { fill: "dark" }, "mb-seam": { line: "lo", w: 50 },
  // Strings; `w` is beyond their gauge. Those close together over a board let one see it from afar, black or light.
  c: { line: "red" }, f: { line: "hi" }, gut: { line: "lo", w: 0 }, "g-gut": { line: "lo", w: 0, room: 1.2 }, "g-steel": { line: "mid", w: 0, room: 1.2 }, "g-heavy": { line: "lo", room: 1.2 },
  "wh-bore": { fill: "dark" }, "wh-ramp": { fill: "open", line: "mid", w: 50 }, "wh-flue": { line: "faint", w: 70 }, "wh-blade": { line: "hi", w: 80 },
};

const flip = (p: Vec3): Vec3 => [p[0], -p[1], p[2]];
const longer = (a: Int32Array, n: number) => { const b = new Int32Array(n).fill(-1); b.set(a); return b; };
/** Numbers places from 0: what is closer than a hundredth of a millimetre is the same. */
class Spots {
  private table = new Int32Array(1 << 12).fill(-1);
  private at = new Int32Array(3 << 11);
  count = 0;
  /** For each: the last of its vertices, of the corners of faces and of the edges that begin there, whoever numbers those (-1: none). */
  vertex = new Int32Array(1 << 11).fill(-1); corner = this.vertex.slice(); edge = this.vertex.slice();
  of(p: Vec3): number {
    const x = Math.round(p[0] * 1000), y = Math.round(p[1] * 1000), z = Math.round(p[2] * 1000), { at } = this;
    let h = this.hash(x, y, z);
    for (let i; (i = this.table[h]!) >= 0; h = (h + 1) & (this.table.length - 1)) if (at[i * 3] === x && at[i * 3 + 1] === y && at[i * 3 + 2] === z) return i;
    if ((this.count + 1) * 2 > this.table.length) { this.grow(); return this.of(p); }
    at[this.count * 3] = x; at[this.count * 3 + 1] = y; at[this.count * 3 + 2] = z; this.table[h] = this.count;
    return this.count++;
  }
  private hash(x: number, y: number, z: number): number { const h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791); return (h ^ (h >>> 13)) & (this.table.length - 1); }
  private grow(): void {
    const { count } = this, n = this.table.length * 2, at = (this.at = longer(this.at, (n / 2) * 3));
    this.table = new Int32Array(n).fill(-1);
    [this.vertex, this.corner, this.edge] = [longer(this.vertex, n / 2), longer(this.corner, n / 2), longer(this.edge, n / 2)];
    for (let i = 0; i < count; i++) { let h = this.hash(at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!); while (this.table[h]! >= 0) h = (h + 1) & (n - 1); this.table[h] = i; }
  }
}

/** Rows of so many bytes, as many as come. */
class Rows {
  count = 0;
  f32!: Float32Array; u32!: Uint32Array; u16!: Uint16Array; i8!: Int8Array; u8!: Uint8Array;
  constructor(private readonly stride: number) { this.over(new ArrayBuffer(stride << 12)); }
  private over(b: ArrayBuffer): void { this.f32 = new Float32Array(b); this.u32 = new Uint32Array(b); this.u16 = new Uint16Array(b); this.i8 = new Int8Array(b); this.u8 = new Uint8Array(b); }
  /** The next one: at which byte it begins. */
  next(): number {
    const at = this.count++ * this.stride, { u8 } = this;
    if (at + this.stride > u8.length) { this.over(new ArrayBuffer(u8.length * 2)); this.u8.set(u8); }
    return at;
  }
  point(at: number, p: Vec3): void { const { f32 } = this, i = at >> 2; f32[i] = p[0]; f32[i + 1] = p[1]; f32[i + 2] = p[2]; }
  normal(at: number, n: Vec3, w: number): void { const { i8 } = this; i8[at] = small(n[0]); i8[at + 1] = small(n[1]); i8[at + 2] = small(n[2]); i8[at + 3] = w; }
}
const small = (v: number) => Math.round(Math.max(-1, Math.min(1, v)) * 127);

/** So many corners are made between two rests: a fraction of a millisecond. */
const SOME = 1_500;
export const meshOf = (parts: readonly Part[]): Mesh => atOnce(meshing(parts));
/** The same, a few parts at a time: who goes on with this may do something else in between. */
export function* meshing(parts: readonly Part[]): Generator<void, Mesh> {
  const fill = new Rows(FILL_STRIDE), line = new Rows(LINE_STRIDE), hull: Vec3[] = [], spots = new Spots(), corners: number[] = [], sizes: { size: number; from: number; to: number }[] = [], rooms: number[] = [];
  /** What each vertex has beside its place, and the one before it that has the same. */
  const kinds: number[] = [], before: number[] = [];
  let mine = 0;
  const vertex: PutVertex = (p, spot, n, lift, part, tone, closed) => {
    const kind = ((((Math.round(n[0] * 64) + 64) << 8 | (Math.round(n[1] * 64) + 64)) << 8 | (Math.round(n[2] * 64) + 64)) << 1 | lift) << 4 | tone;
    // Those of the parts before this one are not meant.
    for (let i = spots.vertex[spot]!; i >= mine; i = before[i]!) if (kinds[i] === kind) { corners.push(i); return; }
    const i = fill.count, at = fill.next();
    fill.point(at, p); fill.normal(at + 12, n, lift); fill.u16[(at + 16) >> 1] = part; fill.u8[at + 18] = tone; fill.u8[at + 19] = Number(closed);
    kinds.push(kind); before.push(spots.vertex[spot]!); spots.vertex[spot] = i; corners.push(i);
  };
  /** `room`: how far it is to the next line, so that a line which would only make a blot can stay away. */
  const edge: PutEdge = (a, b, n0, n1, kind, weight, part, room, tone, t0 = 0, t1 = 0, keep = room) => {
    rooms.push(kind === STRING ? 1e3 : keep);
    const at = line.next();
    line.point(at, a); line.point(at + 12, b); line.normal(at + 24, n0, kind); line.normal(at + 28, n1, Math.min(127, weight / 2));
    line.u16[(at + 32) >> 1] = part; line.u16[(at + 34) >> 1] = Math.round(Math.min(650, room) * 100); line.u8[at + 36] = tone; line.u8[at + 37] = Math.min(255, t0); line.u8[at + 38] = Math.min(255, t1);
  };

  let rested = 0;
  for (const [index, part] of parts.entries()) {
    if (corners.length >= rested + SOME) { rested = corners.length; yield; }
    mine = fill.count;
    const from = corners.length, { min, max } = part.box, w = max[0] - min[0], d = max[1] - min[1], h = max[2] - min[2], middling = Math.max(Math.min(w, d), Math.min(Math.max(w, d), h));
    const dark = DARK.has(part.mat) || STICK.has(part.mat);
    const tone = toneOf(part);
    const faces = part.mat === "cell" ? [] : part.faces.map((f): Side => { const pts = f.pts.map(flip); return { pts, n: flip(f.n), strip: f.strip, around: around(pts) }; });
    // What is seen through a hole in a surface is drawn on it.
    if (part.mat === "hollow") for (const f of faces) for (const i of triangles(f.pts, f.n)) vertex(f.pts[i]!, spots.of(f.pts[i]!), f.n, 1, index, tone, false);
    else solid(faces, index, tone, dark, QUIET.has(part.mat), Math.max(0.02, middling, Math.max(w, d, h) * 0.06), vertex, edge, spots, BOW.has(part.mat) ? h / 2 : 0);
    sizes.push({ size: Math.max(middling, Math.max(w, d, h) * 0.04), from, to: corners.length });
    for (const stroke of part.strokes) {
      const pts = stroke.pts.map(flip), [name = "", gauge = "", heavy] = stroke.cls.split(" ");
      if (name === "wire") string(pts, index, 60 + 14 * (3 - Math.min(3, Number(gauge.slice(1)))) + (heavy ? STYLES[heavy]?.w ?? 50 : 0), edge, STYLES[heavy!]);
      else {
        const { line: tone = "mid", w = 60, room = name === "gp-str" || name === "gp-bass" ? 1.5 : 6 } = STYLES[name] ?? {};
        for (let i = 0; i + 1 < pts.length; i++) edge(pts[i]!, pts[i + 1]!, [0, 0, 1], [0, 0, 1], STRING, w, index, room, ink(tone));
      }
    }
    for (const d of part.decals) { const from = corners.length; art(d, index, vertex, edge, spots); sizes.push({ size: Math.min(middling || 1, 1), from, to: corners.length }); }
    if (part.mat !== "cell") for (let k = 0; k < 8; k++) hull.push([(k & 4 ? max : min)[0], -(k & 2 ? max : min)[1], (k & 1 ? max : min)[2]]);
  }
  // What is large comes first: from far away the rest need not be drawn at all.
  sizes.sort((a, b) => b.size - a.size);
  const index = new Uint32Array(corners.length), upTo: number[] = [];
  let at = 0;
  for (const { from, to } of sizes) { for (let i = from; i < to; i++) index[at++] = corners[i]!; upTo.push(at); }
  // Lines with the most room first. Which one it is goes with its number: numbers are sorted by themselves much faster than by a function.
  const MANY = 2 ** 21, WIDE = LINE_STRIDE / 4, order = new Float64Array(rooms.length), sorted = new Uint32Array(order.length * WIDE), falling = new Float64Array(order.length), large = sizes.map((s) => s.size), { u32 } = line;
  for (let i = 0; i < order.length; i++) order[i] = Math.round((1e3 - rooms[i]!) * 1e5) * MANY + i;
  order.sort();
  for (let i = 0, at = 0; i < order.length; i++) { const from = order[i]! % MANY; falling[i] = rooms[from]!; for (let k = from * WIDE; k < (from + 1) * WIDE; k++) sorted[at++] = u32[k]!; }
  return {
    parts, fill: fill.u8.buffer.slice(0, fill.count * FILL_STRIDE) as ArrayBuffer, index, line: sorted.buffer, lines: order.length, hull: outermost(hull),
    worth: worthOf(upTo, large, falling),
  };
}
/** Made out here, or it would hold all that the solid was built from for as long as the solid lives. */
const worthOf = (upTo: number[], large: ArrayLike<number>, falling: ArrayLike<number>): Mesh["worth"] => (cm) => ({ corners: upTo[firstBelow(large, cm * 0.4) - 1] ?? 0, lines: Math.max(Math.min(FEW, falling.length), firstBelow(falling, Math.min(cm, FURTHEST) * 1.1)) });
/** How many of these falling numbers are at least `least`. */
function firstBelow(falling: ArrayLike<number>, least: number): number {
  let [lo, hi] = [0, falling.length];
  while (lo < hi) { const m = (lo + hi) >> 1; if (falling[m]! >= least) lo = m + 1; else hi = m; }
  return lo;
}

type PutVertex = (p: Vec3, spot: number, n: Vec3, lift: number, part: number, tone: number, closed: boolean) => void;
type PutEdge = (a: Vec3, b: Vec3, n0: Vec3, n1: Vec3, kind: number, weight: number, part: number, room: number, tone: number, t0?: number, t1?: number, keep?: number) => void;

/** A face as it is in space, and its area. */
interface Side { pts: Vec3[]; n: Vec3; strip: Face["strip"]; around: Vec3 }
/** Where two of them meet, or one ends: at whose point it begins, and to which place it goes. */
interface Edge { f: Side; g: Side | null; i: number; there: number; turns: number; before: number }

function solid(faces: readonly Side[], part: number, tone: number, dark: boolean, quiet: boolean, size: number, vertex: PutVertex, edge: PutEdge, spots: Spots, bow: number): void {
  // Which faces meet in a corner, and which in an edge.
  const keys = faces.map((f) => { const mine: number[] = []; for (const p of f.pts) { const k = spots.of(p); spots.corner[k] = spots.edge[k] = -1; mine.push(k); } return mine; }), pieces = faces.map((f) => triangles(f.pts, f.n));
  const corners: Side[] = [], before: number[] = [], edges: Edge[] = [];
  let holds = 0;
  faces.forEach((f, k) => {
    const { pts } = f, mine = keys[k]!, n = pts.length;
    // Which way round it is written, seen from outside.
    const way = dot(f.around, f.n) > 0 ? 1 : -1;
    for (let t = 0, piece = pieces[k]!; t < piece.length; t += 3) { const a = pts[piece[t]!]!, b = pts[piece[t + 1]!]!, c = pts[piece[t + 2]!]!; holds += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]); }
    for (let i = 0; i < n; i++) {
      const p = mine[i]!, q = mine[i + 1 < n ? i + 1 : 0]!, here = p < q ? p : q, there = p < q ? q : p, turns = p < q ? way : -way;
      corners.push(f); before.push(spots.corner[p]!); spots.corner[p] = corners.length - 1;
      if (p === q) continue;
      let e = spots.edge[here]!;
      while (e >= 0 && edges[e]!.there !== there) e = edges[e]!.before;
      if (e < 0) { edges.push({ f, g: null, i, there, turns, before: spots.edge[here]! }); spots.edge[here] = edges.length - 1; }
      else { edges[e]!.g ??= f; edges[e]!.turns += turns; }
    }
  });
  // Closed: whoever goes through an edge one way is met there by somebody who goes the other; and it is the outside that they look to.
  const closed = holds > 0 && edges.every((e) => e.turns === 0);
  faces.forEach((f, k) => {
    const mine = keys[k]!, normals = !f.strip ? null : mine.map((spot): Vec3 => {
      let [x, y, z] = [0, 0, 0];
      for (let c = spots.corner[spot]!; c >= 0; c = before[c]!) { const g = corners[c]!; if (oneSurface(f, g)) { x += g.n[0]; y += g.n[1]; z += g.n[2]; } }
      const long = Math.sqrt(x * x + y * y + z * z);
      return long > 0.2 ? [x / long, y / long, z / long] : f.n;
    });
    for (const i of pieces[k]!) vertex(f.pts[i]!, mine[i]!, normals ? normals[i]! : f.n, 0, part, tone, closed);
  });
  for (const { f, g, i } of edges) {
    // Where a carved surface ends, something else begins, which has the line.
    if (!g && f.strip?.[3] === 0) continue;
    const a = f.pts[i]!, b = f.pts[i + 1 < f.pts.length ? i + 1 : 0]!, kind = g && oneSurface(f, g) ? SMOOTH : CREASE;
    if (kind === SMOOTH && dot(f.n, g!.n) > 0.99999) continue;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), next = ({ strip, around }: Side) => (strip ? 100 : Math.hypot(around[0], around[1], around[2]) / 2 / len);
    const room = bow || Math.min(size, next(f), g ? next(g) : Infinity);
    // The edge of a board is its outline, however thin the board is: such a line stays as long as there is room on one side of it.
    const keep = !bow && kind === CREASE && g && !f.strip && !g.strip ? Math.min(size, Math.max(next(f), next(g))) : room;
    edge(a, b, f.n, g ? g.n : scale(f.n, -1), kind, 100, part, room, ink(bow && !(dark && kind === CREASE) ? "bow" : dark ? "vein" : quiet ? "still" : "mid"), 0, 0, keep);
  }
}
const oneSurface = (f: Side, g: Side) => f === g || (f.strip && g.strip ? f.strip[0] === g.strip[0] || dot(f.n, g.n) > SOFT : dot(f.n, g.n) > 0.9995);

/** A flat polygon's area, twice, as an arrow to where one sees it go round counterclockwise. */
function around(pts: readonly Vec3[]): Vec3 {
  const o = pts[0]!;
  let [x, y, z] = [0, 0, 0];
  for (let i = 1; i + 1 < pts.length; i++) {
    const p = pts[i]!, q = pts[i + 1]!, ax = p[0] - o[0], ay = p[1] - o[1], az = p[2] - o[2], bx = q[0] - o[0], by = q[1] - o[1], bz = q[2] - o[2];
    x += ay * bz - az * by; y += az * bx - ax * bz; z += ax * by - ay * bx;
  }
  return [x, y, z];
}

/** A string: many short pieces between nut and bridge, so that it can swell where it rings. */
function string(pts: Vec3[], part: number, weight: number, edge: PutEdge, { line: tone = "mid", room = 3 }: { line?: Ink; room?: number } = {}): void {
  const front: Vec3 = [0, -1, 0];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i]!, pts[i + 1]!], rings = i === 1, n = rings ? 24 : 1;
    const at = (k: number): Vec3 => add(a, scale(sub(b, a), k / n));
    for (let k = 0; k < n; k++) edge(at(k), at(k + 1), front, front, STRING, weight, part, room, ink(tone), rings ? Math.round((k / n) * 255) : 0, rings ? Math.round(((k + 1) / n) * 255) : 0);
  }
}

/** Its triangles, counterclockwise as seen from where `n` points to: three of its corners each, one after another. */
export function triangles(pts: readonly Vec3[], n: Vec3): number[] {
  // In the plane it lies in, as seen from there.
  const drop = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2;
  const u = drop === 0 ? 1 : 0, v = drop === 2 ? 1 : 2, asIs = n[drop] > 0 === (drop !== 1), many = pts.length, out: number[] = [];
  const cutOut = (a: number, b: number, c: number) => { if (asIs) out.push(a, b, c); else out.push(a, c, b); };
  const turn = (a: number, b: number, c: number) => { const p = pts[a]!, q = pts[b]!, r = pts[c]!; return (q[u] - p[u]) * (r[v] - p[v]) - (q[v] - p[v]) * (r[u] - p[u]); };
  let wind = 0;
  for (let i = 0; i < many; i++) { const p = pts[i]!, q = pts[i + 1 < many ? i + 1 : 0]!; wind += p[u] * q[v] - q[u] * p[v]; }
  // Which corner comes at a place, going round the way that is counterclockwise there.
  const at = wind < 0 ? (i: number) => many - 1 - i : (i: number) => i, last = at(many - 1);
  // Where every corner sticks out, as almost always, any will do: all from the last one.
  let round = true;
  if (many > 3) for (let i = 0; i < many && round; i++) round = turn(at(i ? i - 1 : many - 1), at(i), at(i + 1 < many ? i + 1 : 0)) > 1e-12;
  if (round) { for (let i = 0; i + 2 < many; i++) cutOut(last, at(i), at(i + 1)); return out; }
  // Ear clipping.
  let left = pts.map((_, i) => at(i));
  while (left.length > 3) {
    let cut = -1;
    for (let i = 0; i < left.length && cut < 0; i++) {
      const a = left[(i + left.length - 1) % left.length]!, b = left[i]!, c = left[(i + 1) % left.length]!;
      if (turn(a, b, c) <= 1e-12) continue;
      if (left.every((p) => p === a || p === b || p === c || turn(a, b, p) < -1e-12 || turn(b, c, p) < -1e-12 || turn(c, a, p) < -1e-12)) cut = i;
    }
    // Nothing but slivers left.
    if (cut < 0) cut = left.findIndex((_, i) => Math.abs(turn(left[(i + left.length - 1) % left.length]!, left[i]!, left[(i + 1) % left.length]!)) < 1e-9);
    if (cut < 0) cut = 0;
    cutOut(left[(cut + left.length - 1) % left.length]!, left[cut]!, left[(cut + 1) % left.length]!);
    left = left.filter((_, i) => i !== cut);
  }
  cutOut(left[0]!, left[1]!, left[2]!);
  return out;
}

// -----------------------------------------------------------------------------
// Line art on a plane
// -----------------------------------------------------------------------------

type P2 = [number, number];
interface Shape { cls: string; pts: P2[]; closed: boolean }

function art(d: Decal, part: number, vertex: PutVertex, edge: PutEdge, spots: Spots): void {
  const n = flip(norm(cross(d.u, d.v)));
  const at = ([x, y]: P2): Vec3 => add(flip(add(d.o, add(scale(d.u, x), scale(d.v, y)))), scale(n, 0.02));
  for (const { cls, pts, closed } of shapesOf(d.svg)) {
    const style = STYLES[cls.split(" ")[0]!];
    if (!style || pts.length < 2) continue;
    const placed = pts.map(at);
    if (style.fill && pts.length > 2) for (const i of triangles(placed, n)) vertex(placed[i]!, spots.of(placed[i]!), n, 1, part, ink(style.fill), false);
    if (style.line) {
      const [xs, ys] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
      const room = Math.max(0.3, Math.min(6, Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 3));
      for (let i = 0; i + (closed ? 0 : 1) < placed.length; i++) edge(placed[i]!, placed[(i + 1) % placed.length]!, n, n, FLAT, style.w ?? 60, part, room, ink(style.line));
    }
  }
}

/** The little SVG that figures write their line art in. */
export function shapesOf(svg: string): Shape[] {
  const out: Shape[] = [], moves: [x: number, y: number, side: number][] = [[0, 0, 1]];
  for (const [, close, tag, text] of svg.matchAll(/<(\/?)(\w+)([^>]*)>/g)) {
    if (tag === "g") {
      if (close) moves.pop();
      else { const [, x = "0", y = "0"] = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(text!) ?? []; const [ox, oy, side] = moves.at(-1)!; moves.push([ox + side * Number(x), oy + Number(y), text!.includes("scale(-1") ? -side : side]); }
      continue;
    }
    if (close) continue;
    const word = (k: string) => new RegExp(`\\s${k}="([^"]*)"`).exec(text!)?.[1] ?? "", num = (k: string) => Number(word(k) || 0);
    const [ox, oy, side] = moves.at(-1)!, cls = word("class"), put = (pts: P2[], closed: boolean) => out.push({ cls, closed, pts: pts.map(([x, y]) => [side * x + ox, y + oy]) });
    const round = (cx: number, cy: number, rx: number, ry: number) => { const k = Math.max(10, Math.min(48, Math.round(12 * Math.sqrt(Math.max(rx, ry))))); put(Array.from({ length: k }, (_, i) => [cx + rx * Math.cos((2 * Math.PI * i) / k), cy + ry * Math.sin((2 * Math.PI * i) / k)]), true); };
    if (tag === "circle") round(num("cx"), num("cy"), num("r"), num("r"));
    else if (tag === "ellipse") round(num("cx"), num("cy"), num("rx"), num("ry"));
    else if (tag === "line") put([[num("x1"), num("y1")], [num("x2"), num("y2")]], false);
    else if (tag === "rect") { const [x, y, w, h] = [num("x"), num("y"), num("width"), num("height")]; put([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true); }
    else if (tag === "path") for (const { pts, closed } of outlines(word("d"))) put(pts, closed);
  }
  return out;
}

function outlines(d: string): { pts: P2[]; closed: boolean }[] {
  const out: { pts: P2[]; closed: boolean }[] = [];
  let now: { pts: P2[]; closed: boolean } | undefined, x = 0, y = 0;
  const to = (nx: number, ny: number) => { now!.pts.push([(x = nx), (y = ny)]); };
  for (const [, c, args] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const v = [...args!.matchAll(/-?\d*\.?\d+(?:e-?\d+)?/g)].map(Number);
    if (c === "M") { out.push((now = { pts: [], closed: false })); for (let i = 0; i < v.length; i += 2) to(v[i]!, v[i + 1]!); }
    else if (c === "L") for (let i = 0; i < v.length; i += 2) to(v[i]!, v[i + 1]!);
    else if (c === "H") to(v[0]!, y);
    else if (c === "V") to(x, v[0]!);
    else if (c === "Z") { if (now) now.closed = true; }
    else if (c === "C") for (let i = 0; i < v.length; i += 6) {
      const [x0, y0] = [x, y], [x1, y1, x2, y2, x3, y3] = v.slice(i, i + 6) as [number, number, number, number, number, number];
      for (let k = 1; k <= 8; k++) { const t = k / 8, s = 1 - t; to(s * s * s * x0 + 3 * s * s * t * x1 + 3 * s * t * t * x2 + t * t * t * x3, s * s * s * y0 + 3 * s * s * t * y1 + 3 * s * t * t * y2 + t * t * t * y3); }
    }
    else if (c === "A") for (let i = 0; i < v.length; i += 7) arc(v[i]!, v[i + 1]!, v[i + 3]! > 0, v[i + 4]! > 0, v[i + 5]!, v[i + 6]!);
  }
  return out;

  /** An arc that is not turned (none of ours is). */
  function arc(rx: number, ry: number, large: boolean, sweep: boolean, x1: number, y1: number): void {
    const [x0, y0] = [x, y], dx = (x0 - x1) / 2 / rx, dy = (y0 - y1) / 2 / ry, q = Math.max(1, Math.hypot(dx, dy));
    const [ax, ay] = [rx * q, ry * q], l = dx * dx + dy * dy, k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (q * q) / l - 1));
    const cx = (x0 + x1) / 2 + k * dy * rx, cy = (y0 + y1) / 2 - k * dx * ry;
    const from = Math.atan2((y0 - cy) / ay, (x0 - cx) / ax);
    let by = Math.atan2((y1 - cy) / ay, (x1 - cx) / ax) - from;
    if (sweep && by < 0) by += 2 * Math.PI;
    if (!sweep && by > 0) by -= 2 * Math.PI;
    for (let i = 1; i <= 12; i++) to(cx + ax * Math.cos(from + (by * i) / 12), cy + ay * Math.sin(from + (by * i) / 12));
  }
}
