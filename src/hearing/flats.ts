/**
 * @file Tops that were cut off before the sound came here: at full scale, or lower if it was turned
 * down afterwards. Much else has flat tops and is meant to: a square wave falls from them at once, a
 * coarse sound has steps everywhere, and a round top looks flat for a moment. What is cut off comes
 * from below, stops at the highest point there is, and goes back.
 */
import { Row, slotOf } from "./loudness.js";

/** So many samples of one height are flat. */
const FLAT = 3;
/** How much of its height the wave moves in the step beside a flat top, at the larger side: less is a round top, more is a square wave. */
const [LEAST, MOST] = [0.001, 0.35];
/** Three steps of a file with 16 bits: in the soft passages of one, much is flat that never was. */
const STEPS = 1e-4;
/** All tops that were cut off together are this much the same. */
const SAME = 0.997;
/** Other flat places, for each one up there: with more than this it is a sound with steps. */
const ELSEWHERE = 1 / 3;

export class Flats {
  private readonly count = new Row();
  private readonly height = new Row();
  private all = 0;
  private highest = 0;
  /** Of the slot that is not over: samples cut off, how high, and samples in all. */
  private readonly slot = { count: 0, height: 0, samples: 0 };
  private run = { before: 0, at: 0, length: 0 };
  private readonly length: number;

  constructor(rate: number) { this.length = slotOf(rate); }

  push(x: Float32Array): void {
    const { slot } = this;
    for (let i = 0; i < x.length; i++) {
      const v = x[i]!, a = Math.abs(v), { run } = this;
      if (a > this.highest) this.highest = a;
      if (Math.abs(v - run.at) <= 1e-6 * a) run.length++;
      else {
        if (run.length >= FLAT) this.top(v);
        run.before = run.at;
        run.at = v;
        run.length = 1;
      }
      if (++slot.samples === this.length) this.close();
    }
  }

  private top(after: number): void {
    const { before, at, length } = this.run, height = Math.abs(at), step = Math.max(1 - before / at, 1 - after / at);
    // A stair goes on beyond it.
    const stair = before / at > 1 || after / at > 1;
    if (height < 0.01 || step < LEAST || step * height < STEPS || (step > MOST && !stair)) return;
    this.all += length;
    if (height * SAME > this.slot.height) this.slot.count = 0;
    if (height < this.slot.height * SAME) return;
    this.slot.height = Math.max(this.slot.height, height);
    this.slot.count += length;
  }

  private close(): void {
    this.count.push(this.slot.count);
    this.height.push(this.slot.height);
    Object.assign(this.slot, { count: 0, height: 0, samples: 0 });
  }

  /** Samples that were cut off, in every hundredth of a second. */
  done(): Float32Array {
    if (this.slot.samples) this.close();
    const heights = this.height.done(), cut = this.count.done().map((n, i) => (heights[i]! >= SAME * this.highest ? n : 0)), sum = cut.reduce((a, b) => a + b, 0);
    return this.all - sum > ELSEWHERE * sum ? cut.fill(0) : cut;
  }
}
