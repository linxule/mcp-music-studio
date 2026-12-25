/** @file What of a picture goes with the music, in two long lists, for whoever draws it: everybody's parts, how much each sounds, and the poses of all that moves. Written only where something changes. */
import { dot, norm, type Vec3 } from "../solids";
import type { Mesh } from "./mesh";
import type { Axes, Pose } from "./space";

/** Something that stands on the stage: its mesh, and a pose for each thing in it that moves by itself. */
export interface Thing { mesh: Mesh; /** The same, for close by. */ fine?: Mesh; poses: Pose[]; /** Which of the poses each part has. */ of: (part: number) => number }

/** Texels in a row of the two tables of parts (two each) and poses (three each). Everybody's stand in one long list, so that nobody has too many: every chip has room for 2048 in a row, and for as many rows. */
export const ROW = 1536;

/** Where the light comes from. */
export const SUNWARD: Vec3 = norm([-0.55, -0.5, 1.05]);

export class Tables {
  /** For each part its pose, how much it sounds, how much it is your hand's, how far it swings (cm), and over how much of its length. */
  parts = new Float32Array(0);
  poses = new Float32Array(0);
  things: readonly Thing[] = [];
  /** Where each thing's parts and poses begin. */
  first: readonly (readonly [part: number, pose: number])[] = [];
  /** For each thing: what is round all the parts that share a pose, its middle and how far it goes (cm). */
  private balls: Float32Array[] = [];

  /** Who stands there, with nobody lit. */
  protected seat(things: readonly Thing[]): void {
    let [parts, poses] = [0, 0];
    this.things = things;
    this.first = things.map((t) => { const at = [parts, poses] as const; parts += t.mesh.parts.length; poses += t.poses.length; return at; });
    const table = (texels: number) => new Float32Array(Math.max(1, Math.ceil(texels / ROW)) * ROW * 4);
    this.parts = table(parts * 2); this.poses = table(poses * 3);
    this.balls = things.map(ballsOf);
    things.forEach((thing, t) => {
      thing.mesh.parts.forEach((_, p) => { const at = (this.first[t]![0] + p) * 8; this.parts[at] = thing.of(p); this.parts[at + 4] = 1; });
      thing.poses.forEach((pose, k) => this.pose(t, k, pose));
    });
  }
  pose(thing: number, k: number, pose: Pose): void { this.poses.set(pose, (this.first[thing]![1] + k) * 12); }
  light(thing: number, part: number, sounds: number, hand = 0, swing = 0, stop = 1): void { const at = (this.first[thing]![0] + part) * 8, { parts } = this; parts[at + 1] = sounds; parts[at + 2] = hand; parts[at + 3] = swing; parts[at + 4] = stop; }
  /** Whether a thing may be in the picture, or is quite beside it, for a camera whose picture is so wide and high as far away as it is long. */
  protected isIn(thing: number, { right, up, ahead }: Axes, eye: Vec3, wide: number, high: number): boolean {
    const { poses } = this, balls = this.balls[thing]!, first = this.first[thing]![1] * 12, [w, h] = [Math.hypot(1, wide), Math.hypot(1, high)];
    for (let k = 0, o = first; k < balls.length; k += 4, o += 12) {
      const [x, y, z, r] = [balls[k]!, balls[k + 1]!, balls[k + 2]!, balls[k + 3]!];
      if (r < 0) continue;
      const v = [0, 4, 8].map((n, i) => poses[o + n]! * x + poses[o + n + 1]! * y + poses[o + n + 2]! * z + poses[o + n + 3]! - eye[i]!) as unknown as Vec3, far = dot(v, ahead);
      if (far > -r && Math.abs(dot(v, right)) < wide * far + w * r && Math.abs(dot(v, up)) < high * far + h * r) return true;
    }
    return false;
  }
  /** How many centimetres a dot is where a thing stands, if one is `dot` as far away as it is high; and which of its meshes is made finely enough for that. */
  protected seen(thing: number, eye: readonly [number, number, number], dot: number): { mesh: Mesh; cm: number } {
    const { poses, things } = this, o = this.first[thing]![1] * 12, { mesh, fine } = things[thing]!, cm = dot * Math.max(20, Math.hypot(eye[0] - poses[o + 3]!, eye[1] - poses[o + 7]!, eye[2] - poses[o + 11]!) - 100);
    return { mesh: fine && cm < 0.42 ? fine : mesh, cm };
  }
}

/** What is round all the parts of a thing that share a pose, for each of its poses: less than nothing where there is none. A line is a little wider than what it is the edge of. */
function ballsOf({ mesh, poses, of }: Thing): Float32Array {
  const boxes = poses.map(() => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]), out = new Float32Array(poses.length * 4);
  mesh.parts.forEach(({ box: { min, max } }, p) => { const b = boxes[of(p)]!; for (const [k, low, high] of [[0, min[0], max[0]], [1, -max[1], -min[1]], [2, min[2], max[2]]] as const) { b[k] = Math.min(b[k]!, low); b[k + 3] = Math.max(b[k + 3]!, high); } });
  boxes.forEach(([a, b, c, d, e, f], k) => out.set(a! > d! ? [0, 0, 0, -1] : [(a! + d!) / 2, (b! + e!) / 2, (c! + f!) / 2, Math.hypot(d! - a!, e! - b!, f! - c!) / 2 + 5], k * 4));
  return out;
}
