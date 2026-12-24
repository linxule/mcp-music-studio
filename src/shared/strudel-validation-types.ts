/**
 * The shape of a Strudel validation result, and nothing else.
 *
 * A leaf on purpose: tool-defs.ts renders these fields into the tool result and
 * is shared by BOTH transports, so whatever it imports the Cloudflare Worker
 * has to typecheck.
 *
 * What validation does and does not certify is in src/sealed/validate.ts.
 */
/** Said when it has done more than any piece does, and was stopped. */
export const ENDLESS = "evaluation timed out — the pattern may loop forever";
/** Said when only the clock ran out, by whoever looked at it. A busy computer and an endless loop take as long. */
export const NOT_IN_TIME = "it was not done in time. Either this computer is busy, or something in it goes on without end. If nothing does, it may well play";

export interface StrudelValidationError {
  message: string;
  /** The message is ours. Without it, it is what the code threw, and may say anything. */
  ours?: boolean;
  line?: number;
  column?: number;
}

export interface StrudelValidation {
  ok: boolean;
  error?: StrudelValidationError;
  /** Nothing is known to be wrong with it, and it could not be read here: why, in our words. */
  unread?: string;
  /** Number of patterns handed to stack(); absent when stack() was not used. */
  layers?: number;
  eventsPerCycle?: number;
  /** Distinct sound names the pattern actually triggers, sorted. */
  sounds?: string[];
  /** Sounds prebake() does not register. Absent when samples() was called. */
  unregistered?: string[];
  /** For some of them, what was probably meant. */
  instead?: Record<string, string>;
  usesNotes?: boolean;
  cps?: number;
  usesHydra?: boolean;
  /** Draw methods the code called (pianoroll, scope, ...). */
  visuals?: string[];
  /** URLs passed to samples() — why `unregistered` may be withheld. */
  sampleUrls?: string[];
  /** onFrame/onEvent callbacks that threw on a test frame (they don't stop playback). */
  warnings?: string[];
  /** What it asked for that a browser has and the reader has not. It ran without, and may play something else in the player. */
  missed?: string;
  /** What it plays, in words (src/ears). Absent when it plays nothing, or there was no time to read it. */
  reading?: string;
  /** Chord names that Strudel does not know: they are silent. */
  unknownChords?: string[];
  /** `note("c3").add(12)`: Strudel leaves the notes as they are, and says so only in the console. */
  idleSum?: boolean;
}

export interface ValidateOptions {
  /** Cycles to query for errors. How far it is read for its shape, src/ears decides. */
  cycles?: number;
  /** Cycles a second. `fixed` is the `bpm` parameter's, which replaces what the code says; `going` is the player's, for code that says nothing. */
  tempo?: { fixed?: number; going?: number };
  /** How long the code may take to run, on an ordinary machine. Reading what it plays comes on top. */
  timeoutMs?: number;
}

/** What is sent to the process that does it. */
export interface ValidateRequest { id: number; code: string; options: ValidateOptions }
