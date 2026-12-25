// Focused unit tests for the decomposed stage-runtime slices under
// `src/shared/stage-runtime/*.ts`, exercising each module directly with
// strict TypeScript types (zero `any` casts, zero `vi.mock` isolation needs).

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import * as barrel from "../src/shared/stage-runtime";
import {
  TAP_EXCLUDE,
  createBrowserStageEnv,
  renderControlStrip,
  showControlStripValue,
} from "../src/shared/stage-runtime/browser-env";
import { createStage } from "../src/shared/stage-runtime/core";
import { finite, stageEvent } from "../src/shared/stage-runtime/event";
import { createBrowserSensors } from "../src/shared/stage-runtime/sensors";
import { guardBrowserSpeech } from "../src/shared/stage-runtime/speech-guard";
import {
  MAX_CONTROLS,
  type BrowserSensorWindow,
  type BrowserSpeechSynthesisLike,
  type BrowserSpeechUtteranceLike,
  type ControlSpec,
  type ControlValue,
  type SensorKind,
  type SensorState,
  type StageEnv,
  type SungClip,
} from "../src/shared/stage-runtime/types";

const repoFile = (rel: string) => fileURLToPath(new URL(`../${rel}`, import.meta.url));

function makeFakeEnv(overrides: Partial<StageEnv> = {}) {
  let nowCycle: number | null = 0;
  let playing = true;
  let nextFrameId = 1;
  const frames = new Map<number, (ms: number) => void>();
  let tapDeliver: ((x: number, y: number) => void) | null = null;
  const errors: Array<[string, unknown]> = [];

  const env: StageEnv = {
    audibleCycle: () => nowCycle,
    isPlaying: () => playing,
    requestFrame: (cb) => {
      const id = nextFrameId++;
      frames.set(id, cb);
      return id;
    },
    cancelFrame: (id) => {
      frames.delete(id);
    },
    listenTaps: (deliver) => {
      tapDeliver = deliver;
      return () => {
        tapDeliver = null;
      };
    },
    reportError: (api, err) => {
      errors.push([api, err]);
    },
    ...overrides,
  };

  return {
    env,
    errors,
    setCycle: (c: number | null) => {
      nowCycle = c;
    },
    setPlaying: (p: boolean) => {
      playing = p;
    },
    stepFrame: (ms: number) => {
      const pending = [...frames.entries()];
      frames.clear();
      for (const [, cb] of pending) cb(ms);
    },
    tap: (x: number, y: number) => tapDeliver?.(x, y),
    frameCount: () => frames.size,
  };
}

describe("stage-runtime public barrel parity", () => {
  it("re-exports every runtime entrypoint and constant identically", () => {
    expect(barrel.MAX_CONTROLS).toBe(MAX_CONTROLS);
    expect(barrel.TAP_EXCLUDE).toBe(TAP_EXCLUDE);
    expect(barrel.stageEvent).toBe(stageEvent);
    expect(barrel.createStage).toBe(createStage);
    expect(barrel.guardBrowserSpeech).toBe(guardBrowserSpeech);
    expect(barrel.createBrowserStageEnv).toBe(createBrowserStageEnv);
    expect(barrel.createBrowserSensors).toBe(createBrowserSensors);
  });
});

describe("stage-runtime/event — pure hap & numeric normalization", () => {
  it("normalizes finite numbers, BigInts, and Fraction-like valueOf objects while rejecting non-finites", () => {
    expect(finite(0)).toBe(0);
    expect(finite(-12.5)).toBe(-12.5);
    expect(finite(Number.NaN)).toBeUndefined();
    expect(finite(Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(finite(48n)).toBe(48);
    expect(finite(10n ** 400n)).toBeUndefined();
    expect(finite({ valueOf: () => 0.75 })).toBe(0.75);
    expect(finite({ valueOf: () => Number.NaN })).toBeUndefined();
    expect(finite("48")).toBeUndefined();
    expect(finite(null)).toBeUndefined();
    expect(finite(undefined)).toBeUndefined();
  });

  it("derives MIDI pitch with freq > note priority, parses note names and numeric strings, and leaves unpitched events undefined", () => {
    // freq overrides note, matching Strudel's valueToMidi rule
    const fromFreq = stageEvent({ duration: 0.25, value: { note: "c3", freq: 440, s: "sine" } }, 1);
    expect(fromFreq.midi).toBeCloseTo(69, 6);
    expect(fromFreq.note).toBe("c3");
    expect(fromFreq.s).toBe("sine");
    expect(fromFreq.duration).toBe(0.25);

    // Note name with accidentals and whitespace
    expect(stageEvent({ value: { note: " eb4 " } }, 0).midi).toBe(63);
    // Numeric string note
    expect(stageEvent({ value: { note: "60" } }, 0).midi).toBe(60);
    // Primitive string hap value (not wrapped in an object)
    const bare = stageEvent({ value: "a4" }, 2);
    expect(bare.note).toBe("a4");
    expect(bare.midi).toBe(69);
    // Array raw value is treated as non-record raw value
    const arrayRaw = stageEvent({ value: ["c4", "e4"] }, 0);
    expect(arrayRaw.midi).toBeUndefined();
    expect(arrayRaw.value).toEqual(["c4", "e4"]);
    // Unpitched drum hap preserves controls without inventing a pitch
    const drum = stageEvent({ value: { s: "bd", n: 2, gain: 0.8, pan: -0.25 } }, 0.5);
    expect(drum).toEqual({
      cycle: 0.5,
      duration: 0,
      note: undefined,
      midi: undefined,
      s: "bd",
      n: 2,
      gain: 0.8,
      pan: -0.25,
      value: { s: "bd", n: 2, gain: 0.8, pan: -0.25 },
    });
  });

  it("short-circuits whole.end access when duration is already finite and falls back to Fraction whole.end - begin", () => {
    let wholeTouched = false;
    const withDirectDuration = {
      duration: { valueOf: () => 0.125 },
      get whole() {
        wholeTouched = true;
        return { begin: 1, end: 2 };
      },
      value: {},
    };
    expect(stageEvent(withDirectDuration, 1).duration).toBe(0.125);
    expect(wholeTouched).toBe(false);

    const withFractionWhole = {
      whole: { begin: { valueOf: () => 2 }, end: { valueOf: () => 2.75 } },
      value: {},
    };
    expect(stageEvent(withFractionWhole, 2).duration).toBe(0.75);
    expect(stageEvent(null, 4).duration).toBe(0);
  });

  it("keeps browser DOM and sensor code out of dist/sealed.txt when built", () => {
    const sealedPath = repoFile("dist/sealed.txt");
    if (!existsSync(sealedPath)) return;
    const sealed = readFileSync(sealedPath, "utf8");
    expect(sealed).not.toContain("ms-controls");
    expect(sealed).not.toContain("deviceorientation");
    expect(sealed).not.toContain("getUserMedia");
  });
});

describe("stage-runtime/speech-guard — WebKit unlock & cancel safety", () => {
  interface TestUtterance extends BrowserSpeechUtteranceLike {
    readonly text: string;
    volume: number;
  }

  it("unlocks once with a silent space, cancels pending as well as speaking queues, and tolerates throwing hosts", () => {
    const spoken: TestUtterance[] = [];
    let cancels = 0;
    const synth: BrowserSpeechSynthesisLike<TestUtterance> & {
      speaking: boolean;
      pending: boolean;
    } = {
      speaking: false,
      pending: true,
      speak(u) {
        spoken.push(u);
      },
      cancel() {
        cancels++;
      },
    };
    class FakeUtterance implements TestUtterance {
      volume = 1;
      constructor(public readonly text: string) {}
    }

    const guard = guardBrowserSpeech(synth, FakeUtterance);
    guard.unlock();
    guard.unlock();
    expect(spoken).toEqual([{ text: " ", volume: 0 }]);

    // Pending (not yet speaking) still cancels
    guard.cancel();
    expect(cancels).toBe(1);

    synth.pending = false;
    guard.cancel();
    expect(cancels).toBe(1);

    // Host errors during speak/cancel are swallowed
    const brokenGuard = guardBrowserSpeech(
      {
        speaking: true,
        speak() {
          throw new Error("blocked");
        },
        cancel() {
          throw new Error("blocked");
        },
      },
      FakeUtterance,
    );
    expect(() => brokenGuard.unlock()).not.toThrow();
    expect(() => brokenGuard.cancel()).not.toThrow();
  });
});

describe("stage-runtime/core — openStage, namespace guards, exotic haps & sing lifecycle", () => {
  it("coordinates openStage() across immediate, staged, rolled-back, and throwing evaluations", () => {
    let requests = 0;
    let shouldThrow = false;
    const h = makeFakeEnv({
      requestStage: () => {
        requests++;
        if (shouldThrow) throw new Error("host refused");
      },
    });
    const stage = createStage(h.env);

    // Outside begin(): fires once immediately, deduplicated within active evaluation
    stage.globals.openStage();
    stage.globals.openStage();
    expect(requests).toBe(1);

    // Staged inside begin(), dropped on rollback
    const t1 = stage.begin();
    stage.globals.openStage();
    expect(requests).toBe(1);
    stage.rollback(t1);
    expect(requests).toBe(1);

    // Staged inside begin(), delivered once on commit
    const t2 = stage.begin();
    stage.globals.openStage();
    stage.globals.openStage();
    stage.commit(t2);
    expect(requests).toBe(2);

    // Throwing requestStage is reported via reportError("openStage", ...)
    shouldThrow = true;
    const t3 = stage.begin();
    stage.globals.openStage();
    stage.commit(t3);
    expect(h.errors).toHaveLength(1);
    expect(h.errors[0]?.[0]).toBe("openStage");
  });

  it("prevents name collisions between controls and remember() in both directions and resets out-of-range control values", () => {
    const h = makeFakeEnv();
    const stage = createStage(h.env);

    const t1 = stage.begin();
    stage.globals.remember("drums", [1, 0, 1, 0]);
    expect(() => stage.globals.fader("drums")).toThrow(/already a remember\(\) name/);
    stage.globals.fader("cutoff", { min: 0, max: 10, init: 8 });
    expect(() => stage.globals.remember("cutoff", 1)).toThrow(/already a control/);
    stage.commit(t1);

    // Re-evaluating with a narrower range resets the stored value to the new init
    const t2 = stage.begin();
    const narrowed = stage.globals.fader("cutoff", { min: 0, max: 2, init: 1.25 });
    stage.commit(t2);
    expect(narrowed.value).toBe(1.25);

    // Deferred remember() state waits for activateState(token)
    const t3 = stage.begin();
    stage.globals.remember("drums", [0, 1, 0, 1], { version: 2 });
    stage.commit(t3, { deferState: true });
    expect(stage.remembered().find((e) => e.name === "drums")?.json).toBe("[1,0,1,0]");
    stage.activateState(t3, 4);
    expect(stage.remembered().find((e) => e.name === "drums")?.json).toBe("[0,1,0,1]");
  });

  it("skips non-onset and throwing-value haps in onEvent without crashing the frame loop", () => {
    const h = makeFakeEnv();
    const stage = createStage(h.env);
    const seen: number[] = [];

    const exoticPattern = {
      queryArc: () => [
        { whole: { begin: 0.1, end: 0.2 }, hasOnset: () => false, value: { note: "c4" } },
        {
          whole: { begin: 0.2, end: 0.3 },
          get value() {
            throw new Error("corrupt hap");
          },
        },
        { whole: { begin: 0.25, end: 0.5 }, hasOnset: () => true, value: { note: "g4" } },
      ],
    };

    stage.globals.onEvent(exoticPattern, (ev) => seen.push(ev.midi ?? -1));
    h.setCycle(0);
    h.stepFrame(0);
    h.setCycle(0.5);
    h.stepFrame(16);

    expect(seen).toEqual([67]);
    expect(h.errors).toEqual([]);
  });

  it("caches analysed sing() lines, retries after failure, and fires observeSung when a noted line finishes loading", async () => {
    let loads = 0;
    let shouldFail = true;
    let resolvePendingClip: ((clip: SungClip) => void) | null = null;
    const observedSung: Array<{ line: string; ready: boolean; octave?: number }> = [];

    const sine220 = new Float32Array(4800);
    for (let i = 0; i < sine220.length; i++) {
      sine220[i] = Math.sin((2 * Math.PI * 220 * i) / 24000) * 0.5;
    }

    const h = makeFakeEnv({
      ttsOrigin: "https://music-studio.linxule.com",
      sound: (name) => ({
        name,
        begin() {
          return this;
        },
        end() {
          return this;
        },
        speed() {
          return this;
        },
        loop() {
          return this;
        },
        loopBegin() {
          return this;
        },
        loopEnd() {
          return this;
        },
        clip() {
          return this;
        },
        release() {
          return this;
        },
      }),
      timecat: (...pairs) => ({ pairs, slow: () => ({ pairs }) }),
      lazyPattern: (get) => ({ get }),
      observeSung: (report) => observedSung.push(report),
      loadSung: () => {
        loads++;
        if (shouldFail) return Promise.reject(new Error("temporary 503"));
        return new Promise<SungClip>((resolve) => {
          resolvePendingClip = resolve;
        });
      },
    });
    const stage = createStage(h.env);

    expect(() => stage.globals.sing("hello", "c4", { octave: 3 })).toThrow(RangeError);

    // First attempt fails -> cache entry evicted so next evaluation retries
    let tok = stage.begin();
    stage.globals.sing("rise up", "a3 c4");
    stage.commit(tok);
    await new Promise((r) => setTimeout(r, 0));
    expect(loads).toBe(1);

    // Retry succeeds asynchronously; mark as noted while loading
    shouldFail = false;
    tok = stage.begin();
    stage.globals.sing("rise up", "a3 c4");
    stage.commit(tok);
    expect(loads).toBe(2);
    const initialReport = stage.sung({ noted: true });
    expect(initialReport).toEqual([{ line: "rise up", voice: "luna", ready: false }]);

    resolvePendingClip!({
      words: [
        { word: "rise", start: 0, end: 0.1 },
        { word: "up", start: 0.1, end: 0.2 },
      ],
      channel: sine220,
      sampleRate: 24000,
      duration: 0.2,
    });
    await new Promise((r) => setTimeout(r, 0));

    expect(observedSung).toHaveLength(1);
    expect(observedSung[0]).toMatchObject({ line: "rise up", ready: true });

    // Re-evaluating the same line reuses the cached measurement without another fetch
    tok = stage.begin();
    stage.globals.sing("rise up", "c4 e4");
    stage.commit(tok);
    expect(loads).toBe(2);
    expect(stage.sung()[0]?.ready).toBe(true);
  });
});

describe("stage-runtime/sensors — typed BrowserSensorWindow edge cases", () => {
  it("reports unsupported when sensor APIs are missing and cleans up gesture listeners when turned off", () => {
    const activeListeners = new Map<string, Set<(event: unknown) => void>>();
    const host: BrowserSensorWindow = {
      addEventListener(type, fn) {
        if (!activeListeners.has(type)) activeListeners.set(type, new Set());
        activeListeners.get(type)!.add(fn);
      },
      removeEventListener(type, fn) {
        activeListeners.get(type)?.delete(fn);
      },
    };

    const states: Array<[SensorKind, SensorState]> = [];
    const sensors = createBrowserSensors(host);
    sensors.sync(
      { tilt: true, mic: true },
      () => undefined,
      (kind, state) => states.push([kind, state]),
    );

    expect(states).toEqual([
      ["tilt", { state: "unsupported" }],
      ["mic", { state: "unsupported" }],
    ]);
    expect(activeListeners.get("pointerup")?.size).toBe(1);

    sensors.sync(
      { tilt: false, mic: false },
      () => undefined,
      () => undefined,
    );
    expect(activeListeners.get("pointerup")?.size ?? 0).toBe(0);
    expect(sensors.states()).toEqual({ tilt: { state: "off" }, mic: { state: "off" } });
  });

  it("handles non-iOS tilt smoothing & clamping and iOS synchronous permission errors", async () => {
    const listeners = new Map<string, Set<(event: unknown) => void>>();
    const nonIosHost: BrowserSensorWindow = {
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      },
      DeviceOrientationEvent: {},
    };

    const readings: ControlValue[] = [];
    const sensors = createBrowserSensors(nonIosHost);
    sensors.sync(
      { tilt: true, mic: false },
      (_s, v) => readings.push(v),
      () => undefined,
    );
    expect(sensors.states().tilt.state).toBe("listening");

    const fire = (type: string, ev: unknown) => listeners.get(type)?.forEach((fn) => fn(ev));
    // First reading calibrates baseBeta = 20 -> [0.5, 0.5]
    fire("deviceorientation", { beta: 20, gamma: 0 });
    expect(readings.at(-1)).toEqual([0.5, 0.5]);
    // Extreme tilt (+70 deg gamma, -50 deg beta) clamps target to [1, 1] and smooths by 0.25 -> [0.625, 0.625]
    fire("deviceorientation", { beta: -50, gamma: 70 });
    expect(readings.at(-1)).toEqual([0.625, 0.625]);

    // iOS synchronous throw inside requestPermission transitions to denied
    const throwingIosListeners = new Map<string, Set<(event: unknown) => void>>();
    const throwingIosHost: BrowserSensorWindow = {
      addEventListener(type, fn) {
        if (!throwingIosListeners.has(type)) throwingIosListeners.set(type, new Set());
        throwingIosListeners.get(type)!.add(fn);
      },
      DeviceOrientationEvent: {
        requestPermission() {
          const err = new Error("gesture required");
          err.name = "InvalidStateError";
          throw err;
        },
      },
    };
    const iosSensors = createBrowserSensors(throwingIosHost);
    iosSensors.sync(
      { tilt: true, mic: false },
      () => undefined,
      () => undefined,
    );
    expect(iosSensors.states().tilt.state).toBe("waiting");
    throwingIosListeners.get("pointerup")?.forEach((fn) => fn({}));
    expect(iosSensors.states().tilt).toEqual({ state: "denied", detail: "InvalidStateError" });
  });
});

describe("stage-runtime/browser-env — DOM control strip & WeakMap live updates", () => {
  class MiniElement {
    className = "";
    textContent = "";
    title = "";
    type = "";
    min = "";
    max = "";
    step = "";
    value = "";
    disabled = false;
    tabIndex = 0;
    readonly dataset: Record<string, string> = {};
    readonly style: Record<string, string> = {};
    readonly attributes = new Map<string, string>();
    readonly children: MiniElement[] = [];
    readonly listeners = new Map<string, Array<(event: Record<string, unknown>) => void>>();
    readonly classList = {
      classes: new Set<string>(),
      add: (c: string) => {
        this.classList.classes.add(c);
      },
      has: (c: string) => this.classList.classes.has(c),
    };
    parent: MiniElement | null = null;
    rect = { left: 0, top: 0, width: 200, height: 100 };

    constructor(
      public readonly tagName: string,
      public readonly ownerDocument: MiniDocument,
    ) {}

    setAttribute(name: string, val: string) {
      this.attributes.set(name, val);
    }
    getAttribute(name: string): string | null {
      return this.attributes.get(name) ?? null;
    }
    appendChild(child: MiniElement) {
      child.parent = this;
      this.children.push(child);
      return child;
    }
    append(...nodes: MiniElement[]) {
      for (const n of nodes) this.appendChild(n);
    }
    replaceChildren() {
      for (const c of this.children) c.parent = null;
      this.children.length = 0;
    }
    remove() {
      if (!this.parent) return;
      const idx = this.parent.children.indexOf(this);
      if (idx >= 0) this.parent.children.splice(idx, 1);
      this.parent = null;
    }
    querySelector(selector: string): MiniElement | null {
      if (selector === ":scope > .ms-controls") {
        return this.children.find((c) => c.className === "ms-controls") ?? null;
      }
      return null;
    }
    addEventListener(type: string, fn: (event: Record<string, unknown>) => void) {
      const list = this.listeners.get(type) ?? [];
      list.push(fn);
      this.listeners.set(type, list);
    }
    dispatch(type: string, event: Record<string, unknown> = {}) {
      for (const fn of this.listeners.get(type) ?? []) fn(event);
    }
    getBoundingClientRect() {
      return this.rect;
    }
  }

  class MiniDocument {
    createElement(tag: string) {
      return new MiniElement(tag, this);
    }
  }

  it("renders fader, toggle/momentary pads, and xy controls, and updates live sensor controls via WeakMap without DOM expandos", () => {
    const doc = new MiniDocument();
    const host = doc.createElement("div");
    const moves: Array<{ name: string; value: ControlValue; final: boolean }> = [];

    const specs: ControlSpec[] = [
      {
        kind: "fader",
        name: "rain",
        label: "Rain",
        min: 0,
        max: 1,
        step: 0.01,
        toggle: false,
        init: 0.25,
      },
      {
        kind: "fader",
        name: "mic",
        label: "Mic",
        min: 0,
        max: 1,
        step: 0.01,
        toggle: false,
        init: 0,
        sensor: "mic",
        source: "sensor",
      },
      {
        kind: "pad",
        name: "hold",
        label: "Hold",
        min: 0,
        max: 1,
        step: 1,
        toggle: true,
        init: 0,
      },
      {
        kind: "pad",
        name: "hit",
        label: "Hit",
        min: 0,
        max: 1,
        step: 1,
        toggle: false,
        init: 0,
      },
      {
        kind: "xy",
        name: "tilt",
        label: "Tilt",
        min: 0,
        max: 1,
        step: 0,
        toggle: false,
        init: [0.5, 0.5],
        sensor: "tilt",
        source: "sensor",
      },
    ];

    renderControlStrip(
      host as unknown as HTMLElement,
      specs,
      new Map<string, ControlValue>([["rain", 0.4]]),
      (name, value, final) => moves.push({ name, value, final }),
    );

    const strip = host.querySelector(":scope > .ms-controls")!;
    expect(strip).not.toBeNull();
    // Verify no __msShow expando was attached to the strip element
    expect("__msShow" in strip).toBe(false);

    const [rainLabel, micLabel, holdBtn, hitBtn, tiltPad] = strip.children;

    // Manual fader emits non-final on input and final on change
    const rainInput = rainLabel!.children[1]!;
    expect(rainInput.value).toBe("0.4");
    rainInput.value = "0.75";
    rainInput.dispatch("input");
    rainInput.dispatch("change");
    expect(moves.slice(0, 2)).toEqual([
      { name: "rain", value: 0.75, final: false },
      { name: "rain", value: 0.75, final: true },
    ]);

    // Sensor-driven fader is disabled and updates via showControlStripValue
    const micInput = micLabel!.children[1]!;
    expect(micInput.disabled).toBe(true);
    showControlStripValue(host as unknown as HTMLElement, "mic", 0.82);
    expect(micInput.value).toBe("0.82");

    // Toggle pad flips aria-pressed on click
    holdBtn!.dispatch("click");
    expect(holdBtn!.getAttribute("aria-pressed")).toBe("true");
    holdBtn!.dispatch("click");
    expect(holdBtn!.getAttribute("aria-pressed")).toBe("false");

    // Momentary pad responds to keyboard Space/Enter without repeating
    hitBtn!.dispatch("keydown", { key: " ", repeat: false });
    expect(hitBtn!.getAttribute("aria-pressed")).toBe("true");
    hitBtn!.dispatch("keyup", { key: " " });
    expect(hitBtn!.getAttribute("aria-pressed")).toBe("false");

    // XY pad updates dot coordinates on drag and via showControlStripValue
    expect(tiltPad!.classList.has("ms-live")).toBe(true);
    const dot = tiltPad!.children[1]!;
    showControlStripValue(host as unknown as HTMLElement, "tilt", [0.25, 0.75]);
    expect(dot.style.left).toBe("25%");
    expect(dot.style.top).toBe("25%");

    tiltPad!.dispatch("pointerdown", { pointerId: 1, clientX: 150, clientY: 20 });
    tiltPad!.dispatch("pointerup", { pointerId: 1, clientX: 150, clientY: 20 });
    expect(moves.at(-1)).toEqual({ name: "tilt", value: [0.75, 0.8], final: true });

    // Empty spec list removes the strip cleanly
    renderControlStrip(host as unknown as HTMLElement, [], new Map(), () => undefined);
    expect(host.querySelector(":scope > .ms-controls")).toBeNull();
  });

  it("ignores excluded UI targets in listenTaps and resolves speechReady on timeout when a clip hangs", async () => {
    const pointerListeners = new Map<string, (e: Record<string, unknown>) => void>();
    const area = {
      addEventListener: (type: string, fn: (e: Record<string, unknown>) => void) =>
        pointerListeners.set(type, fn),
      removeEventListener: (type: string) => pointerListeners.delete(type),
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    };

    vi.stubGlobal("fetch", () => new Promise<Response>(() => {}));
    try {
      const { env, speechReady } = createBrowserStageEnv({
        clock: () => ({ heard: 1, asked: 1.25, cps: 0.5 }),
        isPlaying: () => true,
        tapArea: area as unknown as HTMLElement,
        reportError: () => undefined,
        ttsOrigin: "https://example.test",
      });

      const taps: Array<[number, number]> = [];
      const off = env.listenTaps((x, y) => taps.push([x, y]));
      // Excluded control button target is ignored
      pointerListeners.get("pointerdown")!({
        clientX: 50,
        clientY: 50,
        pointerId: 1,
        pointerType: "mouse",
        isPrimary: true,
        target: { closest: (sel: string) => (sel === TAP_EXCLUDE ? {} : null) },
      });
      expect(taps).toEqual([]);
      off();

      // Hanging clip fetch resolves cleanly after speechReady timeout
      env.prefetch!("https://example.test/tts?voice=luna&text=wait");
      await speechReady(10);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
