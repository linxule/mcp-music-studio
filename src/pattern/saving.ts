/** @file What a press on Save gives: how much of a piece, in which file, and what one is told about it. */
import type { Reading } from "../lanes";
import { toMidiFile, toSheet, toWav } from "../strudel/files";
import type { Engine } from "../strudel/engine";
import { lengthOf } from "../strudel/length";
import { notesOf, tempoReader, type TempoOf } from "../strudel/ahead";
import { timing } from "../strudel/render";
import { signed } from "../strudel/sounds/signed";
import { soundsInFull } from "../strudel/sounds/used";

/** A bar or two are not what anybody means by a sound file: they go round until there are this many. */
const ENOUGH = 16;
/** A host is given films of up to 80 MB (src/video-recording.ts); this much sound is under it, ringing out included. */
const MOST_SECONDS = 420;

export interface Much {
  /** From the first bar, so many. */
  cycles: number;
  /** After so many it begins again; null when it does not. */
  loop: number | null;
  /** So many are all there is of it; null when it never ends. */
  whole: number | null;
}
export async function howMuch(reading: Reading, cps: number, tempoOf: TempoOf = tempoReader()): Promise<Much> {
  const { cycles, loops, whole } = await lengthOf(reading), rounds = Math.ceil(ENOUGH / cycles), all = rounds * cycles;
  let to = Math.min(all, 64), seconds: (cycle: number) => number;
  // As far as it can matter: a piece can take thousands of bars to come round.
  while ((seconds = timing(await tempoOf(reading.piece, 0, to, cps)).seconds), to < all && seconds(to) <= MOST_SECONDS) to = Math.min(all, 2 * to);
  const fits = (step: number, many: number) => { while (many > 1 && seconds(many * step) > MOST_SECONDS) many--; return many * step; };
  // As many whole rounds as make enough, if they fit, or the beginning of a very long one.
  const round = fits(cycles, rounds);
  return { cycles: seconds(round) > MOST_SECONDS ? fits(1, cycles) : round, loop: loops ? cycles : null, whole: whole ? cycles : null };
}

const bars = (n: number) => `${n} ${n === 1 ? "bar" : "bars"}`;
/** What was saved, and, where the loop alone is something else, the word for having that. */
export const told = ({ cycles, loop, whole }: Much): { what: string; loop: string } => ({
  what: whole === null ? `Saved the first ${bars(cycles)}` : cycles < whole ? `Saved the first ${cycles} of ${bars(whole)}` : `Saved ${bars(cycles)}`,
  loop: loop !== null && loop < cycles ? `only the loop, ${bars(loop)}` : "",
});

export interface SavingHost {
  /** What plays, as the lanes read it; null when there is nothing yet. */
  reading(): Reading | null;
  cps(): number;
  title(): string;
  /** Without it, no sound file. */
  engine(): Pick<Engine, "render" | "sounds"> | null;
  /** Hand a file over to whoever saves it. */
  save(ending: string, type: string, bytes: Uint8Array): Promise<void>;
}
export interface Saving {
  /** All of it, or the loop alone, cut to go round by itself. */
  sound(loopOnly?: boolean): Promise<(Much & { left: string[] }) | null>;
  /** Gives back what the file cannot say, in a few words each, as the others do. */
  midi(): Promise<string[]>;
  sheet(): Promise<string[]>;
}
export function savingWith(host: SavingHost): Saving {
  /** At the tempo one hears: "faster" does not run the code again. */
  const heard = () => host.reading()?.at(host.cps()) ?? null;
  /** Once round, or its first bars: a score and a track are repeated by whoever reads them. */
  const once = async () => {
    const reading = heard(), cps = host.cps(), title = host.title();
    if (!reading) return null;
    const { cycles, loops } = await lengthOf(reading, "notes");
    return { reading, stretch: { from: 0, to: cycles, loops, cps, ...(title ? { title } : {}) } };
  };
  return {
    async sound(loopOnly = false) {
      const reading = heard(), engine = host.engine(), cps = host.cps();
      if (!reading || !engine) return null;
      const { piece } = reading, tempoOf = tempoReader(), much = await howMuch(reading, cps, tempoOf), round = loopOnly && much.loop !== null && much.loop < much.cycles, to = round ? much.loop! : much.cycles;
      const { file, left } = await toWav(engine, piece, { from: 0, to, cps, round, tempoOf });
      // Who made the sounds goes with them: many ask for nothing but that.
      const { notes } = await notesOf(piece, 0, to, await tempoOf(piece, 0, to, cps));
      await host.save(round ? "-loop.wav" : ".wav", "audio/wav", signed(file, soundsInFull(notes.flatMap(engine.sounds.taken))));
      return { ...much, cycles: to, left };
    },
    async midi() {
      const it = await once();
      if (!it) return [];
      const { file, left } = await toMidiFile(it.reading, it.stretch);
      await host.save(".mid", "audio/midi", file);
      return left;
    },
    async sheet() {
      const it = await once();
      if (!it) return [];
      const { abc, left } = await toSheet(it.reading, it.stretch);
      await host.save(".abc", "text/vnd.abc", new TextEncoder().encode(abc));
      return left;
    },
  };
}
