/**
 * @file The same picture without a graphics chip, worked out pixel by pixel: the same solids, the
 * same lines by the same rule, the same light, and shadows on the floor only. A tenth of a second
 * or so for each, which is enough for a band that stands there and lights up.
 */
import { smooth } from "../playing";
import { dot, norm, sub, type Vec3 } from "../solids";
import { SUNWARD, type Palette, type Renderer, type Rgb, type Thing } from "./ink";
import { CREASE, FILL_STRIDE, FLAT, INKS, LINE_STRIDE, SMOOTH, STRING, type Mesh } from "./mesh";
import { axesOf, type Pose, type Shot } from "./space";

/** Pixels in each direction for one of the canvas: for even edges. */
const FINER = 2;
/** Not more than this many in all. */
export const MOST = 1_600_000;
const NEAR = 6;

interface Read { at: Float32Array; n: Int8Array; part: Uint16Array; ink: Uint8Array; line: DataView }
const read = new WeakMap<Mesh, Read>();
function readOf(mesh: Mesh): Read {
  const known = read.get(mesh);
  if (known) return known;
  const v = new DataView(mesh.fill), count = mesh.fill.byteLength / FILL_STRIDE, made: Read = { at: new Float32Array(count * 3), n: new Int8Array(count * 4), part: new Uint16Array(count), ink: new Uint8Array(count), line: new DataView(mesh.line) };
  for (let i = 0; i < count; i++) {
    const o = i * FILL_STRIDE;
    for (let k = 0; k < 3; k++) made.at[i * 3 + k] = v.getFloat32(o + k * 4, true);
    for (let k = 0; k < 4; k++) made.n[i * 4 + k] = v.getInt8(o + 12 + k);
    made.part[i] = v.getUint16(o + 16, true); made.ink[i] = v.getUint8(o + 18);
  }
  read.set(mesh, made);
  return made;
}

const mix = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const step = (a: number, b: number, x: number) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };

export class PlainRenderer implements Renderer {
  dpr = 1;
  foot = 0;
  /** Dots it may work out for a picture: fewer where they take too long. */
  most = MOST;
  private things: readonly Thing[] = [];
  private poses: Pose[][] = [];
  /** For each part: how much it sounds, is held, swings (cm), and over how much of its length. */
  private lights: Float32Array[] = [];
  private readonly paper = document.createElement("canvas");
  private depth = new Float32Array(0);
  private image: ImageData | null = null;
  constructor(readonly canvas: HTMLCanvasElement) {}

  show(things: readonly Thing[]): void {
    this.things = things; this.poses = things.map((t) => [...t.poses]);
    this.lights = things.map((t) => new Float32Array(t.mesh.parts.length * 4));
  }
  pose(thing: number, k: number, pose: Pose): void { this.poses[thing]![k] = pose; }
  light(thing: number, part: number, sounds: number, hand = 0, swing = 0, stop = 1): void { this.lights[thing]!.set([sounds, hand, swing, stop], part * 4); }
  free(): void {}

  draw(shot: Shot, palette: Palette, haze: readonly [from: number, per: number]): void {
    const { width, height } = this.canvas, fine = Math.min(FINER, Math.sqrt(this.most / Math.max(1, width * height))), W = Math.max(1, Math.round(width * fine)), H = Math.max(1, Math.round(height * fine));
    if (this.paper.width !== W || this.paper.height !== H || !this.image) { this.paper.width = W; this.paper.height = H; this.depth = new Float32Array(W * H); this.image = new ImageData(W, H); }
    const { depth, image } = this, px = image!.data, { right, up, ahead } = axesOf(norm(sub(shot.at, shot.eye))), f = H / 2 / shot.lens, dot1 = this.dpr * fine;
    depth.fill(0); px.fill(0);

    /** Fills a triangle where it is nearer than what is there (`z` is one over the distance), in one of two tones. */
    const fill = (x0: number, y0: number, z0: number, l0: number, x1: number, y1: number, z1: number, l1: number, x2: number, y2: number, z2: number, l2: number, lit: Rgb, dim: Rgb) => {
      const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (Math.abs(area) < 1e-6) return;
      const [a, b, c, d] = [Math.max(0, Math.floor(Math.min(x0, x1, x2))), Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2))), Math.max(0, Math.floor(Math.min(y0, y1, y2))), Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)))];
      const k = 1 / area, ua = (y1 - y2) * k, ub = (x2 - x1) * k, va = (y2 - y0) * k, vb = (x0 - x2) * k;
      for (let y = c; y <= d; y++) {
        const py = y + 0.5;
        let u = ua * (a + 0.5 - x2) + ub * (py - y2), v = va * (a + 0.5 - x2) + vb * (py - y2);
        for (let x = a, i = y * W + a; x <= b; x++, i++, u += ua, v += va) {
          const w = 1 - u - v;
          if (u < -1e-4 || v < -1e-4 || w < -1e-4) continue;
          const z = u * z0 + v * z1 + w * z2;
          if (z <= depth[i]!) continue;
          depth[i] = z;
          const tone = u * l0 + v * l1 + w * l2 > 0.02 ? lit : dim, o = i * 4;
          px[o] = tone[0]; px[o + 1] = tone[1]; px[o + 2] = tone[2]; px[o + 3] = 255;
        }
      }
    };
    const inks = (part: Float32Array, p: number, ink: number, far: number): [Rgb, Rgb] => {
      const [sounds, hand] = [part[p * 4]!, part[p * 4 + 1]!], all = Math.max(sounds, 0), shade = Math.max(-sounds, all), name = INKS[ink]!;
      const lit = mix(mix(palette.lit[name], palette.sound, all), palette.hand, hand), dim = mix(mix(palette.shade[name], palette.soundShade, name === "dark" ? all : shade), mix([0, 0, 0], palette.hand, 0.86), hand);
      return [mix(lit, palette.ground, far), mix(dim, palette.ground, far)].map((c) => c.map((v) => v * 255) as unknown as Rgb) as [Rgb, Rgb];
    };
    const farness = (d: number) => Math.min(0.75, Math.max(0, (d - haze[0]) * haze[1]));

    // First the shadows, where the light carries every solid down to the floor.
    const shadows = new Uint8Array(W * H);
    const shaded = (x0: number, y0: number, x1: number, y1: number, x2: number, y2: number) => {
      const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (Math.abs(area) < 1e-6) return;
      const [a, b, c, d] = [Math.max(0, Math.floor(Math.min(x0, x1, x2))), Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2))), Math.max(0, Math.floor(Math.min(y0, y1, y2))), Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)))], k = 1 / area;
      for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) {
        const u = ((y1 - y2) * (x + 0.5 - x2) + (x2 - x1) * (y + 0.5 - y2)) * k, v = ((y2 - y0) * (x + 0.5 - x2) + (x0 - x2) * (y + 0.5 - y2)) * k;
        if (u >= 0 && v >= 0 && u + v <= 1) shadows[y * W + x] = 1;
      }
    };

    this.things.forEach((t, i) => {
      const all = this.poses[i]!, lights = this.lights[i]!, first = all[0]!;
      const cm = (2 * shot.lens * this.dpr) / height * Math.max(20, Math.hypot(shot.eye[0] - first[3], shot.eye[1] - first[7], shot.eye[2] - first[11]) - 100), mesh = t.fine && cm < 0.42 ? t.fine : t.mesh;
      const g = readOf(mesh), worth = mesh.worth(cm), count = g.part.length, at = new Float32Array(count * 4), on = new Float32Array(count * 2);
      const poseOf = Array.from({ length: mesh.parts.length }, (_, p) => all[t.of(p)] ?? first);
      for (let v = 0; v < count; v++) {
        const m = poseOf[g.part[v]!]!, x = g.at[v * 3]!, y = g.at[v * 3 + 1]!, z = g.at[v * 3 + 2]!, nx = g.n[v * 4]! / 127, ny = g.n[v * 4 + 1]! / 127, nz = g.n[v * 4 + 2]! / 127;
        const X = m[0] * x + m[1] * y + m[2] * z + m[3], Y = m[4] * x + m[5] * y + m[6] * z + m[7], Z = m[8] * x + m[9] * y + m[10] * z + m[11];
        const ex = X - shot.eye[0], ey = Y - shot.eye[1], ez = Z - shot.eye[2], d = ex * ahead[0] + ey * ahead[1] + ez * ahead[2], s = f / d;
        at[v * 4] = W / 2 + (ex * right[0] + ey * right[1] + ez * right[2]) * s; at[v * 4 + 1] = H / 2 - (ex * up[0] + ey * up[1] + ez * up[2]) * s;
        // Line art lies on its plane, a little nearer.
        at[v * 4 + 2] = d < NEAR ? -1 : 1 / (g.n[v * 4 + 3]! > 0 ? d - 0.08 - d / f : d);
        at[v * 4 + 3] = SUNWARD[0] * (m[0] * nx + m[1] * ny + m[2] * nz) + SUNWARD[1] * (m[4] * nx + m[5] * ny + m[6] * nz) + SUNWARD[2] * (m[8] * nx + m[9] * ny + m[10] * nz);
        const down = Math.max(0, Z) / SUNWARD[2], fx = X - SUNWARD[0] * down - shot.eye[0], fy = Y - SUNWARD[1] * down - shot.eye[1], fz = -shot.eye[2], fd = fx * ahead[0] + fy * ahead[1] + fz * ahead[2];
        on[v * 2] = fd < NEAR ? NaN : W / 2 + ((fx * right[0] + fy * right[1] + fz * right[2]) * f) / fd; on[v * 2 + 1] = H / 2 - ((fx * up[0] + fy * up[1] + fz * up[2]) * f) / fd;
      }
      const cache = new Map<number, [Rgb, Rgb]>();
      for (let k = 0; k < worth.corners; k += 3) {
        const a = mesh.index[k]!, b = mesh.index[k + 1]!, c = mesh.index[k + 2]!;
        if (g.n[a * 4 + 3] === 0) { const [x0, x1, x2] = [on[a * 2]!, on[b * 2]!, on[c * 2]!]; if (x0 === x0 && x1 === x1 && x2 === x2) shaded(x0, on[a * 2 + 1]!, x1, on[b * 2 + 1]!, x2, on[c * 2 + 1]!); }
        const z0 = at[a * 4 + 2]!, z1 = at[b * 4 + 2]!, z2 = at[c * 4 + 2]!;
        if (z0 < 0 || z1 < 0 || z2 < 0) continue;
        const id = g.part[a]! * 16 + g.ink[a]!, tones = cache.get(id) ?? cache.set(id, inks(lights, g.part[a]!, g.ink[a]!, farness(1 / z0))).get(id)!;
        fill(at[a * 4]!, at[a * 4 + 1]!, z0, at[a * 4 + 3]!, at[b * 4]!, at[b * 4 + 1]!, z1, at[b * 4 + 3]!, at[c * 4]!, at[c * 4 + 1]!, z2, at[c * 4 + 3]!, tones[0], tones[1]);
      }
      this.lines(g, worth.lines, poseOf, lights, shot, palette, haze, { W, H, f, dot1, right, up, ahead });
    });
    const [sr, sg, sb] = palette.shadow.map((v) => v * 255), alpha = palette.shadowAlpha * 255;
    const foot = this.foot * dot1, soft = (i: number) => (foot > 0 ? smooth((H - Math.floor(i / W) - 0.5) / foot) * smooth((Math.min(i % W, W - 1 - (i % W)) + 0.5) / foot) : 1);
    for (let i = 0; i < shadows.length; i++) if (shadows[i] && px[i * 4 + 3] === 0) { px[i * 4] = sr!; px[i * 4 + 1] = sg!; px[i * 4 + 2] = sb!; px[i * 4 + 3] = alpha * soft(i); }
    this.paper.getContext("2d")!.putImageData(image!, 0, 0);
    const ctx = this.canvas.getContext("2d")!;
    ctx.clearRect(0, 0, width, height); ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.paper, 0, 0, width, height);
  }

  /** Which edges are lines, and how heavy: as `ink.ts` decides it. */
  private lines(g: Read, count: number, poseOf: readonly Pose[], lights: Float32Array, shot: Shot, palette: Palette, haze: readonly [number, number], { W, H, f, dot1, right, up, ahead }: { W: number; H: number; f: number; dot1: number; right: Vec3; up: Vec3; ahead: Vec3 }): void {
    const { depth } = this, px = this.image!.data, { line } = g, at = (m: Pose, o: number): Vec3 => { const [x, y, z] = [line.getFloat32(o, true), line.getFloat32(o + 4, true), line.getFloat32(o + 8, true)]; return [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]]; };
    const dir = (m: Pose, o: number): Vec3 => { const [x, y, z] = [line.getInt8(o) / 127, line.getInt8(o + 1) / 127, line.getInt8(o + 2) / 127]; return [m[0] * x + m[1] * y + m[2] * z, m[4] * x + m[5] * y + m[6] * z, m[8] * x + m[9] * y + m[10] * z]; };
    for (let k = 0; k < count; k++) {
      const o = k * LINE_STRIDE, part = line.getUint16(o + 32, true), m = poseOf[part]!, kind = line.getInt8(o + 27), p0 = at(m, o), n0 = dir(m, o + 24), n1 = dir(m, o + 28), v = sub(shot.eye, p0), f0 = dot(n0, v) > 0, f1 = dot(n1, v) > 0, outline = f0 !== f1;
      if (kind === CREASE ? !(f0 || f1) : kind === SMOOTH ? !outline : kind === FLAT ? !f0 : false) continue;
      const p1 = at(m, o + 12), e0 = sub(p0, shot.eye), e1 = sub(p1, shot.eye), d0 = dot(e0, ahead), d1 = dot(e1, ahead);
      if (d0 < NEAR || d1 < NEAR) continue;
      const [sounds, hand, swing, stop] = [lights[part * 4]!, lights[part * 4 + 1]!, lights[part * 4 + 2]!, Math.max(0.01, lights[part * 4 + 3]!)], t1 = line.getUint8(o + 38) / 255, rings = kind === STRING && (t1 <= 0 || t1 <= stop + 0.03);
      let weight = (line.getInt8(o + 31) * 2) / 100;
      if (kind === CREASE || kind === SMOOTH) { const n: Vec3 = [n0[0] + n1[0], n0[1] + n1[1], n0[2] + n1[2]]; weight = outline ? 0.7 + step(-0.5, 0.7, -dot(norm([n[0] + 1e-4, n[1] + 1e-4, n[2] + 1e-4]), SUNWARD) * palette.heavy) : 0.6; }
      const perPixel = f / d0, w = weight * dot1 + (rings ? swing * perPixel * Math.sin(Math.PI * Math.min(1, t1 / stop)) * 2 : 0), room = (line.getUint16(o + 34, true) / 100) * perPixel;
      let pale = Math.min(1, w);
      if (kind !== STRING || !rings || !swing) { const r = step(0.7, 3.2, room / (weight * dot1 + 0.35 * dot1)); pale *= kind !== STRING && outline ? 0.5 + 0.5 * r : r; }
      const inkNo = line.getUint8(o + 36), name = outline && INKS[inkNo] === "vein" ? "hi" : INKS[inkNo]!;
      if (name === "still") pale *= 0.25 + 0.65 * step(0, 75, p0[2]);
      if (pale < 0.05) continue;
      const strong = kind === STRING ? (rings ? 1 : 0) : 0.85;
      let c = mix(mix(palette.lit[name], palette.sound, Math.max(0, sounds) * (kind === STRING ? strong : outline ? 0 : strong)), palette.hand, hand * strong);
      c = mix(c, palette.ground, Math.min(0.85, Math.max(0, (d0 - haze[0]) * haze[1])));
      const x0 = W / 2 + dot(e0, right) * (f / d0), y0 = H / 2 - dot(e0, up) * (f / d0), x1 = W / 2 + dot(e1, right) * (f / d1), y1 = H / 2 - dot(e1, up) * (f / d1), length = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)), steps = Math.ceil(length);
      if (steps > 20_000 || (x0 < 0 && x1 < 0) || (y0 < 0 && y1 < 0) || (x0 > W && x1 > W) || (y0 > H && y1 > H)) continue;
      const lift = 0.05 + (d0 / f) * (kind === FLAT ? 1.6 : 1.1) + 0.02, half = Math.max(1, w) / 2, flatter = Math.abs(x1 - x0) >= Math.abs(y1 - y0), [r, gr, b] = [c[0] * 255, c[1] * 255, c[2] * 255];
      for (let s = 0; s <= steps; s++) {
        const u = steps ? s / steps : 0, x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u, z = 1 / (1 / (1 / d0 + (1 / d1 - 1 / d0) * u) - lift);
        // Across the line, as many as it is wide.
        const mid = flatter ? y : x;
        for (let q = Math.floor(mid - half + 0.5); q < mid + half + 0.5 && q <= mid + half; q++) {
          const X = flatter ? Math.floor(x) : q, Y = flatter ? q : Math.floor(y);
          if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
          const i = Y * W + X;
          if (z < depth[i]!) continue;
          const j = i * 4, a = pale, under = px[j + 3]! / 255, out = a + under * (1 - a);
          px[j] = (r * a + px[j]! * under * (1 - a)) / out; px[j + 1] = (gr * a + px[j + 1]! * under * (1 - a)) / out; px[j + 2] = (b * a + px[j + 2]! * under * (1 - a)) / out; px[j + 3] = out * 255;
        }
      }
    }
  }
}
