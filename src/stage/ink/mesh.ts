/**
 * @file A figure's solids as what the ink renderer (`ink.ts`) draws: triangles that hide
 * what is behind them, and the edges where form may end. Whether an edge is a line is
 * decided for each picture, by the two faces that meet in it and where the eye is.
 *
 * Figures are drawn in a left-handed frame (x right, y toward the viewer, z up). Here and in
 * space y is turned round, so that a pose is a rotation: x right, y away, z up, in centimetres.
 */
import { add, cross, dot, norm, scale, sub, type Decal, type Face, type Part, type Vec3 } from "../solids";

/** The inks: paper, varnished wood, what is really dark, what lies open; then lines from strong to faint, those on what is dark, and those of what only stands there. */
export const INKS = ["paper", "wood", "dark", "open", "hi", "mid", "lo", "faint", "vein", "still", "stick", "red"] as const;
export type Ink = (typeof INKS)[number];
const ink = (name: Ink) => INKS.indexOf(name);

/** What a line is. An edge of a curved surface is one only as an outline. */
export const CREASE = 0, SMOOTH = 1, FLAT = 2, STRING = 3;

export interface Mesh {
  parts: readonly Part[];
  /** Each vertex: position (3 × f32), normal (3 × i8) and lift, part (u16), ink (u8), spare. */
  fill: ArrayBuffer;
  /** Three of them for each triangle, those of the largest parts first. */
  index: Uint32Array;
  /** How many of `index`, and of the lines, are worth drawing where a pixel is this many centimetres. */
  worth(cm: number): { corners: number; lines: number };
  /** Each edge: two ends (6 × f32), two normals (i8 × 3) with kind and weight, part (u16), room (u16), ink, two places along a string. */
  line: ArrayBuffer;
  lines: number;
  /** Corners that hold the whole figure, for framing it. */
  hull: Vec3[];
}
/** Centimetres in a pixel from which on no more lines are left out, and so many are always drawn: whoever is thin everywhere, like a flute or a tin whistle, would lose all of them at once. */
const FURTHEST = 2.4, FEW = 600;
export const FILL_STRIDE = 20, LINE_STRIDE = 40;

/** What one has to see fly: dark on paper, and in the dark as light as the wood it is made of. */
const STICK = new Set(["hickory", "yarn"]);
const DARK = new Set(["lacquer", "pernambuco", "ebony", "felt", "seat", "screen", "hollow"]);
/** Furniture is there, and says little. */
const QUIET = new Set(["cushion", "steel", "page"]);
const WOOD = new Set(["wood", "spruce", "maple", "rosewood"]);
/** Which ink a part's faces have. */
export const toneOf = (part: Part): number => ink(STICK.has(part.mat) ? "stick" : DARK.has(part.mat) ? "dark" : WOOD.has(part.mat) ? "wood" : "paper");
/** Faces that meet at less than this are one surface. */
const SOFT = Math.cos((32 * Math.PI) / 180);

/** Line art: what is filled, what is drawn, and how strong (in hundredths of a pixel). */
const STYLES: Record<string, { fill?: Ink; line?: Ink; w?: number }> = {
  purfling: { line: "lo", w: 60 }, fdot: { fill: "dark" }, fhole: { line: "mid", w: 90 }, inlay: { fill: "faint" }, tape: { line: "lo", w: 70 },
  ring: { line: "mid", w: 70 }, rosette: { line: "mid", w: 60 }, hole: { fill: "dark" }, tonehole: { fill: "dark" }, cuphole: { fill: "dark" }, mouth: { fill: "dark" },
  fret: { line: "lo", w: 80 }, "kd-ring": { line: "mid", w: 70 }, "kd-patch": { line: "lo", w: 60 }, "kd-groove": { line: "faint", w: 50 }, "kd-welt": { line: "lo", w: 60 },
  "gp-open": { fill: "open", line: "lo", w: 50 }, "gp-hole": { fill: "open", line: "mid", w: 50 }, "gp-bolt": { fill: "mid" }, "gp-hitch": { fill: "mid" }, "gp-pin": { fill: "mid" },
  "gp-bridge": { line: "mid", w: 120 }, "gp-trim": { line: "lo", w: 50 }, "gp-lock": { fill: "open", line: "mid", w: 50 }, "gp-damp": { fill: "dark" },
  "gp-str": { line: "lo", w: 35 }, "gp-bass": { line: "mid", w: 60 },
  "sk-slot": { fill: "dark" }, "sk-tick": { line: "hi", w: 70 }, "sk-led": { fill: "faint" },
  "fl-point": { fill: "wood", line: "mid", w: 50 }, "fl-bore": { fill: "dark" }, "fl-edge": { line: "faint", w: 50 },
  "clar-rim": { line: "lo", w: 70 }, "clar-top": { line: "mid", w: 50 }, "clar-edge": { line: "mid", w: 50 },
  "g-bind": { line: "lo", w: 50 }, "g-tick": { line: "lo", w: 40 }, "g-tile": { fill: "open", line: "lo", w: 40 }, "g-screw": { fill: "paper", line: "mid", w: 50 },
  "g-pole": { fill: "open", line: "hi", w: 45 }, "g-dot": { fill: "dark" }, "g-hole": { fill: "dark" }, "g-slot": { fill: "dark", line: "mid", w: 40 }, "g-edge": { line: "mid", w: 50 }, "g-knot": { line: "mid", w: 90 },
  "mb-cord": { line: "mid", w: 60 }, "mb-bolt": { fill: "open", line: "mid", w: 50 }, "mb-mouth": { fill: "dark", line: "mid", w: 40 }, "mb-hole": { fill: "dark" }, "mb-seam": { line: "lo", w: 50 },
  c: { line: "red" }, f: { line: "hi" }, gut: { line: "lo" },
  "wh-bore": { fill: "dark" }, "wh-ramp": { fill: "open", line: "mid", w: 50 }, "wh-flue": { line: "faint", w: 70 }, "wh-blade": { line: "hi", w: 80 },
};

const flip = ([x, y, z]: Vec3): Vec3 => [x, -y, z];
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
/** Numbers places from 0: what is closer than a hundredth of a millimetre is the same. */
class Spots {
  private table = new Int32Array(1 << 12).fill(-1);
  private at = new Int32Array(3 << 11);
  count = 0;
  of(p: Vec3): number {
    const x = Math.round(p[0] * 1000), y = Math.round(p[1] * 1000), z = Math.round(p[2] * 1000), { at } = this;
    let h = this.hash(x, y, z);
    for (let i; (i = this.table[h]!) >= 0; h = (h + 1) & (this.table.length - 1)) if (at[i * 3] === x && at[i * 3 + 1] === y && at[i * 3 + 2] === z) return i;
    if ((this.count + 1) * 2 > this.table.length) { this.grow(); return this.of(p); }
    this.at.set([x, y, z], this.count * 3); this.table[h] = this.count;
    return this.count++;
  }
  private hash(x: number, y: number, z: number): number { const h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791); return (h ^ (h >>> 13)) & (this.table.length - 1); }
  private grow(): void {
    const { at, count } = this, n = this.table.length * 2;
    this.table = new Int32Array(n).fill(-1); this.at = new Int32Array((n / 2) * 3); this.at.set(at.subarray(0, count * 3));
    for (let i = 0; i < count; i++) { let h = this.hash(at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!); while (this.table[h]! >= 0) h = (h + 1) & (n - 1); this.table[h] = i; }
  }
}

/** Bytes that grow. */
class Bytes {
  private view = new DataView(new ArrayBuffer(1 << 16));
  at = 0;
  private room(n: number): void {
    if (this.at + n <= this.view.byteLength) return;
    const next = new DataView(new ArrayBuffer(Math.max(this.view.byteLength * 2, this.at + n)));
    new Uint8Array(next.buffer).set(new Uint8Array(this.view.buffer, 0, this.at));
    this.view = next;
  }
  point(p: Vec3): void {
    this.room(12);
    for (const v of p) { f32[0] = v; this.view.setUint32(this.at, u32[0]!, true); this.at += 4; }
  }
  normal(n: Vec3, w: number): void {
    this.room(4);
    for (const v of n) this.view.setInt8(this.at++, Math.round(Math.max(-1, Math.min(1, v)) * 127));
    this.view.setInt8(this.at++, w);
  }
  shorts(...vs: number[]): void { this.room(vs.length * 2); for (const v of vs) { this.view.setUint16(this.at, Math.min(65535, v), true); this.at += 2; } }
  bytes(...vs: number[]): void { this.room(vs.length); for (const v of vs) this.view.setUint8(this.at++, Math.min(255, v)); }
  done(): ArrayBuffer { return this.view.buffer.slice(0, this.at) as ArrayBuffer; }
}

export function meshOf(parts: readonly Part[]): Mesh {
  const fill = new Bytes(), line = new Bytes(), hull: Vec3[] = [];
  const known = new Map<number, number>(), spots = new Spots(), corners: number[] = [], sizes: { size: number; from: number; to: number }[] = [], rooms: number[] = [];
  let made = 0;
  const vertex = (p: Vec3, n: Vec3, lift: number, part: number, tone: number) => {
    // Which part it is needs no place in the key: they come one after another.
    const key = ((((spots.of(p) * 129 + Math.round(n[0] * 64) + 64) * 129 + Math.round(n[1] * 64) + 64) * 129 + Math.round(n[2] * 64) + 64) * 2 + lift) * INKS.length + tone;
    let i = known.get(key);
    if (i === undefined) { known.set(key, (i = made++)); fill.point(p); fill.normal(n, lift); fill.shorts(part); fill.bytes(tone, 0); }
    corners.push(i);
  };
  /** `room`: how far it is to the next line, so that a line which would only make a blot can stay away. */
  const edge = (a: Vec3, b: Vec3, n0: Vec3, n1: Vec3, kind: number, weight: number, part: number, room: number, tone: number, t0 = 0, t1 = 0) => {
    rooms.push(kind === STRING ? 1e3 : room);
    line.point(a); line.point(b); line.normal(n0, kind); line.normal(n1, Math.min(127, weight / 2)); line.shorts(part, Math.round(Math.min(650, room) * 100)); line.bytes(tone, t0, t1, 0);
  };

  parts.forEach((part, index) => {
    known.clear();
    const from = corners.length, [w, d, h] = part.box.max.map((v, i) => v - part.box.min[i]!) as [number, number, number], middling = [w, d, h].sort((a, b) => a - b)[1]!;
    const dark = DARK.has(part.mat) || STICK.has(part.mat);
    const tone = toneOf(part);
    const faces = part.mat === "cell" ? [] : part.faces.map((f) => ({ ...f, pts: f.pts.map(flip), n: flip(f.n) }));
    // What is seen through a hole in a surface is drawn on it.
    if (part.mat === "hollow") for (const f of faces) for (const t of triangles(f.pts, f.n)) for (const i of t) vertex(f.pts[i]!, f.n, 1, index, tone);
    else solid(faces, index, tone, dark, QUIET.has(part.mat), Math.max(0.02, middling, Math.max(w, d, h) * 0.06), vertex, edge, new Spots());
    sizes.push({ size: Math.max(middling, Math.max(w, d, h) * 0.04), from, to: corners.length });
    for (const stroke of part.strokes) {
      const pts = stroke.pts.map(flip), [name = "", gauge = "", heavy] = stroke.cls.split(" ");
      if (name === "wire") string(pts, index, 60 + 14 * (3 - Math.min(3, Number(gauge.slice(1)))) + (heavy === "gut" ? 0 : heavy ? 50 : 0), edge, STYLES[heavy!]?.line);
      else {
        const { line: tone = "mid", w = 60 } = STYLES[name] ?? {};
        for (let i = 0; i + 1 < pts.length; i++) edge(pts[i]!, pts[i + 1]!, [0, 0, 1], [0, 0, 1], STRING, w, index, name === "gp-str" || name === "gp-bass" ? 1.5 : 6, ink(tone));
      }
    }
    for (const d of part.decals) { const from = corners.length; art(d, index, vertex, edge); sizes.push({ size: Math.min(middling || 1, 1), from, to: corners.length }); }
    const { min, max } = part.box;
    if (part.mat !== "cell") for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) hull.push([x, -y, z]);
  });
  // What is large comes first: from far away the rest need not be drawn at all.
  sizes.sort((a, b) => b.size - a.size);
  const index = new Uint32Array(corners.length), upTo: number[] = [];
  let at = 0;
  for (const { from, to } of sizes) { for (let i = from; i < to; i++) index[at++] = corners[i]!; upTo.push(at); }
  const order = rooms.map((_, i) => i).sort((a, b) => rooms[b]! - rooms[a]!), raw = new Uint8Array(line.done()), sorted = new Uint8Array(raw.length);
  order.forEach((from, to) => sorted.set(raw.subarray(from * LINE_STRIDE, (from + 1) * LINE_STRIDE), to * LINE_STRIDE));
  const falling = order.map((i) => rooms[i]!);
  return {
    parts, fill: fill.done(), index, line: sorted.buffer, lines: order.length, hull,
    worth: (cm) => ({ corners: upTo[firstBelow(sizes.map((s) => s.size), cm * 0.4) - 1] ?? 0, lines: Math.max(Math.min(FEW, falling.length), firstBelow(falling, Math.min(cm, FURTHEST) * 1.1)) }),
  };
}
/** How many of these falling numbers are at least `least`. */
function firstBelow(falling: readonly number[], least: number): number {
  let [lo, hi] = [0, falling.length];
  while (lo < hi) { const m = (lo + hi) >> 1; if (falling[m]! >= least) lo = m + 1; else hi = m; }
  return lo;
}

type PutVertex = (p: Vec3, n: Vec3, lift: number, part: number, tone: number) => void;
type PutEdge = (a: Vec3, b: Vec3, n0: Vec3, n1: Vec3, kind: number, weight: number, part: number, room: number, tone: number, t0?: number, t1?: number) => void;

function solid(faces: Face[], part: number, tone: number, dark: boolean, quiet: boolean, size: number, vertex: PutVertex, edge: PutEdge, spots: Spots): void {
  // Which faces meet in a corner, and which in an edge.
  const corners: Face[][] = [];
  const edges = new Map<number, { a: Vec3; b: Vec3; faces: Face[] }>();
  const keys = faces.map((f) => f.pts.map((p) => spots.of(p)));
  faces.forEach((f, k) => {
    f.pts.forEach((p, i) => {
      const here = keys[k]![i]!, j = (i + 1) % f.pts.length, there = keys[k]![j]!;
      (corners[here] ??= []).push(f);
      if (here === there) return;
      const key = Math.min(here, there) * 0x1000000 + Math.max(here, there), e = edges.get(key);
      if (e) e.faces.push(f);
      else edges.set(key, { a: p, b: f.pts[j]!, faces: [f] });
    });
  });
  const oneSurface = (f: Face, g: Face) => f === g || (f.strip && g.strip ? f.strip[0] === g.strip[0] || dot(f.n, g.n) > SOFT : dot(f.n, g.n) > 0.9995);
  faces.forEach((f, k) => {
    const normals = f.pts.map((_, i) => {
      if (!f.strip) return f.n;
      let n: Vec3 = [0, 0, 0];
      for (const g of corners[keys[k]![i]!]!) if (oneSurface(f, g)) n = add(n, g.n);
      return Math.hypot(...n) > 0.2 ? norm(n) : f.n;
    });
    for (const [a, b, c] of triangles(f.pts, f.n)) for (const i of [a, b, c]) vertex(f.pts[i]!, normals[i]!, 0, part, tone);
  });
  for (const { a, b, faces: [f, g] } of edges.values()) {
    // Where a carved surface ends, something else begins, which has the line.
    if (!f || (!g && f.strip?.[3] === 0)) continue;
    const len = Math.hypot(...sub(b, a)), room = Math.min(size, ...[f, g ?? f].map((x) => (x.strip ? 100 : areaOf(x) / len)));
    const kind = g && oneSurface(f, g) ? SMOOTH : CREASE;
    if (kind === SMOOTH && dot(f.n, g!.n) > 0.99999) continue;
    edge(a, b, f.n, (g ?? { n: scale(f.n, -1) }).n, kind, 100, part, room, ink(dark ? "vein" : quiet ? "still" : "mid"));
  }
}

const areaOf = (f: Face) => {
  let a: Vec3 = [0, 0, 0];
  for (let i = 1; i + 1 < f.pts.length; i++) a = add(a, cross(sub(f.pts[i]!, f.pts[0]!), sub(f.pts[i + 1]!, f.pts[0]!)));
  return Math.hypot(...a) / 2;
};

/** A string: many short pieces between nut and bridge, so that it can swell where it rings. */
function string(pts: Vec3[], part: number, weight: number, edge: PutEdge, tone: Ink = "mid"): void {
  const front: Vec3 = [0, -1, 0];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i]!, pts[i + 1]!], rings = i === 1, n = rings ? 24 : 1;
    const at = (k: number): Vec3 => add(a, scale(sub(b, a), k / n));
    for (let k = 0; k < n; k++) edge(at(k), at(k + 1), front, front, STRING, weight, part, 3, ink(tone), rings ? Math.round((k / n) * 255) : 0, rings ? Math.round(((k + 1) / n) * 255) : 0);
  }
}

/** Ear clipping, in the plane the polygon lies in. */
export function triangles(pts: readonly Vec3[], n: Vec3): [number, number, number][] {
  if (pts.length === 3) return [[0, 1, 2]];
  const drop = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2;
  const [u, v] = [[1, 2], [0, 2], [0, 1]][drop] as [0 | 1 | 2, 0 | 1 | 2];
  const x = pts.map((p) => p[u]), y = pts.map((p) => p[v]);
  let left = pts.map((_, i) => i);
  let wind = 0;
  for (let i = 0; i < left.length; i++) { const j = (i + 1) % left.length; wind += x[i]! * y[j]! - x[j]! * y[i]!; }
  if (wind < 0) left.reverse();
  const turn = (a: number, b: number, c: number) => (x[b]! - x[a]!) * (y[c]! - y[a]!) - (y[b]! - y[a]!) * (x[c]! - x[a]!);
  const out: [number, number, number][] = [];
  while (left.length > 3) {
    let cut = -1;
    for (let i = 0; i < left.length && cut < 0; i++) {
      const [a, b, c] = [left[(i + left.length - 1) % left.length]!, left[i]!, left[(i + 1) % left.length]!];
      if (turn(a, b, c) <= 1e-12) continue;
      if (left.every((p) => p === a || p === b || p === c || turn(a, b, p) < -1e-12 || turn(b, c, p) < -1e-12 || turn(c, a, p) < -1e-12)) cut = i;
    }
    // Nothing but slivers left.
    if (cut < 0) cut = left.findIndex((_, i) => Math.abs(turn(left[(i + left.length - 1) % left.length]!, left[i]!, left[(i + 1) % left.length]!)) < 1e-9);
    if (cut < 0) cut = 0;
    out.push([left[(cut + left.length - 1) % left.length]!, left[cut]!, left[(cut + 1) % left.length]!]);
    left = left.filter((_, i) => i !== cut);
  }
  out.push([left[0]!, left[1]!, left[2]!]);
  return out;
}

// -----------------------------------------------------------------------------
// Line art on a plane
// -----------------------------------------------------------------------------

type P2 = [number, number];
interface Shape { cls: string; pts: P2[]; closed: boolean }

function art(d: Decal, part: number, vertex: PutVertex, edge: PutEdge): void {
  const n = flip(norm(cross(d.u, d.v)));
  const at = ([x, y]: P2): Vec3 => add(flip(add(d.o, add(scale(d.u, x), scale(d.v, y)))), scale(n, 0.02));
  for (const { cls, pts, closed } of shapesOf(d.svg)) {
    const style = STYLES[cls.split(" ")[0]!];
    if (!style || pts.length < 2) continue;
    const placed = pts.map(at);
    if (style.fill && pts.length > 2) for (const t of triangles(placed, n)) for (const i of t) vertex(placed[i]!, n, 1, part, ink(style.fill));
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
