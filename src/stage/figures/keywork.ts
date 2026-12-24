/**
 * @file What saxophones, oboes and bassoons have in common: a tube, and the keys on it. A key is made as
 * it is on the bench: a rod along the tube, and on it, by an arm each, what a finger presses and the cups
 * that go down with it, or, beyond the rod, come up.
 */
import { add, cross, dot, madeWithin, norm, part, rod, scale, sidesOf, sub, translate, unionBox, type Face, type Part, type PartOptions, type Vec3 } from "../solids";
import { pitchForKey, type FingeringChart } from "../fingerings";
import { RAD, loftRings, ring3d, spin, woodwindLight, type Figure, type FigureKind } from "./common";

const SIDE: Vec3 = [1, 0, 0];
export const plus = (a: Vec3, b: Vec3, k = 1): Vec3 => add(a, scale(b, k));

/** Where a tube's middle is, which way it goes on, where its front looks, and how thick it is. */
interface Station { c: Vec3; t: Vec3; f: Vec3; r: number }
/** So long, turning by so many degrees, up to this radius. */
export type Piece = readonly [long: number, turn: number, r: number];

/**
 * A tube as it is bent: from (x, y, z), setting out in the direction `deg` (0 is +y, 90 is up), piece by piece. Its front
 * is to the left of its way. `wide`: so much further than its radius it reaches to both sides. `k`: how much larger all of it is.
 */
export class Tube {
  private readonly ends: { s: number; y: number; z: number; a: number; r: number; piece: Piece }[] = [];
  readonly long: number;
  constructor(private readonly x: number, y: number, z: number, deg: number, r: number, pieces: readonly Piece[], readonly k = 1, private readonly wide = 0) {
    let s = 0;
    r *= k;
    for (const [long, turn, to] of pieces) {
      this.ends.push({ s, y, z, a: deg * RAD, r, piece: [long * k, turn, to * k] });
      s += long * k; deg += turn; r = to * k;
      [, y, z] = this.at(s).c;
    }
    this.long = s;
  }
  at(s: number): Station {
    const { ends } = this, i = Math.max(0, ends.findLastIndex((e) => e.s <= s + 1e-6)), { s: from, y, z, a, r, piece: [long, turn, to] } = ends[i]!;
    const far = s - from, u = far / long, half = (turn * RAD * u) / 2, b = a + 2 * half, chord = far * (half ? Math.sin(half) / half : 1);
    // How fast it opens changes little by little.
    const slope = (j: number) => { const e = ends[j] ?? ends[i]!; return (e.piece[2] - e.r) / e.piece[0] / 2; }, here = slope(i);
    return {
      c: [this.x, y + Math.cos(a + half) * chord, z + Math.sin(a + half) * chord], t: [0, Math.cos(b), Math.sin(b)], f: [0, -Math.sin(b), Math.cos(b)],
      r: r + (to - r) * u * u * (3 - 2 * u) + far * (1 - u) * ((slope(i - 1) + here) * (1 - u) - (here + slope(i + 1)) * u),
    };
  }
  /** Around it at `s`. */
  ring(s: number, grow = 0, n = 24): Vec3[] { const { c, f, r } = this.at(s); return ring3d(c, SIDE, f, r + this.wide + grow, n, r + grow); }
  /** Its wall from `from` to `to`, `grow` thicker than it is; from the inside, if one looks into it. */
  wall(from = 0, to = this.long, grow = 0, inside = false): Face[] {
    const stops = new Set([from, to]);
    for (const { s, r, piece: [long, turn] } of this.ends) for (let k = 0, n = Math.max(long < 6 * r ? 3 : 1, Math.ceil(Math.abs(turn) * sidesOf(8) / 360)); k < n; k++) stops.add(s + (long * k) / n);
    const ways = [...stops].filter((s) => s >= from && s <= to).sort((a, b) => a - b), n = sidesOf(Math.max(...ways.map((s) => this.at(s).r)) + grow);
    const faces = loftRings(ways.map((s) => this.ring(s, grow, n)), { caps: !inside });
    return inside ? faces.map((q) => ({ ...q, n: scale(q.n, -1) })) : faces;
  }
  /** Which way is out, `phi` degrees from its front toward +x (the player's left). */
  out(phi: number, s: number): Vec3 { const { f, r } = this.at(s); return norm(plus(scale(f, Math.cos(phi * RAD) * (r + this.wide)), SIDE, Math.sin(phi * RAD) * r)); }
  /** …and a place there, `lift` above the wall. */
  spot(phi: number, s: number, lift = 0): Vec3 { const { c, f, r } = this.at(s); return plus(plus(plus(c, f, Math.cos(phi * RAD) * r), SIDE, Math.sin(phi * RAD) * (r + this.wide)), this.out(phi, s), lift); }
}

/** The parts of something, as they are made. */
export class Bench {
  readonly parts: Part[] = [];
  private readonly hinges = new Map<string, readonly [Vec3, number]>();
  put(mat: string, faces: Face[], opts?: PartOptions): void { this.parts.push(part(mat, faces, opts)); }
  /** What sounds first: a reed, a mouthpiece. */
  blown(...rings: Vec3[][]): void { this.put("cane", loftRings(rings, { caps: true }), { key: "blow", cls: "blow" }); }
  /** A double reed on the end of its tube: a wound foot, and two blades that become wide and flat, `long` together. */
  reed(tube: Tube, foot: number, long: number, wide: number): void {
    const { c, t, f } = tube.at(tube.long), across = (u: number, w: number, h: number) => ring3d(plus(c, t, u), SIDE, f, w, 14, h);
    this.put("felt", loftRings([across(-0.2, 0.38, 0.38), across(foot, 0.38, 0.33)], { caps: true }));
    this.blown(across(foot, 0.36, 0.3), across(foot + long * 0.35, 0.42, 0.22), across(foot + long, wide, 0.05));
  }
  private post(tube: Tube, phi: number, s: number, h: number, w: number): void {
    this.put("silver", spin(tube.spot(phi, s, -0.1), tube.out(phi, s), [[w * 2, 0], [w, h * 0.3], [w, h - w], [w * 1.9, h], [w * 1.9, h + w * 2], [w, h + w * 2.9]], 6, [1]));
  }
  /** A hole that a finger closes, or `half` of it. */
  hole(tube: Tube, key: string, phi: number, s: number, r: number, half = false): void {
    const n = tube.out(phi, s), pts = ring3d(tube.spot(phi, s, half ? 0.07 : 0.05), norm(cross(n, tube.at(s).t)), tube.at(s).t, r, 20);
    this.put("hollow", [{ n, pts: half ? pts.slice(0, 11) : pts }], { key, cls: "hole" });
  }
  /**
   * Keys on a tube, which has to go straight up or down where their rods are; that is as far as `straight`. `high`: how far a
   * rod is from the wall, `wire`: how thick it is. The chimneys of the holes are of `mat`, as the tube is.
   *
   * One key after another, with a semicolon between them: its name (none, if nobody presses it), degrees from the tube's front to
   * its rod, and what hangs on it, with commas between, the finger's own place first: degrees, centimetres along the tube, and a
   * cup's radius; or a pearl's, and 0; or half the length and half the width of what a finger lies on;
   * or nothing but a post. What has no name is thinner: the steel that several short keys turn on is one long key without any.
   */
  keys(tube: Tube, mat: string, high: number, wire: number, table: string, straight = tube.long): void {
    const top = tube.spot(0, 0)[2], down = Math.sign(tube.at(0).t[2]), { k } = tube, at = tube.spot.bind(tube);
    for (const line of table.split(";")) {
      const [, name = "", rodAt, list = ""] = /^(\w*) (\S+) (.*)/.exec(line)!, hinge = Number(rodAt), items = list.split(",").map((item) => item.split(" ").map(Number)).map(([phi = 0, s = 0, a = 0, b]) => ({ phi, s: s * k, a: a * k, b: b && b * k }));
      const opts = name ? { key: name, cls: "wkey", limb: name } : {}, first = items[0]!, along = items.map(({ phi, s }) => Math.min(straight, (at(phi, s)[2] - top) * down));
      // Each piece by itself, so that from far away the thin ones need not be drawn; what the finger is on comes first: a press means that.
      const [from, to] = [Math.min(...along) - wire * 3, Math.max(...along) + wire * 3];
      // How far each goes down while the key turns, against its angle: below zero it comes up.
      const p = at(hinge, from, high), arm = ({ phi, s }: { phi: number; s: number }) => { const q = sub(at(phi, s, high), p), o = tube.out(phi, s); return q[0] * o[1] - q[1] * o[0]; }, side = Math.sign(arm(first));
      items.forEach(({ phi, s, a, b }, i) => {
        if (!a) return this.post(tube, phi, s, high, wire);
        const o = tube.out(phi, s), { r, t } = tube.at(s), cup = b === undefined, turn = phi - hinge;
        // What goes down stands open above its hole; the rest lies on it.
        const hole = high * 0.25, rest = cup && arm({ phi, s }) * side > 0 ? high * 0.6 : hole, end = at(phi, s, cup ? rest + high * 0.4 : high);
        // The arm goes round the tube, not through it, and over a cup to its middle.
        const bare = Math.max(0, Math.abs(turn) - (cup ? Math.asin(Math.min(1, a / (r + high))) / RAD : 0)), n = s > straight ? 1 : Math.ceil(bare / 40) || 1;
        const way = Array.from({ length: n }, (_, j) => at(hinge + (Math.sign(turn) * bare * j) / n, along[i]!, high)), v = sub(way.at(-1)!, end);
        if (cup) this.put(mat, spin(at(phi, s, -r * 0.4), o, [[a * 0.85, 0], [a * 0.85, r * 0.4 + hole]]));
        // Round enough for close by, always: somebody may come while the music plays.
        this.put("silver", madeWithin(0.03, () => b
          ? loftRings([0, 1, 1.6].map((h, j) => ring3d(at(phi, s, high + h * wire), t, norm(cross(o, t)), a - (j > 1 ? wire : 0), sidesOf(a), b - (j > 1 ? wire : 0))), { caps: true, creases: [1] })
          : spin(at(phi, s, cup ? rest : high), o, [[a, 0], [a, high * 0.25], [a * 0.8, high * 0.35]], 6, [1, 2])), opts);
        this.put("silver", wires([...way, ...(cup ? [plus(end, norm(plus(v, o, -dot(v, o))), a * 0.95)] : []), end], wire * 0.8), opts);
      });
      this.put("silver", rod(at(hinge, from, high), at(hinge, to, high), name ? wire : wire * 0.6), opts);
      if (name) {
        // The finger's side goes down, until the cup that is furthest out is on its hole.
        this.hinges.set(name, [p, side * Math.min(12, (high * 0.35) / Math.max(...items.filter((it) => it === first || (it.a && it.b === undefined)).map((it) => arm(it) * side)) / RAD)]);
      }
      if (to - from > high * 4) for (const s of [from, to]) this.post(tube, hinge, s, high, wire);
    }
  }
  /** What is made about the origin, on its own footprint. `held`: where it meets the lips; `alone`: what some keys play by themselves. */
  figure(kind: FigureKind, chart: FingeringChart, held: Vec3, alone: Record<string, number> = {}): Figure {
    const box = (parts: readonly Part[]) => unionBox(parts.map((p) => p.box)), { min, max } = box(this.parts), to = scale(min, -1), parts = translate(this.parts, to);
    return {
      kind, parts, size: sub(max, min), held: add(held, to), focus: box([...this.hinges.keys()].map((key) => parts.find((p) => p.key === key)!)),
      hinges: new Map([...this.hinges].map(([name, [at, deg]]) => [name, [add(at, to), deg]])),
      light: woodwindLight(chart), pitchOf: (key) => alone[key] ?? pitchForKey(chart, key === "blow" ? "" : key),
    };
  }
}

/** Rods from point to point. */
export const wires = (pts: readonly Vec3[], r: number): Face[] => pts.slice(1).flatMap((p, k) => rod(pts[k]!, p, r));
