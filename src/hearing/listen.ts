/**
 * @file Listening: samples go in as they come, a piece at a time or all at once, and what stays is a
 * `Trace`, some 20 KB for a second in place of 350. Everything that is said about a sound is said from its trace.
 */
import { BANDS, hopOf, Spectrum } from "./bands.js";
import { Breaks, type Break } from "./breaks.js";
import type { Audio, Written } from "./heard.js";
import { Flats } from "./flats.js";
import { NoteEar, type Checked } from "./notes.js";
import { Peaks } from "./peaks.js";
import { slotOf, Weighing } from "./loudness.js";

export interface Trace {
  rate: number;
  seconds: number;
  /** Seconds between two numbers of `weighed` and `highest`. */
  slot: number;
  /** The mean square of each channel, as loudness counts it. */
  weighed: [Float32Array, Float32Array];
  /** The highest sample of either channel, and how many went past full scale. */
  highest: Float32Array;
  over: Float32Array;
  /** Samples of tops that were cut off before the sound came here. */
  flat: Float32Array;
  truePeak: number;
  /** How far each channel stands off its middle. */
  offset: [number, number];
  /** Seconds between two frames of the spectrum; the first has its middle at half of that. */
  hop: number;
  /** Mean squares in the ear's bands, `BANDS` to a frame. */
  bands: { left: Float32Array; right: Float32Array; both: Float32Array };
  /** How high the last thousandth of a second is: where something ends, next to nothing. */
  end: number;
  /** Samples that are no numbers, and the seconds between which they were. */
  broken: { times: number; from: number; to: number } | null;
  /** Clicks and holes, of either channel. */
  breaks: Break[];
  /** What became of the notes that it was asked to look for. */
  notes: Checked | null;
}

/** Enough at a time to be quick, little enough for the processor's nearest memory. */
const CHUNK = 8192;

export class Ear {
  private readonly weighing: [Weighing, Weighing];
  private readonly peaks: [Peaks, Peaks];
  private readonly flats: [Flats, Flats];
  private readonly spectrum: Spectrum;
  private readonly breaks: [Breaks, Breaks];
  private readonly notes: NoteEar | undefined;
  private samples = 0;
  private broken: Trace["broken"] = null;
  private last: [Float32Array, Float32Array] = [new Float32Array(0), new Float32Array(0)];

  /** Given the notes of a part, it looks for them: only in the sound of that part by itself. */
  constructor(readonly rate: number, notes?: readonly Written[]) {
    if (notes) this.notes = new NoteEar(rate, notes);
    this.weighing = [new Weighing(rate), new Weighing(rate)];
    this.peaks = [new Peaks(rate), new Peaks(rate)];
    this.flats = [new Flats(rate), new Flats(rate)];
    this.spectrum = new Spectrum(rate);
    this.breaks = [new Breaks(rate), new Breaks(rate)];
  }

  /** What comes next: one channel, or two of the same length. */
  push(channels: readonly Float32Array[]): void {
    const [left, right = left] = channels.map((x) => this.sound(x)) as [Float32Array, Float32Array?];
    for (let from = 0; from < left.length; from += CHUNK) {
      const l = left.subarray(from, from + CHUNK), r = right.subarray(from, from + CHUNK);
      this.weighing[0].push(l); this.weighing[1].push(r);
      this.peaks[0].push(l); this.peaks[1].push(r);
      this.flats[0].push(l); this.flats[1].push(r);
      this.spectrum.push(l, r);
      this.breaks[0].push(l); this.breaks[1].push(r);
      this.notes?.push(l, r);
    }
    const end = Math.ceil(this.rate / 1000);
    this.last = [left, right].map((x, c) => (x.length < end ? Float32Array.from([...this.last[c]!, ...x]) : x).slice(-end)) as [Float32Array, Float32Array];
    this.samples += left.length;
  }

  /** The samples, with silence in the place of whatever is no number: one of them would make everything after it one too. */
  private sound(x: Float32Array): Float32Array {
    let out = x;
    for (let i = 0; i < x.length; i++) if (!Number.isFinite(x[i]!)) {
      if (out === x) out = x.slice();
      out[i] = 0;
      const at = (this.samples + i) / this.rate;
      this.broken = { times: (this.broken?.times ?? 0) + 1, from: Math.min(at, this.broken?.from ?? at), to: Math.max(at, this.broken?.to ?? at) };
    }
    return out;
  }

  done(): Trace {
    const flats = this.flats.map((f) => f.done()) as [Float32Array, Float32Array];
    const [l, r] = this.peaks.map((p) => p.done()) as [ReturnType<Peaks["done"]>, ReturnType<Peaks["done"]>];
    return {
      rate: this.rate,
      seconds: this.samples / this.rate,
      slot: slotOf(this.rate) / this.rate,
      weighed: [this.weighing[0].done(), this.weighing[1].done()],
      highest: l.highest.map((x, i) => Math.max(x, r.highest[i]!)),
      over: l.over.map((x, i) => x + r.over[i]!),
      flat: flats[0].map((x, i) => x + flats[1][i]!),
      truePeak: Math.max(l.true, r.true),
      offset: [l.mean, r.mean],
      hop: hopOf(this.rate),
      bands: this.spectrum.done(this.samples),
      end: Math.max(...this.last.map((x) => x.map(Math.abs).sort()[x.length >> 1] ?? 0)),
      broken: this.broken,
      breaks: together(this.breaks.map((b) => b.done()) as [Break[], Break[]]),
      notes: this.notes?.done() ?? null,
    };
  }
}

export function listen({ channels, rate }: Audio, notes?: readonly Written[]): Trace {
  const ear = new Ear(rate, notes);
  ear.push(channels);
  return ear.done();
}

/** An AudioBuffer, or anything that looks like one. */
export const audioOf = (buffer: { numberOfChannels: number; sampleRate: number; getChannelData(channel: number): Float32Array }): Audio =>
  ({ rate: buffer.sampleRate, channels: Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c)) });

/** Frames in a trace. */
export const framesOf = (trace: Trace) => trace.bands.left.length / BANDS;

/** What happens in both channels at once is told once. */
function together([left, right]: [Break[], Break[]]): Break[] {
  const same = (a: Break) => (b: Break) => a.kind === b.kind && Math.abs(a.at - b.at) < 0.002;
  return [...left, ...right.filter((b) => !left.some(same(b)))].sort((a, b) => a.at - b.at);
}
