/** @file What is under a point of the picture: a key, a string's stop, a drum, or an instrument. */
import type { Solids } from "./camera";
import { add, bounds, cross, dot, norm, scale, sub, type Box3, type Decal, type Part, type Vec3 } from "./solids";
import { aimed, axesOf, placed, seenAt, type Pose, type Shot } from "./ink/space";
import type { Seat } from "./scene";

/** A point of the picture, from -1 to 1 to the right and up, as the direction one looks in. */
export function through(shot: Shot, aspect: number, x: number, y: number): Vec3 {
  const { right, up, ahead } = axesOf(norm(sub(shot.at, shot.eye)));
  return norm([0, 1, 2].map((k) => ahead[k]! + right[k]! * x * shot.lens * aspect + up[k]! * y * shot.lens) as unknown as Vec3);
}

/** The way back into a pose's own frame. */
const back = (m: Pose): Pose => {
  const r: Pose = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0], o = aimed(r, [m[3], m[7], m[11]]);
  return [r[0], r[1], r[2], -o[0], r[4], r[5], r[6], -o[1], r[8], r[9], r[10], -o[2]];
};

/** Whether a ray meets a box, before `most`. */
function meets(o: Vec3, d: Vec3, { min, max }: Part["box"], most: number): boolean {
  let [a, b] = [0, most];
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]!) < 1e-9) { if (o[k]! < min[k]! - 0.01 || o[k]! > max[k]! + 0.01) return false; continue; }
    const p = (min[k]! - 0.01 - o[k]!) / d[k]!, q = (max[k]! + 0.01 - o[k]!) / d[k]!;
    a = Math.max(a, Math.min(p, q)); b = Math.min(b, Math.max(p, q));
  }
  return a <= b;
}

/** How far along a ray it meets a flat polygon, or Infinity. */
function onFace(o: Vec3, d: Vec3, pts: readonly Vec3[], n: Vec3): number {
  const facing = dot(d, n);
  if (facing >= -1e-9) return Infinity;
  const t = dot(sub(pts[0]!, o), n) / facing;
  if (t <= 0) return Infinity;
  const p: Vec3 = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t], drop = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2;
  const u = (drop + 1) % 3, v = (drop + 2) % 3;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [a, b] = [pts[i]!, pts[j]!]; if (a[v]! > p[v]! !== b[v]! > p[v]! && p[u]! < ((b[u]! - a[u]!) * (p[v]! - a[v]!)) / (b[v]! - a[v]!) + a[u]!) inside = !inside; }
  return inside ? t : Infinity;
}

/** Where one presses a key, in the room: on a drum's skin or a bar from above, on a woodwind's key in its middle. */
export function pressAt(seat: Seat, key: string): Vec3 {
  const { min, max } = seat.figure.parts.find((p) => p.key === key)!.box;
  return placed(seat.now, [(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, key.startsWith("d:") ? max[2] : (min[2] + max[2]) / 2]);
}

/** What the player moves about is not where it was made; one presses what it goes to. */
const AWAY = new Set<string | undefined>(["bow", "slide", "plectrum"]);

/** All of a figure that one can press lies in this box, so that whoever is not in the line of sight costs one question and not hundreds. */
const boxes = new WeakMap<readonly Part[], Box3>();
function boxOf(parts: readonly Part[]): Box3 {
  let all = boxes.get(parts);
  if (!all) {
    const cell = ({ o, u, v, rect }: Decal) => !rect ? [] : [rect[0], rect[2]].flatMap((x) => [rect[1], rect[3]].map((y) => add(o, add(scale(u, x), scale(v, y)))));
    all = bounds(parts.filter((part) => !AWAY.has(part.limb)).flatMap((part) => part.mat === "cell" ? part.decals.flatMap(cell) : [part.box.min, part.box.max]));
    boxes.set(parts, all);
  }
  return all;
}

export interface Hit { seat: Seat; key: string | null }

/** The nearest thing along one line of sight. */
function along(seats: readonly Seat[], eye: Vec3, d: Vec3): { hit: Hit; far: number } | null {
  let best: { hit: Hit; far: number } | null = null;
  for (const seat of seats) {
    const into = back(seat.now), flip = (v: Vec3): Vec3 => [v[0], -v[1], v[2]];
    const o = flip([into[0] * eye[0] + into[1] * eye[1] + into[2] * eye[2] + into[3], into[4] * eye[0] + into[5] * eye[1] + into[6] * eye[2] + into[7], into[8] * eye[0] + into[9] * eye[1] + into[10] * eye[2] + into[11]]), way = flip(aimed(into, d));
    if (!meets(o, way, boxOf(seat.figure.parts), best?.far ?? Infinity)) continue;
    let cell: string | null = null, cellAt = Infinity, near = Infinity, key: string | null = null;
    for (const part of seat.figure.parts) {
      if (AWAY.has(part.limb)) continue;
      if (part.mat === "cell") {
        for (const { o: at, u, v, rect } of part.decals) {
          if (!rect) continue;
          const n = norm(cross(u, v)), facing = dot(way, n), t = Math.abs(facing) < 1e-6 ? -1 : dot(sub(at, o), n) / facing;
          if (t <= 0 || t >= cellAt) continue;
          const p = sub([o[0] + way[0] * t, o[1] + way[1] * t, o[2] + way[2] * t], at), [x, y] = [dot(p, u) / dot(u, u), dot(p, v) / dot(v, v)];
          if (x >= rect[0] && x <= rect[2] && y >= rect[1] && y <= rect[3]) { cell = part.key ?? null; cellAt = t; }
        }
        continue;
      }
      if (!meets(o, way, part.box, near)) continue;
      // A bell's mouth is painted a hair before the bell, and that is what one presses there.
      const behind = part.mat === "hollow" && !part.key ? 0.2 : 0;
      for (const f of part.faces) { const t = onFace(o, way, f.pts, f.n) + behind; if (t < near) { near = t; key = part.key && !part.key.startsWith("bow") ? part.key : null; } }
    }
    // A stop lies on its fingerboard, or a little in front.
    if (cell && cellAt < near + 1.5) { near = Math.min(near, cellAt); key = cell; }
    if (near < (best?.far ?? Infinity)) best = { hit: { seat, key }, far: near };
  }
  return best;
}

/** What is at a point (-1 to 1, right and up); `slack` around it for a finger, or for something as thin as a stick. */
export function pick(seats: readonly Seat[], shot: Shot, aspect: number, x: number, y: number, slack = 0): Hit | null {
  const at = (dx: number, dy: number) => along(seats, shot.eye, through(shot, aspect, x + dx / aspect, y + dy))?.hit ?? null;
  const straight = at(0, 0);
  if (straight?.key || !slack) return straight;
  // A ring is pressed in its middle, where there is nothing: the nearest key within reach, on the side that is seen.
  if (straight) {
    const { seat } = straight, far = along([seat], shot.eye, through(shot, aspect, x, y))!.far;
    let key: string | null = null, least = slack;
    for (const k of seat.byKey.keys()) {
      if (seat.figure.pitchOf(k) === null || /^s\d+$/.test(k)) continue;
      const [px, py, ahead] = seenAt(shot, aspect, pressAt(seat, k)), off = Math.hypot((px - x) * aspect, py - y), p = sub(pressAt(seat, k), shot.eye);
      if (ahead > 0 && off < least && Math.hypot(...p) < far + 0.6) { least = off; key = k; }
    }
    if (key) return { seat, key };
  }
  const round = [0, 1, 2, 3, 4, 5].map((k) => at(Math.cos((k * Math.PI) / 3) * slack, Math.sin((k * Math.PI) / 3) * slack));
  const found = round.find((h) => h?.key && (!straight || h.seat === straight.seat)) ?? straight ?? round.find(Boolean);
  if (found) return found;
  // Inside the outline of somebody who is all in the picture: a violin is mostly air. Whoever is beside the eye or behind it would have one as large as the picture.
  for (const seat of seats) {
    const s = seat.outer.map((p) => seenAt(shot, aspect, p)), xs = s.map((p) => p[0]), ys = s.map((p) => p[1]);
    if (s.some(([px, py, ahead]) => ahead < 1 || Math.abs(px) > 1 || Math.abs(py) > 1)) continue;
    if (x > Math.min(...xs) && x < Math.max(...xs) && y > Math.min(...ys) && y < Math.max(...ys)) return { seat, key: null };
  }
  return null;
}

/** Whether a part is closed all round. A skin, a string or a drawing on something is not, and nobody can be inside of it. */
const closed = new WeakMap<Part, boolean>();
const isClosed = (part: Part): boolean => {
  const known = closed.get(part);
  if (known !== undefined) return known;
  let [sum, all]: [Vec3, number] = [[0, 0, 0], 0];
  for (const { pts } of part.faces) for (let i = 1; i + 1 < pts.length; i++) { const a = cross(sub(pts[i]!, pts[0]!), sub(pts[i + 1]!, pts[0]!)); sum = [sum[0] + a[0], sum[1] + a[1], sum[2] + a[2]]; all += Math.hypot(...a); }
  const is = part.faces.length > 3 && Math.hypot(...sum) < 1e-3 * all;
  closed.set(part, is);
  return is;
};

/** The instruments, for an eye that is moved among them. */
export const solidsOf = (seats: readonly Seat[]): Solids => ({
  ahead: (from, way) => along(seats, from, way)?.far ?? Infinity,
  around: (at) => seats.some((seat) => {
    const m = back(seat.now), p: Vec3 = [m[0] * at[0] + m[1] * at[1] + m[2] * at[2] + m[3], -(m[4] * at[0] + m[5] * at[1] + m[6] * at[2] + m[7]), m[8] * at[0] + m[9] * at[1] + m[10] * at[2] + m[11]];
    return seat.figure.parts.some((part) => {
      if (AWAY.has(part.limb) || part.mat === "cell" || [0, 1, 2].some((k) => p[k]! < part.box.min[k]! || p[k]! > part.box.max[k]!) || !isClosed(part)) return false;
      // Out of a closed body one comes through one more wall than into it.
      let walls = 0;
      for (const f of part.faces) { if (onFace(p, ODD, f.pts, f.n) < Infinity) walls--; if (onFace(p, ODD, f.pts, scale(f.n, -1)) < Infinity) walls++; }
      return walls > 0;
    });
  }),
});
/** A direction along which nothing is built. */
const ODD: Vec3 = norm([0.3171, 0.5437, 0.7773]);
