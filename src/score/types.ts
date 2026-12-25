/**
 * @file Pure leaf types for parsed ABC scores (src/score/read.ts).
 */
import type { Ratio } from "./ratio.js";

/** Where something is written, as offsets into the ABC the caller passed. */
export interface Span {
  start: number;
  end: number;
}

export interface ScoreNote {
  /** Offset of the note in the ABC: unique, and what a click or an edit needs. */
  id: number;
  span: Span;
  voice: number;
  bar: number;
  at: Ratio;
  dur: Ratio;
  /** MIDI numbers; a quarter-tone is .5. Empty for a rest. */
  pitches: number[];
  /** Per pitch: the letter it is written with, so 63 is known to be E flat and not D sharp. */
  letters: string[];
  /** Per pitch: tied into the next note. */
  tied: boolean[];
  marks: string[];
  text: string[];
  chord?: string;
  /** One syllable per verse. */
  lyrics: string[];
  grace: number[];
  /** `%%MIDI program` in force here, or the drum kit where `%%MIDI channel 10` is. */
  program: number;
  /** 0 to 127, where the band or the tune asks for one. */
  volume?: number;
}

export interface ScoreBar {
  index: number;
  at: Ratio;
  length: Ratio;
  /** Null for free metre (`M:none`). */
  meter: Ratio | null;
  /** The metre as written: `6/8` and `3/4` last as long and are not the same. */
  signature: string;
  /** The bar line that ends it, as written: `|`, `:|`, `||`, `|]`. Several in a row are separated by a space. */
  close: string;
  /** The bar line that opens it (what closed the bar before), and the ending number it carries, if any. */
  open: string;
  ending?: string;
  /** Marks written on the closing bar line, such as `D.C.`. */
  marks?: string[];
  span: Span;
  /**
   * What is typed for this bar, from bar line to bar line: with the chord names, the ornaments
   * and the spaces, without `[V:1]`. The later bars of a `Z4` have none of their own, nor has a
   * bar that is broken off for another voice.
   */
  text?: Span;
}

export interface ScoreVoice {
  id: string;
  name: string;
  /** For a second line, written with `&`: the voice whose bars it is in. */
  over: number | null;
  /** Which `{ }` of `%%score` its staff is in, if any. The staves of a piano share one. */
  brace?: number;
  /**
   * What it plays on, and from which offset. The first is what it starts with: what the score
   * says, or else the instrument the voice is called after, or else null.
   */
  plays: { from: number; program: number | null; named?: true }[];
  /** Set on the parts the band adds; their notes have no notehead, and an `id` of -1. */
  band?: "bass" | "chords" | "drums";
  bars: ScoreBar[];
  notes: ScoreNote[];
}

export interface Score {
  abc: string;
  title: string;
  /** The `T:` lines of the header after the first. */
  subtitles: string[];
  /** Who wrote it, where it is from, or "Somebody (Ireland)": `C:` and `O:`. */
  composer?: string;
  /** The key it begins in, as it sounds: how many sharps, or below zero how many flats. */
  fifths: number;
  voices: ScoreVoice[];
  /** Bars counted before the music starts, at times below zero. */
  countIn?: ScoreVoice;
  /**
   * Tempo changes, in seconds per whole note. The first is at 0; `written` is false if nobody asked for it.
   * `beat` is the note its number counts, and `words` what is written with it, such as "Andante".
   */
  tempo: { at: Ratio; secondsPerWhole: number; written: boolean; beat?: Ratio; words?: string }[];
  /** `%%MIDI` and `%%transpose` lines, in source order. */
  directives: { voice: string | null; offset: number; command: string; params: string[] }[];
  /** Voices left out of part of the page, which rest there. */
  rests: { voice: string; bars: number }[];
  /** What the parser could not read, and where. Lines count from 1. */
  problems: { message: string; severe: boolean; offset?: number; line?: number }[];
}
