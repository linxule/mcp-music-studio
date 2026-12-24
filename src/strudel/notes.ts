/**
 * @file What a pattern is when it is read: its notes, its parts, its tempo. Types only, without a
 * browser in them, so that the Worker can use them too. src/strudel/engine.ts hands them on.
 */

/** Characters in the code: from the first, up to but not including `to`. */
export interface Range { from: number; to: number }

// ---------------------------------------------------------------- reading

export interface Note {
  /** From the start of the pattern. `to` is where the note itself ends, `clip` counted in; what rings on after it is not. */
  from: number;
  to: number;
  /** A MIDI number, with a fraction if need be; null for a sound the code gives no pitch. */
  pitch: number | null;
  /** The sound's full name, with its bank: `RolandTR909_bd`, `gm_flute`. Strudel plays a triangle when the code names none, and so does this. */
  sound: string;
  /** Which of that sound's recordings: 3 in `bd:3`. */
  variant: number;
  /** Gain, velocity and postgain together. 0 when the pattern has it turned all the way down: it is written, and not heard. */
  gain: number;
  /** The label it came through: `drums` in `drums: s("bd")`, `$0` for the first `$:`. Null when the last line plays, without one. */
  part: string | null;
  /** The code says that its part is silent (`_drums:`). Only among the notes when they are asked for with `muted`. */
  muted: boolean;
  /** What it was written with: the `bd` in the string, the number it was transposed by. */
  places: readonly Range[];
  /** All that Strudel's sound engine would be told. Not to be changed: the pattern may hand out the same object again. */
  controls: Readonly<Record<string, unknown>>;
  /** What was written on the note on its way through the code (`Pattern.withContext`). */
  context: Readonly<Record<string, unknown>>;
}

export interface Notes {
  /** Those that begin in the stretch, by time and then by pitch. */
  notes: Note[];
  /** Where reading stopped: before the end if there was more than `most`, or it took longer than `ms`. */
  until: number;
  /** What the pattern threw while it was read. Strudel plays silence there, and says so only in the console. */
  problem: string | null;
}

export interface Ask {
  /** With the parts that the code silences. */
  muted?: boolean;
  /** Give up after this many notes. */
  most?: number;
  /** Give up after this many milliseconds. */
  ms?: number;
  /** The tempo that plays, for a piece that names none; or all there are, from `tempo()`. `.loopAt()` and `.fit()` depend on it. */
  cps?: number | readonly Tempo[];
}

export interface Tempo { at: number; cps: number }

/** What stands behind a label, or was given a name with `.p('name')`. */
export interface Part {
  /** As the code has it, `_` for a silent one included; `$0`, `$1` … for `$:`. */
  id: string;
  muted: boolean;
  /** What it plays; for a silent one, what it would play. */
  pattern: Pattern;
}

/** Code that has been evaluated. */
export interface Piece {
  readonly code: string;
  /** The tempo that its code sets, in cycles per second; null when it says nothing, and goes at whatever tempo there is. */
  readonly cps: number | null;
  /** In the order they ran. Empty when the last line plays. */
  readonly parts: readonly Part[];
  /** All of it, as it plays: with `all()`, `each()` and solos done. */
  readonly pattern: Pattern;
  /** The notes that begin from `from` up to `to`. */
  notes(from: number, to: number, ask?: Ask): Notes;
  /** Every tempo from `from` up to `to`, the one it begins with first. `cps` is for a piece that names none. */
  tempo(from: number, to: number, cps?: number): Tempo[];
}

/** Strudel's own pattern, as far as it is used outside of src/strudel. */
export interface Pattern {
  queryArc(from: number, to: number, controls?: Record<string, unknown>): Hap[];
  withContext(change: (context: Record<string, unknown>) => Record<string, unknown>): Pattern;
  // Strudel ships no types. What a pattern can do besides is for the code that is played, not for ours.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [method: string]: any;
}
export interface Hap {
  whole?: { begin: unknown; end: unknown };
  part: { begin: unknown; end: unknown };
  endClipped: unknown;
  value: unknown;
  context: Record<string, unknown>;
  hasOnset(): boolean;
}
