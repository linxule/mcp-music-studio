/**
 * @file What is struck with sticks or mallets: which hand takes which note, and where its stick
 * is at a moment. It falls on the beat, springs back, and waits in the air. In a figure's own
 * frame (y toward whoever plays, z up); like all of the playing, worked out from the notes alone.
 */
import type { Figure } from "./figures";
import { add, cylinder, lathe, norm, part, scale, sub, type Part, type Vec3 } from "./solids";
import { lastBy, smooth } from "./playing";
import type { StageNote } from "./stage-model";

/** Lying along +x, its tip at the origin. */
export const stick = (): Part[] => [part("hickory", lathe("x", [0, 0], [[0, 0], [0.34, 0.12], [0.5, 0.6], [0.46, 1.1], [0.3, 1.5], [0.42, 4], [0.7, 11], [0.7, 39.8], [0.45, 40.5], [0, 40.6]], 10, []))];
export const mallet = (): Part[] => [
  part("yarn", lathe("x", [0, 0], [[0, -1.5], [0.9, -1.25], [1.5, -0.5], [1.6, 0], [1.5, 0.6], [0.9, 1.3], [0.3, 1.5]], 14, [])),
  part("hickory", cylinder("x", [0, 0], 0.32, 0.36, 1.4, 38, 8)),
];

interface Hit { start: number; to: Vec3; loud: number }
/** A stick: where its tip is, which way its other end lies, and how far it is lifted (degrees). */
export interface StickAt { tip: Vec3; along: Vec3; lift: number }

/** How high something is at (x, y): the highest of its faces that look up. */
function topOf(parts: readonly Part[], x: number, y: number): number {
  let top = -Infinity;
  for (const { faces } of parts) for (const { pts, n } of faces) {
    if (n[2] < 0.3) continue;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [a, b] = [pts[i]!, pts[j]!]; if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside; }
    if (inside) top = Math.max(top, pts[0]![2] - (n[0] * (x - pts[0]![0]) + n[1] * (y - pts[0]![1])) / n[2]);
  }
  return top;
}

/** How long the arm is that swings a stick, and how soon it is back up. */
const ARM = 31, REBOUND = 0.2;

export class Sticks {
  /** For each stick what it hits, in time. */
  private readonly hits: Hit[][];
  readonly count: number;

  constructor(private readonly figure: Figure, notes: readonly StageNote[]) {
    this.drums = figure.kind === "drums";
    const chords: StageNote[][] = [];
    for (const n of notes) { const last = chords.at(-1); if (last && n.start - last[0]!.start < 0.02) { if (!last.some((m) => m.pitch === n.pitch)) last.push(n); } else chords.push([n]); }
    this.count = this.drums ? 2 : Math.min(4, Math.max(2, ...chords.map((c) => c.length)));
    this.hits = Array.from({ length: this.count }, () => []);
    const places = new Map<string, Vec3>(), place = (pitch: number) => { const key = figure.light([pitch])[0]!; return places.get(key) ?? places.set(key, this.placeOf(key)).get(key)!; };
    /** When each was last used: whoever has waited longer takes a single note. */
    const used = this.hits.map((_, i) => -1 + i * 0.01);
    for (const chord of chords) {
      const free = new Set(this.hits.keys());
      const give = (hand: number, n: StageNote) => { if (!free.delete(hand)) return; used[hand] = n.start; this.hits[hand]!.push({ start: n.start, to: place(n.pitch), loud: n.loud }); };
      if (this.drums) {
        // The right hand keeps time, the left has the snare, and the feet have the kick and the pedal.
        const struck = chord.map((n) => ({ n, piece: figure.light([n.pitch])[0]!.slice(2) })).filter(({ n, piece }) => piece !== "kick" && n.pitch !== 44);
        const keeps = (p: string) => ["ride", "hat", "crash", "block"].includes(p);
        struck.sort((a, b) => Number(keeps(b.piece)) - Number(keeps(a.piece)));
        for (const { n, piece } of struck) { const wants = keeps(piece) || piece === "ftom" ? 1 : piece === "snare" ? 0 : used[0]! <= used[1]! ? 0 : 1; give(free.has(wants) ? wants : 1 - wants, n); }
      } else if (chord.length === 1) {
        // Of the two in the middle, the one that is free; and if both are, the one on that side.
        const [a, b] = [Math.ceil(this.count / 2) - 1, Math.ceil(this.count / 2)], n = chord[0]!;
        give(n.start - Math.max(used[a]!, used[b]!) > 0.6 ? (n.pitch < (this.lastPitch ?? n.pitch) ? a : b) : used[a]! <= used[b]! ? a : b, n);
        this.lastPitch = n.pitch;
      } else [...chord].sort((a, b) => a.pitch - b.pitch).slice(-this.count).forEach((n, i, all) => give(Math.round((i * (this.count - 1)) / (all.length - 1)), n));
    }
  }
  private readonly drums: boolean;
  private lastPitch?: number;

  /** Where one hits it: a bar in its middle, a drum a little toward the player, a cymbal on its bow. */
  private placeOf(key: string): Vec3 {
    const parts = this.figure.parts.filter((p) => p.key === key && p.box.max[2] - p.box.min[2] < 60), { min, max } = parts[0]!.box, x = (min[0] + max[0]) / 2, y = (min[1] + max[1]) / 2;
    if (!this.drums) return [x, y, max[2]];
    const cymbal = parts[0]!.mat === "bronze", r = (max[0] - min[0]) / 2, home = this.home(1), way = norm([home[0] - x, home[1] - y, 0]), k = key === "d:block" ? 0 : cymbal ? 0.62 : 0.22;
    const [px, py] = [x + way[0] * r * k, y + way[1] * r * k];
    return [px, py, topOf(parts, px, py)];
  }
  /** Where a drummer's hands are, right and left of the middle of the stool. */
  private home = (hand: number): Vec3 => [82 + (hand ? 24 : -22), 128, 96];

  /** Every stick at `t`. */
  at(t: number): StickAt[] {
    return this.hits.map((hits, hand) => {
      const i = lastBy(hits, t), a = hits[i], b = hits[i + 1];
      const lies = (to: Vec3): { hand: Vec3 } => {
        if (this.drums) { const h = this.home(hand), way = norm(sub(h, to)); return { hand: add(to, scale(norm([way[0], way[1], Math.max(0.16, way[2])]), ARM)) }; }
        const side = this.count === 2 ? [-0.24, 0.24][hand]! : [-0.42, -0.16, 0.16, 0.42][hand]!;
        return { hand: add(to, scale(norm([side, 1, 0.5]), ARM)) };
      };
      const rest: Vec3 = this.drums ? [82 + (hand ? 14 : -26), 88, 78] : [this.figure.size[0] / 2 + (hand - (this.count - 1) / 2) * 16, this.figure.size[1] * 0.62, 92];
      const [from, to] = [a?.to ?? b?.to ?? rest, b?.to ?? a?.to ?? rest];
      const start = a?.start ?? (b ? b.start - 2 : t - 9), end = b?.start ?? (a ? a.start + 9 : t + 9), gap = Math.max(0.02, end - start), past = t - start, left = end - t;
      const quick = Math.min(REBOUND, gap / 2), high = Math.min(1, 0.16 + gap * 1.5) * (0.6 + 0.4 * Math.min(1.4, b?.loud ?? 0.8));
      // Up it springs, down it is thrown: quickest where it meets the skin.
      const up = 1 - (1 - Math.min(1, past / quick)) ** 2.2, down = 1 - (1 - Math.min(1, left / quick)) ** 2.2;
      const lift = (this.drums ? 30 : 24) * high * Math.min(a ? up : 1, b ? down : 1), k = smooth((past - gap * 0.12) / Math.max(0.02, gap * 0.76));
      const [p, q] = [lies(from).hand, lies(to).hand], pivot = add(p, scale(sub(q, p), k)), over = add(from, scale(sub(to, from), k));
      const reach = norm(sub(over, pivot)), angle = (lift * Math.PI) / 180 * 1.25, upward = norm(sub([0, 0, 1], scale(reach, reach[2])));
      const way = add(scale(reach, Math.cos(angle)), scale(upward, Math.sin(angle)));
      return { tip: add(add(pivot, scale(way, ARM)), [0, 0, lift * 0.12 + (this.drums ? 0.45 : 1.5)]), along: scale(way, -1), lift };
    });
  }
}
