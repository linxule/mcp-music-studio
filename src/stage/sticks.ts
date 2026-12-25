/**
 * @file What is struck with sticks or mallets: which hand takes which note, and where its stick
 * is at a moment. It falls on the beat, springs back, and waits in the air. In a figure's own
 * frame (y toward whoever plays, z up); like all of the playing, worked out from the notes alone.
 */
import type { Figure } from "./figures";
import { add, cylinder, lathe, norm, part, scale, sub, type Part, type Vec3 } from "./solids";
import { lastBy, smooth } from "./playing";
import type { Struck } from "./instruments";
import type { StageNote } from "./stage-model";

/** Lying along +x, its tip at the origin. */
export const stick = (): Part[] => [part("hickory", lathe("x", [0, 0], [[0, 0], [0.34, 0.12], [0.5, 0.6], [0.46, 1.1], [0.3, 1.5], [0.42, 4], [0.7, 11], [0.7, 39.8], [0.45, 40.5], [0, 40.6]], 10, []))];
/** `head`: how large, from its middle. */
export const malletOf = (head: number): Part[] => [
  part("yarn", lathe("x", [0, 0], [[0, -1.5], [0.9, -1.25], [1.5, -0.5], [1.6, 0], [1.5, 0.6], [0.9, 1.3], [0.3, 1.5]].map(([r, x]) => [(r! * head) / 1.6, (x! * head) / 1.6] as const), 14, [])),
  part("hickory", cylinder("x", [0, 0], 0.32, 0.36, head * 0.9, 38, 8)),
];
export const mallet = (): Part[] => malletOf(1.6);

/** `side`: a side stick. It lies on the skin by its tip, that way, and its other end falls on the rim. `idle`: the stick is only near, in the hand that strikes with its other one. */
interface Hit { start: number; to: Vec3; loud: number; side?: Vec3; idle?: boolean }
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
/** Where a stick is while the other one of its hand strikes, or the other hand if they stay `apart`: how far beside that one, and how far lifted. */
const ASIDE = 13, LIFTED = 14;

/** What is played on a ride cymbal's bell: that itself, a metronome's, triangles, a bell tree. */
const BELL = new Set([34, 53, 80, 81, 84]);

export class Sticks {
  /** For each stick what it hits, in time. */
  private readonly hits: Hit[][];
  readonly count: number;

  constructor(private readonly figure: Figure, notes: readonly StageNote[], private readonly struck: Struck = figure.kind === "drums" ? { with: stick, most: 2 } : { with: mallet, most: 4 }) {
    this.drums = figure.kind === "drums";
    const chords: StageNote[][] = [];
    for (const n of notes) { const last = chords.at(-1); if (last && n.start - last[0]!.start < 0.02) { if (!last.some((m) => m.pitch === n.pitch)) last.push(n); } else chords.push([n]); }
    // For more than two notes at once there are two in each hand.
    this.count = struck.most > 2 && chords.some((c) => c.length > 2) ? 4 : 2;
    this.hits = Array.from({ length: this.count }, () => []);
    const { apart } = struck, beside = this.count === 4 ? ASIDE : apart;
    /** Where they stay apart, the first ones are the left hand's (-1) and the last ones the right hand's (1): so the other hand is over the instrument too. */
    const end = (n: StageNote) => { if (!apart) return 0; const { min, max } = figure.focus!, x = place(n.pitch, 0).to[0]; return x - apart < min[0] ? -1 : Number(x + apart > max[0]); };
    const places = new Map<string, Pick<Hit, "to" | "side">>(), place = (pitch: number, hand: number) => { const by = `${pitch} ${hand}`; return places.get(by) ?? places.set(by, this.placeOf(pitch, hand)).get(by)!; };
    // From left to right they are given out as they lie, not by pitch: on a dulcimer the low notes are at the right.
    const across = (n: StageNote) => place(n.pitch, 0).to[0], middle = struck.home && (struck.home(0)[0] + struck.home(1)[0]) / 2;
    /** When each was last used: whoever has waited longer takes a single note. */
    const used = this.hits.map((_, i) => -1 + i * 0.01);
    for (const chord of chords) {
      const free = new Set(this.hits.keys());
      const give = (hand: number, n: StageNote) => { if (!free.delete(hand)) return; used[hand] = n.start; this.hits[hand]!.push({ start: n.start, ...place(n.pitch, hand), loud: n.loud }); };
      if (this.drums) {
        // The right hand keeps time, the left has the snare, and the feet have the kick and the pedal. What sounds on one piece at once, a clap and a snare, is one stroke. A shaker moves by itself.
        const struck = chord.flatMap((n) => { const piece = figure.light([n.pitch])[0]?.slice(2); return !piece || /kick|shaker/.test(piece) || n.pitch === 44 ? [] : [{ n, piece }]; }).filter(({ piece }, i, all) => all.findIndex((s) => s.piece === piece) === i);
        const keeps = (p: string) => /ride|hat|crash|block|bell/.test(p);
        struck.sort((a, b) => Number(keeps(b.piece)) - Number(keeps(a.piece)));
        for (const { n, piece } of struck) { const wants = keeps(piece) || piece === "ftom" ? 1 : piece === "snare" ? 0 : used[0]! <= used[1]! ? 0 : 1; give(free.has(wants) ? wants : 1 - wants, n); }
      } else if (chord.length === 1) {
        // Of the two in the middle, the one that is free; and if both are, the one on that side.
        const [a, b] = [Math.ceil(this.count / 2) - 1, Math.ceil(this.count / 2)], n = chord[0]!;
        give(apart || n.start - Math.max(used[a]!, used[b]!) > 0.6 ? ((end(n) || across(n) - (middle ?? this.last ?? across(n))) < 0 ? a : b) : used[a]! <= used[b]! ? a : b, n);
        this.last = across(n);
      } else {
        const all = [...chord].sort((a, b) => a.pitch - b.pitch).slice(-this.count), [low, middle, high] = all.map((n) => n.pitch), n = all.length;
        // Of three, the two that are closer to each other go into one hand.
        const left = n === 3 && high! - middle! >= middle! - low! ? 2 : n >> 1;
        all.sort((a, b) => across(a) - across(b)).forEach((note, i) => give(this.count / 2 - left + i, note));
      }
      if (beside) for (const hand of free) if (!free.has(hand ^ 1)) { const by = this.hits[hand ^ 1]!.at(-1)!; this.hits[hand]!.push({ ...by, to: add(by.to, [hand ? beside : -beside, 0, 0]), idle: true }); }
    }
  }
  private readonly drums: boolean;
  private last?: number;

  /** Where one hits it: a bar in its middle, a drum a little toward the player, a cymbal on its bow, or, for its bell, near the middle. */
  private placeOf(pitch: number, hand: number): Pick<Hit, "to" | "side"> {
    const [key, up] = this.figure.light([pitch]);
    if (this.struck.at) return { to: this.struck.at(this.figure, key!, hand) };
    const parts = this.figure.parts.filter((p) => p.key === key && p.box.max[2] - p.box.min[2] < 60), { min, max } = parts[0]!.box, x = (min[0] + max[0]) / 2, y = (min[1] + max[1]) / 2;
    const on = (x: number, y: number): Vec3 => [x, y, topOf(parts, x, y)];
    if (!this.drums) return { to: on(x, y) };
    if (pitch === 37) { const to = on(x - 12.4, y + 2.2); return { to, side: norm([31, -5.5, max[2] + 0.3 - to[2]]) }; }
    const r = (max[0] - min[0]) / 2, home = this.home(1), way = norm([home[0] - x, home[1] - y, 0]), k = r * (key === "d:block" ? 0 : BELL.has(pitch) ? 0.2 : parts[0]!.mat === "bronze" ? 0.62 : 0.22);
    // An open hi-hat is a little higher.
    return { to: add(on(x + way[0] * k, y + way[1] * k), this.figure.moves?.[up!] ?? [0, 0, 0]) };
  }
  /** Where a drummer's hands are, right and left of the middle of the stool. */
  private home = (hand: number): Vec3 => [60 + (hand ? 24 : -22), 138, 96];

  /** Every stick at `t`. */
  at(t: number): StickAt[] {
    const now = this.hits.map((hits, hand) => {
      const i = lastBy(hits, t), a = hits[i], b = hits[i + 1];
      const lies = (to: Vec3): { hand: Vec3 } => {
        if (this.struck.home) return { hand: add(to, scale(norm(sub(this.struck.home(hand), to)), ARM)) };
        if (this.drums) { const h = this.home(hand), way = norm(sub(h, to)); return { hand: add(to, scale(norm([way[0], way[1], Math.max(0.16, way[2])]), ARM)) }; }
        const side = hand < this.count / 2 ? -0.24 : 0.24, [x, y] = this.struck.round ? norm(sub(this.figure.held!, [to[0], to[1], 0])) : [0, 1];
        return { hand: add(to, scale(norm([x + side * y, y - side * x, 0.5]), ARM)) };
      };
      const rest: Vec3 = this.drums ? [60 + (hand ? 22 : -18), 92, 78] : [this.figure.size[0] / 2 + (hand - (this.count - 1) / 2) * 16, this.figure.size[1] * 0.62, 92];
      const [from, to] = [a?.to ?? b?.to ?? rest, b?.to ?? a?.to ?? rest];
      const start = a?.start ?? (b ? b.start - 2 : t - 9), end = b?.start ?? (a ? a.start + 9 : t + 9), gap = Math.max(0.02, end - start), past = t - start, left = end - t;
      const quick = Math.min(REBOUND, gap / 2), high = Math.min(1, 0.16 + gap * 1.5) * (0.6 + 0.4 * Math.min(1.4, b?.loud ?? 0.8));
      // Up it springs, down it is thrown: quickest where it meets the skin.
      const up = 1 - (1 - Math.min(1, past / quick)) ** 2.2, down = 1 - (1 - Math.min(1, left / quick)) ** 2.2;
      const [leaves, meets] = [a, b].map((hit) => (hit?.idle ? LIFTED : 0)) as [number, number], top = Math.max((this.struck.lift ?? (this.drums ? 30 : 24)) * high, leaves, meets);
      const lift = past < left ? leaves + (top - leaves) * (a ? up : 1) : meets + (top - meets) * (b ? down : 1), k = smooth((past - gap * 0.12) / Math.max(0.02, gap * 0.76));
      const [p, q] = [lies(from).hand, lies(to).hand], lying = a?.side ? a : b, flat = ((a ?? b)?.side ? 1 - k : 0) + ((b ?? a)?.side ? k : 0);
      return { pivot: add(p, scale(sub(q, p), k)), over: add(from, scale(sub(to, from), k)), lift, lying, flat };
    });
    return now.map(({ pivot, over, lift, lying, flat }, hand) => {
      // Two in one hand meet in it.
      const at = this.count === 4 ? scale(add(pivot, now[hand ^ 1]!.pivot), 0.5) : pivot, long = this.count === 4 ? Math.hypot(...sub(over, at)) : ARM;
      const reach = norm(sub(over, at)), angle = (lift * Math.PI) / 180 * 1.25, upward = norm(sub([0, 0, 1], scale(reach, reach[2])));
      const way = add(scale(reach, Math.cos(angle)), scale(upward, Math.sin(angle)));
      const tip = add(add(at, scale(way, long)), [0, 0, lift * 0.12 + (this.struck.with === stick ? 0.45 : (this.figure.head ?? 1.6) - 0.1)]), along = scale(way, -1);
      if (!lying?.side) return { tip, along, lift };
      // From the hand it is laid down, and taken up again.
      const toward = (u: Vec3, v: Vec3) => add(u, scale(sub(v, u), flat));
      return { tip: toward(tip, add(lying.to, [0, 0, 0.5 + 60 * (1 - flat)])), along: norm(toward(along, add(lying.side, [0, 0, lift * 0.006]))), lift };
    });
  }
}
