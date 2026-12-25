// =============================================================================
// Browser stage wiring & control strip — shared by the widget and the share page
// =============================================================================

import { ttsWordsUrl, type SungReport, type SungWord } from "../sing.js";
import { ttsSampleName, ttsUrl } from "../tts.js";
import { createBrowserSensors } from "./sensors.js";
import { guardBrowserSpeech } from "./speech-guard.js";
import type {
  BrowserSensorWindow,
  ControlInput,
  ControlKind,
  ControlSource,
  ControlSpec,
  ControlValue,
  RememberChange,
  SensorKind,
  SensorState,
  SpeechGuard,
  StageEnv,
  SungClip,
} from "./types.js";

/** A touch that travels further than this is a scroll, not a tap (as in audio-unlock.ts). */
const TAP_SLOP_PX = 10;

/** Taps on these are the UI's, not the piece's. Blank editor space still counts. */
export const TAP_EXCLUDE =
  "button, input, select, textarea, a, label, summary, .cm-line, .cm-gutters, .cm-panels, .cm-tooltip, [role=button], .ms-controls";

export interface BrowserStageOptions {
  /** Where the music is: the cycle that is heard, the one before which every note is on its way, and the tempo. Null before Strudel is there. */
  clock(): { heard: number | null; asked: number | null; cps: number } | null;
  isPlaying(): boolean;
  /** Where taps count. */
  tapArea: HTMLElement;
  /** What of it a tap's x and y are measured on: all of it, if nobody says. */
  tapSurface?(): HTMLElement;
  reportError(api: string, error: unknown): void;
  /** Where say() clips are rendered. */
  ttsOrigin: string;
  /** A say() clip could not be loaded — once per clip, with the server's reason. */
  reportSpeech?(url: string, reason: string): void;
  observeTap?(
    tap: { x: number; y: number; cycle: number },
    info?: { changedState: boolean },
  ): void;
  observeControl?(change: {
    name: string;
    kind: ControlKind;
    value: ControlValue;
    cycle: number;
    source?: ControlSource;
  }): void;
  observeRemembered?(change: RememberChange): void;
  observeRememberedState?(): void;
  requestStage?(): void;
  observeSung?(report: SungReport): void;
  /** Where the control strip goes (default: tapArea). */
  controlsHost?: HTMLElement;
  /** The strip was redrawn (a live session snapshots it). */
  observeSurface?(): void;
  /** A sensor's state changed — measured here, for the model's report. */
  observeSensor?(sensor: SensorKind, state: SensorState): void;
}

/** The browser env plus what only a page needs: waiting for say() clips. */
export interface BrowserStage {
  env: StageEnv;
  speech: SpeechGuard;
  /**
   * Resolves when every say() clip and sing() line requested so far has loaded or failed, or
   * after `timeoutMs`. A page evaluates a voiced piece WITHOUT starting, waits
   * on this, then starts — superdough drops a sample that isn't decoded by its
   * start time, so a line in bar 0 was lost on first play.
   */
  speechReady(timeoutMs: number): Promise<void>;
}

interface BrowserStageGlobal extends BrowserSensorWindow<MediaStream, AnalyserNode> {
  readonly speechSynthesis?: SpeechSynthesis;
  readonly SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance;
  readonly fetch: typeof fetch;
  readonly requestAnimationFrame: typeof requestAnimationFrame;
  readonly cancelAnimationFrame: typeof cancelAnimationFrame;
  readonly setTimeout: typeof setTimeout;
  readonly clearTimeout: typeof clearTimeout;
  readonly OfflineAudioContext: typeof OfflineAudioContext;
  samples?(map: Record<string, string[]>): unknown;
  getAudioContext?(): AudioContext | null | undefined;
  loadBuffer?(url: string, context: AudioContext): Promise<unknown>;
  reify?(value: unknown): unknown;
  signal?(read: () => number): unknown;
  s?(name: string): unknown;
  readonly Pattern?: new (query: (state: unknown) => unknown[]) => unknown;
  stepcat?(...pairs: Array<[number, unknown]>): unknown;
  timecat?(...pairs: Array<[number, unknown]>): unknown;
  timeCat?(...pairs: Array<[number, unknown]>): unknown;
}

// Lazily created on first strip render so module top-level stays 100% pure for bundlers.
let stripUpdaters: WeakMap<Element, Map<string, (value: ControlValue) => void>> | undefined;

function getStripUpdaters(): WeakMap<Element, Map<string, (value: ControlValue) => void>> {
  return (stripUpdaters ??= new WeakMap());
}

/** Update a sensor-driven control on an existing rendered strip without re-rendering DOM. */
export function showControlStripValue(
  host: HTMLElement,
  name: string,
  value: ControlValue,
): void {
  const strip = host.querySelector(":scope > .ms-controls");
  if (!strip || !stripUpdaters) return;
  stripUpdaters.get(strip)?.get(name)?.(value);
}

/**
 * The StageEnv for a real page. `window` is only touched when this is called,
 * so importing the module stays side-effect free.
 */
export function createBrowserStageEnv(options: BrowserStageOptions): BrowserStage {
  const w: BrowserStageGlobal = globalThis;
  const speech = guardBrowserSpeech(w.speechSynthesis, w.SpeechSynthesisUtterance);
  // superdough 1.3.0's loadBuffer never checks res.ok and caches a failed load
  // for the session, so a clip is registered with it only once OUR fetch has
  // succeeded — a 429 or 502 can't poison it, and a later evaluation retries.
  type Clip = { state: "loading" | "ok" | "failed"; done: Promise<void>; names: Set<string> };
  const clips = new Map<string, Clip>();
  /** sing() lines still loading (words, clip, decode) — speechReady waits on them too. */
  const sungLoads = new Set<Promise<unknown>>();
  const register = (name: string, url: string) => {
    if (typeof w.samples !== "function") throw new Error("say(): samples() is not loaded yet");
    void w.samples({ [name]: [url] });
  };
  const loadClip = (url: string): Clip => {
    const existing = clips.get(url);
    if (existing && existing.state !== "failed") return existing;
    const clip: Clip = {
      state: "loading",
      done: Promise.resolve(),
      names: existing?.names ?? new Set(),
    };
    clip.done = (async () => {
      try {
        const res = await w.fetch(url, { mode: "cors" });
        if (!res.ok) {
          const why = String(await res.text().catch(() => "")).slice(0, 160);
          throw new Error(`HTTP ${res.status}${why ? ` — ${why}` : ""}`);
        }
        // Into the HTTP cache (served immutable): superdough's fetch is local.
        await res.arrayBuffer();
        clip.state = "ok";
        for (const name of clip.names) register(name, url);
        // Decode ahead too, where superdough exposes its loader.
        const ac = typeof w.getAudioContext === "function" ? w.getAudioContext() : null;
        if (typeof w.loadBuffer === "function" && ac) {
          await w.loadBuffer(url, ac).catch(() => undefined);
        }
      } catch (err) {
        clip.state = "failed";
        options.reportSpeech?.(url, (err as Error)?.message ?? String(err));
      }
    })();
    clips.set(url, clip);
    return clip;
  };
  const sensors = createBrowserSensors<MediaStream, AnalyserNode>(w);
  const env: StageEnv = {
    audibleCycle: () => options.clock()?.heard ?? null,
    isPlaying: options.isPlaying,
    scheduledUntil: () => options.clock()?.asked ?? null,
    cps: () => options.clock()?.cps ?? null,
    requestFrame: (cb) => w.requestAnimationFrame(cb),
    cancelFrame: (id) => w.cancelAnimationFrame(id),
    listenTaps(deliver) {
      // A mouse or pen press is a tap at once. A TOUCH is a tap only when it
      // ends where it began — otherwise it was the finger scrolling the
      // conversation past the widget (the same rule the audio unlock uses,
      // src/audio-unlock.ts, since 0.5.9). Delivered with the press position.
      const area = options.tapArea;
      const touches = new Map<
        number,
        { x: number; y: number; moved: boolean; at: [number, number] }
      >();
      const position = (event: PointerEvent): [number, number] | null => {
        const rect = (options.tapSurface?.() ?? area).getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        const x = (event.clientX - rect.left) / rect.width;
        const y = (event.clientY - rect.top) / rect.height;
        return x < 0 || x > 1 || y < 0 || y > 1 ? null : [x, y];
      };
      const down = (event: PointerEvent) => {
        if (event.isPrimary === false) return;
        const target = event.target as Element | null;
        if (target?.closest?.(TAP_EXCLUDE)) return;
        const at = position(event);
        if (!at) return;
        if (event.pointerType === "touch") {
          touches.set(event.pointerId, { x: event.clientX, y: event.clientY, moved: false, at });
        } else {
          deliver(at[0], at[1]);
        }
      };
      const move = (event: PointerEvent) => {
        const t = touches.get(event.pointerId);
        if (t && Math.hypot(event.clientX - t.x, event.clientY - t.y) > TAP_SLOP_PX) t.moved = true;
      };
      const up = (event: PointerEvent) => {
        const t = touches.get(event.pointerId);
        touches.delete(event.pointerId);
        if (t && !t.moved) deliver(t.at[0], t.at[1]);
      };
      const cancel = (event: PointerEvent) => void touches.delete(event.pointerId);
      area.addEventListener("pointerdown", down);
      area.addEventListener("pointermove", move);
      area.addEventListener("pointerup", up);
      area.addEventListener("pointercancel", cancel);
      return () => {
        area.removeEventListener("pointerdown", down);
        area.removeEventListener("pointermove", move);
        area.removeEventListener("pointerup", up);
        area.removeEventListener("pointercancel", cancel);
      };
    },
    toPattern: (value) => (typeof w.reify === "function" ? w.reify(value) : undefined),
    reportError: options.reportError,
    observeTap: options.observeTap,
    observeControl: options.observeControl,
    observeRemembered: options.observeRemembered,
    observeRememberedState: options.observeRememberedState,
    requestStage: options.requestStage,
    observeSung: options.observeSung,
    signal: (read) => (typeof w.signal === "function" ? w.signal(() => read()) : undefined),
    renderControls: (specs, values, input) =>
      renderControlStrip(options.controlsHost ?? options.tapArea, specs, values, input),
    showControlValue: (name, value) =>
      showControlStripValue(options.controlsHost ?? options.tapArea, name, value),
    observeSurface: options.observeSurface,
    now: () => Date.now(),
    sensors: (want, feed, status) =>
      sensors.sync(want, feed, (sensor, state) => {
        status(sensor, state);
        options.observeSensor?.(sensor, state);
      }),
    ttsOrigin: options.ttsOrigin,
    registerSample(name, url) {
      // Registered when (and only if) the clip loads — see loadClip.
      const clip = loadClip(url);
      clip.names.add(name);
      if (clip.state === "ok") register(name, url);
    },
    sound(name) {
      if (typeof w.s !== "function") throw new Error("say(): s() is not loaded yet");
      return w.s(name);
    },
    prefetch(url) {
      loadClip(url);
    },
    cancelSpeech: () => speech.cancel(),
    loadSung(request) {
      const url = ttsUrl(options.ttsOrigin, request);
      const done = (async (): Promise<SungClip> => {
        // The words first: on a miss that request renders the clip too, so
        // the clip fetch below is a cache hit.
        let words: SungWord[];
        try {
          const res = await w.fetch(ttsWordsUrl(options.ttsOrigin, request), { mode: "cors" });
          if (!res.ok) {
            const why = String(await res.text().catch(() => "")).slice(0, 160);
            throw new Error(`HTTP ${res.status}${why ? ` — ${why}` : ""}`);
          }
          const body: unknown = await res.json();
          const rawWords =
            typeof body === "object" && body !== null
              ? (body as { words?: unknown }).words
              : undefined;
          words = Array.isArray(rawWords) ? (rawWords as SungWord[]) : [];
          if (!words.length) throw new Error("no words came back for this line");
        } catch (err) {
          options.reportSpeech?.(url, (err as Error)?.message ?? String(err));
          throw err;
        }
        const clip = loadClip(url);
        clip.names.add(ttsSampleName(request));
        await clip.done;
        if (clip.state !== "ok") throw new Error("the clip did not load"); // reported by loadClip
        register(ttsSampleName(request), url);
        let buffer: AudioBuffer;
        try {
          // A cache hit: the clip was just fetched (served immutable).
          const res = await w.fetch(url, { mode: "cors" });
          const ac =
            typeof w.getAudioContext === "function"
              ? (w.getAudioContext() ?? new w.OfflineAudioContext(1, 1, 48000))
              : new w.OfflineAudioContext(1, 1, 48000);
          buffer = await ac.decodeAudioData(await res.arrayBuffer());
        } catch (err) {
          options.reportSpeech?.(
            url,
            `sing() could not decode the line: ${(err as Error)?.message ?? String(err)}`,
          );
          throw err;
        }
        let channel: Float32Array = buffer.getChannelData(0);
        if (buffer.numberOfChannels > 1) {
          const mixed = new Float32Array(channel);
          for (let c = 1; c < buffer.numberOfChannels; c++) {
            const other = buffer.getChannelData(c);
            for (let i = 0; i < mixed.length; i++) mixed[i] += other[i];
          }
          for (let i = 0; i < mixed.length; i++) mixed[i] /= buffer.numberOfChannels;
          channel = mixed;
        }
        return { words, channel, sampleRate: buffer.sampleRate, duration: buffer.duration };
      })();
      sungLoads.add(done);
      const forget = () => void sungLoads.delete(done);
      done.then(forget, forget);
      return done;
    },
    lazyPattern(get) {
      if (typeof w.Pattern !== "function") throw new Error("sing(): Strudel is not loaded yet");
      return new w.Pattern((state: unknown) => {
        const inner = get() as { query?: (state: unknown) => unknown[] } | null;
        return inner && typeof inner.query === "function" ? inner.query(state) : [];
      });
    },
    timecat(...pairs) {
      const cat = w.stepcat ?? w.timecat ?? w.timeCat;
      if (typeof cat !== "function") throw new Error("sing(): Strudel is not loaded yet");
      return cat(...pairs);
    },
  };
  const speechReady = async (timeoutMs: number) => {
    const loading: Array<Promise<unknown>> = [
      ...[...clips.values()].filter((c) => c.state === "loading").map((c) => c.done),
      ...sungLoads,
    ];
    if (!loading.length) return;
    let timer: ReturnType<typeof w.setTimeout> | undefined;
    await Promise.race([
      Promise.allSettled(loading),
      new Promise((resolve) => {
        timer = w.setTimeout(resolve, timeoutMs);
      }),
    ]);
    if (timer !== undefined) w.clearTimeout(timer);
  };
  return { env, speech, speechReady };
}

// -----------------------------------------------------------------------------
// The control strip — fader(), pad(), xy() drawn for the performer
//
// Native elements on purpose: a range input is multi-touch, keyboard and
// screen-reader ready for free, and survives the host's sandbox. How it looks is
// the page's (src/strudel-app.css). Presses on it are not taps.
// Rebuilt only when an evaluation commits — values live in the stage, so a
// rebuilt fader comes back where the performer left it.
// -----------------------------------------------------------------------------

export function renderControlStrip(
  host: HTMLElement,
  specs: ControlSpec[],
  values: ReadonlyMap<string, ControlValue>,
  input: ControlInput,
): void {
  const doc = host.ownerDocument;
  let strip = host.querySelector<HTMLElement>(":scope > .ms-controls");
  if (!specs.length) {
    if (strip) stripUpdaters?.delete(strip);
    strip?.remove();
    return;
  }
  if (!strip) {
    strip = doc.createElement("div");
    strip.className = "ms-controls";
    strip.setAttribute("role", "group");
    strip.setAttribute("aria-label", "Controls");
    host.appendChild(strip);
  }
  strip.replaceChildren();
  // Sensor-fed controls move without a redraw: name → show(value).
  const show = new Map<string, (value: ControlValue) => void>();
  getStripUpdaters().set(strip, show);

  const sourceTag = (spec: ControlSpec): HTMLElement | null => {
    if (!spec.sensor) return null;
    const tag = doc.createElement("em");
    tag.className = "ms-src";
    const live = spec.source === "sensor";
    if (live) tag.dataset.live = "";
    tag.textContent = live ? `● ${spec.sensor === "tilt" ? "tilt" : "mic"}` : "by hand";
    tag.title = live
      ? `Played by the device's ${spec.sensor === "tilt" ? "motion sensor" : "microphone"}`
      : `The ${spec.sensor === "tilt" ? "motion sensor" : "microphone"} isn't available here (yet) — tap to allow it, or play it by hand`;
    return tag;
  };

  for (const spec of specs) {
    const value = values.get(spec.name) ?? spec.init;
    if (spec.kind === "fader") {
      const label = doc.createElement("label");
      label.className = "ms-fader";
      const name = doc.createElement("span");
      name.textContent = spec.label;
      const range = doc.createElement("input");
      range.type = "range";
      range.min = String(spec.min);
      range.max = String(spec.max);
      range.step = String(spec.step || "any");
      range.value = String(value);
      range.setAttribute("aria-label", spec.label);
      range.addEventListener("input", () => input(spec.name, Number(range.value), false));
      range.addEventListener("change", () => input(spec.name, Number(range.value), true));
      const tag = sourceTag(spec);
      if (tag) name.appendChild(tag);
      if (spec.source === "sensor") {
        range.disabled = true;
        show.set(spec.name, (v) => {
          if (typeof v === "number") range.value = String(v);
        });
      }
      label.append(name, range);
      strip.appendChild(label);
    } else if (spec.kind === "pad") {
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "ms-pad";
      button.textContent = spec.label;
      const setPressed = (on: boolean) => button.setAttribute("aria-pressed", String(on));
      setPressed(value === 1);
      if (spec.toggle) {
        button.addEventListener("click", () => {
          const on = button.getAttribute("aria-pressed") !== "true";
          setPressed(on);
          input(spec.name, on ? 1 : 0, true);
        });
      } else {
        const press = (on: boolean) => {
          if ((button.getAttribute("aria-pressed") === "true") === on) return;
          setPressed(on);
          input(spec.name, on ? 1 : 0, true);
        };
        button.addEventListener("pointerdown", (e) => {
          button.setPointerCapture?.(e.pointerId);
          press(true);
        });
        for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
          button.addEventListener(type, () => press(false));
        }
        button.addEventListener("keydown", (e) => {
          if ((e.key === " " || e.key === "Enter") && !e.repeat) press(true);
        });
        button.addEventListener("keyup", (e) => {
          if (e.key === " " || e.key === "Enter") press(false);
        });
      }
      strip.appendChild(button);
    } else {
      const pad = doc.createElement("div");
      pad.className = "ms-xy";
      pad.setAttribute("role", "slider");
      pad.setAttribute("aria-label", `${spec.label} (x and y)`);
      pad.tabIndex = 0;
      const dot = doc.createElement("i");
      const name = doc.createElement("span");
      name.textContent = spec.label;
      pad.append(name, dot);
      const place = ([x, y]: [number, number]) => {
        dot.style.left = `${x * 100}%`;
        dot.style.top = `${(1 - y) * 100}%`;
        pad.setAttribute("aria-valuetext", `x ${x.toFixed(2)}, y ${y.toFixed(2)}`);
      };
      place(Array.isArray(value) ? value : [0.5, 0.5]);
      const tag = sourceTag(spec);
      if (tag) pad.appendChild(tag);
      if (spec.source === "sensor") {
        pad.classList.add("ms-live");
        show.set(spec.name, (v) => {
          if (Array.isArray(v)) place(v);
        });
      }
      let dragging = false;
      const at = (e: PointerEvent): [number, number] => {
        const r = pad.getBoundingClientRect();
        const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
        const y = Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height));
        return [x, y];
      };
      pad.addEventListener("pointerdown", (e) => {
        dragging = true;
        pad.setPointerCapture?.(e.pointerId);
        const v = at(e);
        place(v);
        input(spec.name, v, false);
      });
      pad.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        const v = at(e);
        place(v);
        input(spec.name, v, false);
      });
      const end = (e: PointerEvent) => {
        if (!dragging) return;
        dragging = false;
        const v = at(e);
        place(v);
        input(spec.name, v, true);
      };
      pad.addEventListener("pointerup", end);
      pad.addEventListener("pointercancel", end);
      strip.appendChild(pad);
    }
  }
}
