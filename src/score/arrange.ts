/** @file What is written, and what the listener asked for, made into one performance. */
import { withBand, type StyleName } from "./band.js";
import { perform, type Performance } from "./perform.js";
import type { Score } from "./read.js";
import { DRUMS } from "../sound/gm.js";
import { swing } from "./swing.js";

export interface Wishes {
  /** General MIDI program for the parts that do not name their own. */
  instrument?: number;
  /** Use it for the first voice even if that voice names one. */
  override?: boolean;
  style?: StyleName;
  /** Percent: 50 is straight. */
  swing?: number;
  /** Bars counted before the music. */
  countIn?: number;
}

function withInstrument(score: Score, program: number, override: boolean): Score {
  const programs = score.directives.filter((d) => d.command === "program");
  return {
    ...score,
    voices: score.voices.map((voice, v) => {
      const own = programs.filter((d) => d.voice === null || d.voice === voice.id);
      // The pick replaces what the voice starts with; a change written later in the tune still happens.
      const until = (override && v === 0 ? own[1] : own[0])?.offset ?? Infinity;
      return { ...voice, notes: voice.notes.map((note) => (note.id < until && note.program !== DRUMS ? { ...note, program } : note)) };
    }),
  };
}

export function arrange(score: Score, wishes: Wishes = {}): Performance {
  const cast = wishes.instrument === undefined ? score : withInstrument(score, wishes.instrument, wishes.override ?? false);
  return perform(swing(withBand(cast, wishes.style, wishes.countIn), wishes.swing ?? 0));
}
