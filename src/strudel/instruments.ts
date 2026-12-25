/**
 * @file The recorded instruments as sounds of a pattern: `note("c4 e4 g4").s("violin")`.
 *
 * The recordings, which of them a note gets, and strike(), which plays it, are those of the
 * sheet music. Here is what a pattern asks for besides: Strudel's envelope, its vibrato and
 * its pitch envelope, and what it does to a sample: a part of it, faster, backwards, cut off by
 * the next. All other effects are Strudel's own and come after.
 */
import { SOUNDFONTS } from "../music-logic.js";
import { kept } from "../sound/kept.js";
import { rangeOf, type Manner } from "../sound/recorded.js";
import { readers, RECORDED_ONLY, Samples, type Sample } from "../sound/samples.js";
import { chair } from "../sound/seats.js";
import { strike } from "../sound/strike.js";
import type { Cue, Instrument, Voice } from "./engine.js";
import { diesAway, missed } from "./join.js";
import { INSTRUMENT_SOUNDS, instrumentNamed, twinOf, type InstrumentName } from "./instrument-names.js";

/** Strudel's own, so that `.attack()` and `.penv()` do to a violin what they do to everything else. */
export interface Shaping {
  getADSRValues(asked: unknown[]): [attack: number, decay: number, sustain: number, release: number];
  /** `now` on the clock that the param goes by. Without it nobody asks whether the beginning has passed. */
  getParamADSR(param: AudioParam, attack: number, decay: number, sustain: number, release: number, min: number, max: number, begin: number, end: number, curve: "linear" | "exponential", now?: number): void;
  getPitchEnvelope(detune: AudioParam, controls: Readonly<Record<string, unknown>>, begin: number, end: number, now?: number): void;
}

/** Strudel's gain when the code names none, and so an ordinary note. */
const ORDINARY = 0.8;
const RELEASE = 0.5;
/** Of a note that is late, another near it is played instead: bent this far at most, which is heard, but less than a hole. */
const NEAR = 7;
/** A note must be handed over this long before it is due. */
const HAND_OVER = 0.02;
/** What a tone needs to come in or go out without a click. */
const DECLICK = 0.005;

const number = (value: unknown): number | undefined => (value === undefined || value === null || !Number.isFinite(Number(value)) ? undefined : Number(value));

/** How hard it is played: a soft note is another recording, not only a quieter one. */
const mannerOf = ({ plucked }: InstrumentName, { gain, velocity }: Cue["controls"]): Manner => ({
  gain: ((number(gain) ?? ORDINARY) / ORDINARY) * (number(velocity) ?? 1), ...(plucked ? { plucked } : {}),
});

/** A sound without a note is one from the middle of the instrument. */
const middleOf = ({ program }: InstrumentName): number => {
  const [low, high] = rangeOf(program)!;
  return Math.round((low + high) / 2);
};
const pitchOf = (it: InstrumentName, { pitch }: Cue): number => pitch ?? middleOf(it);

/** Every recording there is on this page, for the instruments in patterns and for the scores in them, for the page that plays and for everything it renders. */
export const recordings = new Samples(readers(() => 48_000), SOUNDFONTS.default, undefined, kept);

export function recordedInstruments(shaping: Shaping, samples: Pick<Samples, "get" | "load" | "folder"> = recordings.in(RECORDED_ONLY)): Map<string, Instrument> {
  return new Map(INSTRUMENT_SOUNDS.map((sound) => [sound, { ...instrument(instrumentNamed(sound)!), takes: takenBy(sound) }]));

  /** Its own, or the twin's where there is none. */
  function takenBy(sound: string): (cue: Cue) => string[] {
    const it = instrumentNamed(sound)!;
    return (cue) => [samples.folder(it.program, pitchOf(it, cue), mannerOf(it, cue.controls)) === null ? sound : `${twinOf(it)}:0`];
  }

  function instrument(it: InstrumentName): Instrument {
    const { program } = it;
    const twin = twinOf(it);
    // Which of its fonts the code asks for with `n` was not meant for the twin.
    const asTwin = (cue: Cue): Cue => ({ ...cue, pitch: pitchOf(it, cue), variant: 0 });
    return {
      load: (cue, others) => samples.load(program, pitchOf(it, cue), mannerOf(it, cue.controls)).catch(() => others.load(twin, asTwin(cue))),
      async play(cue, context, others) {
        const pitch = pitchOf(it, cue), manner = mannerOf(it, cue.controls);
        const get = () => samples.get(program, pitch, manner);
        let sample = get();
        if (!sample) {
          const coming = samples.load(program, pitch, manner).then(() => "here", () => "never");
          // A rendering waits; the beat does not.
          const late = context instanceof OfflineAudioContext ? [] : [after(cue.atSeconds - context.currentTime - HAND_OVER)];
          if ((await Promise.race([coming, ...late])) === "never") return seated(await others.play(twin, asTwin(cue)), it, cue, context);
          sample = get() ?? near(program, pitch, manner);
        }
        return sample && seated(sound(cue, context, sample, pitch), it, cue, context);
      },
    };
  }

  function near(program: number, pitch: number, manner: Manner): Sample | null {
    for (let away = 1; away <= NEAR; away++) for (const step of [away, -away]) {
      const sample = samples.get(program, pitch + step, manner);
      if (sample) return { ...sample, detune: sample.detune - 100 * step };
    }
    return null;
  }

  function sound({ atSeconds: at, seconds: asWritten, controls }: Cue, context: BaseAudioContext, recording: Sample, pitch: number): Voice | null {
    const some = partOf(recording, controls, asWritten);
    if (!some) return null;
    const { sample, seconds } = some;
    const [attack, decay, sustain, asked, vib, vibmod] = ["attack", "decay", "sustain", "release", "vib", "vibmod"].map((name) => number(controls[name]));
    const out = context.createGain(), elapsed = missed(context, at);
    if (elapsed && !sample.held && diesAway(sample.buffer, sample.offset + elapsed * 2 ** (sample.detune / 1200), 2 ** (sample.detune / 1200))) return null;
    const { source, gain, release } = strike(context, out, sample, { pitch, hold: seconds, release: RELEASE, gain: 1, fades: 1 }, at + elapsed, { elapsed, ...(asked === undefined ? {} : { release: Math.max(asked, DECLICK) }) });
    if (attack !== undefined || decay !== undefined || sustain !== undefined) {
      // It is shaped from the beat on. What a bow does before it is not heard then.
      const [a, d, s] = shaping.getADSRValues([attack, decay, sustain, release]);
      gain.gain.cancelScheduledValues(0);
      gain.gain.value = 0;
      shaping.getParamADSR(gain.gain, Math.max(a, DECLICK), d, s, release, 0, sample.gain, at, at + seconds, "linear", context.currentTime);
    }
    shaping.getPitchEnvelope(source.detune, controls, at, at + seconds, context.currentTime);
    const over = choking(context, controls, out, at);
    const wobble = vib && vib > 0 ? vibrato(context, source.detune, vib, 100 * (vibmod ?? 0.5), at) : null;
    return {
      out,
      sources: [source],
      stop(by) {
        const now = context.currentTime;
        if (now < over()) {
          out.gain.cancelScheduledValues(now);
          out.gain.setValueAtTime(1, now);
          out.gain.linearRampToValueAtTime(0, Math.max(by, now + DECLICK));
        }
        source.stop(Math.max(by, now + DECLICK));
      },
      ended: new Promise<void>((done) => {
        source.onended = () => (wobble?.stop(), out.disconnect(), gain.disconnect(), done());
      }),
    };
  }
}

/**
 * `.begin()`, `.end()` and `.speed()`, and so `.chop()` and `.slice()`: this part of the recording, faster and higher,
 * and below zero backwards, so that the note ends with its attack. Null for one that stands still or has no length.
 */
function partOf(sample: Sample, controls: Cue["controls"], seconds: number): { sample: Sample; seconds: number } | null {
  const [begin, end, speed] = ["begin", "end", "speed"].map((name) => number(controls[name]));
  if (begin === undefined && end === undefined && speed === undefined) return { sample, seconds };
  const { buffer, held, offset, detune } = sample, whole = (held?.to ?? buffer.duration) - offset, share = (x: number) => Math.min(1, Math.max(0, x));
  const [from, to] = [share(begin ?? 0) * whole, share(end ?? 1) * whole], faster = Math.abs(speed ?? 1) * (controls.unit === "c" ? whole : 1), rate = faster * 2 ** (detune / 1200);
  if (!(faster > 0) || to <= from) return null;
  // One that is held goes round, for as long as the note is, unless its end is named.
  const lasts = end === undefined ? seconds : Math.min(seconds, (to - from) / rate), tuned = { ...sample, detune: detune + 1200 * Math.log2(faster), within: true };
  if ((speed ?? 1) > 0) return { sample: { ...tuned, offset: offset + from, ...(held ? { held: from ? { ...held, speaks: 0 } : held } : {}) }, seconds: lasts };
  const { held: _, ...once } = tuned, length = Math.min(to - from, lasts * rate);
  return { sample: { ...once, buffer: backwards(buffer), offset: Math.max(0, buffer.duration - offset - from - length) }, seconds: length / rate };
}

const turned = new WeakMap<AudioBuffer, AudioBuffer>();
function backwards(buffer: AudioBuffer): AudioBuffer {
  let there = turned.get(buffer);
  if (!there) {
    const { numberOfChannels, length, sampleRate } = buffer;
    turned.set(buffer, (there = new AudioBuffer({ numberOfChannels, length, sampleRate })));
    for (let c = 0; c < numberOfChannels; c++) there.copyToChannel(buffer.getChannelData(c).slice().reverse(), c);
  }
  return there;
}

/** What sounds in each group of `.cut()`, where every note ends the one before, and of `.scut()`, where those that begin together stay. */
const groups = new WeakMap<BaseAudioContext, Map<string, { at: number; voices: ((at: number) => void)[] }>>();
const CUT_SECONDS = 0.01;
/** Tells when this voice is cut off, if it is by now. */
function choking(context: BaseAudioContext, controls: Cue["controls"], { gain }: GainNode, at: number): () => number {
  let over = Infinity;
  const end = (when: number) => {
    if (when >= over) return;
    over = when;
    gain.setValueAtTime(1, when);
    gain.linearRampToValueAtTime(0, when + CUT_SECONDS);
  };
  for (const kind of ["cut", "scut"]) {
    if (controls[kind] === undefined) continue;
    const mine = groups.get(context) ?? new Map(), group = `${kind} ${String(controls[kind])}`, before = mine.get(group), stay = kind === "scut" && before?.at === at;
    if (before && !stay) for (const voice of before.voices) voice(at);
    groups.set(context, mine.set(group, { at, voices: stay ? [...before.voices, end] : [end] }));
  }
  return () => over;
}

/** Puts a voice on its player's chair. With `.pan()`, and so in `.jux()`, the code has said where it goes. */
function seated(voice: Voice | null, { seat = 0 }: InstrumentName, { controls }: Cue, context: BaseAudioContext): Voice | null {
  if (!voice || !seat || controls.pan !== undefined) return voice;
  // As loud as in the middle without a chair, where a mono sound goes to both sides in full.
  const out = context.createGain(), at = chair(context, seat, out);
  out.gain.value = Math.SQRT2;
  voice.out.connect(at);
  return { ...voice, out, ended: voice.ended.finally(() => (at.disconnect(), out.disconnect())) };
}

function vibrato(context: BaseAudioContext, detune: AudioParam, rate: number, cents: number, at: number): OscillatorNode {
  const wave = context.createOscillator(), depth = context.createGain();
  wave.frequency.value = rate;
  depth.gain.value = cents;
  wave.connect(depth).connect(detune);
  wave.start(at);
  return wave;
}

const after = (seconds: number) => new Promise<"late">((done) => setTimeout(done, Math.max(0, 1000 * seconds), "late"));
