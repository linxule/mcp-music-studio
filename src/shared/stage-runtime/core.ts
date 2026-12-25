// =============================================================================
// Core stage runtime — pure evaluation-scoped clock, events, taps, voice & state
//
// Every registration belongs to the evaluation that made it. A successful
// re-evaluation replaces the previous set; a failed one keeps it (the old
// pattern is still playing, so its visuals should be too); teardown ends all.
//
// Pure: everything browser-specific comes in through StageEnv, so tests drive
// it with a fake clock and a fake requestAnimationFrame.
// =============================================================================

import { createRememberStore } from "../remember-store.js";
import { analyseWords, type AnalysedWord } from "../sing-dsp.js";
import {
  autoOctave,
  buildPhrase,
  layoutWords,
  noteSource,
  spokenMedianHz,
  wordSpeeds,
  type SungReport,
} from "../sing.js";
import { normalizeTts, ttsSampleName, ttsUrl, type TtsRequest } from "../tts.js";
import { finite, stageEvent } from "./event.js";
import {
  MAX_CONTROLS,
  type ControlHandle,
  type ControlInput,
  type ControlSpec,
  type ControlValue,
  type SensorKind,
  type SensorState,
  type Stage,
  type StageEnv,
  type StageEvent,
  type StageFrame,
  type StageHapLike,
  type StageQueryPattern,
  type StageTap,
} from "./types.js";

type Registration =
  | { kind: "frame"; fn: (frame: StageFrame) => void; failed: boolean }
  | {
      kind: "event";
      fn: (event: StageEvent) => void;
      pattern: StageQueryPattern;
      last: number | null;
      failed: boolean;
    }
  | { kind: "tap"; fn: (tap: StageTap) => void; failed: boolean };

interface MiniWordCandidate {
  readonly __pure?: unknown;
  queryArc?(begin: number, end: number): ReadonlyArray<{ readonly value?: unknown }>;
}

/** Frames longer than this (a background tab, a stall) don't add up to a jump. */
const MAX_DT = 0.25;

/**
 * Safety margin past the scheduler's horizon, in seconds: a tap's note goes at
 * least this far beyond what the scheduler has committed, so a query that is
 * just about to run still sees it.
 */
const TAP_MARGIN_SECONDS = 0.03;

/**
 * How far past the audible playhead an unknown scheduler may already have
 * committed events: latency 0.1 s + the clock worker's lookahead 0.15 s
 * (interval + overlap, @strudel/core clockworker.js) + one 0.05 s query chunk,
 * rounded up. An over-estimate only delays a tapped note a little; an
 * under-estimate loses it.
 */
const UNKNOWN_HORIZON_SECONDS = 0.35;

function isQueryPattern(value: unknown): value is StageQueryPattern {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof (value as { queryArc?: unknown }).queryArc === "function"
  );
}

function distance(a: ControlValue, b: ControlValue): number {
  if (Array.isArray(a) && Array.isArray(b)) {
    return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
  }
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b);
  return Infinity;
}

export function createStage(env: StageEnv): Stage {
  let active = new Set<Registration>();
  let pending: Set<Registration> | null = null;
  let frameId: number | null = null;
  let lastMs: number | null = null;
  let tapOff: (() => void) | null = null;
  let lastCycle = 0;
  // After teardown nothing may register again: an evaluation still in flight
  // when the widget was torn down would otherwise land its onFrame in `active`
  // (pending is gone) and start a loop nobody can stop.
  let disposed = false;
  let generation = 0;
  // Controls: specs belong to an evaluation (like registrations); VALUES
  // outlive it, so re-running a piece mid-performance keeps the faders where
  // the performer left them.
  let controlSpecs = new Map<string, ControlSpec>();
  let pendingControls: Map<string, ControlSpec> | null = null;
  const controlValues = new Map<string, ControlValue>();
  const sensorStates: Record<SensorKind, SensorState> = {
    tilt: { state: "off" },
    mic: { state: "off" },
  };
  /** Last time (ms) and value a sensor move was logged, per control. */
  const sensorLogged = new Map<string, { at: number; value: ControlValue }>();
  const SENSOR_LOG_MS = 500;
  // remember(): writes made while a tap callback runs synchronously are the
  // listener's (an async continuation is not — it is the piece's).
  let tapDepth = 0;
  let tapChangedState = false;
  // openStage(): asked by the running evaluation / already sent for the committed one.
  let stageAskedPending = false;
  let stageAskedActive = false;

  const cycle = (): number => {
    const c = env.audibleCycle();
    if (c !== null && Number.isFinite(c)) lastCycle = Math.max(0, c);
    return lastCycle;
  };

  const call = (reg: Registration, api: string, arg: unknown): void => {
    const fail = (error: unknown) => {
      if (!reg.failed) {
        reg.failed = true;
        env.reportError(api, error);
      }
    };
    try {
      const result = (reg.fn as (a: unknown) => unknown)(arg) as { then?: unknown } | undefined;
      // An async callback throws by rejecting — report that the same way.
      if (result && typeof result.then === "function") Promise.resolve(result).catch(fail);
    } catch (error) {
      fail(error);
    }
  };

  const needsFrames = () => [...active].some((r) => r.kind !== "tap");

  const fireEvents = (reg: Extract<Registration, { kind: "event" }>, now: number): void => {
    const from = reg.last;
    reg.last = now;
    // First frame, stopped (no movement), or a jump (a seek, a stall, a loop
    // restart): don't replay a backlog of events all at once.
    if (from === null || now <= from || now - from > 1) return;
    let haps: unknown[];
    try {
      haps = reg.pattern.queryArc(from, now);
    } catch (error) {
      if (!reg.failed) {
        reg.failed = true;
        env.reportError("onEvent", error);
      }
      return;
    }
    for (const rawHap of haps) {
      const hap =
        (typeof rawHap === "object" || typeof rawHap === "function") && rawHap !== null
          ? (rawHap as StageHapLike)
          : undefined;
      if (typeof hap?.hasOnset === "function" && !hap.hasOnset()) continue;
      const begin = finite(hap?.whole?.begin) ?? finite(hap?.part?.begin);
      if (begin === undefined || begin < from || begin >= now) continue;
      let event: StageEvent;
      try {
        event = stageEvent(rawHap, begin);
      } catch {
        continue; // an exotic hap value must not take the frame loop down
      }
      call(reg, "onEvent", event);
    }
  };

  const tick = (ms: number): void => {
    frameId = null;
    const dt = lastMs === null ? 0 : Math.min(MAX_DT, Math.max(0, (ms - lastMs) / 1000));
    lastMs = ms;
    const now = cycle();
    const playing = env.isPlaying();
    for (const reg of [...active]) {
      if (!active.has(reg)) continue; // cancelled by an earlier callback this frame
      if (reg.kind === "frame") call(reg, "onFrame", { cycle: now, dt, time: ms / 1000, playing });
      else if (reg.kind === "event") fireEvents(reg, now);
    }
    if (needsFrames() && frameId === null) frameId = env.requestFrame(tick);
  };

  const next = (subdivision = 16): number => {
    const n = Number.isFinite(subdivision) && subdivision > 0 ? subdivision : 16;
    const heard = cycle();
    const horizon = env.scheduledUntil?.();
    const cps = env.cps?.() ?? 0.5;
    // Unknown horizon (NeoCyclist keeps none): what you hear trails scheduling
    // time by `latency` (0.1 s), and the clock worker queries interval +
    // overlap (0.15 s) past that, in chunks — so assume UNKNOWN_HORIZON_SECONDS.
    const from =
      (horizon !== null && horizon !== undefined && Number.isFinite(horizon)
        ? Math.max(horizon, heard)
        : heard + UNKNOWN_HORIZON_SECONDS * cps) +
      TAP_MARGIN_SECONDS * cps;
    return Math.ceil(from * n - 1e-9) / n;
  };

  const deliverTap = (x: number, y: number): void => {
    const tap = { x, y, cycle: cycle(), next };
    tapChangedState = false;
    for (const reg of [...active]) {
      if (reg.kind !== "tap") continue;
      tapDepth++;
      try {
        call(reg, "onTap", tap);
      } finally {
        tapDepth--;
      }
    }
    // After the callbacks: the observer learns whether the tap changed state.
    try {
      env.observeTap?.({ x, y, cycle: tap.cycle }, { changedState: tapChangedState });
    } catch {
      /* an observer never stops the piece's own tap */
    }
  };

  const sync = (): void => {
    if (needsFrames()) {
      if (frameId === null) {
        lastMs = null;
        frameId = env.requestFrame(tick);
      }
    } else if (frameId !== null) {
      env.cancelFrame(frameId);
      frameId = null;
    }
    const wantsTaps = [...active].some((r) => r.kind === "tap");
    if (wantsTaps && !tapOff) tapOff = env.listenTaps(deliverTap);
    else if (!wantsTaps && tapOff) {
      tapOff();
      tapOff = null;
    }
  };

  const add = (reg: Registration): (() => void) => {
    if (disposed) return () => undefined;
    (pending ?? active).add(reg);
    sync();
    return () => {
      active.delete(reg);
      pending?.delete(reg);
      sync();
    };
  };

  const controlName = (api: string, name: unknown): string => {
    // fader("rain") with DOUBLE quotes arrives as a one-value mini-notation
    // pattern (the transpiler's rule) — take its value rather than refuse it.
    if (name && typeof name === "object") {
      const candidate = name as MiniWordCandidate;
      if (typeof candidate.__pure === "string") {
        name = candidate.__pure;
      } else if (typeof candidate.queryArc === "function") {
        try {
          const v = candidate.queryArc(0, 1)[0]?.value;
          if (typeof v === "string") name = v;
        } catch {
          /* not a name */
        }
      }
    }
    if (typeof name !== "string" || !name.trim()) {
      throw new TypeError(`${api} needs a name, e.g. ${api.replace("(name)", "('rain')")}`);
    }
    return name.trim().slice(0, 32);
  };

  const remembering = createRememberStore({
    now: () => env.now?.() ?? Date.now(),
    cycle: () => {
      const c = env.audibleCycle();
      return c !== null && Number.isFinite(c) ? Math.max(0, c) : null;
    },
    listenerWriting: () => tapDepth > 0,
    listenerWrote: () => {
      tapChangedState = true;
    },
    observe: (change) => env.observeRemembered?.(change),
    changed: () => env.observeRememberedState?.(),
    reportError: (api, error) => env.reportError(api, error),
  });

  const declare = (spec: ControlSpec): void => {
    if (pendingControls && remembering.declaresNow(spec.name)) {
      throw new TypeError(
        `'${spec.name}' is already a remember() name in this piece — give the ${spec.kind} its own name`,
      );
    }
    const known = controlValues.get(spec.name);
    const fits =
      known !== undefined &&
      (spec.kind === "xy"
        ? Array.isArray(known)
        : typeof known === "number" && known >= spec.min && known <= spec.max);
    if (!fits) controlValues.set(spec.name, spec.init);
    if (!pendingControls) return; // called from a draw loop: just read it
    if (!pendingControls.has(spec.name) && pendingControls.size >= MAX_CONTROLS) {
      throw new RangeError(`At most ${MAX_CONTROLS} controls fit on the strip`);
    }
    pendingControls.set(spec.name, spec);
  };

  const readNumber = (name: string, index?: 0 | 1): number => {
    const v = controlValues.get(name);
    if (Array.isArray(v)) return v[index ?? 0];
    return typeof v === "number" ? v : 0;
  };

  const handle = (read: () => number): ControlHandle => {
    const pattern = (env.signal?.(read) ?? {}) as object;
    Object.defineProperty(pattern, "value", { get: read, configurable: true, enumerable: false });
    return pattern as ControlHandle;
  };

  const setControl: ControlInput = (name, value, final) => {
    const spec = controlSpecs.get(name);
    if (!spec || disposed) return;
    const clean: ControlValue = Array.isArray(value)
      ? [Math.min(1, Math.max(0, value[0])), Math.min(1, Math.max(0, value[1]))]
      : Math.min(spec.max, Math.max(spec.min, Number(value) || 0));
    // A control the sensor is playing doesn't take the hand too.
    if (spec.sensor && sensorStates[spec.sensor].state === "live") return;
    controlValues.set(name, clean);
    if (final) {
      try {
        env.observeControl?.({
          name,
          kind: spec.kind,
          value: clean,
          cycle: cycle(),
          ...(spec.sensor ? { source: "manual" as const } : {}),
        });
      } catch {
        /* an observer never stops the control */
      }
    }
  };

  const sourceOf = (spec: ControlSpec): ControlSpec =>
    spec.sensor
      ? { ...spec, source: sensorStates[spec.sensor].state === "live" ? "sensor" : "manual" }
      : spec;

  const renderControls = (): void => {
    try {
      env.renderControls?.([...controlSpecs.values()].map(sourceOf), controlValues, setControl);
      env.observeSurface?.();
    } catch (error) {
      env.reportError("controls", error);
    }
  };

  const feedSensor = (sensor: SensorKind, value: ControlValue): void => {
    if (disposed || sensorStates[sensor].state !== "live") return;
    const now = env.now?.() ?? Date.now();
    for (const spec of controlSpecs.values()) {
      if (spec.sensor !== sensor) continue;
      const clean: ControlValue = Array.isArray(value)
        ? [Math.min(1, Math.max(0, value[0])), Math.min(1, Math.max(0, value[1]))]
        : Math.min(1, Math.max(0, Number(value) || 0));
      controlValues.set(spec.name, clean);
      try {
        env.showControlValue?.(spec.name, clean);
      } catch {
        /* the strip is cosmetic */
      }
      // A sensor moves continuously: log at most twice a second, and only a
      // real change, so the session log holds the gesture, not the noise.
      const last = sensorLogged.get(spec.name);
      const moved = !last || distance(last.value, clean) > 0.03;
      if (moved && (!last || now - last.at >= SENSOR_LOG_MS)) {
        sensorLogged.set(spec.name, { at: now, value: clean });
        try {
          env.observeControl?.({
            name: spec.name,
            kind: spec.kind,
            value: clean,
            cycle: cycle(),
            source: "sensor",
          });
        } catch {
          /* an observer never stops the sensor */
        }
      }
    }
  };

  const setSensorState = (sensor: SensorKind, state: SensorState): void => {
    const before = sensorStates[sensor];
    sensorStates[sensor] = state;
    // live ↔ not-live changes who plays the control: redraw the strip.
    if ((before.state === "live") !== (state.state === "live") && !disposed) renderControls();
  };

  const syncSensors = (): void => {
    const want = { tilt: false, mic: false };
    if (!disposed) {
      for (const spec of controlSpecs.values()) {
        if (spec.sensor) want[spec.sensor] = true;
      }
    }
    for (const k of ["tilt", "mic"] as const) {
      if (!want[k]) sensorStates[k] = { state: "off" };
    }
    try {
      env.sensors?.(want, feedSensor, setSensorState);
    } catch (error) {
      env.reportError("sensors", error);
    }
  };

  // sing(): one load + analysis per line, kept across evaluations (re-running a
  // piece must not fetch and measure again). A failure is forgotten, so the
  // next evaluation retries it, as say() does.
  type SungLine = {
    promise: Promise<{ words: AnalysedWord[]; duration: number }>;
    result?: { words: AnalysedWord[]; duration: number };
  };
  const sungLines = new Map<string, SungLine>();
  const loadSungLine = (request: TtsRequest): SungLine => {
    const id = `${request.voice}\u0000${request.text}`;
    const known = sungLines.get(id);
    if (known) return known;
    const entry: SungLine = {
      promise: env.loadSung!(request).then((clip) => {
        try {
          const result = {
            words: analyseWords(clip.channel, clip.sampleRate, clip.words),
            duration: clip.duration,
          };
          entry.result = result;
          return result;
        } catch (error) {
          env.reportError("sing", error);
          throw error;
        }
      }),
    };
    entry.promise.catch(() => sungLines.delete(id));
    sungLines.set(id, entry);
    return entry;
  };

  // What each sing() call of the committed evaluation became (the model's report).
  let activeSung: SungReport[] = [];
  let pendingSung: SungReport[] | null = null;
  /** Reports the app has already described to the model (while not ready, or ready). */
  const notedSung = new WeakSet<SungReport>();

  const requireFunction = (api: string, fn: unknown): void => {
    if (typeof fn !== "function") throw new TypeError(`${api} needs a function, got ${typeof fn}`);
  };

  const globals: Stage["globals"] = {
    cycle,
    onFrame(fn) {
      requireFunction("onFrame(fn)", fn);
      return add({ kind: "frame", fn, failed: false });
    },
    onEvent(pattern, fn) {
      requireFunction("onEvent(pattern, fn)", fn);
      const pat = isQueryPattern(pattern) ? pattern : env.toPattern?.(pattern);
      if (!isQueryPattern(pat)) {
        throw new TypeError(
          'onEvent(pattern, fn) needs a pattern — e.g. onEvent(note("c e g"), fn)',
        );
      }
      return add({ kind: "event", fn, pattern: pat, last: null, failed: false });
    },
    onTap(fn) {
      requireFunction("onTap(fn)", fn);
      return add({ kind: "tap", fn, failed: false });
    },
    say(text, options) {
      const request = normalizeTts(text, options?.voice);
      if ("error" in request) throw new TypeError(request.error);
      if (!env.registerSample || !env.sound || !env.ttsOrigin) {
        throw new Error("say() is not available on this page");
      }
      const name = ttsSampleName(request);
      const url = ttsUrl(env.ttsOrigin, request);
      env.registerSample(name, url);
      env.prefetch?.(url);
      return env.sound(name);
    },
    sing(line, notes, options = {}) {
      const request = normalizeTts(line, options?.voice);
      if ("error" in request) throw new TypeError(request.error.replace(/^say\(\)/, "sing()"));
      const { loadSung, lazyPattern, timecat, sound } = env;
      if (!loadSung || !lazyPattern || !timecat || !sound || !env.ttsOrigin) {
        throw new Error("sing() is not available on this page");
      }
      const auto = options.octave === undefined || options.octave === "auto";
      const hold = options.hold !== false;
      const fixed = auto ? 0 : finite(options.octave);
      if (fixed === undefined || !Number.isInteger(fixed) || Math.abs(fixed) > 2) {
        throw new RangeError("sing(): octave is 'auto' or a whole number from -2 to 2");
      }
      const source = noteSource(
        notes,
        (hap: unknown) => {
          const wholeBegin =
            (typeof hap === "object" || typeof hap === "function") && hap !== null
              ? (hap as StageHapLike).whole?.begin
              : undefined;
          return stageEvent(hap, Number(wholeBegin ?? 0)).midi;
        },
        env.toPattern,
      );
      const name = ttsSampleName(request);
      const sung = loadSungLine(request);
      let phrase: unknown = null;
      const report: SungReport = { line: request.text, voice: request.voice, ready: false };
      (pendingSung ?? activeSung).push(report);
      const build = (words: AnalysedWord[], duration: number) => {
        const layout = layoutWords(words.length, source);
        const spokenHz = words.map((w) => w.hz);
        const voice = spokenMedianHz(spokenHz);
        const octave = auto
          ? autoOctave(
              layout.placed.map((p) => p.midi),
              voice,
            )
          : fixed;
        // A held word is heard at its loop window's pitch, so that sets its speed.
        const { speeds, clamped } = wordSpeeds(
          hold ? words.map((w) => w.loop?.hz ?? w.hz) : spokenHz,
          layout.placed.map((p) => p.midi + 12 * octave),
        );
        Object.assign(report, {
          ready: true,
          octave,
          auto,
          spokenHz: voice,
          words: layout.placed.length,
          clamped,
        });
        phrase = buildPhrase(
          { sound, timecat, silence: lazyPattern(() => null) },
          name,
          layout,
          (p) => {
            const word = words[p.index];
            const loop = hold ? word.loop : null;
            return {
              begin: word.start / duration,
              end: word.end / duration,
              speed: speeds[p.index],
              ...(loop
                ? { loopBegin: loop.start / duration, loopEnd: loop.end / duration }
                : {}),
            };
          },
        );
      };
      if (sung.result) build(sung.result.words, sung.result.duration);
      else
        sung.promise.then(
          (r) => {
            try {
              build(r.words, r.duration);
            } catch (error) {
              env.reportError("sing", error);
              return;
            }
            // Described as "still loading" by a report that already went out
            // (a swap into a running piece doesn't wait for voices): follow up.
            if (notedSung.has(report) && activeSung.includes(report)) {
              try {
                env.observeSung?.({ ...report });
              } catch (error) {
                env.reportError("sing", error);
              }
            }
          },
          () => undefined, // reported where it failed
        );
      return lazyPattern(() => phrase);
    },
    fader(name, options = {}) {
      const id = controlName("fader(name)", name);
      const min = finite(options.min) ?? 0;
      const max = finite(options.max) ?? 1;
      if (!(max > min)) throw new RangeError(`fader('${id}'): max must be greater than min`);
      const init = Math.min(max, Math.max(min, finite(options.init) ?? min));
      declare({
        kind: "fader",
        name: id,
        label: typeof options.label === "string" ? options.label.slice(0, 24) : id,
        min,
        max,
        step: finite(options.step) ?? (max - min) / 100,
        toggle: false,
        init,
      });
      return handle(() => readNumber(id));
    },
    pad(name, options = {}) {
      const id = controlName("pad(name)", name);
      declare({
        kind: "pad",
        name: id,
        label: typeof options.label === "string" ? options.label.slice(0, 24) : id,
        min: 0,
        max: 1,
        step: 1,
        toggle: options.toggle === true,
        init: options.init ? 1 : 0,
      });
      return handle(() => readNumber(id));
    },
    xy(name, options = {}) {
      const id = controlName("xy(name)", name);
      declare({
        kind: "xy",
        name: id,
        label: typeof options.label === "string" ? options.label.slice(0, 24) : id,
        min: 0,
        max: 1,
        step: 0,
        toggle: false,
        init: [0.5, 0.5],
      });
      const x = handle(() => readNumber(id, 0));
      const y = handle(() => readNumber(id, 1));
      return {
        x,
        y,
        get value(): [number, number] {
          return [readNumber(id, 0), readNumber(id, 1)];
        },
      };
    },
    tilt(name = "tilt", options = {}) {
      const id = controlName("tilt(name)", name);
      declare({
        kind: "xy",
        name: id,
        label: typeof options.label === "string" ? options.label.slice(0, 24) : id,
        min: 0,
        max: 1,
        step: 0,
        toggle: false,
        init: [0.5, 0.5],
        sensor: "tilt",
      });
      const x = handle(() => readNumber(id, 0));
      const y = handle(() => readNumber(id, 1));
      return {
        x,
        y,
        get value(): [number, number] {
          return [readNumber(id, 0), readNumber(id, 1)];
        },
      };
    },
    mic(name = "mic", options = {}) {
      const id = controlName("mic(name)", name);
      declare({
        kind: "fader",
        name: id,
        label: typeof options.label === "string" ? options.label.slice(0, 24) : id,
        min: 0,
        max: 1,
        step: 0.01,
        toggle: false,
        init: 0,
        sensor: "mic",
      });
      return handle(() => readNumber(id));
    },
    remember(name, init, options) {
      const id = controlName("remember(name)", name);
      if (pendingControls?.has(id)) {
        throw new TypeError(
          `remember('${id}'): '${id}' is already a control in this piece — give the state its own name`,
        );
      }
      return remembering.declare(id, init, options);
    },
    openStage() {
      if (disposed) return;
      if (pending) {
        stageAskedPending = true;
        return;
      }
      if (stageAskedActive) return;
      stageAskedActive = true;
      try {
        env.requestStage?.();
      } catch (error) {
        env.reportError("openStage", error);
      }
    },
  };

  return {
    globals,
    begin() {
      pending = new Set();
      pendingControls = new Map();
      pendingSung = [];
      stageAskedPending = false;
      remembering.begin(generation + 1);
      return ++generation;
    },
    commit(token, options) {
      if (!pending || (token !== undefined && token !== generation)) return;
      active = pending;
      pending = null;
      if (pendingControls) controlSpecs = pendingControls;
      pendingControls = null;
      if (pendingSung) activeSung = pendingSung;
      pendingSung = null;
      remembering.commit(generation, options?.deferState === true);
      stageAskedActive = stageAskedPending;
      stageAskedPending = false;
      syncSensors();
      renderControls();
      // The previous piece's sentence does not belong to this one.
      env.cancelSpeech?.();
      sync();
      if (stageAskedActive) {
        try {
          env.requestStage?.();
        } catch (error) {
          env.reportError("openStage", error);
        }
      }
    },
    activateState(token, atCycle) {
      remembering.activate(token, atCycle);
    },
    activateStateNow(token) {
      if (token !== generation || !pending) return;
      remembering.activateEarly(token);
    },
    rollback(token) {
      if (token !== undefined && token !== generation) return;
      pending = null;
      pendingControls = null;
      pendingSung = null;
      stageAskedPending = false;
      remembering.rollback(generation);
      sync();
    },
    stop() {
      disposed = true;
      active = new Set();
      pending = null;
      pendingControls = null;
      controlSpecs = new Map();
      activeSung = [];
      pendingSung = null;
      remembering.stop();
      syncSensors();
      renderControls();
      env.cancelSpeech?.();
      sync();
    },
    remembered: () => remembering.entries(),
    sung: (options) => {
      if (options?.noted) for (const r of activeSung) notedSung.add(r);
      return activeSung.map((r) => ({ ...r }));
    },
    size: () => active.size,
    controls: () =>
      [...controlSpecs.values()].map((spec) => ({
        spec: sourceOf(spec),
        value: controlValues.get(spec.name) ?? spec.init,
      })),
    sensorStates: () => ({ tilt: { ...sensorStates.tilt }, mic: { ...sensorStates.mic } }),
  };
}
