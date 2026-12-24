/** @file What a press on Save gives: how much of a piece, in which file, and what one is told about it. */
import type { Reading } from "../lanes";
import { lengthOf, toMidiFile, toSheet, toWav } from "../strudel/files";
import type { Engine, Piece } from "../strudel/engine";
import { signed } from "../strudel/sounds/signed";
import { soundsInFull } from "../strudel/sounds/used";

/** A loop of one bar is not what anybody means by a sound file: it goes round until there are this many. */
const ENOUGH = 16;
/** A host takes files up to a size; this much sound is under it, ringing out included. */
const MOST_SECONDS = 118;

export interface Much {
  /** From the first bar, so many. */
  cycles: number;
  /** After so many it begins again; null when it does not. */
  loop: number | null;
}
export function howMuch(piece: Piece, cps: number): Much {
  const { cycles, loops } = lengthOf(piece), most = Math.max(1, Math.floor(MOST_SECONDS * cps));
  if (!loops) return { cycles: Math.min(cycles, most), loop: null };
  // As many whole rounds as make enough, if they fit, or the beginning of a very long one.
  const rounds = Math.max(1, Math.min(Math.ceil(ENOUGH / cycles), Math.floor(most / cycles)));
  return { cycles: Math.min(rounds * cycles, most), loop: cycles };
}

const bars = (n: number) => `${n} ${n === 1 ? "bar" : "bars"}`;
/** What was saved, and, where the loop alone is something else, the word for having that. */
export const told = ({ cycles, loop }: Much): { what: string; loop: string } => ({ what: `Saved ${bars(cycles)}`, loop: loop !== null && loop < cycles ? `only the loop, ${bars(loop)}` : "" });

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
  const once = () => {
    const reading = heard();
    return reading && { reading, stretch: { from: 0, to: lengthOf(reading.piece).cycles, cps: host.cps(), ...(host.title() ? { title: host.title() } : {}) } };
  };
  return {
    async sound(loopOnly = false) {
      const piece = heard()?.piece, engine = host.engine();
      if (!piece || !engine) return null;
      const much = howMuch(piece, host.cps()), round = loopOnly && much.loop !== null, to = round ? much.loop! : much.cycles;
      const { file, left } = await toWav(engine, piece, { from: 0, to, cps: host.cps(), round });
      // Who made the sounds goes with them: many ask for nothing but that.
      await host.save(round ? "-loop.wav" : ".wav", "audio/wav", signed(file, soundsInFull(piece.notes(0, to).notes.flatMap(engine.sounds.taken))));
      return { cycles: to, loop: much.loop, left };
    },
    async midi() {
      const it = once();
      if (!it) return [];
      const { file, left } = toMidiFile(it.reading, it.stretch);
      await host.save(".mid", "audio/midi", file);
      return left;
    },
    async sheet() {
      const it = once();
      if (!it) return [];
      const { abc, left } = toSheet(it.reading, it.stretch);
      await host.save(".abc", "text/vnd.abc", new TextEncoder().encode(abc));
      return left;
    },
  };
}
