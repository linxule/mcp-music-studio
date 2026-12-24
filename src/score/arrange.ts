/** @file What is written, and what the listener asked for, made into one performance. */
import { withBand, type StyleName } from "./band.js";
import { perform, type Performance } from "./perform.js";
import type { Score, ScoreVoice } from "./read.js";
import { DRUMS } from "../sound/gm.js";
import { swing } from "./swing.js";

export interface Wishes {
  /** General MIDI program for the parts that do not name their own. */
  instrument?: number;
  /** Use it for the first voice even if that voice names one. */
  override?: boolean;
  /** What the listener has given a player, by the id of its voice. It outranks all the others. */
  chosen?: Readonly<Record<string, number>>;
  style?: StyleName;
  /** Percent: 50 is straight. */
  swing?: number;
  /** Bars counted before the music. */
  countIn?: number;
}

/** A drum part: all of it on the percussion channel. */
export const isKit = (voice: ScoreVoice): boolean => voice.notes.length > 0 && voice.notes.every((note) => note.program === DRUMS);

/** What a voice starts on, and who says so: the score, the voice's own name, or the listener. */
export function startsOn(voice: Pick<ScoreVoice, "id" | "plays"> | undefined, v: number, { instrument = 0, override = false, chosen = {} }: Wishes): { program: number; says: "score" | "name" | "wish" } {
  const start = voice?.plays[0];
  if (voice && Object.hasOwn(chosen, voice.id)) return { program: chosen[voice.id]!, says: "wish" };
  const wish = { program: instrument, says: "wish" } as const;
  if (start?.program == null || (v === 0 && override)) return wish;
  // The instrument that is asked for is the first voice's. A name is only a hint about it.
  if (start.named) return v === 0 && instrument ? wish : { program: start.program, says: "name" };
  return { program: start.program, says: "score" };
}

function withInstrument(score: Score, wishes: Wishes): Score {
  return {
    ...score,
    voices: score.voices.map((voice, v) => {
      const player = voice.over ?? v;
      const { program } = startsOn(score.voices[player], player, wishes);
      // A change written later in the tune still happens.
      const until = voice.plays[1]?.from ?? Infinity;
      return { ...voice, notes: voice.notes.map((note) => (note.id < until && note.program !== DRUMS ? { ...note, program } : note)) };
    }),
  };
}

export function arrange(score: Score, wishes: Wishes = {}): Performance {
  return perform(swing(withBand(withInstrument(score, wishes), wishes.style, wishes.countIn), wishes.swing ?? 0));
}
