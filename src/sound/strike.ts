/** @file One sound, on any audio context. Live playing and the exported file both go through here. */
import type { Sound } from "../score/sounds.js";
import type { Sample } from "./samples.js";

/** Long enough not to click, short enough not to hear. */
const DECLICK = 0.005;
/** A bow leaves the string sooner than a soundfont's note dies away. */
const BOW_RELEASE = 0.15;
/** The most a bow or a breath may begin before the beat, so that the tone is there on it. */
const EARLY = 0.08;
/** A stroke this short enters the recording where the tone already is. */
const SHORT = 0.16;

/** A recording this many decibels too loud is noticeably too bright, not only too strong. */
const TOO_BRIGHT = 5;

export interface Struck {
  source: AudioBufferSourceNode;
  gain: GainNode;
  /** When it starts, on the context's clock. */
  when: number;
  /** Seconds it takes to die away once it is let go. */
  release: number;
}

/**
 * Play `sound` at `when`. `rate` is the tempo (1 as written); `elapsed` skips into a
 * note that is already sounding, and `until` lets it go early, both in seconds of music.
 * `release` is for somebody who said how long it takes to die away; a bow is not held to its own then.
 */
export function strike(
  ctx: BaseAudioContext, out: AudioNode, sample: Sample, sound: Pick<Sound, "pitch" | "hold" | "release" | "gain" | "fades" | "slideTo">, when: number,
  { rate = 1, elapsed = 0, until = Infinity, release: asked }: { rate?: number; elapsed?: number; until?: number; release?: number } = {},
): Struck {
  const source = ctx.createBufferSource();
  source.buffer = sample.buffer;
  const speed = 2 ** (sample.detune / 1200);
  const hold = Math.max(0.02, (Math.min(sound.hold, until) - elapsed) / rate);
  const { held } = sample;
  const release = asked ?? (held ? Math.min(sound.release, BOW_RELEASE) : sound.release);
  let [offset, early] = [sample.offset + (elapsed / rate) * speed, 0];
  if (held) {
    // What there is no time left to play before the beat is left out: the tone is there on it all the same.
    // It is heard a little before it is all there: 30 ms for a slow bow, next to nothing for a reed.
    const ready = held.speaks - (hold < SHORT ? 0 : Math.min(0.03, held.speaks / 5));
    if (hold >= SHORT && elapsed === 0) early = Math.max(0, Math.min(EARLY, ready / speed, when - ctx.currentTime));
    offset += Math.max(0, ready - early * speed); // the clock refuses anything below zero, however little
    // A note that is over before `to` never comes to where it goes round.
    [source.loop, source.loopStart, source.loopEnd] = [true, held.from, held.to];
    if (offset > held.to) offset = held.from + ((offset - held.to) % (held.to - held.from));
  }
  const start = when - early;
  source.playbackRate.value = speed;
  if (sound.slideTo !== undefined) {
    source.playbackRate.setValueAtTime(speed, when + hold * 0.4);
    source.playbackRate.exponentialRampToValueAtTime(speed * 2 ** ((sound.slideTo - sound.pitch) / 12), when + hold);
  }

  const gain = ctx.createGain();
  gain.gain.value = 0; // It is born wide open, and its first value can take hold a sample after the source has begun.
  const at = (t: number) => sample.gain * (sound.gain + (sound.fades - sound.gain) * Math.min(1, t / (sound.hold || 1)));
  // It is let in quietly where the recording is entered part-way.
  const entered = elapsed > 0 || held !== undefined || sample.within === true;
  gain.gain.setValueAtTime(entered ? 0 : at(0), start);
  if (entered) gain.gain.linearRampToValueAtTime(at(elapsed), start + Math.max(DECLICK, early));
  gain.gain.linearRampToValueAtTime(at(elapsed + hold * rate), when + Math.max(hold, 2 * DECLICK));
  gain.gain.linearRampToValueAtTime(0, when + hold + release);

  let tone: AudioNode = source;
  if ((sample.louder ?? 0) > TOO_BRIGHT) {
    // A soft note has few overtones: from ten of them down to two, the softer the fewer.
    const dull = ctx.createBiquadFilter();
    dull.type = "lowpass";
    dull.frequency.value = Math.min(ctx.sampleRate / 2, 440 * 2 ** ((sound.pitch - 69) / 12) * 2 ** (Math.max(6, 24 - sample.louder!) / 6));
    tone = source.connect(dull);
  }
  tone.connect(gain).connect(out);
  // Its samples stay for as long as somebody has them, and Chromium takes its time to clear away what has ended.
  source.addEventListener("ended", () => { source.buffer = null; });
  source.start(start, offset);
  source.stop(when + hold + release);
  return { source, gain, when: start, release };
}
