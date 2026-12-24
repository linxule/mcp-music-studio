/** @file One sound by itself, a sample or a single note: how it begins, holds and ends, how high it is and how bright. */
import { faultsOf } from "./faults.js";
import type { Audio, Tone } from "./heard.js";
import { listen } from "./listen.js";
import { loudnessOf, sums } from "./loudness.js";
import { periodAt } from "./pitch.js";
import { balanceOf, meanOf, pressure, sensation } from "./sensation.js";

/** Decibels under its loudest at which a sound is taken to begin, to be there, and to be over. */
const [BEGINS, THERE, OVER] = [40, 3, 30];
/** It is still loud this far under it. */
const LOUD = 14;
/** Seconds of sound of which the loudness is known. */
const SHORT = 0.5;
const SILENT = -80;
/** With more noise than this in it, it has no pitch. */
const A_TONE = 0.35;

const middle = (xs: readonly number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

/** Decibels, a thousandth of a second apart, each over the `window` thousandths around it. */
function course(channels: readonly Float32Array[], rate: number, window: number): Float64Array {
  const length = channels[0]!.length, sum = new Float64Array(length + 1);
  for (let i = 0; i < length; i++) sum[i + 1] = sum[i]! + channels.reduce((s, x) => s + x[i]! * x[i]!, 0) / channels.length;
  return Float64Array.from({ length: Math.ceil((length * 1000) / rate) }, (_, ms) => {
    const from = Math.max(0, Math.round(((ms - window / 2) * rate) / 1000)), to = Math.min(length, Math.round(((ms + window / 2) * rate) / 1000));
    return 10 * Math.log10(Math.max(1e-14, (sum[to]! - sum[from]!) / Math.max(1, to - from)));
  });
}

/** A MIDI number for so many hertz. */
const midi = (hertz: number) => 69 + 12 * Math.log2(hertz / 440);

export function toneOf(audio: Audio): Tone {
  const { channels, rate } = audio, trace = listen(audio), short = channels[0]!.length < SHORT * rate;
  // Loudness takes two fifths of a second to be known. A shorter sound is as loud as it is with silence after it.
  const weighed = short ? listen({ rate, channels: channels.map((x) => { const y = new Float32Array(Math.ceil(SHORT * rate)); y.set(x); return y; }) }).weighed : trace.weighed, loudness = loudnessOf(sums(...weighed), trace.truePeak);
  const balance = balanceOf(meanOf(sensation(trace, pressure(loudness.momentary ?? loudness.integrated ?? 0))));
  const quick = course(channels, rate, 3), slow = course(channels, rate, 20);
  const loudest = slow.reduce((a, b) => Math.max(a, b), -140);
  const base = { seconds: trace.seconds, loudness, balance, faults: faultsOf(trace, undefined, loudness) };
  if (loudest < SILENT) return { ...base, waits: trace.seconds, rises: 0, falls: null, lasts: 0, pitch: null, noise: 1 };
  const begins = quick.findIndex((d) => d > loudest - BEGINS), there = Math.max(begins, slow.findIndex((d) => d > loudest - THERE));
  const over = slow.findLastIndex((d) => d > loudest - OVER);

  // The slope from one twentieth of a second to the next, in the middle of them: letting go at the end does not count.
  const slopes: number[] = [], until = Math.min(over, there + 3000);
  for (let ms = there + 10; ms + 50 <= until; ms += 10) slopes.push((slow[ms]! - slow[ms + 50]!) * 20);

  // It is looked at where it is loud: what is left at the end may be another string.
  const mono = channels.length === 1 ? channels[0]! : loudestOf(channels), loud = slow.findLastIndex((d) => d > loudest - LOUD);
  const looks = [20, 50, 90, 150, 250, 400].filter((ms) => there + ms < loud).map((ms) => Math.round(((there + ms) * rate) / 1000));
  const found = periodAt(mono, rate, looks.length ? looks : [Math.round((there * rate) / 1000)]);
  return {
    ...base, waits: begins / 1000, rises: (there - begins) / 1000, falls: slopes.length ? middle(slopes) : null, lasts: (over - begins) / 1000,
    pitch: found && found.noise < A_TONE ? midi(rate / found.samples) : null, noise: found?.noise ?? 1,
  };
}

/** The channel with more in it: in the sum of two, what they do not share could cancel. */
function loudestOf(channels: readonly Float32Array[]): Float32Array {
  const [a, b] = channels.map((x) => x.reduce((s, v) => s + v * v, 0));
  return channels[b! > a! ? 1 : 0]!;
}
