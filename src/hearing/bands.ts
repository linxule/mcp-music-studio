/**
 * @file The bands in which an ear hears (Glasberg and Moore's ERB scale), and how much of each
 * channel falls into each of them, many times a second.
 */
import { fourier } from "./fft.js";
import { Row } from "./loudness.js";

/** The place of a frequency on the scale: one step is as far as two tones must be apart to be heard apart. */
export const stepOf = (hertz: number) => 21.4 * Math.log10(0.00437 * hertz + 1);
export const hertzOf = (step: number) => (10 ** (step / 21.4) - 1) / 0.00437;

/** One band to a step, from 13 Hz to 16 kHz. Band `b` has its middle at step `b + 1`. */
export const BANDS = 39;
export const middleOf = (band: number) => hertzOf(band + 1);
export const edgesOf = (band: number): [number, number] => [hertzOf(band + 0.5), hertzOf(band + 1.5)];
/** From here up the ear is quick, and is given a shorter window. */
const QUICK = 800;

/** Seconds between two looks, for a rate. */
export const hopOf = (rate: number) => sizeOf(rate) / 4 / rate;
/** About a tenth of a second, which tells a kick at 50 Hz from a bass at 80. */
const sizeOf = (rate: number) => 2 ** Math.round(Math.log2(0.09 * rate));

/** Which part of a spectrum's lines belongs to which band. */
function shares(size: number, rate: number, bands: readonly number[]) {
  return bands.map((band) => {
    const [low, high] = edgesOf(band).map((f) => (f * size) / rate) as [number, number];
    const lines: [line: number, share: number][] = [];
    for (let line = Math.max(1, Math.floor(low - 0.5)); line <= Math.min(size / 2 - 1, Math.ceil(high + 0.5)); line++) {
      const share = Math.min(high, line + 0.5) - Math.max(low, line - 0.5);
      if (share > 0) lines.push([line, Math.min(1, share)]);
    }
    return { band, first: lines[0]?.[0] ?? 0, weights: Float64Array.from(lines, ([, share]) => share) };
  });
}

export class Spectrum {
  /** Mean squares, frame after frame, `BANDS` to a frame. `both` is what the channels have in common: the mean of their product. */
  readonly left = new Row();
  readonly right = new Row();
  readonly both = new Row();
  private readonly size: number;
  private readonly hop: number;
  private readonly past: [Float32Array, Float32Array];
  private filled: number;
  private readonly looks: { size: number; from: number; transform: ReturnType<typeof fourier>; window: Float64Array; re: Float64Array; im: Float64Array; bands: ReturnType<typeof shares> }[];
  private readonly frame = [new Float64Array(BANDS), new Float64Array(BANDS), new Float64Array(BANDS)] as const;

  constructor(rate: number) {
    this.size = sizeOf(rate);
    this.hop = this.size / 4;
    this.past = [new Float32Array(this.size), new Float32Array(this.size)];
    // The first frame has its middle half a hop into the sound.
    this.filled = this.size / 2 - this.hop / 2;
    const all = Array.from({ length: BANDS }, (_, b) => b), quick = all.filter((b) => middleOf(b) >= QUICK);
    this.looks = [[this.size, all.filter((b) => !quick.includes(b))], [this.size / 2, quick]].map(([size, bands]) => {
      const n = size as number;
      // A half sine: at half and quarter hops its squares add up to the same everywhere, so nothing falls between two frames.
      const window = Float64Array.from({ length: n }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / n) * Math.SQRT2 / n);
      return { size: n, from: (this.size - n) / 2, transform: fourier(n), window, re: new Float64Array(n), im: new Float64Array(n), bands: shares(n, rate, bands as number[]) };
    });
  }

  push(left: Float32Array, right: Float32Array): void {
    for (let at = 0; at < left.length;) {
      const some = Math.min(this.size - this.filled, left.length - at);
      this.past[0].set(left.subarray(at, at + some), this.filled);
      this.past[1].set(right.subarray(at, at + some), this.filled);
      this.filled += some;
      at += some;
      if (this.filled < this.size) return;
      this.look();
      for (const past of this.past) past.copyWithin(0, this.hop);
      this.filled -= this.hop;
    }
  }

  private look(): void {
    const [l, r, b] = this.frame, [x, y] = this.past;
    for (const { size, from, transform, window, re, im, bands } of this.looks) {
      for (let i = 0; i < size; i++) { re[i] = x[from + i]! * window[i]!; im[i] = y[from + i]! * window[i]!; }
      transform(re, im);
      for (const { band, first, weights } of bands) {
        let [ll, rr, lr] = [0, 0, 0];
        for (let i = 0; i < weights.length; i++) {
          const a = first + i, z = size - a, w = weights[i]!;
          // One transform holds both channels: they come apart by comparing a line with its mirror.
          const xr = re[a]! + re[z]!, xi = im[a]! - im[z]!, yr = im[a]! + im[z]!, yi = re[z]! - re[a]!;
          ll += w * (xr * xr + xi * xi);
          rr += w * (yr * yr + yi * yi);
          lr += w * (xr * yr + xi * yi);
        }
        [l[band], r[band], b[band]] = [ll / 2, rr / 2, lr / 2];
      }
    }
    for (let i = 0; i < BANDS; i++) { this.left.push(l[i]!); this.right.push(r[i]!); this.both.push(b[i]!); }
  }

  done(samples: number): { left: Float32Array; right: Float32Array; both: Float32Array } {
    const frames = Math.ceil(samples / this.hop), silence = new Float32Array(this.hop);
    while (this.left.length < frames * BANDS) this.push(silence, silence);
    const cut = (row: Row) => row.done().subarray(0, frames * BANDS);
    return { left: cut(this.left), right: cut(this.right), both: cut(this.both) };
  }
}
