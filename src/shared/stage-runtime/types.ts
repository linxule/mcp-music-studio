// =============================================================================
// Stage runtime types — pure contracts shared across core, browser env & sensors
// =============================================================================

import type {
  RememberChange,
  RememberedEntry,
  RememberHandle,
  RememberOptions,
} from "../remember-store.js";
import type { SungReport, SungWord } from "../sing.js";
import type { TtsRequest } from "../tts.js";

export type {
  RememberChange,
  RememberedEntry,
  RememberHandle,
  RememberOptions,
} from "../remember-store.js";

export interface StageEnv {
  /** The cycle being heard now, or null when there is no running scheduler. */
  audibleCycle(): number | null;
  /** Is the scheduler running? */
  isPlaying(): boolean;
  requestFrame(callback: (ms: number) => void): number;
  cancelFrame(id: number): void;
  /** Deliver taps on the stage, normalised to 0..1; returns an unsubscribe. */
  listenTaps(deliver: (x: number, y: number) => void): () => void;
  /**
   * The cycle up to which the scheduler has already queried and committed
   * events — a tap placed before it can never sound. Null when unknown.
   */
  scheduledUntil?(): number | null;
  /** Where say() clips are rendered (the hosted Worker's origin). */
  ttsOrigin?: string;
  /** Register a sample URL under a name (Strudel's samples({ name: url })). */
  registerSample?(name: string, url: string): void;
  /** A pattern playing the named sound (Strudel's s(name)). */
  sound?(name: string): unknown;
  /** Start downloading a clip now, so its first trigger isn't late. */
  prefetch?(url: string): void;
  /** Silence raw browser speechSynthesis (a stop, a new evaluation, teardown). */
  cancelSpeech?(): void;
  /**
   * sing(): the line's word timings and its decoded clip (mono), with the
   * clip registered as the sample `ttsSampleName(request)`. Rejects after
   * reporting a load failure itself (like say()).
   */
  loadSung?(request: TtsRequest): Promise<SungClip>;
  /** A pattern that plays whatever `get()` returns when queried, silence while null. */
  lazyPattern?(get: () => unknown): unknown;
  /** Strudel's timecat / stepcat: [weight, pattern] pairs in one cycle. */
  timecat?(...pairs: Array<[number, unknown]>): unknown;
  /** Turn a non-pattern (a single-quoted mini-notation string) into one. */
  toPattern?(value: unknown): unknown;
  /** Cycles per second, for converting the tap margin. */
  cps?(): number | null;
  /** A registered callback threw. Called once per registration, not per frame. */
  reportError(api: string, error: unknown): void;
  /**
   * Sees every tap delivered to the piece (a live session logs them), AFTER
   * the piece's tap callbacks ran: `changedState` says whether they wrote
   * remember() state — the app then logs the state change, not the raw tap.
   */
  observeTap?(
    tap: { x: number; y: number; cycle: number },
    info?: { changedState: boolean },
  ): void;
  /** Strudel's signal(): a continuous pattern that samples `read` when queried. */
  signal?(read: () => number): unknown;
  /**
   * Show the committed evaluation's controls with their current values; the
   * surface calls `input` as the performer moves them (`final` on release).
   */
  renderControls?(
    controls: ControlSpec[],
    values: ReadonlyMap<string, ControlValue>,
    input: ControlInput,
  ): void;
  /** A control was set by the performer or a sensor (a live session logs it). */
  observeControl?(change: {
    name: string;
    kind: ControlKind;
    value: ControlValue;
    cycle: number;
    source?: ControlSource;
  }): void;
  /**
   * Start or stop the device sensors the committed piece declared. The env
   * calls `feed` with each reading and `status` whenever a sensor's state
   * changes; permission is asked on the next user gesture, never before.
   */
  sensors?(
    want: Record<SensorKind, boolean>,
    feed: (sensor: SensorKind, value: ControlValue) => void,
    status: (sensor: SensorKind, state: SensorState) => void,
  ): void;
  /** Move a rendered control to a sensor's reading (no re-render). */
  showControlValue?(name: string, value: ControlValue): void;
  /** The strip was (re)drawn: a live session snapshots it. */
  observeSurface?(): void;
  /** Milliseconds, for throttling sensor moves into the log. */
  now?(): number;
  /** remember(): a listener write (inside a tap) or an AI merge changed a value. */
  observeRemembered?(change: RememberChange): void;
  /** remember(): some stored value changed; read stage.remembered() (throttle it). */
  observeRememberedState?(): void;
  /** The piece called openStage(): it would like Stage mode (the app decides). */
  requestStage?(): void;
  /**
   * A sung line finished measuring AFTER its evaluation had been described
   * (sung({ noted: true }) saw it "still loading"): report its octave now.
   */
  observeSung?(report: SungReport): void;
}

/** tilt() reads device orientation; mic() the input loudness. */
export type SensorKind = "tilt" | "mic";

/**
 * live: readings arrive. waiting: a tap is needed to ask permission.
 * listening: asked/listening, nothing has arrived yet. denied: the user or
 * the host refused. unsupported: this browser has no such sensor API.
 * Anything but live means the control is played by hand on the strip.
 */
export interface SensorState {
  state: "live" | "waiting" | "listening" | "denied" | "unsupported" | "off";
  detail?: string;
}

export type ControlSource = "sensor" | "manual";

export type ControlKind = "fader" | "pad" | "xy";
/** A fader or pad is a number; an xy pad is [x, y], each 0..1 (y up). */
export type ControlValue = number | [number, number];
export type ControlInput = (name: string, value: ControlValue, final: boolean) => void;

export interface ControlSpec {
  kind: ControlKind;
  name: string;
  label: string;
  min: number;
  max: number;
  step: number;
  /** pad: stays on until pressed again (otherwise on only while held). */
  toggle: boolean;
  init: ControlValue;
  /** tilt()/mic(): the device sensor that feeds this control when it can. */
  sensor?: SensorKind;
  /** Who moves it right now: the sensor, or the performer's hand. */
  source?: ControlSource;
}

export interface FaderOptions {
  min?: number;
  max?: number;
  init?: number;
  step?: number;
  label?: string;
}

export interface PadOptions {
  toggle?: boolean;
  init?: boolean;
  label?: string;
}

/** A control as a pattern: `.gain(fader('rain'))` — and `.value` for draw loops. */
export type ControlHandle = { readonly value: number };

/** A two-axis control (`xy()`, `tilt()`): independent x/y signals plus `[x, y]`. */
export interface XyControlHandle {
  x: ControlHandle;
  y: ControlHandle;
  readonly value: [number, number];
}

/** At most this many controls on the strip — it has to fit a phone. */
export const MAX_CONTROLS = 12;

export interface StageFrame {
  cycle: number;
  /** Seconds since the previous frame (0 on the first, capped at 0.25). */
  dt: number;
  /** requestAnimationFrame's clock, in seconds. */
  time: number;
  playing: boolean;
}

export interface StageEvent {
  /** When the event starts, in cycles. */
  cycle: number;
  /** How long it lasts, in cycles. */
  duration: number;
  note?: unknown;
  /** MIDI pitch from `freq` or `note` (c3 = 48, Strudel's rule); undefined for unpitched events. */
  midi?: number;
  s?: unknown;
  n?: unknown;
  gain?: unknown;
  pan?: unknown;
  /** The whole hap value, for anything else (`color`, custom controls). */
  value: unknown;
}

export interface StageTap {
  x: number;
  y: number;
  /** The audible cycle when the tap landed. */
  cycle: number;
  /**
   * The earliest `1/subdivision` slot the scheduler has NOT committed yet, in
   * cycles — where a note for this tap can still sound. next(16) * 16 is a
   * 16th-step index. Default subdivision 16.
   */
  next(subdivision?: number): number;
}

export interface SayOptions {
  /** One of TTS_VOICES (src/shared/tts.ts). Default "luna". */
  voice?: string;
}

export interface SingOptions extends SayOptions {
  /**
   * 'auto' (default): once the line is measured, move the whole melody by
   * −1, 0 or +1 octave, whichever brings its median closest to the voice's
   * speaking pitch, never taking the lowest note under 80 Hz when a higher
   * shift avoids it (src/shared/sing.ts autoOctave) — the shape is kept.
   * A number (−2…2): exactly that many octaves; 0 = the notes as written.
   */
  octave?: number | "auto";
  /**
   * true (the default): each word is held for its whole note — its onset plays
   * once, then a whole number of pitch periods from its voiced middle repeats
   * until the note ends. false: words last as long as they were spoken.
   */
  hold?: boolean;
}

/** A sung line's clip, decoded: what sing() measures pitch on. */
export interface SungClip {
  words: SungWord[];
  /** Mono samples of the decoded clip. */
  channel: Float32Array;
  sampleRate: number;
  /** Seconds — the buffer's, which is what begin/end are fractions of. */
  duration: number;
}

export interface Stage {
  /** The globals a pattern sees. */
  globals: {
    cycle: () => number;
    onFrame: (fn: (frame: StageFrame) => void) => () => void;
    onEvent: (pattern: unknown, fn: (event: StageEvent) => void) => () => void;
    onTap: (fn: (tap: StageTap) => void) => () => void;
    say: (text: unknown, options?: SayOptions) => unknown;
    sing: (line: unknown, notes: unknown, options?: SingOptions) => unknown;
    fader: (name: unknown, options?: FaderOptions) => ControlHandle;
    pad: (name: unknown, options?: PadOptions) => ControlHandle;
    xy: (name: unknown, options?: { label?: string }) => XyControlHandle;
    tilt: (name?: unknown, options?: { label?: string }) => XyControlHandle;
    mic: (name?: unknown, options?: { label?: string }) => ControlHandle;
    /** Named state that survives re-runs; the listener changes it, the AI reads it (src/shared/remember-store.ts). */
    remember: (name: unknown, init: unknown, options?: RememberOptions) => RememberHandle;
    /** Ask for Stage mode (drawn controls are tappable only there). Once per evaluation; the app decides. */
    openStage: () => void;
  };
  /** Each sensor's state, measured in this frame (for the model's report). */
  sensorStates(): Record<SensorKind, SensorState>;
  /** Current control values (diagnostics, a live session's snapshot). */
  controls(): Array<{ spec: ControlSpec; value: ControlValue }>;
  /**
   * An evaluation is starting: collect its registrations separately. Returns
   * a token for commit/rollback, so a stale evaluation (one that outlived a
   * queue timeout) can neither adopt nor clear a newer one's registrations.
   */
  begin(): number;
  /**
   * It succeeded: its registrations replace the previous evaluation's. Its
   * remember() state applies now, or — `deferState` — when activateState(token)
   * is called (a quantized swap: at its bar, while the old pattern plays on).
   */
  commit(token?: number, options?: { deferState?: boolean }): void;
  /** Apply a deferred evaluation's remember() state (no-op once superseded). */
  activateState(token: number, atCycle?: number): void;
  /**
   * The running evaluation's pattern is about to be installed (the scheduler
   * may query it at once — a stopped player starting): apply its remember()
   * state now, before that first query. Its commit then doesn't apply it again.
   */
  activateStateNow(token: number): void;
  /** It failed (or was superseded): drop its registrations and staged state, keep the old ones. */
  rollback(token?: number): void;
  /** remember() values as stored now (a live session's snapshot). */
  remembered(): RememberedEntry[];
  /**
   * What each sing() of the committed evaluation became: octave, voice, words
   * at the speed limit. `noted: true` means the caller is reporting them now:
   * a line still loading then is reported again (observeSung) once measured.
   */
  sung(options?: { noted?: boolean }): SungReport[];
  /** Teardown: end everything, for good — later registrations are ignored. */
  stop(): void;
  /** How many registrations are live (tests, diagnostics). */
  size(): number;
}

// -----------------------------------------------------------------------------
// Structural Strudel hap & pattern interfaces (replacing `any` in event & core)
// -----------------------------------------------------------------------------

export interface StageArcSpan {
  readonly begin?: unknown;
  readonly end?: unknown;
}

export interface StageHapLike {
  readonly whole?: StageArcSpan | null;
  readonly part?: StageArcSpan | null;
  readonly duration?: unknown;
  readonly value?: unknown;
  hasOnset?(): boolean;
}

export interface StageQueryPattern {
  queryArc(begin: number, end: number): unknown[];
}

// -----------------------------------------------------------------------------
// Structural browser speech synthesis interfaces (for speech-guard.ts)
// -----------------------------------------------------------------------------

export interface BrowserSpeechUtteranceLike {
  volume: number;
}

export type BrowserSpeechUtteranceCtor<
  T extends BrowserSpeechUtteranceLike = BrowserSpeechUtteranceLike,
> = new (text: string) => T;

export interface BrowserSpeechSynthesisLike<
  T extends BrowserSpeechUtteranceLike = BrowserSpeechUtteranceLike,
> {
  speak(utterance: T): void;
  cancel(): void;
  readonly speaking?: boolean;
  readonly pending?: boolean;
}

export interface SpeechGuard {
  unlock(): void;
  cancel(): void;
}

// -----------------------------------------------------------------------------
// Structural browser sensor host interfaces (for sensors.ts)
// -----------------------------------------------------------------------------

export type SensorFeed = (sensor: SensorKind, value: ControlValue) => void;
export type SensorStatus = (sensor: SensorKind, state: SensorState) => void;

export interface BrowserSensors {
  sync(
    next: Record<SensorKind, boolean>,
    nextFeed: SensorFeed,
    nextReport: SensorStatus,
  ): void;
  states(): Record<SensorKind, SensorState>;
}

export type SensorTimerHandle = ReturnType<typeof setInterval> | number;

export interface MediaStreamTrackLike {
  stop(): void;
}

export interface MediaStreamLike {
  getTracks(): readonly MediaStreamTrackLike[];
}

export interface SensorAudioNodeLike {
  disconnect(): void;
}

export interface SensorAnalyserNodeLike extends SensorAudioNodeLike {
  fftSize: number;
  getFloatTimeDomainData(array: Float32Array<ArrayBuffer>): void;
}

export interface SensorAudioSourceNodeLike<
  TAnalyser extends SensorAnalyserNodeLike = SensorAnalyserNodeLike,
> extends SensorAudioNodeLike {
  connect(destination: TAnalyser): unknown;
}

export interface SensorAudioContextLike<
  TStream extends MediaStreamLike = MediaStreamLike,
  TAnalyser extends SensorAnalyserNodeLike = SensorAnalyserNodeLike,
> {
  createMediaStreamSource(stream: TStream): SensorAudioSourceNodeLike<TAnalyser>;
  createAnalyser(): TAnalyser;
}

export interface SensorMediaDevicesLike<TStream extends MediaStreamLike = MediaStreamLike> {
  getUserMedia?(constraints: {
    audio: {
      echoCancellation: boolean;
      noiseSuppression: boolean;
      autoGainControl: boolean;
    };
  }): Promise<TStream>;
}

export interface BrowserSensorWindow<
  TStream extends MediaStreamLike = MediaStreamLike,
  TAnalyser extends SensorAnalyserNodeLike = SensorAnalyserNodeLike,
  TTimer = SensorTimerHandle,
> {
  addEventListener?(
    type: string,
    listener: (event: unknown) => void,
    options?: boolean,
  ): void;
  removeEventListener?(
    type: string,
    listener: (event: unknown) => void,
    options?: boolean,
  ): void;
  setInterval?(callback: () => void, ms: number): TTimer;
  clearInterval?(id: TTimer): void;
  readonly DeviceOrientationEvent?:
    | { readonly requestPermission?: () => Promise<string> | string }
    | object
    | ((...args: never[]) => unknown);
  readonly navigator?: {
    readonly mediaDevices?: SensorMediaDevicesLike<TStream>;
  };
  getAudioContext?(): SensorAudioContextLike<TStream, TAnalyser> | null | undefined;
  readonly AudioContext?: new () => SensorAudioContextLike<TStream, TAnalyser>;
  readonly webkitAudioContext?: new () => SensorAudioContextLike<TStream, TAnalyser>;
}
