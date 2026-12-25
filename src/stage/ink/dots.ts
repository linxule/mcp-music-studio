/**
 * @file The same picture without a graphics chip, worked out dot by dot: the same solids, the same lines by
 * the same rule, the same light, and shadows on the floor only. It takes some hundredths of a second, away
 * from the page: in a Worker (`raster-worker.ts`), or, where a host allows none, in portions between which
 * everybody else has the thread. The music never waits for it.
 */
import { smooth } from "../playing";
import { norm, sub, type Vec3 } from "../solids";
import type { Palette, Rgb } from "./ink";
import { CREASE, FILL_STRIDE, FLAT, INKS, LINE_STRIDE, SMOOTH, STRING, type Mesh } from "./mesh";
import { axesOf, type Shot } from "./space";
import { SUNWARD } from "./tables";

/** Dots in each direction for one of the canvas, for even edges; and as a rule not more than this many in all. */
const FINER = 2;
export const MOST = 1_600_000;
const NEAR = 6;
/** So little outside of a triangle (in parts of it) is still in it: between two that meet there is no crack. */
const EDGE = 1e-4;
/** One over how far away a shadow is: behind everything, and before nothing. */
const BEHIND = 1e-9;
const NOWHERE = 1e-4 * (SUNWARD[0] + SUNWARD[1] + SUNWARD[2]);

/** A mesh as it is gone through here: its solids one part and one ink after another, each with its corners in one piece. */
interface Read { at: Float32Array; normal: Float32Array; index: Uint32Array; runs: Run[]; ends: Float32Array; facing: Float32Array; how: Uint16Array }
interface Run { from: number; to: number; corner: number; corners: number; part: number; ink: number; flat: boolean; closed: boolean }
export type Solids = Pick<Mesh, "fill" | "index" | "line">;
/** What there is of each line in `how`. */
const PART = 0, ROOM = 1, KIND = 2, WEIGHT = 3, TONE = 4, UPTO = 5, HOW = 6;

function readOf({ fill, index: from, line }: Solids): Read {
  const v = new DataView(fill), l = new DataView(line), lines = line.byteLength / LINE_STRIDE, index = new Uint32Array(from.length), place = new Int32Array(fill.byteLength / FILL_STRIDE).fill(-1), order: number[] = [], runs: Run[] = [];
  // Corners are numbered as they come, so that those which are needed lie together.
  from.forEach((k, i) => {
    const o = k * FILL_STRIDE, part = v.getUint16(o + 16, true), ink = v.getUint8(o + 18), flat = v.getInt8(o + 15) > 0, last = runs.at(-1);
    if (last?.part !== part || last.ink !== ink || last.flat !== flat) { runs.push({ from: i, to: i, corner: order.length, corners: 0, part, ink, flat, closed: v.getUint8(o + 19) > 0 }); }
    const run = runs.at(-1)!;
    if (place[k]! < run.corner) { place[k] = order.length; order.push(k); run.corners++; }
    index[i] = place[k]! - run.corner; run.to = i + 1;
  });
  const three = (n: number, of: (i: number, k: number) => number) => Float32Array.from({ length: n * 3 }, (_, i) => of(Math.floor(i / 3), i % 3));
  const how = new Uint16Array(lines * HOW);
  for (let k = 0; k < lines; k++) { const o = k * LINE_STRIDE; how.set([l.getUint16(o + 32, true), l.getUint16(o + 34, true), l.getInt8(o + 27), l.getInt8(o + 31) * 2, l.getUint8(o + 36), l.getUint8(o + 38)], k * HOW); }
  return {
    index, runs, how, at: three(order.length, (i, k) => v.getFloat32(order[i]! * FILL_STRIDE + k * 4, true)), normal: three(order.length, (i, k) => v.getInt8(order[i]! * FILL_STRIDE + 12 + k) / 127),
    ends: three(lines * 2, (i, k) => l.getFloat32((i >> 1) * LINE_STRIDE + (i & 1) * 12 + k * 4, true)), facing: three(lines * 2, (i, k) => l.getInt8((i >> 1) * LINE_STRIDE + 24 + (i & 1) * 4 + k) / 127),
  };
}

const step = (a: number, b: number, x: number) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const mix = (a: Rgb, b: Rgb, k: number): Rgb => k === 0 ? a : [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
/** A colour as one number, as a picture has it in memory. */
const inkOf = ([r, g, b]: Rgb, alpha = 1): number => (Math.round(alpha * 255) << 24 | Math.round(b * 255) << 16 | Math.round(g * 255) << 8 | Math.round(r * 255)) >>> 0;

/** All that a picture is made of, so that it can be asked for from somewhere else. */
export interface Asked {
  width: number; height: number; dpr: number; foot: number; most: number;
  shot: Shot; palette: Palette; haze: readonly [from: number, per: number];
  /** As in `tables.ts`. */
  parts: Float32Array; poses: Float32Array;
  things: readonly { mesh: number; /** Where its parts and its poses begin. */ part: number; pose: number; /** How much of it is worth drawing. */ corners: number; lines: number; /** Or it is beside the picture, and only its shadow may fall into it. */ isIn: boolean }[];
}

/** What a pose makes of a corner: where it is in the picture (times how far away it is, which is the third row), the same for its shadow on the floor, how much a normal looks toward the light, and where the eye is for whoever has that pose. */
const SEEN = 0, FALLEN = 12, SUN = 24, EYE = 27, SEES = 30;

type Surface = HTMLCanvasElement | OffscreenCanvas;
const penOf = (on: Surface) => on.getContext("2d") as CanvasRenderingContext2D;

export class Raster {
  private readonly meshes = new Map<number, Read>();
  private image: ImageData | null = null;
  private dots = new Uint32Array(0);
  private wide = 0; private high = 0;
  /** One over how far away what is there is; 0 where nothing is. */
  private depth = new Float32Array(0);
  /** The corners of what is being drawn: where they are, one over how far away (0: not ahead of the eye, and then where they are is not divided by it yet), how far, and how much they look toward the light. */
  private x: Float64Array = new Float64Array(0); private y = this.x; private z = this.x; private far = this.x; private lit = this.x;
  /** The first dot to the right of each, and the first below it. */
  private column: Int32Array = new Int32Array(0); private row = this.column;
  private corners = 0;
  private sees = new Float64Array(0);

  /** Two surfaces to draw on: the picture, and a finer one that it is made from. */
  constructor(readonly canvas: Surface, private readonly paper: Surface) {}

  has(mesh: number): boolean { return this.meshes.has(mesh); }
  learn(mesh: number, solids: Solids): void { this.meshes.set(mesh, readOf(solids)); }
  forget(): void { this.meshes.clear(); }

  /** Draws it, one thing after another: who goes on with this may do something else in between. */
  *draw(asked: Asked): Generator<void, void> {
    const { width, height, shot, palette, things, parts } = asked, { canvas, paper } = this, fine = Math.min(FINER, Math.sqrt(asked.most / Math.max(1, width * height))), W = Math.max(1, Math.round(width * fine)), H = Math.max(1, Math.round(height * fine));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    if (!this.image || this.wide !== W || this.high !== H) { this.wide = paper.width = W; this.high = paper.height = H; this.depth = new Float32Array(W * H); this.image = new ImageData(W, H); this.dots = new Uint32Array(this.image.data.buffer); }
    this.depth.fill(0); this.dots.fill(0);
    const f = H / 2 / shot.lens, dot = asked.dpr * fine;
    this.pose(asked, f);
    yield;

    // First the shadows, where the light carries every solid down to the floor. They are behind everything.
    const shadow = inkOf(palette.shadow, palette.shadowAlpha), farness = (d: number, most: number) => Math.min(most, Math.max(0, (d - asked.haze[0]) * asked.haze[1]));
    for (const t of things) { this.solids(t, parts, FALLEN, f, () => shadow); yield; }
    this.fadeFoot(asked.foot * dot);
    const there = things.filter((t) => t.isIn);
    for (const t of there) {
      this.solids(t, parts, SEEN, f, (ink, part, far, toLight) => {
        const sounds = parts[part + 1]!, hand = parts[part + 2]!, name = INKS[ink]!, own = toLight ? mix(palette.lit[name], palette.sound, sounds) : mix(palette.shade[name], palette.soundShade, sounds);
        return inkOf(mix(mix(own, toLight ? palette.hand : mix([0, 0, 0], palette.hand, 0.86), hand), palette.ground, farness(far, 0.75)));
      });
      yield;
    }
    for (const t of there) { this.lines(t, asked, f, dot, farness); yield; }
    penOf(paper).putImageData(this.image, 0, 0);
    const pen = penOf(canvas);
    pen.clearRect(0, 0, width, height); pen.imageSmoothingQuality = "high";
    pen.drawImage(paper, 0, 0, width, height);
  }

  /** What every pose makes of what has it, once for the picture. */
  private pose({ shot: { eye, at }, poses }: Asked, f: number): void {
    const { right, up, ahead } = axesOf(norm(sub(at, eye))), { wide: W, high: H } = this, count = poses.length / 12;
    if (this.sees.length < count * SEES) this.sees = new Float64Array(count * SEES);
    const { sees } = this, seen = [0, 1, 2].map((k) => [(W / 2) * ahead[k]! + f * right[k]!, (H / 2) * ahead[k]! - f * up[k]!, ahead[k]!]);
    const row = (r: number) => seen.map((s) => s[r]!) as unknown as Vec3;
    for (let r = 0; r < 3; r++) {
      const [a, b, c] = row(r), down = -(a * SUNWARD[0] + b * SUNWARD[1]) / SUNWARD[2], off = a * eye[0] + b * eye[1] + c * eye[2];
      for (let k = 0; k < count; k++) for (let j = 0; j < 4; j++) {
        const m = k * 12 + j, o = k * SEES + r * 4 + j, [x, y, z] = [poses[m]!, poses[m + 4]!, poses[m + 8]!];
        sees[o + SEEN] = a * x + b * y + c * z - (j === 3 ? off : 0);
        sees[o + FALLEN] = a * x + b * y + down * z - (j === 3 ? off : 0);
      }
    }
    for (let k = 0; k < count; k++) for (let j = 0; j < 3; j++) {
      const m = k * 12, o = k * SEES + j;
      sees[o + SUN] = SUNWARD[0] * poses[m + j]! + SUNWARD[1] * poses[m + 4 + j]! + SUNWARD[2] * poses[m + 8 + j]!;
      sees[o + EYE] = (eye[0] - poses[m + 3]!) * poses[m + j]! + (eye[1] - poses[m + 7]!) * poses[m + 4 + j]! + (eye[2] - poses[m + 11]!) * poses[m + 8 + j]!;
    }
  }

  /** The solids of a thing, or their shadows (`as`). `colour`: of what looks toward the light, and of what does not. */
  private solids(t: Asked["things"][number], parts: Float32Array, as: typeof SEEN | typeof FALLEN, f: number, colour: (ink: number, part: number, far: number, toLight: boolean) => number): void {
    const { at, normal, index, runs } = this.meshes.get(t.mesh)!, { sees, wide: W, high: H } = this;
    for (const { from, to, corner, corners, part, ink, flat, closed } of runs) {
      if (from >= t.corners) break;
      if (flat && as === FALLEN) continue;
      if (this.x.length < corners + 8) { const room = () => new Float64Array(2 * corners + 8); this.x = room(); this.y = room(); this.z = room(); this.far = room(); this.lit = room(); this.column = new Int32Array(2 * corners + 8); this.row = this.column.slice(); }
      const p = (t.part + part) * 8, s = (t.pose + parts[p]!) * SEES, m = s + as, { x, y, z, far, lit, column, row } = this;
      const a = sees[m]!, b = sees[m + 1]!, c = sees[m + 2]!, d = sees[m + 3]!, e = sees[m + 4]!, g = sees[m + 5]!, h = sees[m + 6]!, i = sees[m + 7]!, j = sees[m + 8]!, k = sees[m + 9]!, l = sees[m + 10]!, n = sees[m + 11]!;
      const sx = sees[s + SUN]!, sy = sees[s + SUN + 1]!, sz = sees[s + SUN + 2]!;
      // Line art lies on its plane, a little nearer; and what sounds is nearer than what does not. From there on it is cut off too, before the eye.
      const off = flat ? 0.08 : 0, less = 1 - ((flat ? 1.6 : 0) + Math.max(parts[p + 1]!, parts[p + 2]!) * 1.2) / f;
      let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity, behind = false;
      for (let v = 0, o = corner * 3; v < corners; v++, o += 3) {
        const px = at[o]!, py = at[o + 1]!, pz = at[o + 2]!, away = j * px + k * py + l * pz + n, lifted = away * less - off, ahead = lifted >= NEAR, over = ahead ? 1 / away : 1;
        const X = (a * px + b * py + c * pz + d) * over, Y = (e * px + g * py + h * pz + i) * over;
        x[v] = X; y[v] = Y; column[v] = Math.ceil(X - 0.5); row[v] = Math.ceil(Y - 0.5); far[v] = lifted; z[v] = !ahead ? 0 : as === FALLEN ? BEHIND : 1 / lifted;
        if (as === SEEN) lit[v] = sx * normal[o]! + sy * normal[o + 1]! + sz * normal[o + 2]!;
        if (!ahead) behind = true;
        if (X < left) left = X; if (X > right) right = X; if (Y < top) top = Y; if (Y > bottom) bottom = Y;
      }
      if (!behind && (right < 0 || left > W || bottom < 0 || top > H)) continue;
      this.corners = corners;
      const first = far[index[from]!]!, bright = colour(ink, p, first, true), dim = colour(ink, p, first, false);
      for (let q = from; q < to; q += 3) {
        const A = index[q]!, B = index[q + 1]!, C = index[q + 2]!;
        if (!behind) this.fill(A, B, C, bright, dim, closed);
        // Where it goes on behind the eye it is cut open, and one sees into it.
        else if (z[A]! && z[B]! && z[C]!) this.fill(A, B, C, bright, dim, false);
        else this.cut(A, B, C, bright, dim);
      }
    }
  }

  /** What is ahead of the eye of a triangle that goes on behind it. */
  private cut(a: number, b: number, c: number, bright: number, dim: number): void {
    const { x, y, z, far, lit, column, row } = this, left: number[] = [];
    let next = this.corners;
    for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
      if (z[p]) left.push(p);
      if (!z[p] === !z[q]) continue;
      const [near, there] = z[p] ? [q, p] : [p, q], k = (NEAR - far[near]!) / (far[there]! - far[near]!);
      x[next] = (x[near]! + (x[there]! * far[there]! - x[near]!) * k) / NEAR; y[next] = (y[near]! + (y[there]! * far[there]! - y[near]!) * k) / NEAR;
      z[next] = (z[there]! * far[there]!) / NEAR; lit[next] = lit[near]! + (lit[there]! - lit[near]!) * k;
      column[next] = Math.ceil(x[next]! - 0.5); row[next] = Math.ceil(y[next]! - 0.5);
      left.push(next++);
    }
    for (let k = 2; k < left.length; k++) this.fill(left[0]!, left[k - 1]!, left[k]!, bright, dim, false);
  }

  /** A triangle where it is nearer than what is there, in one of two tones. Of what is closed one sees only what looks at us. */
  private fill(a: number, b: number, c: number, bright: number, dim: number, closed: boolean): void {
    const { column, row } = this, c0 = column[a]!, c1 = column[b]!, c2 = column[c]!, r0 = row[a]!, r1 = row[b]!, r2 = row[c]!;
    // Most are so small that they lie between the dots.
    if ((c0 === c1 && c1 === c2) || (r0 === r1 && r1 === r2)) return;
    const { x, y, z, lit, depth, dots, wide: W } = this, x0 = x[a]!, y0 = y[a]!, x1 = x[b]!, y1 = y[b]!, x2 = x[c]!, y2 = y[c]!, area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (closed ? area > -1e-6 : area < 1e-6 && area > -1e-6) return;
    const top = Math.max(0, Math.min(r0, r1, r2)), bottom = Math.min(this.high, Math.max(r0, r1, r2));
    // How much of each corner there is at a dot (`u`, `v` and the rest), and so where in a row each of the three edges is: the triangle is from the last that begins it to the first that ends it.
    const k = 1 / area, ua = (y1 - y2) * k, ub = (x2 - x1) * k, uc = -ua * (x2 - 0.5) - ub * (y2 - 0.5), va = (y2 - y0) * k, vb = (x0 - x2) * k, vc = -va * (x2 - 0.5) - vb * (y2 - 0.5), wa = -ua - va, wb = -ub - vb, wc = 1 - uc - vc;
    const iu = ua ? -1 / ua : 0, iv = va ? -1 / va : 0, iw = wa ? -1 / wa : 0, su = ub * iu, sv = vb * iv, sw = wb * iw;
    let eu = ua ? (EDGE + uc) * iu + su * top : -1, ev = va ? (EDGE + vc) * iv + sv * top : -1, ew = wa ? (EDGE + wc) * iw + sw * top : -1;
    const z0 = z[a]!, z1 = z[b]!, z2 = z[c]!, l0 = lit[a]!, l1 = lit[b]!, l2 = lit[c]!, za = ua * z0 + va * z1 + wa * z2, zb = ub * z0 + vb * z1 + wb * z2, zc = uc * z0 + vc * z1 + wc * z2, la = ua * l0 + va * l1 + wa * l2, lb = ub * l0 + vb * l1 + wb * l2, lc = uc * l0 + vc * l1 + wc * l2;
    for (let at = top; at < bottom; at++, eu += su, ev += sv, ew += sw) {
      let from = 0, to = W - 1;
      if (ua >= 0) { if (eu > from) from = eu; } else if (eu < to) to = eu;
      if (va >= 0) { if (ev > from) from = ev; } else if (ev < to) to = ev;
      if (wa >= 0) { if (ew > from) from = ew; } else if (ew < to) to = ew;
      from = Math.ceil(from);
      if (from > to) continue;
      let near = za * from + zb * at + zc, tone = la * from + lb * at + lc;
      for (let i = at * W + from, end = at * W + to; i <= end; i++, near += za, tone += la) if (near > depth[i]!) { depth[i] = near; dots[i] = tone > 0.02 ? bright : dim; }
    }
  }

  /** The floor comes up out of the lower edge of the picture, and in from its sides, over so many dots. */
  private fadeFoot(foot: number): void {
    const { wide: W, high: H, dots } = this, px = this.image!.data;
    if (foot > 0) for (let y = 0; y < H; y++) for (let x = 0, low = smooth((H - y - 0.5) / foot), i = y * W; x < W; x++, i++) {
      if (dots[i]) px[i * 4 + 3]! *= low * smooth((Math.min(x, W - 1 - x) + 0.5) / foot);
      // In the middle there is nothing to do but in the lowest rows.
      if (low === 1 && x > foot && x < W - 2 - foot) { i += W - 2 - Math.ceil(foot) - x; x = W - 2 - Math.ceil(foot); }
    }
  }

  /** Which edges are lines, and how heavy: as `ink.ts` decides it. All of it in the thing's own space, to which the eye and the light are brought. */
  private lines(t: Asked["things"][number], { palette, parts, poses }: Asked, f: number, dot: number, farness: (far: number, most: number) => number): void {
    const { ends, facing, how } = this.meshes.get(t.mesh)!, { sees, wide: W, high: H } = this;
    for (let k = 0; k < t.lines; k++) {
      const e = k * 6, h = k * HOW, kind = how[h + KIND]!, p = (t.part + how[h + PART]!) * 8, pose = t.pose + parts[p]!, s = pose * SEES, ex = sees[s + EYE]!, ey = sees[s + EYE + 1]!, ez = sees[s + EYE + 2]!;
      const ax = ends[e]!, ay = ends[e + 1]!, az = ends[e + 2]!, nx = facing[e]!, ny = facing[e + 1]!, nz = facing[e + 2]!, mx = facing[e + 3]!, my = facing[e + 4]!, mz = facing[e + 5]!;
      const f0 = nx * (ex - ax) + ny * (ey - ay) + nz * (ez - az) > 0, f1 = mx * (ex - ax) + my * (ey - ay) + mz * (ez - az) > 0, outline = f0 !== f1;
      if (kind === CREASE ? !(f0 || f1) : kind === SMOOTH ? !outline : kind === FLAT ? !f0 : false) continue;
      const bx = ends[e + 3]!, by = ends[e + 4]!, bz = ends[e + 5]!, a = sees[s]!, b = sees[s + 1]!, c = sees[s + 2]!, d = sees[s + 3]!, l = sees[s + 4]!, m = sees[s + 5]!, o = sees[s + 6]!, q = sees[s + 7]!, u = sees[s + 8]!, v = sees[s + 9]!, w = sees[s + 10]!, z = sees[s + 11]!;
      let d0 = u * ax + v * ay + w * az + z, d1 = u * bx + v * by + w * bz + z;
      if (d0 < NEAR && d1 < NEAR) continue;
      let x0 = a * ax + b * ay + c * az + d, y0 = l * ax + m * ay + o * az + q, x1 = a * bx + b * by + c * bz + d, y1 = l * bx + m * by + o * bz + q;
      if (d0 < NEAR) { const u = (NEAR - d0) / (d1 - d0); x0 += (x1 - x0) * u; y0 += (y1 - y0) * u; d0 = NEAR; }
      if (d1 < NEAR) { const u = (NEAR - d1) / (d0 - d1); x1 += (x0 - x1) * u; y1 += (y0 - y1) * u; d1 = NEAR; }
      x0 /= d0; y0 /= d0; x1 /= d1; y1 /= d1;
      if ((x0 < 0 && x1 < 0) || (y0 < 0 && y1 < 0) || (x0 > W && x1 > W) || (y0 > H && y1 > H)) continue;
      const sounds = parts[p + 1]!, hand = parts[p + 2]!, swing = parts[p + 3]!, stop = Math.max(0.01, parts[p + 4]!), t1 = how[h + UPTO]! / 255, rings = kind === STRING && (t1 <= 0 || t1 <= stop + 0.03);
      let weight = how[h + WEIGHT]! / 100;
      if (kind <= SMOOTH) {
        weight = 0.6;
        // Two faces that turn their backs to each other look nowhere: then it is the same for all of them.
        if (outline) { const x = nx + mx, y = ny + my, z = nz + mz; weight = 0.7 + step(-0.5, 0.7, (-(x * sees[s + SUN]! + y * sees[s + SUN + 1]! + z * sees[s + SUN + 2]! + NOWHERE) / Math.sqrt(x * x + y * y + z * z + 3e-8)) * palette.heavy); }
      }
      // What swings is many dots wide, and a line is laid across its slope: then it takes more of them.
      const long = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)), steps = Math.ceil(long), slope = rings && swing && long ? Math.hypot(x1 - x0, y1 - y0) / long : 1;
      // Whatever is put away is shrunk to a point, and its lines with it.
      if (!long) continue;
      const perDot = f / d0, wide = weight * dot + (rings ? swing * perDot * Math.sin(Math.PI * Math.min(1, t1 / stop)) * 2 * slope : 0), room = (how[h + ROOM]! / 100) * perDot;
      const ink = INKS[how[h + TONE]!]!;
      let pale = Math.min(1, wide);
      if (kind !== STRING || !rings || !swing) { const r = step(0.7, 3.2, room / (weight * dot + 0.35 * dot)); pale *= kind !== STRING && outline && ink !== "bow" ? 0.5 + 0.5 * r : r; }
      const name = outline && ink === "vein" ? "hi" : ink;
      if (name === "still") { const m = pose * 12; pale *= 0.25 + 0.65 * step(0, 75, poses[m + 8]! * ax + poses[m + 9]! * ay + poses[m + 10]! * az + poses[m + 11]!); }
      if (pale < 0.05) continue;
      // A round thing is made of many lines, each of them shorter than a dot: together they lay as much ink as one.
      if (kind !== STRING) pale = 1 - (1 - Math.min(pale, 0.995)) ** (long / (steps + 1));
      let colour = palette.lit[name];
      if (sounds || hand) {
        // The outline of what sounds, where it is small, is a darker red.
        const strong = kind === STRING ? Number(rings) : 0.85, red: Rgb = outline ? [palette.sound[0] * 0.68, palette.sound[1] * 0.68, palette.sound[2] * 0.68] : palette.sound;
        colour = mix(mix(colour, red, sounds * (kind === STRING || !outline ? strong : 1 - step(2, 6, room / dot))), palette.hand, hand * strong);
      }
      this.stroke(x0, y0, d0, x1, y1, d1, steps, 0.07 + (d0 / f) * (kind === FLAT ? 1.6 : 1.1), Math.max(1, wide) / 2, pale, mix(colour, palette.ground, farness(d0, 0.85)));
    }
  }

  /** A line, `half` as wide to each side, `lift` centimetres nearer than it is. */
  private stroke(x0: number, y0: number, d0: number, x1: number, y1: number, d1: number, steps: number, lift: number, half: number, pale: number, colour: Rgb): void {
    const { wide: W, high: H, depth } = this, px = this.image!.data, r = colour[0] * 255, g = colour[1] * 255, b = colour[2] * 255, near = 1 / d0, more = 1 / d1 - near;
    // One dot after another the way it goes, and across it as many as it is wide: along a row, or down a column.
    const dx = x1 - x0, dy = y1 - y0, flat = Math.abs(dx) >= Math.abs(dy), at = flat ? x0 : y0, way = flat ? dx : dy, aside = flat ? y0 : x0, drift = flat ? dy : dx, end = flat ? W : H, most = flat ? H - 1 : W - 1, one = flat ? 1 : W, over = flat ? W : 1;
    // From where it comes into the picture to where it leaves it.
    const i = ((-1 - at) / way) * steps, o = ((end + 1 - at) / way) * steps, first = steps ? Math.max(0, Math.ceil(Math.min(i, o))) : 0, last = steps ? Math.min(steps, Math.max(i, o)) : 0;
    for (let n = first; n <= last; n++) {
      const u = steps ? n / steps : 0, along = Math.floor(at + way * u), mid = aside + drift * u, inverse = near + more * u, z = inverse / (1 - lift * inverse), to = Math.min(most, mid + half);
      if (along < 0 || along >= end) continue;
      for (let q = Math.max(0, Math.floor(mid - half + 0.5)); q <= to; q++) {
        const k = along * one + q * over;
        if (z < depth[k]!) continue;
        const o = k * 4, there = px[o + 3]!;
        if (there === 255) { px[o] = px[o]! + (r - px[o]!) * pale; px[o + 1] = px[o + 1]! + (g - px[o + 1]!) * pale; px[o + 2] = px[o + 2]! + (b - px[o + 2]!) * pale; }
        else { const under = (there / 255) * (1 - pale), all = pale + under; px[o] = (r * pale + px[o]! * under) / all; px[o + 1] = (g * pale + px[o + 1]! * under) / all; px[o + 2] = (b * pale + px[o + 2]! * under) / all; px[o + 3] = all * 255; }
      }
    }
  }
}
