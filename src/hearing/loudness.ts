/**
 * @file Loudness as broadcasters measure it: ITU-R BS.1770-5, and EBU Tech 3342 for the range.
 *
 * What a filter like the ear's lets through is kept in hundredths of a second, so that the loudness
 * of anything, a bar or a note, can be had afterwards without the samples.
 */
import type { Loudness } from "./heard.js";

const BLOCK = 8192;
/** Numbers that keep coming. */
export class Row {
  private readonly full: Float32Array[] = [];
  private data = new Float32Array(BLOCK);
  private count = 0;
  push(x: number): void {
    // Block after block: one that doubles needs three times as much for a moment, and a phone may not have it.
    if (this.count === BLOCK) {
      this.full.push(this.data);
      this.data = new Float32Array(BLOCK);
      this.count = 0;
    }
    this.data[this.count++] = x;
  }
  get length(): number { return this.full.length * BLOCK + this.count; }
  /** All of it, once. */
  done(): Float32Array {
    const out = new Float32Array(this.length);
    this.full.forEach((block, i) => out.set(block, i * BLOCK));
    out.set(this.data.subarray(0, this.count), this.full.length * BLOCK);
    this.full.length = this.count = 0;
    return out;
  }
}

/** The two filters of BS.1770 for any sampling rate; at 48 kHz these are the numbers in its tables. */
function filters(rate: number): [b: number[], a: number[]][] {
  const shelf = Math.tan((Math.PI * 1681.974450955533) / rate), pass = Math.tan((Math.PI * 38.13547087602444) / rate);
  const [q, high] = [0.7071752369554196, 10 ** (3.999843853973347 / 20)], band = high ** 0.4996667741545416;
  const a = 1 + shelf / q + shelf ** 2, c = 1 + pass / 0.5003270373238773 + pass ** 2;
  return [
    [[(high + (band * shelf) / q + shelf ** 2) / a, (2 * (shelf ** 2 - high)) / a, (high - (band * shelf) / q + shelf ** 2) / a], [(2 * (shelf ** 2 - 1)) / a, (1 - shelf / q + shelf ** 2) / a]],
    [[1, -2, 1], [(2 * (pass ** 2 - 1)) / c, (1 - pass / 0.5003270373238773 + pass ** 2) / c]],
  ];
}

/** Samples in a hundredth of a second. */
export const slotOf = (rate: number) => Math.round(rate / 100);

/** One channel through the filters: its mean square in every hundredth of a second. */
export class Weighing {
  readonly squares = new Row();
  private readonly f: Float64Array;
  private readonly z = new Float64Array(4);
  private sum = 0;
  private count = 0;
  private readonly slot: number;

  constructor(rate: number) {
    this.slot = slotOf(rate);
    this.f = Float64Array.from(filters(rate).flatMap(([b, a]) => [...b, ...a]));
  }

  push(x: Float32Array): void {
    const { f, z, slot } = this;
    const [b0, b1, b2, a1, a2, , , , c1, c2] = f as unknown as number[] as [number, number, number, number, number, number, number, number, number, number];
    let [z0, z1, z2, z3] = z as unknown as [number, number, number, number];
    let { sum, count } = this;
    for (let i = 0; i < x.length; i++) {
      const v = x[i]!;
      const y = b0 * v + z0;
      z0 = b1 * v - a1 * y + z1;
      z1 = b2 * v - a2 * y;
      const w = y + z2;
      z2 = -2 * y - c1 * w + z3;
      z3 = y - c2 * w;
      sum += w * w;
      if (++count === slot) {
        this.squares.push(sum / slot);
        sum = count = 0;
      }
    }
    // Numbers too small to matter are slow to reckon with.
    z.set([z0, z1, z2, z3].map((s) => (Math.abs(s) < 1e-25 ? 0 : s)));
    [this.sum, this.count] = [sum, count];
  }

  done(): Float32Array {
    if (this.count) this.squares.push(this.sum / this.slot);
    this.sum = this.count = 0;
    return this.squares.done();
  }
}

const lufs = (square: number) => -0.691 + 10 * Math.log10(square);
const square = (loudness: number) => 10 ** ((loudness + 0.691) / 10);
/** Quieter than this is silence (BS.1770's absolute gate). */
const GATE = square(-70);

/** Running sums, so that the mean over any stretch is two look-ups. */
export function sums(left: Float32Array, right: Float32Array): Float64Array {
  const out = new Float64Array(left.length + 1);
  for (let i = 0; i < left.length; i++) out[i + 1] = out[i]! + left[i]! + right[i]!;
  return out;
}

/** LUFS from slot `from` up to `to`, without a gate; null for silence. */
export function between(sum: Float64Array, from: number, to: number): number | null {
  const [a, b] = [Math.max(0, Math.round(from)), Math.min(sum.length - 1, Math.round(to))];
  const mean = b > a ? (sum[b]! - sum[a]!) / (b - a) : 0;
  return mean > GATE ? lufs(mean) : null;
}

/** The mean of blocks this many slots long, a tenth of a second apart. */
function blocks(sum: Float64Array, length: number): number[] {
  const out: number[] = [];
  for (let from = 0; from + length <= sum.length - 1; from += 10) out.push((sum[from + length]! - sum[from]!) / length);
  return out;
}

/** The mean of what is louder than `under` LU below the mean of all that is not silence. */
function gated(all: readonly number[], under: number): number[] {
  const heard = all.filter((s) => s > GATE);
  if (!heard.length) return [];
  const least = (heard.reduce((a, b) => a + b) / heard.length) * 10 ** (-under / 10);
  return heard.filter((s) => s > least);
}

export function loudnessOf(sum: Float64Array, truePeak: number): Loudness {
  // Something shorter than a block is measured as it is.
  const short = blocks(sum, 40), long = blocks(sum, 300);
  const whole = short.length ? gated(short, 10) : [];
  const spread = gated(long, 20).sort((a, b) => a - b);
  const at = (share: number) => lufs(spread[Math.round((spread.length - 1) * share)]!);
  const loudest = (all: readonly number[]) => { const most = all.reduce((a, b) => Math.max(a, b), 0); return most > GATE ? lufs(most) : null; };
  return {
    integrated: short.length ? (whole.length ? lufs(whole.reduce((a, b) => a + b) / whole.length) : null) : between(sum, 0, sum.length - 1),
    momentary: loudest(short),
    shortTerm: loudest(long),
    range: spread.length > 1 ? at(0.95) - at(0.1) : null,
    truePeak: truePeak > 1e-6 ? 20 * Math.log10(truePeak) : null,
  };
}

/** How much of a frequency's power the two filters let through. */
export function weightOf(hertz: number, rate = 48000): number {
  const w = (2 * Math.PI * hertz) / rate;
  return filters(rate).reduce((all, [b, a]) => {
    const size = ([c0, c1, c2]: number[]) => (c0! + c1! * Math.cos(w) + c2! * Math.cos(2 * w)) ** 2 + (c1! * Math.sin(w) + c2! * Math.sin(2 * w)) ** 2;
    return (all * size(b)) / size([1, ...a]);
  }, 1);
}
