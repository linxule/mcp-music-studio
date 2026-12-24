/**
 * @file How the shelf is played in our player. Elsewhere, at strudel.cc, each of its sounds is one
 * recording; here a drum that was hit softly is another recording than one that was hit hard, no
 * two hits in a row are the same one, an instrument is on the note that is written, and what can
 * be held is held as long as its note.
 */
import { getSoundIndex } from "@strudel/core";
import { goRound } from "../../sound/recorded.js";
import type { Cue, Instrument } from "../engine.js";
import type { Shaping } from "../instruments.js";
import { recording, type Take } from "./recording.js";
import rounds from "./rounds.json" with { type: "json" };
import { midiOf, shelf, SHELF_URL, takesOf } from "./shelf.js";

/** Strudel's gain when the code names none, and so an ordinary hit. */
const ORDINARY = 0.8;
/** From this force on it is the next recording. An ordinary hit gets the last. */
const HARDER: Record<number, readonly number[]> = { 1: [], 2: [0.65], 3: [0.4, 0.8] };
/** Where each file of a held sound goes round, in seconds: scripts/sounds/rounds.py has looked for it. */
const ROUNDS: Readonly<Record<string, number[]>> = rounds;

type Own = (typeof shelf)[string];
type Fetch = (url: string) => Promise<AudioBuffer>;

const number = (value: unknown, otherwise: number) => (value === undefined || value === null || !Number.isFinite(Number(value)) ? otherwise : Number(value));
const forceOf = ({ gain, velocity }: Cue["controls"]) => (number(gain, ORDINARY) / ORDINARY) * number(velocity, 1);

/** The files of which a cue plays one, and the note they are on. */
export function layerOf(own: Own, cue: Pick<Cue, "pitch" | "variant" | "controls">): { files: string[]; pitch: number | null; variant: number } {
  const notes = Array.isArray(own) ? [] : Object.keys(own).map((note) => ({ note, midi: midiOf(note) }));
  // Without a note, an instrument plays the one in its middle.
  const near = cue.pitch === null ? notes[notes.length >> 1] : notes.reduce<(typeof notes)[number] | undefined>((a, b) => (a && Math.abs(a.midi - cue.pitch!) <= Math.abs(b.midi - cue.pitch!) ? a : b), undefined);
  const ways = near ? (own as Record<string, string[]>)[near.note]! : (own as string[]);
  const variant = getSoundIndex(cue.variant, ways.length), layers = takesOf(ways[variant]!), force = forceOf(cue.controls);
  return { files: layers[HARDER[layers.length]!.filter((from) => force >= from).length]!, pitch: near?.midi ?? null, variant };
}

/** By name; those that are one recording and nothing more are not among them, Strudel plays those as well as we do. */
export function shelfInstruments(shaping: Shaping, fetching: Fetch): Map<string, Instrument> {
  const isMore = (own: Own) => !Array.isArray(own) || own.some((written) => takesOf(written).flat().length > 1);
  const fetched = (file: string) => fetching(SHELF_URL + file);
  /** Takes have their turns, in each context from the first: what is rendered twice is twice the same. */
  const turns = new WeakMap<BaseAudioContext, Map<string, number>>();
  const next = (files: readonly string[], into: BaseAudioContext) => {
    let had = turns.get(into);
    if (!had) turns.set(into, (had = new Map()));
    const turn = had.get(files[0]!) ?? 0;
    had.set(files[0]!, turn + 1);
    return files[turn % files.length]!;
  };
  /** Each is made to go round once, in place. */
  const made = new WeakMap<AudioBuffer, NonNullable<Take["held"]>>();
  const roundOf = (file: string, buffer: AudioBuffer) => {
    let round = made.get(buffer);
    if (!round && ROUNDS[file]) {
      const [from, to] = ROUNDS[file] as [number, number], held = goRound(buffer, { speaks: 0, from, to });
      made.set(buffer, (round = [held.from, held.to]));
    }
    return round;
  };

  const instrument = (name: string, own: Own): Instrument => ({
    ...recording(async (cue, context) => {
      const { files, pitch } = layerOf(own, cue), file = next(files, context!), buffer = await fetched(file), held = roundOf(file, buffer);
      return { buffer, pitch, ...(held && { held }) };
    }, shaping),
    load: (cue) => Promise.all(layerOf(own, cue).files.map(fetched)),
    takes: (cue) => [`${name}:${layerOf(own, cue).variant}`],
  });
  return new Map(Object.entries(shelf).filter(([, own]) => isMore(own)).map(([name, own]) => [name, instrument(name, own)]));
}
