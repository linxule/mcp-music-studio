/**
 * @file A recording that is already here, as a sound of a pattern. Everything that can be done to a
 * sample in Strudel can be done to it: `chop`, `slice`, `loopAt`, `speed`, `cut`, envelopes. In one
 * thing it is better: when its pitch is known, `note("c4")` is a C, and without a note it sounds as
 * it is. (Strudel plays any sample as if it were a C2.)
 */
import type { Cue, Instrument, Voice } from "../engine.js";
import type { Shaping } from "../instruments.js";
import { join, worthwhile } from "../join.js";

export interface Take {
  buffer: AudioBuffer;
  /** MIDI number; null when it has none. */
  pitch: number | null;
  /** Sung, bowed or blown: it lasts as long as its note, and goes round between these seconds. */
  held?: readonly [from: number, to: number];
}

/** What Strudel takes a sample of unknown pitch to be. */
const STRUDELS_C = 36;
const DECLICK = 0.01;
/** A held sound dies away in this time, if the code does not say. */
const RINGS = 0.25;

const backwards = new WeakMap<AudioBuffer, AudioBuffer>();
function reversed(context: BaseAudioContext, buffer: AudioBuffer): AudioBuffer {
  let it = backwards.get(buffer);
  if (!it) {
    it = context.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
    for (let c = 0; c < buffer.numberOfChannels; c++) it.copyToChannel(buffer.getChannelData(c).slice().reverse(), c);
    backwards.set(buffer, it);
  }
  return it;
}

/** Those that silence each other, `cut(1)`, in each context for itself. */
const cuts = new WeakMap<BaseAudioContext, Map<unknown, GainNode>>();

/** How a cue plays a recording: Strudel's rules (superdough's sampler.mjs), in numbers. */
export function reading({ controls: c, pitch, seconds }: Cue, { buffer, pitch: own, held }: Take) {
  const number = (name: string, otherwise: number) => (c[name] === undefined || c[name] === null ? otherwise : Number(c[name]));
  const speed = number("speed", 1), [begin, end] = [number("begin", 0), number("end", 1)];
  const bent = pitch === null ? 0 : pitch - (own ?? STRUDELS_C);
  const rate = Math.abs(speed) * 2 ** (bent / 12) * (c.unit === "c" ? buffer.duration : 1);
  const loop = !!c.loop;
  const slice = ((end - begin) * buffer.duration) / rate;
  // Left alone, a sample rings to its end; told how long, it stops there.
  const alone = c.clip === undefined && !loop && c.release === undefined && !held;
  // What is cut in pieces or turned back to front is a sample, whatever it was before.
  const round = held && begin === 0 && end === 1 && speed > 0 ? held : null;
  return {
    rate, backwards: speed < 0, offset: begin * buffer.duration, slice, lasts: alone ? slice : seconds,
    loop: loop ? ([number("loopBegin", 0) * buffer.duration, number("loopEnd", 1) * buffer.duration] as const) : round,
  };
}

export function recording(find: (cue: Cue, context?: BaseAudioContext) => Take | null | Promise<Take | null>, shaping: Shaping): Instrument {
  return {
    load: async (cue) => find(cue),
    async play(cue, context): Promise<Voice | null> {
      const take = await find(cue, context);
      if (!take) return null;
      const { rate, backwards: back, offset, slice, lasts, loop } = reading(cue, take);
      if (!(rate > 0) || !(lasts > 0) || !worthwhile(context, cue.atSeconds, loop ? lasts : Math.min(lasts, slice))) return null;
      const { controls, atSeconds: at } = cue;
      const source = context.createBufferSource(), shape = context.createGain(), out = context.createGain();
      // Born at 1, it would let the first sample through before the envelope takes hold: a click, where a note begins between two frames.
      shape.gain.value = 0;
      source.buffer = back ? reversed(context, take.buffer) : take.buffer;
      source.playbackRate.value = rate;
      if (loop) [source.loop, source.loopStart, source.loopEnd] = [true, ...loop];
      const [attack, decay, sustain, release] = shaping.getADSRValues([controls.attack, controls.decay, controls.sustain, controls.release ?? (take.held ? RINGS : undefined)]);
      shaping.getParamADSR(shape.gain, attack, decay, sustain, release, 0, 1, at, at + lasts, "linear", context.currentTime);
      shaping.getPitchEnvelope(source.detune, controls, at, at + lasts, context.currentTime);
      source.connect(shape).connect(out);
      join(source, at, offset);
      source.stop(at + lasts + release + DECLICK);
      const group = controls.cut;
      if (group !== undefined) {
        let groups = cuts.get(context);
        if (!groups) cuts.set(context, (groups = new Map()));
        const before = groups.get(group);
        before?.gain.setValueAtTime(1, at);
        before?.gain.linearRampToValueAtTime(0, at + DECLICK);
        groups.set(group, out);
      }
      return {
        out,
        stop: (by) => source.stop(by),
        ended: new Promise<void>((done) => { source.onended = () => (shape.disconnect(), out.disconnect(), done()); }),
      };
    },
  };
}
