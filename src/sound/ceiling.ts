/** @file What everything we play goes through last: the level of the piece, and a limiter for accidents. */
import { Peaks } from "../hearing/peaks.js";
import { breathing } from "../strudel/breath.js";
import { HIGHEST } from "./level.js";

export interface Ceiling {
  /** Its gain is the level of the piece (level.ts). A pattern has one of its own, before this (src/strudel/sound.ts). */
  input: GainNode;
  /** What is heard. */
  output: AudioNode;
  /** Seconds that the sound takes on its way through: whoever renders cuts them off as well. */
  late: number;
}

/** The browser's limiter gives everything out this much later: it looks that far ahead. */
const AHEAD_SECONDS = 0.006;
/** It begins shut, 16 dB down, and is open after a tenth of a second. */
const SHUT_SECONDS = 0.15;
const BLEND_SECONDS = 0.05;

/** Whoever renders begins this long after the beginning, and cuts it off again: then the first note is behind an open limiter. */
export const OPEN_SECONDS = SHUT_SECONDS + BLEND_SECONDS;

/** Holds the sum of many voices under full scale without anyone noticing. */
export function ceiling(ctx: BaseAudioContext): Ceiling {
  const [input, through, around, output] = [ctx.createGain(), ctx.createGain(), ctx.createGain(), ctx.createGain()];
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.15;
  // The browser turns a limiter's whole output up by a fixed 1.7 dB; undo it.
  const made = ctx.createGain();
  made.gain.value = 0.82;
  input.connect(limiter).connect(made).connect(through).connect(output);
  // Until it is open the sound goes around it, later by as much, to the sample: then nobody hears the two change places.
  const late = ctx.createDelay(1);
  const seconds = (late.delayTime.value = Math.floor(AHEAD_SECONDS * ctx.sampleRate) / ctx.sampleRate);
  input.connect(late).connect(around).connect(output);
  const open = ctx.currentTime + SHUT_SECONDS;
  for (const [{ gain }, from, to] of [[through, 0, 1], [around, 1, 0]] as const) {
    gain.value = from;
    gain.setValueAtTime(from, open);
    gain.linearRampToValueAtTime(to, open + BLEND_SECONDS);
  }
  output.connect(ctx.destination);
  return { input, output, late: seconds };
}

/** The measure looks at four points for every sample. Between them a high tone can stand this much higher, in decibels. */
const UNSEEN = 0.5;
const SOME = 16_384;

/** For a file: nowhere, not between two samples either, higher than `HIGHEST`. What the limiter let through turns all of it down a little. In place. */
export async function keptLow(buffer: AudioBuffer): Promise<{ buffer: AudioBuffer; peak: number }> {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c)), breath = breathing();
  /** A little at a time: somebody may be listening to something else. */
  const each = async (channel: Float32Array, look: (some: Float32Array) => void) => { for (let from = 0; from < channel.length; from += SOME) { look(channel.subarray(from, from + SOME)); await breath(); } };
  let peak = 0;
  for (const channel of channels) {
    const peaks = new Peaks(buffer.sampleRate);
    await each(channel, (some) => peaks.push(some));
    peak = Math.max(peak, peaks.done().true);
  }
  const gain = Math.min(1, 10 ** ((HIGHEST - UNSEEN) / 20) / (peak || 1));
  if (gain < 1) for (const channel of channels) await each(channel, (some) => { for (let i = 0; i < some.length; i++) some[i]! *= gain; });
  return { buffer, peak: peak * gain };
}
