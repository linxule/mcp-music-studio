import { vi } from "vitest";
import { App } from "@modelcontextprotocol/ext-apps";
import { AppBridge } from "@modelcontextprotocol/ext-apps/app-bridge";
import { InMemoryTransport } from "@modelcontextprotocol/client";
import { registerStudioAppTools } from "../../src/studio-app-tools";
import { studioSchemasFor } from "../../src/studio-schemas";
import {
  createStudioSession,
  type StudioCommand,
  type StudioMode,
  type StudioSnapshot,
  type StudioState,
  type StudioSwapHooks,
  type StudioSwapOutcome,
} from "../../src/studio-session";
import { createStage, type StageEnv } from "../../src/shared/stage-runtime";

export function createLocalStudio(
  code = 's("bd")',
  mode: StudioMode = "live",
  initialSettings?: Record<string, unknown>,
) {
  const state: StudioSnapshot = {
    args: { [mode === "live" ? "code" : "abcNotation"]: code },
    ...(initialSettings ? { settings: initialSettings } : {}),
    playback: "stopped",
    status: "Ready",
    error: null,
  };
  const apply = vi.fn(
    async (
      args: Record<string, unknown>,
      settings?: Record<string, unknown>,
      _isCancelled?: () => boolean,
      onCommit?: () => void,
    ) => {
      state.args = args;
      state.settings = settings;
      state.playback = "stopped";
      onCommit?.();
    },
  );
  const play = vi.fn(async (_isCancelled: () => boolean) => {
    state.playback = "playing";
  });
  const stop = vi.fn(() => {
    state.playback = "stopped";
  });
  const session = createStudioSession(
    { read: () => structuredClone(state), apply, play, stop },
    { mode, schemas: studioSchemasFor(mode) },
  );
  const dispatch = (command: StudioCommand) =>
    session({ instanceId: session.instanceId, ...command });
  return { state, apply, play, stop, dispatch, session };
}

export async function mountStudioApp(opts: {
  mode?: StudioMode;
  args?: Record<string, unknown>;
  settings?: Record<string, unknown>;
  playback?: StudioSnapshot["playback"];
  status?: string;
  error?: string | null;
  apply?: (
    state: StudioSnapshot,
    args: Record<string, unknown>,
    settings?: Record<string, unknown>,
    isCancelled?: () => boolean,
    onCommit?: () => void,
  ) => Promise<void>;
  play?: () => Promise<void>;
  swapAnswerMs?: number;
} = {}) {
  const mode = opts.mode ?? "live";
  const state: StudioSnapshot = {
    args:
      opts.args ??
      (mode === "live"
        ? { code: 's("bd")', title: "First" }
        : { abcNotation: "X:1\nK:C\nC", title: "First" }),
    ...(opts.settings ? { settings: opts.settings } : {}),
    playback: opts.playback ?? "stopped",
    status: opts.status ?? "Ready",
    error: opts.error ?? null,
  };
  const waiting: Array<{
    resolve: (o: StudioSwapOutcome) => void;
    reject: (e: Error) => void;
    isCancelled: () => boolean;
    quantize: number;
  }> = [];
  const swap = vi.fn(
    (
      code: string,
      quantize: number,
      isCancelled: () => boolean,
      hooks?: StudioSwapHooks,
    ) => {
      if (state.playback !== "playing") {
        return Promise.reject(
          new Error(
            "The player is stopped: swap-pattern changes a PLAYING pattern on the bar. Use set-pattern, then play-current-music.",
          ),
        );
      }
      hooks?.beforeLoad?.();
      state.args = { ...state.args, code };
      hooks?.onQueued?.(8, 6);
      return new Promise<StudioSwapOutcome>((resolve, reject) =>
        waiting.push({ resolve, reject, isCancelled, quantize }),
      );
    },
  );
  const apply = vi.fn(
    async (
      args: Record<string, unknown>,
      settings?: Record<string, unknown>,
      isCancelled?: () => boolean,
      onCommit?: () => void,
    ) => {
      if (opts.apply) {
        await opts.apply(state, args, settings, isCancelled, onCommit);
      } else {
        state.args = args;
        state.settings = settings;
        state.playback = "stopped";
        onCommit?.();
      }
    },
  );
  const play = vi.fn(async () => {
    if (opts.play) await opts.play();
    else state.playback = "playing";
  });
  const stop = vi.fn(() => {
    state.playback = "stopped";
  });
  const session = createStudioSession(
    {
      read: () => structuredClone(state),
      apply,
      play,
      stop,
      ...(mode === "live" ? { swap } : {}),
    },
    { mode, schemas: studioSchemasFor(mode), swapAnswerMs: opts.swapAnswerMs },
  );
  const app = new App(
    { name: "Test widget", version: "1" },
    { tools: { listChanged: true } },
    { autoResize: false },
  );
  registerStudioAppTools(app, session);
  const host = new AppBridge(null, { name: "Test host", version: "1" }, {});
  const [hostTransport, appTransport] = InMemoryTransport.createLinkedPair();
  await host.connect(hostTransport);
  await app.connect(appTransport);
  const dispose = async () => {
    session.dispose();
    await app.close();
    await host.close();
  };
  const read = async () =>
    (await host.callTool({ name: "get-studio-state", arguments: {} }))
      .structuredContent as unknown as StudioState;
  const call = (name: string, args: Record<string, unknown>) =>
    host.callTool({ name, arguments: args });
  const releaseSwap = (cycle = 8) => {
    const next = waiting.shift()!;
    next.resolve(
      next.isCancelled()
        ? {
            ok: false,
            cycle: null,
            error: "replaced before it played by a newer edit, swap, play, undo or stop",
          }
        : { ok: true, cycle },
    );
  };
  return {
    state,
    session,
    app,
    host,
    read,
    call,
    apply,
    play,
    stop,
    swap,
    waiting,
    releaseSwap,
    dispose,
  };
}

export function fakeExtApp(hostName: string, caps: { message?: object } = { message: {} }) {
  let connected = false;
  const sendMessage = vi.fn(async (_m: unknown) => ({}));
  const app = {
    getHostVersion: () => (connected ? { name: hostName, version: "1" } : undefined),
    getHostCapabilities: () => (connected ? caps : undefined),
    connect: async () => {
      connected = true;
    },
    sendMessage,
    updateModelContext: vi.fn(async () => ({})),
  };
  return { app: app as unknown as App & typeof app, sendMessage };
}

export function createStageHarness(overrides: Partial<StageEnv> = {}) {
  const frames = new Map<number, (ms: number) => void>();
  let nextId = 1;
  let ms = 0;
  let clock = 1000;
  let cycleValue: number | null = 2;
  let playing = true;
  let deliverTap: ((x: number, y: number) => void) | null = null;
  const errors: Array<[string, unknown]> = [];
  const changes: Array<{ name: string; by: string; text: string; cycle: number | null }> = [];
  const taps: Array<{ changedState: boolean | undefined }> = [];
  const order: string[] = [];
  const stateChanged = vi.fn();
  const requestStage = vi.fn();
  const env: StageEnv = {
    audibleCycle: () => cycleValue,
    isPlaying: () => playing,
    requestFrame: (cb) => {
      const id = nextId++;
      frames.set(id, cb);
      return id;
    },
    cancelFrame: (id) => void frames.delete(id),
    listenTaps: (deliver) => {
      deliverTap = deliver;
      return () => {
        deliverTap = null;
      };
    },
    reportError: (api, err) => void errors.push([api, err]),
    now: () => clock,
    observeRemembered: (c) => {
      order.push("remembered");
      changes.push(c);
    },
    observeRememberedState: stateChanged,
    observeTap: (_t, info) => {
      order.push("tap");
      taps.push({ changedState: info?.changedState });
    },
    requestStage,
    ...overrides,
  };
  const stage = createStage(env);
  const g = stage.globals as any;
  return {
    stage,
    g,
    errors,
    changes,
    taps,
    order,
    stateChanged,
    requestStage,
    run(piece: () => void, options?: { deferState?: boolean }) {
      const token = stage.begin();
      piece();
      stage.commit(token, options);
      return token;
    },
    frame(cycle?: number | null, stepMs = 16) {
      if (cycle !== undefined) cycleValue = cycle;
      ms += stepMs;
      const pending = [...frames.values()];
      frames.clear();
      for (const cb of pending) cb(ms);
    },
    framesQueued: () => frames.size,
    tap: (x = 0.5, y = 0.5) => deliverTap?.(x, y),
    listening: () => deliverTap !== null,
    setPlaying: (p: boolean) => {
      playing = p;
    },
    tick: (n: number) => {
      clock += n;
    },
    json: (name: string) => stage.remembered().find((e) => e.name === name)?.json,
  };
}
