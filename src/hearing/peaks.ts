/** @file The highest point of the wave, between the samples too, and where it goes past full scale. */
import { Row, slotOf } from "./loudness.js";

/** Taps on either side of a point between two samples. */
const REACH = 16;
/** Three points between every two samples (BS.1770 asks for four times the rate at least). */
const BETWEEN = [1, 2, 3].map((quarter) =>
  Float64Array.from({ length: 2 * REACH }, (_, i) => {
    const x = i - REACH + 1 - quarter / 4, w = x / REACH;
    return (Math.sin(Math.PI * x) / (Math.PI * x)) * (0.42 + 0.5 * Math.cos(Math.PI * w) + 0.08 * Math.cos(2 * Math.PI * w));
  }));

export class Peaks {
  /** The highest sample in every hundredth of a second. */
  readonly highest = new Row();
  /** The same between the samples, looked for only where it can be the highest of all. */
  true = 0;
  /** Samples past full scale, in every hundredth of a second. */
  readonly over = new Row();
  sum = 0;
  private readonly past = new Float32Array(2 * REACH + 256);
  private kept = 0;
  private top = 0;
  private overs = 0;
  private count = 0;
  private readonly slot: number;

  constructor(rate: number) { this.slot = slotOf(rate); }

  push(x: Float32Array): void {
    for (let i = 0; i < x.length; i++) {
      const v = x[i]!, a = Math.abs(v);
      this.sum += v;
      if (a > this.top) this.top = a;
      if (a > 1) this.overs++;
      if (++this.count === this.slot) this.close();
    }
    for (let from = 0; from < x.length; from += 256) this.between(x.subarray(from, from + 256));
  }

  private close(): void {
    this.highest.push(this.top);
    this.over.push(this.overs);
    this.top = this.overs = this.count = 0;
  }

  /** `past` holds the last samples of what came before; the wave is known only as far as there are samples on both sides. */
  private between(x: Float32Array): void {
    const { past } = this;
    past.set(x, 2 * REACH);
    let most = 0;
    for (let i = 0; i < 2 * REACH + x.length; i++) most = Math.max(most, Math.abs(past[i]!));
    if (most > this.true) this.true = most;
    // A wave can stand higher between two samples than on them, by 3 dB for a tone at a quarter of the rate, and hardly ever more.
    if (1.42 * most > this.true && most > 0) {
      for (const taps of BETWEEN) for (let i = 0; i < x.length; i++) {
        let y = 0;
        for (let k = 0; k < 2 * REACH; k++) y += past[i + k]! * taps[k]!;
        if (Math.abs(y) > this.true) this.true = Math.abs(y);
      }
    }
    past.copyWithin(0, x.length, x.length + 2 * REACH);
    this.kept += x.length;
  }

  done(): { highest: Float32Array; over: Float32Array; true: number; mean: number } {
    const samples = this.kept;
    this.between(new Float32Array(2 * REACH));
    if (this.count) this.close();
    return { highest: this.highest.done(), over: this.over.done(), true: this.true, mean: samples ? this.sum / samples : 0 };
  }
}
