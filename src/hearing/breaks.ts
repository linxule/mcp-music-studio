/**
 * @file Where the wave itself is broken: a jump that no sound makes, or nothing at all for a moment
 * in the middle of something.
 *
 * Much that is meant looks like a jump. A drum begins with one, so what grows at once is a beginning;
 * a sawtooth has one in every period, so what comes back at once is a tone; and the dust on a record
 * is a texture. Only what is left of them is a click.
 */

/** Seconds before and after a sample that must be known to judge it. */
const AROUND = 0.045;
/** How much sharper the wave bends there than it usually does thereabouts. With 14 times it is hidden by what is around it. */
const JUMP = 18;
/** A bend smaller than this is not heard whatever is around it. */
const SMALLEST = 0.004;
/** What grows by this much in power within a few thousandths of a second begins there. */
const BEGINS = 3;
/** Seconds of nothing from which it is heard as a hole. Whether it is one, or a rest, the notes must say. */
const SHORTEST = 0.0015;
const NOTHING = 1e-5;
/** Seconds within which a few are an accident, and many are a way of playing. */
const WHILE = 1.5;
/** A click this many times higher than what sounds around it breaks nothing: it is a sound by itself, like the crackle of a record. */
const ITSELF = 50;

/** A `tick` looks like a click and is a sound by itself: nothing is wrong with it. */
export interface Break {
  at: number;
  kind: "click" | "hole" | "tick";
  seconds: number;
  /** click, tick: how much sharper the wave bends than around it. hole: how loud it is around it, from full scale. */
  decibels: number;
  /** How far the wave jumps, from full scale. */
  size: number;
  /** One sample by itself, and the wave goes on as if it had not been. */
  lone?: boolean;
}

/** The third difference: next to nothing for whatever swings, and all of it for what jumps. */
const bend = (x: Float32Array, i: number) => (i > 2 ? x[i]! - 3 * x[i - 1]! + 3 * x[i - 2]! - x[i - 3]! : 0);

export class Breaks {
  readonly found: Break[] = [];
  private readonly wing: number;
  private readonly near: number;
  private past: Float32Array;
  private seen = 0;
  /** Of what is nothing now: where it began, and how loud it was just before. */
  private hole: { from: number; before: number; abrupt: boolean } | null = null;
  private begun = -Infinity;

  constructor(private readonly rate: number) {
    this.wing = Math.round(AROUND * rate);
    this.near = Math.round(0.004 * rate);
    this.past = new Float32Array(2 * this.wing);
  }

  push(chunk: Float32Array): void {
    const { wing, near, rate, past } = this, x = new Float32Array(past.length + chunk.length);
    x.set(past);
    x.set(chunk, past.length);
    const steps = new Float64Array(x.length + 1), power = new Float64Array(x.length + 1);
    for (let i = 0; i < x.length; i++) {
      const by = bend(x, i);
      steps[i + 1] = steps[i]! + by * by;
      power[i + 1] = power[i]! + x[i]! * x[i]!;
    }
    const mean = (sum: Float64Array, from: number, to: number) => (sum[to]! - sum[from]!) / (to - from);
    // Judged are the samples that have a wing on both sides.
    for (let i = wing; i < x.length - wing; i++) {
      const at = this.seen + i - 2 * wing, v = Math.abs(x[i]!), since = at - this.begun;
      if (v < NOTHING) this.hole ??= { from: at, before: mean(power, i - near, i), abrupt: this.edge(x, i - 1, -1) };
      else if (this.hole) {
        const { from, before } = this.hole, length = at - from, after = mean(power, i, i + near);
        // It stops at once and goes on at once: a sound that dies away is not broken.
        const abrupt = this.hole.abrupt && Math.min(before, after) > 1e-5 && this.edge(x, i, 1);
        if (from > 0 && length >= SHORTEST * rate && abrupt) this.found.push({ at: from / rate, kind: "hole", seconds: length / rate, decibels: 10 * Math.log10(Math.min(before, after)), size: 0 });
        this.hole = null;
        this.begun = at;
      }
      const by = Math.abs(bend(x, i));
      if (by < SMALLEST) continue;
      const usual = Math.max(mean(steps, i - 4 * near, i - 3), mean(steps, i + 4, i + 4 * near));
      if (by * by < JUMP * JUMP * usual) continue;
      const [before, after] = [mean(power, i - near, i - 1), mean(power, i, i + near)];
      const last = this.found.at(-1), sharper = 20 * Math.log10(by / Math.sqrt(Math.max(usual, 1e-12))), size = Math.max(by, Math.abs(bend(x, i + 1)), Math.abs(bend(x, i + 2))) / 2.5;
      if (after > BEGINS * before) {
        // Told all the same, so that nobody takes it for a click in the whole.
        if (since > 0.003 * rate) this.found.push({ at: at / rate, kind: "tick", seconds: 0, decibels: sharper, size });
        this.begun = at;
        continue;
      }
      if (at - this.begun < 0.03 * rate) continue;
      // Another one like it on either side: the shape of a wave.
      let [left, right] = [false, false];
      for (let k = 5; k < wing - 4 && !(left && right); k++) {
        if (Math.abs(bend(x, i - k)) > by / 2) left = true;
        if (Math.abs(bend(x, i + k)) > by / 2) right = true;
      }
      if (left || right) continue;
      const itself = Math.min(before, after) * ITSELF ** 2 < by * by;
      if (last && last.kind !== "hole" && at / rate - last.at < 0.003) continue;
      // It bends most one or two samples after it has left its way.
      const lone = [i - 2, i - 1, i].some((k) => Math.abs(x[k]! - (x[k - 1]! + x[k + 1]!) / 2) > 4 * Math.abs(x[k + 1]! - x[k - 1]!) + by / 8);
      this.found.push({ at: at / rate, kind: itself ? "tick" : "click", seconds: 0, decibels: sharper, size, lone });
    }
    this.seen += chunk.length;
    this.past = x.slice(x.length - 2 * wing);
  }

  /** Whether the sound is about as strong right at the edge of a hole as it is a little further away. */
  private edge(x: Float32Array, i: number, away: 1 | -1): boolean {
    const step = Math.round(0.003 * this.rate);
    const strong = (from: number, to: number) => { let sum = 0; for (let k = from; k < to; k++) sum += (x[i + k * away] ?? 0) ** 2; return Math.sqrt(sum / (to - from)); };
    return strong(0, step) > 0.35 * strong(step, 4 * step);
  }

  done(): Break[] {
    this.push(new Float32Array(this.wing));
    // So many together are dust, or rain, or somebody who chops his sound up, and belong to it.
    const end = this.seen / this.rate - AROUND, most = { click: 5, hole: 2, tick: Infinity };
    const often = ({ at, kind }: Break) => {
      const [from, to] = [Math.max(0, at - WHILE), Math.min(end, at + WHILE)];
      return this.found.filter((c) => c.kind === kind && c.at >= from && c.at <= to).length > Math.max(2, (most[kind] * (to - from)) / (2 * WHILE));
    };
    const meant = new Set(this.found.filter(often));
    return this.found.filter((b) => b.at < end && !meant.has(b));
  }
}
