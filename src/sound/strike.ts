/** @file One sound, on any audio context. Live playing and the exported file both go through here. */
import type { Sound } from "../score/sounds.js";
import type { Sample } from "./samples.js";

/** Long enough not to click, short enough not to hear. */
const DECLICK = 0.005;

export interface Struck {
  source: AudioBufferSourceNode;
  gain: GainNode;
  /** When it starts, on the context's clock. */
  when: number;
}

/**
 * Play `sound` at `when`. `rate` is the tempo (1 as written); `elapsed` skips into a
 * note that is already sounding, and `until` lets it go early, both in seconds of music.
 */
export function strike(
  ctx: BaseAudioContext, out: AudioNode, sample: Sample, sound: Pick<Sound, "pitch" | "hold" | "release" | "gain" | "fades" | "slideTo">, when: number,
  { rate = 1, elapsed = 0, until = Infinity }: { rate?: number; elapsed?: number; until?: number } = {},
): Struck {
  const source = ctx.createBufferSource();
  source.buffer = sample.buffer;
  const speed = 2 ** (sample.detune / 1200);
  const hold = Math.max(0.02, (Math.min(sound.hold, until) - elapsed) / rate);
  source.playbackRate.value = speed;
  if (sound.slideTo !== undefined) {
    source.playbackRate.setValueAtTime(speed, when + hold * 0.4);
    source.playbackRate.exponentialRampToValueAtTime(speed * 2 ** ((sound.slideTo - sound.pitch) / 12), when + hold);
  }

  const gain = ctx.createGain();
  const at = (t: number) => sample.gain * (sound.gain + (sound.fades - sound.gain) * Math.min(1, t / (sound.hold || 1)));
  gain.gain.setValueAtTime(elapsed > 0 ? 0 : at(0), when);
  if (elapsed > 0) gain.gain.linearRampToValueAtTime(at(elapsed), when + DECLICK);
  gain.gain.linearRampToValueAtTime(at(elapsed + hold * rate), when + Math.max(hold, 2 * DECLICK));
  gain.gain.linearRampToValueAtTime(0, when + hold + sound.release);

  source.connect(gain).connect(out);
  source.start(when, sample.offset + elapsed / rate);
  source.stop(when + hold + sound.release);
  return { source, gain, when };
}

/** Holds the sum of many voices under full scale without anyone noticing. What leaves `output` is what is heard. */
export function ceiling(ctx: BaseAudioContext): { input: AudioNode; output: AudioNode } {
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.15;
  // The browser turns a limiter's whole output up by a fixed 1.7 dB; undo it.
  const level = ctx.createGain();
  level.gain.value = 0.82;
  limiter.connect(level).connect(ctx.destination);
  return { input: limiter, output: level };
}
