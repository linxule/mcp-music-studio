import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseSync } from "vite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { playTapAction } from "../src/audio-unlock";
import {
  KEPT_DISPLAY_MODE_STATUS,
  NARROW_STAGE_PX,
  NO_ROOM_FOR_MORE_STATUS,
  SUPPORTED_DISPLAY_MODES,
  createDisplayController,
  isCompactStage,
  normalizeSafeAreaInsets,
  resolveEditorTheme,
} from "../src/strudel-app/display-controller";
import {
  createLifecycleController,
  extractSessionFromResult,
  preparePatternInput,
  shouldLogHumanEdit,
  type LifecycleEditor,
} from "../src/strudel-app/lifecycle-controller";
import {
  AUDIO_BLOCKED_STATUS,
  SWAP_REPLACED_ERROR,
  VIDEO_SAVE_UNAVAILABLE_STATUS,
  combineAbortSignals,
  createPlaybackCoordinator,
} from "../src/strudel-app/playback-coordinator";
import type { StatusType } from "../src/strudel-app/state";
import type { Piece, Problem } from "../src/strudel/engine";
import type { KeyValueStore } from "../src/view-memory";
import type { WidgetDisplayMode } from "../src/widget-host";

afterEach(() => {
  vi.useRealTimers();
});

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
  };
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("controller module purity (zero DOM globals)", () => {
  const FORBIDDEN_GLOBALS = new Set([
    "window",
    "document",
    "HTMLElement",
    "HTMLCanvasElement",
    "AudioContext",
    "ResizeObserver",
    "MutationObserver",
    "localStorage",
    "location",
    "navigator",
    "screen",
    "matchMedia",
    "requestAnimationFrame",
  ]);

  function findForbiddenGlobals(relPath: string): string[] {
    const abs = fileURLToPath(new URL(`../${relPath}`, import.meta.url));
    const code = readFileSync(abs, "utf8");
    const parsed = parseSync(relPath, code);
    const hits = new Set<string>();

    function visit(node: unknown, parent: Record<string, unknown> | null): void {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) {
        for (const child of node) visit(child, parent);
        return;
      }
      const rec = node as Record<string, unknown>;
      if (rec.type === "Identifier" && typeof rec.name === "string") {
        if (FORBIDDEN_GLOBALS.has(rec.name)) {
          const isMemberProp =
            parent?.type === "MemberExpression" &&
            parent.property === node &&
            parent.computed === false;
          const isObjectKey =
            (parent?.type === "Property" ||
              parent?.type === "PropertyDefinition" ||
              parent?.type === "MethodDefinition" ||
              parent?.type === "TSPropertySignature" ||
              parent?.type === "TSMethodSignature") &&
            parent.key === node &&
            parent.computed === false;
          if (!isMemberProp && !isObjectKey) hits.add(rec.name);
        }
        return;
      }
      for (const [key, value] of Object.entries(rec)) {
        if (key === "start" || key === "end" || key === "loc" || key === "range") continue;
        visit(value, rec);
      }
    }

    visit(parsed.program, null);
    return [...hits].sort();
  }

  it.each([
    "src/strudel-app/lifecycle-controller.ts",
    "src/strudel-app/display-controller.ts",
    "src/strudel-app/playback-coordinator.ts",
  ])("%s references zero browser/DOM globals", (relPath) => {
    expect(findForbiddenGlobals(relPath)).toEqual([]);
  });
});

describe("LifecycleController", () => {
  it("prepares pattern input with tempo before visual presets and respects prefers-reduced-motion", () => {
    const full = preparePatternInput('s("bd*4")', {
      bpm: 140,
      visuals: "hydra-kaleid",
      prefersReducedMotion: false,
    });
    expect(full.code.startsWith("await initHydra(")).toBe(true);
    expect(full.code).toContain("setcps(");
    expect(full.skipped).toBe(false);
    expect(full.leftTempo).toBeNull();
    expect(full.beats).toBeCloseTo(140, 1);

    const reducedHydra = preparePatternInput('s("bd*4")', {
      bpm: 128,
      visuals: "hydra-kaleid",
      prefersReducedMotion: true,
    });
    expect(reducedHydra.code).not.toContain("initHydra");
    expect(reducedHydra.skipped).toBe(true);

    const reduced2d = preparePatternInput('s("bd*4")', {
      visuals: "pianoroll",
      prefersReducedMotion: true,
    });
    expect(reduced2d.code).toContain("pianoroll");
    expect(reduced2d.skipped).toBe(false);
  });

  it("remembers autoplayed viewUUIDs across shared KeyValueStore instances", async () => {
    const store = memoryStore();
    const firstEd: LifecycleEditor = { evaluate: vi.fn(async () => {}), stop: vi.fn() };
    const secondEd: LifecycleEditor = { evaluate: vi.fn(async () => {}), stop: vi.fn() };

    const first = createLifecycleController({
      store: () => store,
      loadEditor: async () => firstEd,
      getEditor: () => firstEd,
      putCode: vi.fn(),
      setStatus: vi.fn(),
    });
    first.onToolResult({ _meta: { viewUUID: "shared-view-1" } });
    await first.onToolInput({ code: 's("bd*4")' }, 1);
    expect(firstEd.evaluate).toHaveBeenCalledExactlyOnceWith(true);

    const rebuilt = createLifecycleController({
      store: () => store,
      loadEditor: async () => secondEd,
      getEditor: () => secondEd,
      putCode: vi.fn(),
      setStatus: vi.fn(),
    });
    rebuilt.onToolResult({ _meta: { viewUUID: "shared-view-1" } });
    await rebuilt.onToolInput({ code: 's("bd*4")' }, 1);
    expect(secondEd.evaluate).not.toHaveBeenCalled();
  });

  it("extracts live-session descriptors from _meta.session or fallback result text", () => {
    expect(
      extractSessionFromResult({
        _meta: { session: { id: "abcdefghijklmnop", origin: "https://example.com", rev: 4 } },
      }),
    ).toEqual({ id: "abcdefghijklmnop", origin: "https://example.com", rev: 4 });

    expect(
      extractSessionFromResult(
        {
          content: [{ type: "text", text: "Playing.\nLive session: abcdefghij234567. Share it." }],
        },
        "https://studio.test",
      ),
    ).toEqual({ id: "abcdefghij234567", origin: "https://studio.test", rev: 0 });

    expect(extractSessionFromResult({ content: [{ type: "text", text: "No session" }] })).toBeNull();
    expect(extractSessionFromResult(null)).toBeNull();
  });

  it("streams partial input, boots speculatively once, and prevents overtaken boot from clobbering newer input", async () => {
    const boot = deferred<LifecycleEditor>();
    let liveEditor: LifecycleEditor | null = null;
    const bufferWrites: string[] = [];
    const statuses: string[] = [];
    let latestTheme: string | undefined;

    const editor: LifecycleEditor = {
      evaluate: vi.fn(async () => {}),
      stop: vi.fn(),
    };

    const lifecycle = createLifecycleController({
      loadEditor: () => boot.promise,
      getEditor: () => liveEditor,
      putCode: (_ed, code) => bufferWrites.push(code),
      setStatus: (text) => statuses.push(text),
      onTheme: (theme) => {
        latestTheme = theme;
      },
    });

    expect(lifecycle.onToolPartial({ title: "  Sketch  " })).toBe(false);
    expect(
      lifecycle.onToolPartial({
        code: 's("bd',
        title: "  First Sketch  ",
        theme: "dracula",
      }),
    ).toBe(true);
    expect(lifecycle.title).toBe("First Sketch");
    expect(lifecycle.fileStem()).toBe("First_Sketch");
    expect(latestTheme).toBe("dracula");
    expect(statuses.at(-1)).toBe("being written…");

    lifecycle.onToolPartial({ code: 's("bd hh' });
    expect(lifecycle.partialCode).toBe('s("bd hh');

    liveEditor = editor;
    boot.resolve(editor);
    await new Promise((r) => setTimeout(r, 0));
    expect(bufferWrites).toEqual(['s("bd hh']);

    lifecycle.onToolPartial({ code: 's("bd hh sd hh")' });
    expect(bufferWrites).toEqual(['s("bd hh', 's("bd hh sd hh")']);
  });

  it("recovers cleanly when speculative streaming boot fails, then renders final tool input", async () => {
    let attempts = 0;
    const editor: LifecycleEditor = {
      evaluate: vi.fn(async () => {}),
      stop: vi.fn(),
    };
    let loaded = false;

    const lifecycle = createLifecycleController({
      loadEditor: async () => {
        attempts++;
        if (attempts === 1) throw new Error("transient network error");
        loaded = true;
        return editor;
      },
      getEditor: () => (loaded ? editor : null),
      putCode: vi.fn(),
      setStatus: vi.fn(),
    });

    lifecycle.onToolPartial({ code: 's("bd' });
    await Promise.resolve();
    await Promise.resolve();

    lifecycle.onToolResult({ _meta: { viewUUID: "after-boot-fail" } });
    await lifecycle.onToolInput({ code: 's("bd*4")' });
    expect(attempts).toBe(2);
    expect(editor.evaluate).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("overtakes overlapping renderPattern calls so stale loads never overwrite newer code", async () => {
    const firstLoad = deferred<LifecycleEditor>();
    const secondLoad = deferred<LifecycleEditor>();
    let call = 0;
    const writes: string[] = [];
    const editor: LifecycleEditor = {
      evaluate: vi.fn(async () => {}),
      stop: vi.fn(),
    };

    const lifecycle = createLifecycleController({
      loadEditor: () => (++call === 1 ? firstLoad.promise : secondLoad.promise),
      getEditor: () => editor,
      putCode: (_ed, code) => writes.push(code),
      setStatus: vi.fn(),
    });

    const r1 = lifecycle.renderPattern({ code: 's("old")' });
    const r2 = lifecycle.renderPattern({ code: 's("new")' });

    secondLoad.resolve(editor);
    await r2;
    firstLoad.resolve(editor);
    await r1;

    expect(writes).toEqual(['s("new")']);
    expect(lifecycle.code).toBe('s("new")');
    expect(editor.evaluate).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("honors early Play press before Strudel loads, and suppresses autoplay when pressed twice ('taken back')", async () => {
    const load1 = deferred<LifecycleEditor>();
    let ready1 = false;
    const pressPlayCalls: boolean[] = [];
    let starting = false;
    const editor1: LifecycleEditor = {
      evaluate: vi.fn(async () => {}),
      stop: vi.fn(),
    };

    const first = createLifecycleController({
      loadEditor: async () => {
        const ed = await load1.promise;
        ready1 = true;
        return ed;
      },
      getEditor: () => (ready1 ? editor1 : null),
      putCode: vi.fn(),
      setStatus: vi.fn(),
      setStarting: (on) => {
        starting = on;
      },
      pressPlay: async (trusted) => {
        pressPlayCalls.push(trusted);
      },
    });

    const render1 = first.renderPattern({ code: 's("bd*4")', autoplay: false });
    starting = first.pressBeforeReady(true, starting);
    expect(starting).toBe(true);
    expect(first.earlyPress).toEqual({ trusted: true });

    load1.resolve(editor1);
    await render1;
    expect(starting).toBe(false);
    expect(pressPlayCalls).toEqual([true]);
    expect(editor1.evaluate).not.toHaveBeenCalled();

    const load2 = deferred<LifecycleEditor>();
    let ready2 = false;
    let starting2 = false;
    const statuses2: string[] = [];
    const editor2: LifecycleEditor = {
      evaluate: vi.fn(async () => {}),
      stop: vi.fn(),
    };
    const second = createLifecycleController({
      loadEditor: async () => {
        const ed = await load2.promise;
        ready2 = true;
        return ed;
      },
      getEditor: () => (ready2 ? editor2 : null),
      putCode: vi.fn(),
      setStatus: (text) => statuses2.push(text),
      setStarting: (on) => {
        starting2 = on;
      },
      pressPlay: vi.fn(async () => {}),
    });

    const render2 = second.renderPattern({ code: 's("bd*4")', autoplay: true });
    starting2 = second.pressBeforeReady(true, starting2);
    starting2 = second.pressBeforeReady(true, starting2);
    expect(starting2).toBe(false);
    expect(second.earlyPress).toBe("taken back");

    load2.resolve(editor2);
    await render2;
    expect(editor2.evaluate).not.toHaveBeenCalled();
    expect(statuses2.at(-1)).toBe("Ready");
  });

  it("keeps an early Play press across a cancelled generation, so the next pattern clears 'starting' and plays", async () => {
    const load = deferred<LifecycleEditor>();
    let ready = false;
    let starting = false;
    const presses: boolean[] = [];
    const editor: LifecycleEditor = { evaluate: vi.fn(async () => {}), stop: vi.fn() };
    const lifecycle = createLifecycleController({
      loadEditor: async () => {
        const ed = await load.promise;
        ready = true;
        return ed;
      },
      getEditor: () => (ready ? editor : null),
      putCode: vi.fn(),
      setStatus: vi.fn(),
      setStarting: (on) => {
        starting = on;
      },
      pressPlay: async (trusted) => {
        presses.push(trusted);
      },
    });

    const cancelled = lifecycle.renderPattern({ code: 's("bd*4")' });
    starting = lifecycle.pressBeforeReady(true, starting);
    lifecycle.onToolCancelled({ reason: "user stopped" });
    expect(starting).toBe(true);
    expect(lifecycle.earlyPress).toEqual({ trusted: true });

    const next = lifecycle.renderPattern({ code: 's("hh*8")', autoplay: false });
    load.resolve(editor);
    await Promise.all([cancelled, next]);
    expect(starting).toBe(false);
    expect(presses).toEqual([true]);
  });

  it("teardown leaves a pending autoplay claim unresolved, so a UUID-less remount of the same call still autoplays", async () => {
    const store = memoryStore();
    const args = { code: 's("bd*4")' };
    const first = createLifecycleController({
      store: () => store,
      loadEditor: () => new Promise<LifecycleEditor>(() => {}),
      getEditor: () => null,
      putCode: vi.fn(),
      setStatus: vi.fn(),
      viewIdWaitMs: 200,
    });
    void first.onToolInput(args, "call-1");
    first.teardown();
    await new Promise((r) => setTimeout(r, 0));
    expect(store.data.size).toBe(0);

    const editor: LifecycleEditor = { evaluate: vi.fn(async () => {}), stop: vi.fn() };
    const remount = createLifecycleController({
      store: () => store,
      loadEditor: async () => editor,
      getEditor: () => editor,
      putCode: vi.fn(),
      setStatus: vi.fn(),
      viewIdWaitMs: 10,
    });
    await remount.onToolInput(args, "call-1");
    expect(editor.evaluate).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("enforces canReplace live-buffer guard for studio edits and reports retryable boot failures", async () => {
    const statuses: Array<{ text: string; type?: StatusType }> = [];
    let bootCalls = 0;
    let editor: LifecycleEditor | null = null;
    let retryFn: (() => void) | null = null;

    const lifecycle = createLifecycleController({
      loadEditor: async () => {
        bootCalls++;
        if (bootCalls === 1) throw new Error("CDN unreachable");
        editor = { evaluate: vi.fn(async () => {}), stop: vi.fn() };
        return editor;
      },
      getEditor: () => editor,
      putCode: vi.fn(),
      setStatus: (text, type) => statuses.push({ text, type }),
      bootError: (_msg, retry) => {
        retryFn = retry;
      },
    });

    await lifecycle.renderPattern({ code: 's("bd")' });
    expect(statuses.at(-1)).toEqual({ text: "Error: CDN unreachable", type: "error" });
    expect(retryFn).toBeTypeOf("function");

    retryFn!();
    await new Promise((r) => setTimeout(r, 0));
    expect(lifecycle.code).toBe('s("bd")');

    let committed = false;
    await lifecycle.renderPattern(
      { code: 's("cp")', autoplay: false },
      {
        canReplace: () => false,
        onCommit: () => {
          committed = true;
        },
      },
    );
    expect(committed).toBe(false);
    expect(lifecycle.code).toBe('s("bd")');
    expect(statuses.at(-1)).toEqual({
      text: "The editor changed while loading. Read the current session before editing again.",
      type: "error",
    });

    await lifecycle.renderPattern({ code: 's("bd")', visuals: "pianoroll", autoplay: false });
    expect(lifecycle.sessionCode(lifecycle.code, 's("hh*4")')).toContain("pianoroll");
    expect(lifecycle.sessionCode('s("hh*4")', 's("cp*4")')).toBe('s("cp*4")');
  });
});

describe("DisplayController exhaustive & boundary transitions", () => {
  it("exhaustively covers toggleDisplayMode transitions across modes, guards, and host responses", async () => {
    expect(SUPPORTED_DISPLAY_MODES).toEqual(["inline", "fullscreen"]);

    const cases: Array<{
      initial: WidgetDisplayMode;
      available: readonly string[] | null;
      hostOutcome: "grant" | "keep" | "empty" | "throw";
      expectedMode: WidgetDisplayMode;
      expectedChanged: boolean;
      expectedStatus: string | null;
      expectRpc: boolean;
    }> = [
      { initial: "inline", available: null, hostOutcome: "grant", expectedMode: "fullscreen", expectedChanged: true, expectedStatus: null, expectRpc: true },
      { initial: "inline", available: ["inline", "fullscreen"], hostOutcome: "grant", expectedMode: "fullscreen", expectedChanged: true, expectedStatus: null, expectRpc: true },
      { initial: "inline", available: ["inline"], hostOutcome: "grant", expectedMode: "inline", expectedChanged: false, expectedStatus: NO_ROOM_FOR_MORE_STATUS, expectRpc: false },
      { initial: "inline", available: null, hostOutcome: "keep", expectedMode: "inline", expectedChanged: false, expectedStatus: KEPT_DISPLAY_MODE_STATUS, expectRpc: true },
      { initial: "inline", available: null, hostOutcome: "empty", expectedMode: "inline", expectedChanged: false, expectedStatus: KEPT_DISPLAY_MODE_STATUS, expectRpc: true },
      { initial: "inline", available: null, hostOutcome: "throw", expectedMode: "inline", expectedChanged: false, expectedStatus: NO_ROOM_FOR_MORE_STATUS, expectRpc: true },
      { initial: "fullscreen", available: null, hostOutcome: "grant", expectedMode: "inline", expectedChanged: true, expectedStatus: null, expectRpc: true },
      { initial: "fullscreen", available: ["fullscreen"], hostOutcome: "grant", expectedMode: "fullscreen", expectedChanged: false, expectedStatus: NO_ROOM_FOR_MORE_STATUS, expectRpc: false },
      { initial: "fullscreen", available: null, hostOutcome: "throw", expectedMode: "fullscreen", expectedChanged: false, expectedStatus: NO_ROOM_FOR_MORE_STATUS, expectRpc: true },
    ];

    for (const tc of cases) {
      let lastStatus: string | null = null;
      const rpc = vi.fn(async (wanted: WidgetDisplayMode) => {
        if (tc.hostOutcome === "throw") throw new Error("declined");
        if (tc.hostOutcome === "grant") return { mode: wanted };
        if (tc.hostOutcome === "keep") return { mode: tc.initial };
        return undefined;
      });
      const ctrl = createDisplayController({
        requestMode: rpc,
        setStatus: (text) => {
          lastStatus = text;
        },
      });
      ctrl.mode = tc.initial;
      ctrl.availableModes = tc.available;

      const res = await ctrl.toggleDisplayMode();
      expect(res).toBe(tc.expectedMode);
      expect(ctrl.mode !== tc.initial).toBe(tc.expectedChanged);
      expect(ctrl.mode).toBe(tc.expectedMode);
      expect(lastStatus).toBe(tc.expectedStatus);
      expect(rpc.mock.calls.length > 0).toBe(tc.expectRpc);
    }
  });

  it("exhaustively evaluates compact-stage boundaries and theme resolution", () => {
    expect(isCompactStage({ width: NARROW_STAGE_PX - 1 })).toBe(true);
    expect(isCompactStage({ width: NARROW_STAGE_PX })).toBe(false);
    expect(isCompactStage({ width: 900, platform: "mobile" })).toBe(true);
    expect(isCompactStage({ width: 900, platform: "web", coarsePointer: true, screenShortSide: NARROW_STAGE_PX - 1 })).toBe(true);
    expect(isCompactStage({ width: 900, platform: "web", coarsePointer: true, screenShortSide: NARROW_STAGE_PX })).toBe(false);
    expect(isCompactStage({ width: 900, platform: "web", coarsePointer: false, screenShortSide: 375 })).toBe(false);

    expect(
      normalizeSafeAreaInsets({ top: -10, right: Number.NaN, bottom: 24, left: Number.POSITIVE_INFINITY }),
    ).toEqual({ top: 0, right: 0, bottom: 24, left: 0 });

    let hasEditor = false;
    const ctrl = createDisplayController({
      requestMode: async () => undefined,
      hasEditor: () => hasEditor,
      metrics: () => {
        throw new Error("sandboxed screen");
      },
      setStatus: () => {},
    });
    expect(ctrl.syncEditorToWidth(400)).toBeNull();
    hasEditor = true;
    expect(ctrl.syncEditorToWidth(800)).toBe(false);
    expect(ctrl.syncEditorToWidth(400)).toBe(true);

    expect(resolveEditorTheme({ code: 's("bd")', hostDark: true })).toEqual({
      wanted: "blackscreen",
      explicitTheme: false,
      ownGround: false,
    });
    expect(resolveEditorTheme({ code: 's("bd")', hostDark: false })).toEqual({
      wanted: "whitescreen",
      explicitTheme: false,
      ownGround: false,
    });
    expect(resolveEditorTheme({ code: "onFrame(() => {})", hostDark: false })).toEqual({
      wanted: "strudelTheme",
      explicitTheme: false,
      ownGround: true,
    });
    expect(resolveEditorTheme({ code: 's("bd")', hostDark: true, pendingTheme: "nord" })).toEqual({
      wanted: "nord",
      explicitTheme: true,
      ownGround: true,
    });
  });

  it("defers editor theme until editor exists and survives unknown theme errors without poisoning cache", () => {
    let editorExists = false;
    let shouldThrow = false;
    let darkSurface = true;
    const setTheme = vi.fn((theme: string) => {
      if (shouldThrow) throw new Error(`unknown theme ${theme}`);
    });
    const surfaces: Array<{ explicitTheme: boolean; darkTheme: boolean; ownGround: boolean }> = [];

    const ctrl = createDisplayController({
      requestMode: async () => undefined,
      hasEditor: () => editorExists,
      hostDark: () => true,
      themeDark: () => darkSurface,
      setTheme,
      themeSurface: (explicitTheme, darkTheme, ownGround) =>
        surfaces.push({ explicitTheme, darkTheme, ownGround }),
      setStatus: () => {},
    });

    ctrl.pendingTheme = "solarizedLight";
    darkSurface = false;
    expect(ctrl.applyEditorTheme('s("bd")')).toBe("solarizedLight");
    expect(ctrl.currentTheme).toBeNull();
    expect(surfaces.at(-1)).toEqual({
      explicitTheme: true,
      darkTheme: false,
      ownGround: true,
    });

    editorExists = true;
    shouldThrow = true;
    expect(ctrl.applyEditorTheme('s("bd")')).toBe("solarizedLight");
    expect(ctrl.currentTheme).toBeNull();

    shouldThrow = false;
    expect(ctrl.applyEditorTheme('s("bd")')).toBe("solarizedLight");
    expect(ctrl.currentTheme).toBe("solarizedLight");
    expect(setTheme).toHaveBeenCalledTimes(2);
  });
});

describe("PlaybackCoordinator exhaustive & race transitions", () => {
  it("exhaustively verifies all 32 followMusic state-transition combinations", () => {
    for (const wasPlaying of [false, true]) {
      for (const nextPlaying of [false, true]) {
        for (const isRecording of [false, true]) {
          for (const hasErrorStatus of [false, true]) {
            for (const missingCleared of [false, true]) {
              let clearedLayers = 0;
              let watchedAudio = 0;
              let scheduledReports = 0;
              const coord = createPlaybackCoordinator({
                clearLayers: () => { clearedLayers++; },
                watchAudio: () => { watchedAudio++; },
                reportState: () => { scheduledReports++; },
              });
              coord.playing = wasPlaying;
              coord.heldStatus = { text: "Playing... — 128 BPM", type: "playing" };

              const status = coord.followMusic(nextPlaying, {
                started: nextPlaying,
                audioState: "running",
                recording: isRecording,
                hasError: hasErrorStatus,
                stopMissing: () => missingCleared,
              });

              if (wasPlaying === nextPlaying) {
                expect(status).toBeNull();
                expect(scheduledReports).toBe(0);
                continue;
              }

              expect(coord.playing).toBe(nextPlaying);
              expect(scheduledReports).toBe(1);
              expect(clearedLayers).toBe(nextPlaying ? 0 : 1);
              expect(watchedAudio).toBe(nextPlaying ? 1 : 0);

              const expectReady =
                !nextPlaying && !isRecording && (missingCleared || !hasErrorStatus);
              expect(status).toEqual(
                expectReady ? { text: "Ready", type: "normal" } : null,
              );
              if (!nextPlaying) {
                expect(coord.heldStatus).toBeNull();
              }
            }
          }
        }
      }
    }
  });

  it("publishes the play state before rest() asks whether anything still plays", () => {
    let published = true;
    const seenByRest: boolean[] = [];
    const coord = createPlaybackCoordinator({
      playing: () => published,
      setPlayState: (playing) => {
        published = playing;
      },
      rest: () => {
        seenByRest.push(published);
      },
    });
    coord.followMusic(false, { started: false });
    coord.followMusic(true, { started: true, audioState: "running" });
    expect(seenByRest).toEqual([false, true]);
  });

  it("never reads the audio context while the scheduler is stopped (reading it can build one)", () => {
    const audioState = vi.fn(() => "suspended");
    let started = false;
    let playing = false;
    const coord = createPlaybackCoordinator({
      playing: () => playing,
      setPlayState: (next) => {
        playing = next;
      },
      started: () => started,
      audioState,
    });
    coord.updatePlayState(true);
    coord.syncAudioState();
    coord.followMusic(false);
    coord.updatePlayState(false);
    expect(coord.playbackState()).toBe("stopped");
    expect(coord.isAudioBlocked()).toBe(false);
    expect(audioState).not.toHaveBeenCalled();

    started = true;
    coord.updatePlayState(true);
    expect(audioState).toHaveBeenCalled();
    expect(coord.blocked).toBe(true);
  });

  it("gates blocked audio status, preserves gesture latch across capture unlock, and restores held status", () => {
    let wokeVisuals = 0;
    let reports = 0;
    const coord = createPlaybackCoordinator({
      wake: () => { wokeVisuals++; },
      reportState: () => { reports++; },
    });

    const started = coord.updatePlayState(true, {
      started: true,
      audioState: "suspended",
      recording: false,
    });
    expect(coord.blocked).toBe(true);
    expect(started).toEqual({ text: AUDIO_BLOCKED_STATUS, type: "normal" });
    expect(coord.playButton()).toEqual({ playing: false, starting: false });

    expect(coord.showPlayingStatus("Playing... — 132 BPM", "playing")).toEqual({
      text: AUDIO_BLOCKED_STATUS,
      type: "normal",
    });
    expect(coord.heldStatus).toEqual({ text: "Playing... — 132 BPM", type: "playing" });

    coord.gestureLatch.begin(true);
    const unlocked = coord.syncAudioState({
      started: true,
      audioState: "running",
      recording: false,
      statusText: AUDIO_BLOCKED_STATUS,
      hasError: false,
    });
    expect(coord.blocked).toBe(false);
    expect(unlocked).toEqual({ text: "Playing... — 132 BPM", type: "playing" });
    expect(wokeVisuals).toBeGreaterThanOrEqual(2);
    expect(reports).toBe(1);
    expect(playTapAction(coord.playing, coord.gestureLatch.consume() || coord.blocked)).toBe("resume-audio");
    expect(playTapAction(coord.playing, coord.gestureLatch.consume() || coord.blocked)).toBe("stop");

    const interrupted = coord.syncAudioState({
      started: true,
      audioState: "interrupted",
      recording: false,
      statusText: "Playing...",
      hasError: false,
    });
    expect(coord.blocked).toBe(true);
    expect(interrupted).toEqual({ text: AUDIO_BLOCKED_STATUS, type: "normal" });
  });

  it("sequences evaluate tokens, withdraws active runs cleanly, and coordinates Back undo", () => {
    const coord = createPlaybackCoordinator();
    const external = new AbortController();
    const combined = combineAbortSignals(external.signal);
    expect(combined.signal.aborted).toBe(false);
    combined.over();
    external.abort();
    expect(combined.signal.aborted).toBe(false);

    const beforeSeq = coord.swapSeq;
    coord.playIntent = true;
    coord.by = "piece";
    const eval1 = coord.beginEval();
    expect(eval1.byPress).toBe(true);
    expect(eval1.who).toBe("piece");
    expect(eval1.brings).toBe(true);
    expect(coord.swapSeq).toBe(beforeSeq + 1);
    expect(coord.playIntent).toBe(false);
    expect(coord.by).toBe("hand");

    coord.withdraw();
    expect(eval1.signal.aborted).toBe(true);
    eval1.over();

    const eval2 = coord.beginEval();
    expect(eval2.signal.aborted).toBe(false);
    const fakePiece = { cps: 0.5 } as Piece;
    coord.noteArrived(fakePiece, 's("bd*4")', "model");
    expect(coord.finishEval(true, true, true)).toBe(true);
    expect(coord.claimReportOnce("stage")).toBe(true);
    expect(coord.claimReportOnce("stage")).toBe(false);
    expect(coord.claimReportOnce("speech")).toBe(true);
    expect(coord.claimReportOnce("speech")).toBe(false);
    eval2.over();

    coord.playing = true;
    expect(coord.readChanged('s("bd*4, hh*8")')).toEqual({ waits: true, back: true });
    expect(coord.ownLevel()).toBeUndefined();
    const revertUnheard = coord.takeUndo();
    expect(revertUnheard).toEqual({ to: 's("bd*4")', evaluate: false, own: true });

    coord.noteArrived(fakePiece, 's("cp*4")', "model");
    expect(coord.ownLevel()).toBe(false);
    const revertHeard = coord.takeUndo();
    expect(revertHeard).toEqual({ to: 's("bd*4")', evaluate: true, own: true });
    expect(coord.by).toBe("sign");
  });

  it("coordinates live recording vs offline Save-WAV state transitions independently", () => {
    const coord = createPlaybackCoordinator();

    expect(coord.decideRecord("video", false, false)).toEqual({
      text: VIDEO_SAVE_UNAVAILABLE_STATUS,
      type: "normal",
    });
    expect(coord.decideRecord("video", false, true)).toBe("start");
    expect(coord.decideRecord("audio", true, false)).toBe("stop");

    expect(coord.beginWav(false)).toBe(true);
    expect(coord.beginWav(true)).toBe(false);
    const saved = coord.completeWav(
      { cycles: 16, loop: 4, whole: null, left: ["sing"] },
      (m) => ({ what: `Saved ${m.cycles} bars`, loop: `only the loop, ${m.loop} bars` }),
    );
    expect(saved).toEqual({
      saving: "saved",
      saved: { what: "Saved 16 bars", loop: "only the loop, 4 bars" },
      status: { text: "saved, without sing", type: "normal" },
    });

    expect(coord.failWav("cancelled")).toEqual({
      text: "Save failed: cancelled",
      type: "error",
    });
    expect(coord.completeWav(null, () => ({ what: "", loop: "" }))).toEqual({
      saving: "",
      saved: null,
      status: null,
    });
  });

  it("shouldLogHumanEdit skips initial unchanged code and exact repeats, yet logs a revert to programmaticCode", () => {
    const initial = 's("mine*4")';
    const carried = `samples({ mine: 'data:audio/wav;base64,AAAA' });\n${initial}`;

    expect(shouldLogHumanEdit(initial, initial, "")).toBe(false);
    expect(shouldLogHumanEdit(`  ${initial}\n`, initial, "")).toBe(false);
    expect(shouldLogHumanEdit(carried, initial, "")).toBe(true);
    expect(shouldLogHumanEdit(carried, initial, carried)).toBe(false);
    // Deleting the carry line returns to the original programmaticCode — must still log!
    expect(shouldLogHumanEdit(initial, initial, carried)).toBe(true);
    // Repeating the reverted code does not log a duplicate.
    expect(shouldLogHumanEdit(initial, initial, initial)).toBe(false);
  });

  it("handles quantizedSwap bar scheduling and cancels waiting swaps on user edit, overtake, or caller cancel", async () => {
    const editor = { id: "ed" };
    let liveCode = 's("bd*4")';
    let running = false;
    let clockNow = { asked: 1.2, heard: 1.1, cps: 0.5 };
    let audible = 1.1;
    let reportText = "";
    const statuses: string[] = [];
    let evalImpl: (opts: { at?: () => number; signal: AbortSignal }) => Promise<{
      mistake: Problem | null;
      arrived: boolean;
    }> = async () => ({ mistake: null, arrived: true });

    const coord = createPlaybackCoordinator<{ id: string }>({
      started: () => running,
      setStatus: (text) => statuses.push(text),
      loadEditor: async () => editor,
      hasEngine: () => true,
      putCode: (_ed, code) => {
        liveCode = code;
      },
      commitSwap: () => {},
      clock: () => clockNow,
      cycle: () => audible,
      clearReport: () => {},
      lastReport: () => reportText,
      liveCode: () => liveCode,
      evaluate: (opts) => evalImpl(opts),
      pollMs: 50,
    });

    const stoppedRes = await coord.quantizedSwap('s("hh*4")', 4, () => null);
    expect(stoppedRes).toEqual({
      ok: true,
      cycle: null,
      report: "Loaded into the editor, but the player is stopped — it plays when the user taps Play.",
    });

    running = true;
    const queuedBoundaries: number[] = [];
    evalImpl = ({ at, signal }) =>
      new Promise((resolve) => {
        at?.();
        signal.addEventListener("abort", () => resolve({ mistake: null, arrived: false }), {
          once: true,
        });
      });

    const userEditSwap = coord.quantizedSwap('s("cp*4")', 4, () => null, {
      onQueued: (at) => queuedBoundaries.push(at),
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(queuedBoundaries).toEqual([4]);
    expect(statuses.at(-1)).toBe("the next one comes in at bar 5…");

    liveCode = 's("cp*4, bd")';
    coord.standDown();
    await expect(userEditSwap).resolves.toEqual({
      ok: false,
      cycle: null,
      error: "the code was edited before the bar; not swapped",
    });

    const overtakenSwap = coord.quantizedSwap('s("sd*4")', 4, () => null);
    await new Promise((r) => setTimeout(r, 0));
    coord.standDown();
    await expect(overtakenSwap).resolves.toEqual({
      ok: false,
      cycle: null,
      error: SWAP_REPLACED_ERROR,
    });

    vi.useFakeTimers();
    let closedReason: string | null = null;
    const closedSwap = coord.quantizedSwap('s("rim*4")', 4, () => closedReason);
    await vi.advanceTimersByTimeAsync(10);
    closedReason = "the player closed";
    await vi.advanceTimersByTimeAsync(60);
    await expect(closedSwap).resolves.toEqual({
      ok: false,
      cycle: null,
      error: "the player closed",
    });
    vi.useRealTimers();

    clockNow = { asked: 6.2, heard: 6.1, cps: 0.5 };
    audible = 8;
    reportText = "Strudel widget: playing";
    evalImpl = async ({ at }) => {
      at?.();
      return { mistake: null, arrived: true };
    };
    const arrivedSwap = await coord.quantizedSwap('s("hh*8")', 4, () => null);
    expect(arrivedSwap).toEqual({
      ok: true,
      cycle: 8,
      report: "Strudel widget: playing",
    });
  });
});
