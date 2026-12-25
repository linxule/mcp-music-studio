/**
 * @file Pure leaf types for the Strudel engine (src/strudel/engine.ts).
 */
import type { TempoOf } from "./ahead.js";
import type { Sight } from "../at-rest.js";
import type { Hap, Note, Piece, Range } from "./notes.js";
export type * from "./notes.js";

/** Told at each frame what there is around now. */
export type Light = (haps: Hap[], cycle: number) => void;

// ------------------------------------------------------------- evaluating

/** Given what the code would have seen under a name, gives back what it sees instead. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Wrap = (original: any) => unknown;

export interface EvaluateOptions {
  /** Names for this code besides Strudel's: the stage, the faders. They win over Strudel's. */
  scope?: Record<string, unknown>;
  /** Functions of Strudel's that this code sees through something of ours: `{ stack: listener.combiner("stack") }`. */
  around?: Record<string, Wrap>;
  /** The same for what stands behind a dot, while this code runs: `{ p: listener.register }`. */
  methods?: Record<string, Wrap>;
  /** Called when its turn has come, just before it runs. */
  onStart?(): void;
  /** Given up before its turn: it never runs. While it runs: its result is an error. */
  signal?: AbortSignal;
}

export type Evaluated = { ok: true; piece: Piece } | { ok: false; problem: Problem };

export interface Problem {
  message: string;
  /** Where in the code, when that is known. */
  at: Range | null;
  /** Nothing is wrong with the code: it was given up. */
  aborted: boolean;
  /** What was thrown. */
  cause: unknown;
}

// ----------------------------------------------------------------- playing

export interface PlayOptions {
  /** A cycle still to come. Until then the piece before goes on, at its own tempo; what rings across it, voices.ts decides. Without it the change is heard at once.
   *  Or what chooses it, once all is ready: nobody knows before how long that takes, and where nobody looks a whole second of notes is handed over at a time. */
  at?: number | (() => number);
  /** True: it brings its own level, also where it is a version of what plays. False: a change of that, which stays as loud as it was (even.ts). Without it their two texts are compared, and what goes on ringing of the one before is always for the texts to say. */
  own?: boolean;
  /** Called when the music first asks for that cycle, before the first of its notes: whatever they read must be there. */
  onArrive?(): void;
  /** Given up while it waits for its cycle: what plays goes on. */
  signal?: AbortSignal;
}

export interface Clock {
  /** The cycle that is heard now; null while nothing plays. */
  heard(): number | null;
  /** Notes before this cycle are already on their way: what is changed now is heard from here on. Null while nothing plays. */
  asked(): number | null;
}

// ------------------------------------------------------------------ sounds

/** One note, for an instrument. Seconds are those of the context it is played into. */
export interface Cue {
  atSeconds: number;
  seconds: number;
  pitch: number | null;
  variant: number;
  cps: number;
  controls: Readonly<Record<string, unknown>>;
}

export interface Voice {
  /** Strudel puts its effects behind this: gain, filters, room. */
  out: AudioNode;
  /** Be silent by then. */
  stop(atSeconds: number): void;
  /** Settles when it has rung out, and its nodes can go. */
  ended: Promise<unknown>;
  /** What `.lfo()` and `.env()` find when they are to bend its pitch. */
  sources?: AudioScheduledSourceNode[];
}

/** A sound of ours for the code to name in `s()`. Plays into whatever context it is given: the one that is heard, or one that renders. */
export interface Instrument {
  /** Fetch what this note needs. Asked ahead of time where that can be done. */
  load?(cue: Cue, others: Others): Promise<unknown>;
  /** Null for nothing. A voice that comes after its time is not heard. */
  play(cue: Cue, context: BaseAudioContext, others: Others): Voice | null | Promise<Voice | null>;
  /** Which recordings it takes for this, as `Sounds.taken` has them. One that says nothing of it names nobody. */
  takes?(cue: Cue): string[];
}

/** Strudel's own sounds, for an instrument that would rather have one of them play a note. */
export interface Others {
  load(sound: string, cue: Cue): Promise<unknown>;
  play(sound: string, cue: Cue): Promise<Voice | null>;
}

export interface Sounds {
  /** All that strudel.cc knows has its name. Before this, a name that is not there may only be late. */
  readonly ready: Promise<void>;
  has(name: string): boolean;
  names(): string[];
  /** The same name again replaces it. Sounds from now on, in rendering too. */
  register(name: string, instrument: Instrument): void;
  /** Fetch and decode what these cycles play, so that none of it comes late. Settles when all is there or has failed. */
  load(piece: Pick<Piece, "cps" | "notes">, from: number, to: number): Promise<void>;
  /**
   * The recordings that a note plays, and the room it is in, for naming who made them (sounds/used.ts): `gm_flute:1`,
   * or `choir_aahs@fluid` where a work is known and the name does not say it. Nothing for what is computed, and for
   * what the code or its listener brought along: whoever made that, it is not for us to say.
   */
  taken(note: Note): string[];
  /** Nobody hears such a note now: its sound is not there, or the file it needs could not be fetched and has not come since. */
  silent(note: Note): boolean;
}

// -------------------------------------------------------------- own sounds

export type OwnFrom = "file" | "microphone" | "score";

export interface OwnSound {
  name: string;
  /** What the file was called, or what somebody wrote. */
  title: string;
  from: OwnFrom;
  seconds: number;
  pitch: number | null;
  /** Shares of the whole at which something begins. */
  cuts: number[];
  /** A line of code to begin with. */
  line: string;
  /** It was longer than a sound can be here, and ends early. */
  shortened: boolean;
}

export interface OwnAddOptions {
  /** By default after its title: `nameFor`. */
  name?: string;
  /** A score: it is so many bars and lasts so long, and what rings after that goes over its beginning. */
  score?: { bars: number; seconds: number };
}

export interface OwnCarried {
  /** To stand before the pattern. */
  line: string;
  /** Values a second that there was room for. */
  rate: number;
}

export interface OwnListening {
  /** Until it stops by itself: 8. */
  seconds?: number;
  /** 0 to 1, some twenty times a second, for a needle that moves. */
  onLevel?(level: number): void;
  /** Stops it early, and what was heard until then is the sound. */
  until?: AbortSignal;
}

/** Somebody's own sounds on this device: kept where the browser allows, and stood in for when a piece names one that is not here. */
export interface OwnSoundsApi {
  /** All that was kept on this device. Reads once and never rejects. */
  restore(): Promise<OwnSound[]>;
  list(): OwnSound[];
  has(name: string): boolean;
  add(title: string, audio: ArrayBuffer | AudioBuffer, from: OwnFrom, options?: OwnAddOptions): Promise<OwnSound & { kept: boolean }>;
  remove(name: string): Promise<void>;
  standIn(names: Iterable<string>): string | null;
  /** A line of code carrying this sound inside it, or null when unknown or too long for the room. */
  carry(name: string, room: number, options?: { tuned?: boolean }): OwnCarried | null;
  /** A few seconds of the microphone, as audio bytes. The microphone is always let go. */
  listen(options?: OwnListening): Promise<ArrayBuffer>;
  canListen(): boolean;
  /** Called after the held set changes (`add`, `remove`, `restore`). Returns an unsubscribe function. */
  onChange(listener: () => void): () => void;
}

// --------------------------------------------------------------- rendering

export interface RenderOptions {
  from: number;
  to: number;
  /** For a piece that names no tempo. */
  cps?: number;
  /** 48000 */
  sampleRate?: number;
  /** Seconds for what still rings after the last cycle: 2. */
  tailSeconds?: number;
  /** The gain in front of `master`. If the engine is `even`, the one it is heard with, and else 1. */
  level?: number;
  /** From 0 to 1. */
  onProgress?(done: number): void;
  /** A note that is not in it: its sound is not there or fails, or the code plays it itself (`onSchedule`, MIDI). */
  onLeftOut?(note: Note, why: "no sound" | "played elsewhere"): void;
  signal?: AbortSignal;
  /** Who has read the tempo already. */
  tempoOf?: TempoOf;
}

// --------------------------------------------------------------- the editor

/** CodeMirror's own, as the editor was built with them: whoever makes extensions must make them from the same ones. */
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface CodeMirror { EditorView: any; EditorState: any; StateField: any; StateEffect: any; Decoration: any; WidgetType: any; Prec: any; keymap: any }

export interface EditorOptions {
  code?: string;
  /** What sounds is outlined in the text: true, unless the page shows it in a way of its own. */
  lights?: boolean;
  /** The text changed; `byHand` when somebody typed, and not when it was put there. */
  onChange?(code: string, byHand: boolean): void;
  /** Ctrl, Cmd or Alt with Enter. */
  onEvaluate?(): void;
  /** Ctrl or Alt with a full stop. */
  onStop?(): void;
}

export interface Editor {
  /** CodeMirror's view. */
  readonly view: any;
  readonly codemirror: CodeMirror;
  code: string;
  /** What this code draws in the text: its sliders, its `._scope()`, and what `lights` needs to know. Null takes them away. */
  show(piece: Piece | null): void;
  /** All of the text lights up for a moment: it has been read. */
  flash(): void;
  /** One of `EDITOR_THEMES`. */
  theme(name: string): void;
  fontSize(px: number): void;
  dispose(): void;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// -------------------------------------------------------------- the engine

export interface EngineOptions {
  /** What `.pianoroll()`, `.scope()` and `onPaint` draw on. It gets the id that Strudel looks for, `test-canvas`. */
  canvas?: HTMLCanvasElement;
  /** The code asks for a canvas: Hydra's, `hydra-canvas`, or one of its own, `getDrawContext('sky')`. Put it on the page, at its size, before returning. Without this it covers the window. */
  onCanvas?(canvas: HTMLCanvasElement, id: string): void;
  /** Hydra has drawn a frame. Its pixels can be read now and not later. */
  onShaderFrame?(): void;
  /** Stands between all that plays and the loudspeaker, and so in what is rendered. */
  master?(context: BaseAudioContext): { input: AudioNode; output: AudioNode; /** Seconds by which it is behind: a rendering cuts them off. */ late?: number };
  /** Every piece is brought to one loudness, with one gain for all of it (level.ts). Music never waits for that: the first time it begins at a guess, and glides there. */
  even?: boolean;
  /** Whether anybody sees the page. If nobody does, notes are handed over further ahead. */
  sight?: Sight;
  /** The music has begun, or stopped, whoever did it: `play`, `stop`, a `hush()` in the code. */
  onPlaying?(playing: boolean): void;
  /** A note is on its way to the ear, a fraction of a second before it sounds. */
  onNote?(note: Note): void;
  /** A note names a sound that is not there. Once for each name and piece. */
  onMissing?(sound: string): void;
  /** A note was due before its sound had come, and is silent. Later ones play. Once for each name and piece. */
  onLate?(sound: string): void;
  /** The server that has a sound does not answer, or has it no more: its notes are silent, and it is tried again now and then. Once for each name and piece. */
  onUnfetched?(sound: string): void;
  /** And now it is there after all. */
  onFetched?(sound: string): void;
  /** Something failed while playing. The music goes on without it. */
  onProblem?(message: string): void;
}

export interface Engine {
  /** Of `@strudel/repl`, whose parts it is made of. */
  readonly version: string;

  /** What is wrong with code as it is written, or null. Nothing is run. */
  check(code: string): Problem | null;
  /** One after the other, in the order they were asked for. Never rejects. */
  evaluate(code: string, options?: EvaluateOptions): Promise<Evaluated>;

  /** True when its turn has come. False when it was given up before: by `signal`, by `stop`, or for something else that plays there. It cannot be heard before `audio` runs, which takes a gesture. */
  play(piece: Piece, options?: PlayOptions): Promise<boolean>;
  stop(): void;
  /** What was last given to `play`, and has not been stopped. */
  readonly playing: Piece | null;
  readonly clock: Clock;
  /** Cycles per second, now. To set it is to change it at once. */
  cps: number;

  /** The context that is heard. The first one to ask makes it: best inside a gesture. */
  readonly audio: AudioContext;
  /** All that is heard, behind `master`: for a recorder, or something that follows the music. */
  readonly output: AudioNode;
  readonly sounds: Sounds;
  readonly own: OwnSoundsApi;

  /** The same sound without playing it, much faster than it would play. What plays goes on, and nothing is saved anywhere. Not limited to 1: with a `master`, that is its work. */
  render(piece: Piece, options: RenderOptions): Promise<AudioBuffer>;
  /** The `level` that `render` takes for this piece when it is not told one. */
  levelOf(piece: Piece, cps?: number, signal?: AbortSignal): Promise<number>;

  /** The editor is the heavier half and comes when it is asked for. The music does not wait for it. */
  editor(parent: HTMLElement, options?: EditorOptions): Promise<Editor>;

  /** Nobody hears or sees it for now: what can be had again goes. All else stays, and `play` plays. */
  rest(): void;
  /** Silence, and everything given back. */
  dispose(): Promise<void>;
}
