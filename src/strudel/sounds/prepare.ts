/**
 * @file What is done to somebody's own recording before it is a sound: it begins when it begins, it is
 * as loud as the others, and we know its pitch, where in it something is struck, and how many bars it
 * may be. Numbers in, numbers out.
 */

export interface Raw { channels: Float32Array[]; rate: number }

export interface Prepared extends Raw {
  seconds: number;
  /** MIDI number, with a fraction; null when it has none, or several. */
  pitch: number | null;
  /** Where something begins in it, as shares of the whole: `.slice([0, 0.24, 0.51], "0 1 2")`. The first is 0. */
  cuts: number[];
  /** Cut off, because it was longer than a sound can be here. */
  shortened: boolean;
}

/** A minute in stereo is 23 MB in memory, for one sound. */
export const LONGEST_SECONDS = 60;
/** In decibels, of the loudest fifth of a second: between a snare and a held note of the others. */
const LOUDNESS = -14;
const PEAK = 0.97;
/** Below this there is nothing in it but the room. */
const SILENT = 1e-4;

/** Mean square of all channels in steps of so many samples. */
function energy({ channels }: Raw, step: number): Float64Array {
  const steps = Math.ceil(channels[0]!.length / step), out = new Float64Array(steps);
  for (const channel of channels) for (let i = 0; i < channel.length; i++) out[(i / step) | 0]! += channel[i]! ** 2;
  for (let i = 0; i < steps; i++) out[i]! /= step * channels.length;
  return out;
}

const decibels = (power: number) => 10 * Math.log10(Math.max(power, 1e-12));

/** One of the two filters of a loudness meter (ITU-R BS.1770), at any rate. */
function weigh(x: Float32Array, rate: number): Float32Array {
  let y = x;
  const shelf = Math.tan((Math.PI * 1681.974) / rate), pass = Math.tan((Math.PI * 38.1355) / rate), vh = 10 ** (3.99984 / 20), vb = vh ** 0.49967;
  for (const [k, q, b] of [[shelf, 0.70718, (k: number, q: number) => [vh + (vb * k) / q + k * k, 2 * (k * k - vh), vh - (vb * k) / q + k * k]], [pass, 0.50033, (k: number, q: number) => [1, -2, 1].map((c) => c * (1 + k / q + k * k))]] as const) {
    const a0 = 1 + k / q + k * k, [b0, b1, b2] = b(k, q).map((c) => c / a0) as [number, number, number], a1 = (2 * (k * k - 1)) / a0, a2 = (1 - k / q + k * k) / a0;
    const out = new Float32Array(y.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < y.length; i++) {
      const now = y[i]!, made = b0 * now + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      (x2 = x1), (x1 = now), (y2 = y1), (y1 = made), (out[i] = made);
    }
    y = out;
  }
  return y;
}

/** Decibels of the loudest fifth of a second: about as long as the ear adds up. */
export function loudness(raw: Raw): number {
  const step = Math.round(raw.rate / 100), parts = energy({ rate: raw.rate, channels: raw.channels.map((c) => weigh(c, raw.rate)) }, step);
  const across = 20;
  let sum = 0, most = 0;
  for (let i = 0; i < parts.length; i++) {
    sum += parts[i]! - (parts[i - across] ?? 0);
    most = Math.max(most, sum / across);
  }
  return -0.691 + decibels(most * raw.channels.length);
}

/** From where it begins to where it has died away in the room it was made in. Null when there is nothing. */
function ends(raw: Raw): [from: number, to: number] | null {
  const step = Math.max(1, Math.round(raw.rate / 400)), parts = energy(raw, step);
  const sorted = Float64Array.from(parts).sort(), top = decibels(sorted.at(-1)!);
  if (Math.sqrt(sorted.at(-1)!) < SILENT) return null;
  // The room is what the quietest tenth is; a file may have none, or be cut out so closely that it is all sound.
  const room = decibels(sorted[Math.floor(sorted.length / 10)]!);
  const line = Math.max(top - 50, Math.min(room + 8, top - 20));
  let first = 0, last = parts.length - 1;
  while (decibels(parts[first]!) < line) first++;
  while (decibels(parts[last]!) < line) last--;
  // The hand is on its way before it is heard, and a tail goes on under the line.
  return [Math.max(0, first * step - Math.round(raw.rate * 0.003)), Math.min(raw.channels[0]!.length, (last + 1) * step + Math.round(raw.rate * 0.03))];
}

/** Where the sound jumps up from what was just before: a stroke, a syllable, a note played again. */
export function cutsOf(raw: Raw): number[] {
  const step = Math.max(1, Math.round(raw.rate / 200)), length = raw.channels[0]!.length;
  // What a stroke brings is above all high.
  const edge = raw.channels.map((c) => c.map((v, i) => v - 0.9 * (c[i - 1] ?? 0)));
  const parts = Array.from(energy({ channels: edge, rate: raw.rate }, step), decibels), top = parts.reduce((a, b) => Math.max(a, b), -Infinity);
  const cuts = [0];
  let since = 0;
  for (let i = 1; i < parts.length; i++) {
    // More than anything of the last 40 ms: the waves of a low note come and go within that.
    let before = -Infinity;
    for (let j = Math.max(0, i - 8); j < i; j++) before = Math.max(before, parts[j]!);
    const now = Math.max(parts[i]!, parts[i + 1] ?? -Infinity);
    if (now < top - 26 || now - before < 7 || i - since < 14) continue;
    since = i;
    cuts.push(Math.max(0, (i - 1) * step) / length);
  }
  return cuts;
}

/** The period with which the waveform repeats itself, as a MIDI number. */
export function pitchOf({ channels, rate }: Raw): number | null {
  const mono = channels[0]!, thin = Math.max(1, Math.floor(rate / 16_000)), low = rate / thin;
  const few = Float32Array.from({ length: Math.floor(mono.length / thin) }, (_, i) => { let sum = 0; for (let k = 0; k < thin; k++) sum += mono[i * thin + k]!; return sum / thin; });
  const size = Math.round(low * 0.09), longest = Math.floor(low / 32), shortest = Math.floor(low / 2000);
  if (few.length < size) return null;
  const found: { pitch: number; weight: number }[] = [];
  let sounding = 0;
  // The first second, past the stroke itself.
  const start = Math.min(Math.round(low * 0.02), few.length - size);
  for (let at = start; at + size <= Math.min(few.length, start + low * 1.2); at += size >> 1) {
    const like = (lag: number) => {
      let both = 0, a = 0, b = 0;
      for (let i = at; i + lag < at + size; i++) { const x = few[i]!, y = few[i + lag]!; both += x * y; a += x * x; b += y * y; }
      return both / Math.sqrt(a * b || 1);
    };
    let loud = 0;
    for (let i = at; i < at + size; i++) loud += few[i]! ** 2;
    sounding += loud;
    const all: number[] = [];
    for (let lag = 0; lag <= longest + 1; lag++) all.push(lag < shortest ? 1 : like(lag));
    let from = shortest;
    while (from < longest && all[from]! > 0.4) from++;
    // How high each peak is between the samples: a high note has few of them to a period.
    const peaks: { lag: number; height: number }[] = [];
    for (let lag = Math.max(1, from); lag <= longest; lag++) {
      const [a, b, c] = [all[lag - 1]!, all[lag]!, all[lag + 1]!];
      if (b >= a && b >= c) peaks.push({ lag, height: b - (a - c) ** 2 / (8 * Math.min(a - 2 * b + c, -1e-9)) });
    }
    const best = peaks.reduce((most, { height }) => Math.max(most, height), 0);
    if (best < 0.8) continue;
    // The first of the great ones: the later are the same thing twice.
    const { lag } = peaks.find(({ height }) => height > 0.93 * best)!;
    // Again among all the samples, for the fraction.
    const full = (l: number) => {
      let both = 0, a = 0, b = 0;
      const [s, n] = [at * thin, size * thin];
      for (let i = s; i + l < s + n; i++) { const x = mono[i]!, y = mono[i + l]!; both += x * y; a += x * x; b += y * y; }
      return both / Math.sqrt(a * b || 1);
    };
    let fine = lag * thin, most = -1;
    for (let l = lag * thin - thin; l <= lag * thin + thin; l++) { const v = full(l); if (v > most) (most = v), (fine = l); }
    const [a, c] = [full(fine - 1), full(fine + 1)], bend = a - 2 * most + c;
    const period = fine + (bend < 0 ? (0.5 * (a - c)) / bend : 0);
    found.push({ pitch: 69 + 12 * Math.log2(rate / period / 440), weight: loud });
  }
  found.sort((a, b) => a.pitch - b.pitch);
  const heard = found.reduce((sum, { weight }) => sum + weight, 0);
  let sum = 0;
  const middle = found.find(({ weight }) => (sum += weight) >= heard / 2);
  if (!middle) return null;
  const agreed = found.reduce((s, { pitch, weight }) => s + (Math.abs(pitch - middle.pitch) < 0.5 ? weight : 0), 0);
  return agreed > 0.6 * sounding ? middle.pitch : null;
}

/** What rings on after so many seconds goes over the beginning, as it does when a band plays the same again: then it goes round without a hole. */
export function folded({ channels, rate }: Raw, seconds: number): Raw {
  const length = Math.round(seconds * rate);
  return {
    rate, channels: channels.map((channel) => {
      const out = new Float32Array(length);
      for (let i = 0; i < channel.length; i++) out[i % length]! += channel[i]!;
      return out;
    }),
  };
}

export interface PrepareOptions {
  /** It begins and ends where it should: a score of so many bars. Then neither silence nor a tail is taken away, and it goes round in time. */
  whole?: boolean;
}

/** Null when there is nothing to hear in it. */
export function prepare(raw: Raw, { whole: asItIs = false }: PrepareOptions = {}): Prepared | null {
  const { rate } = raw;
  if (!raw.channels[0]?.length) return null;
  const clean = raw.channels.slice(0, 2).map((channel) => {
    let mean = 0;
    for (const v of channel) mean += Number.isFinite(v) ? v : 0;
    mean /= channel.length;
    return channel.map((v) => (Number.isFinite(v) ? v - mean : 0));
  });
  const heard = ends({ channels: clean, rate });
  if (!heard) return null;
  const found = asItIs ? ([0, clean[0]!.length] as const) : heard;
  const [from, whole] = found, to = Math.min(whole, from + LONGEST_SECONDS * rate);
  const channels = clean.map((channel) => channel.slice(from, to));
  let peak = 0;
  for (const channel of channels) for (const v of channel) peak = Math.max(peak, Math.abs(v));
  const gain = Math.min(PEAK / peak, 10 ** ((LOUDNESS - loudness({ channels, rate })) / 20));
  const [rise, fall] = [Math.min(channels[0]!.length >> 2, Math.round(rate * 0.001)), Math.min(channels[0]!.length >> 2, Math.round(rate * 0.012))];
  for (const channel of channels) {
    const { length } = channel;
    for (let i = 0; i < length; i++) channel[i] = channel[i]! * gain * Math.min(1, i / (rise || 1), (length - 1 - i) / (fall || 1));
  }
  const made = { channels, rate };
  const cuts = cutsOf(made);
  return { ...made, seconds: channels[0]!.length / rate, pitch: cuts.length > 3 ? null : pitchOf(made), cuts, shortened: whole > to };
}

/** For how many bars it is, when it is a loop at a tempo people play at: the one nearest to 105 beats a minute, of 1, 2, 4 and 8. */
export function barsOf({ seconds, cuts }: Pick<Prepared, "seconds" | "cuts">): number | null {
  if (cuts.length < 4 || seconds < 1) return null;
  const off = (bars: number) => Math.abs(Math.log2((bars * 240) / seconds / 105));
  const [best] = [1, 2, 4, 8, 16].sort((a, b) => off(a) - off(b));
  return off(best!) < 0.55 ? best! : null;
}

/** A line to begin with, for whoever does not write code. `bars` when it is known and need not be guessed. */
export function firstLine(name: string, sound: Pick<Prepared, "seconds" | "pitch" | "cuts">, bars = barsOf(sound)): string {
  if (bars) return `s("${name}").loopAt(${bars}).chop(${bars * 8})`;
  if (sound.cuts.length > 2) return `s("${name}").slice([${sound.cuts.slice(0, 16).map((at) => Number(at.toFixed(3))).join(", ")}], "0 1 2 1")`;
  if (sound.pitch !== null && sound.seconds > 0.15) return `note("c4 e4 g4 e4").s("${name}")`;
  return sound.seconds < 1 ? `s("${name}*4")` : `s("${name}").slow(${Math.max(1, Math.ceil(sound.seconds / 2))})`;
}
