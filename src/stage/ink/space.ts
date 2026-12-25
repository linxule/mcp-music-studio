/**
 * @file Space for the Stage: poses, and one camera. x right, y away from the audience, z up,
 * in centimetres. No DOM.
 */
import { add, cross, dot, norm, scale, sub, type Vec3 } from "../solids";

/** A turn and a move: three rows of four. */
export type Pose = readonly [number, number, number, number, number, number, number, number, number, number, number, number];

export const STILL: Pose = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
export const moved = (x: number, y: number, z: number): Pose => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z];
/** Turned by `deg` about an axis through the origin, as a right hand's fingers close round it. */
export function turned(axis: "x" | "y" | "z", deg: number): Pose {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return axis === "x" ? [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0] : axis === "y" ? [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0] : [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0];
}
/** The last is done first, as it is written: put(moved(…), turned(…)) turns, then moves. */
export function put(...poses: Pose[]): Pose {
  return poses.reduce((a, b) => {
    const out: number[] = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) out.push(a[r * 4]! * b[c]! + a[r * 4 + 1]! * b[4 + c]! + a[r * 4 + 2]! * b[8 + c]! + (c === 3 ? a[r * 4 + 3]! : 0));
    return out as unknown as Pose;
  });
}
export const about = (p: Vec3, ...poses: Pose[]): Pose => put(moved(...p), ...poses, moved(-p[0], -p[1], -p[2]));
export const placed = (m: Pose, p: Vec3): Vec3 => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]];
export const aimed = (m: Pose, v: Vec3): Vec3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[4] * v[0] + m[5] * v[1] + m[6] * v[2], m[8] * v[0] + m[9] * v[1] + m[10] * v[2]];

/** Where the camera stands and what it looks at. `lens`: half the picture's height, as far away as it is high. */
export interface Shot { eye: Vec3; at: Vec3; lens: number }

export interface Axes { right: Vec3; up: Vec3; ahead: Vec3 }
export const axesOf = (ahead: Vec3): Axes => {
  const right = norm(cross(ahead, [0, 0, 1]));
  return { right, up: cross(right, ahead), ahead };
};

/** The direction somebody looks in who stands `round` degrees to the right of the middle and looks down by `down`. */
export function looking(round: number, down: number): Vec3 {
  const [a, b] = [(round * Math.PI) / 180, (down * Math.PI) / 180];
  return [-Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b), -Math.sin(b)];
}

/** Room at the edges, each as a part of the picture's half. */
export interface Margins { left: number; right: number; top: number; bottom: number }

/** So many directions all round. With a hundred the end of an oboe lay between two of them, and was cut off from some sides. */
const ROUND = 400;
/** Those of `points` that are furthest out in some direction: enough to frame them all. */
export function outermost(points: readonly Vec3[]): Vec3[] {
  const out = new Set<Vec3>(), all = new Float64Array(points.length * 3);
  points.forEach((p, i) => all.set(p, i * 3));
  for (let i = 0; i < ROUND && points.length; i++) {
    const z = 1 - (2 * (i + 0.5)) / ROUND, r = Math.sqrt(1 - z * z), a = i * 2.399963, x = r * Math.cos(a), y = r * Math.sin(a);
    let best = 0, most = -Infinity;
    for (let k = 0; k < all.length; k += 3) { const v = all[k]! * x + all[k + 1]! * y + all[k + 2]! * z; if (v > most) { most = v; best = k; } }
    out.add(points[best / 3]!);
  }
  return [...out];
}

/** As near as the camera can come, looking that way, with every one of `points` inside the margins and the whole of them in the middle. */
export function framed(points: readonly Vec3[], ahead: Vec3, lens: number, aspect: number, margins: Margins): Shot {
  const { right, up } = axesOf(ahead);
  const edge = (dir: Vec3, t: number) => { let m = -Infinity; for (const p of points) m = Math.max(m, dot(p, dir) - t * dot(p, ahead)); return m; };
  const [tx, ty] = [lens * aspect, lens];
  const [r, l, t, b] = [tx * (1 - margins.right), tx * (1 - margins.left), ty * (1 - margins.top), ty * (1 - margins.bottom)];
  const [R, L, T, B] = [edge(right, r), edge(scale(right, -1), l), edge(up, t), edge(scale(up, -1), b)];
  const back = Math.min(-(R + L) / (r + l), -(T + B) / (t + b));
  // In the direction that has room to spare, the middle.
  const x = (R + r * back - (L + l * back)) / 2, y = (T + t * back - (B + b * back)) / 2;
  const eye = add(add(scale(right, x), scale(up, y)), scale(ahead, back));
  const far = Math.max(1, points.reduce((s, p) => s + dot(sub(p, eye), ahead), 0) / points.length);
  return { eye, at: add(eye, scale(ahead, far)), lens };
}

/** Column by column, as WebGL wants it. However far away something is, it is there: a band of forty is seen from forty metres. */
export function projection({ eye, at, lens }: Shot, aspect: number, near: number): Float32Array {
  const { right, up, ahead } = axesOf(norm(sub(at, eye)));
  const rows = [
    [...scale(right, 1 / (lens * aspect)), -dot(right, eye) / (lens * aspect)],
    [...scale(up, 1 / lens), -dot(up, eye) / lens],
    [...ahead, -dot(ahead, eye) - 2 * near],
    [...ahead, -dot(ahead, eye)],
  ] as number[][];
  return new Float32Array([0, 1, 2, 3].flatMap((c) => rows.map((r) => r[c]!)));
}

/** Where a point is in the picture: from -1 to 1, right and up, and how far away. */
export const seenAt = (shot: Shot, aspect: number, p: Vec3): Vec3 => seenBy(shot, aspect)(p);
/** The same for many points. */
export function seenBy({ eye, at, lens }: Shot, aspect: number): (p: Vec3) => Vec3 {
  const { right, up, ahead } = axesOf(norm(sub(at, eye)));
  return (p) => { const v = sub(p, eye), d = dot(v, ahead); return [dot(v, right) / (d * lens * aspect), dot(v, up) / (d * lens), d]; };
}
