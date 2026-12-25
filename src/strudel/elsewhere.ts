/**
 * @file Our recorded instruments on strudel.cc, or on any page with Strudel in it:
 *
 *   await import('https://music-studio.linxule.com/strudel.js')
 *   note("d4 f4 a4").s("violin")
 *
 * A list of samples would not do. A bow takes a fifth of a second and more to speak, so a violin played from the
 * beginning of its recording is late; here it begins before the beat, holds for as long as the note, and is another
 * recording when it is played softly. With them comes the shelf, `.bank("trio")` and `s("rhodes")`. The same names as
 * with us, so a pattern sounds the same there and here.
 * Built into worker/static/strudel.js (scripts/build.mjs).
 */
import { kept } from "../sound/kept.js";
import { RECORDED_ONLY, Samples } from "../sound/samples.js";
import type { Hap, Others } from "./engine.js";
import { recordedInstruments, type Shaping } from "./instruments.js";
import { loaders } from "./loaders.js";
import { noteOf } from "./piece.js";
import { shelfInstruments } from "./sounds/playing.js";
import { SHELF_URL, shelfSounds } from "./sounds/shelf.js";

/** What Strudel's page has under names of its own. */
interface Strudel extends Shaping {
  getAudioContext(): AudioContext;
  getSound(name: string): { onTrigger: Trigger } | undefined;
  registerSound(name: string, onTrigger: Trigger, data: object): void;
  samples(sounds: object, base: string): Promise<void>;
}
type Trigger = (at: number, value: Record<string, unknown>, onEnded: () => void, cps: number) => Promise<{ node: AudioNode; stop?(at: number): void; nodes?: object } | undefined>;

const strudel = globalThis as unknown as Strudel;
const missing = (["getAudioContext", "getSound", "registerSound", "samples", "getADSRValues", "getParamADSR", "getPitchEnvelope"] as const).filter((name) => typeof strudel[name] !== "function");
if (missing.length) throw new Error(`These instruments are for a page with Strudel in it. Here is no ${missing.join(", ")}().`);

/** Strudel's own General MIDI sounds, for the notes that nobody recorded. */
const others: Others = {
  load: async () => {},
  async play(name, { atSeconds, seconds, pitch, cps, controls: { freq: _, ...value } }) {
    let done!: () => void;
    const ended = new Promise<void>((resolve) => (done = resolve));
    const voice = await strudel.getSound(name)?.onTrigger(atSeconds, { ...value, s: name, n: 0, note: pitch, duration: seconds }, done, cps);
    return voice ? { out: voice.node, stop: (at) => voice.stop?.(at), ended } : null;
  },
};

// What is one recording and nothing more, Strudel plays as well as we do; the others are put in their places after it.
await strudel.samples(shelfSounds, SHELF_URL);
const context = () => strudel.getAudioContext();
const instruments = new Map([...recordedInstruments(strudel, new Samples(context, RECORDED_ONLY, undefined, kept)), ...shelfInstruments(strudel, (url) => loaders.sample(url, context()))]);
for (const [name, instrument] of instruments) {
  strudel.registerSound(name, async (atSeconds, value, onEnded, cps) => {
    const { pitch, variant, controls } = noteOf({ value, whole: { begin: 0, end: 0 }, endClipped: 0, context: {} } as unknown as Hap, null, false)!;
    const cue = { atSeconds, seconds: Number(value.duration), pitch, variant, cps, controls };
    const voice = await instrument.play(cue, strudel.getAudioContext(), others);
    if (!voice) return undefined;
    void voice.ended.then(onEnded, onEnded);
    return { node: voice.out, stop: (at) => voice.stop(at), nodes: { source: voice.sources ?? [] } };
  }, { type: "studio" });
}

/** The names, for whoever wants to see them. */
export const names = [...new Set([...instruments.keys(), ...Object.keys(shelfSounds)])];
