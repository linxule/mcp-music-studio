import { sanitizeFileStem } from "../bytes-to-base64";
import { beatsOf, readsQuietly, writtenBeats } from "../pattern/look";
import { DEFAULT_SHARE_ORIGIN } from "../shared/share-url";
import { injectTempo, type LeftTempo } from "../shared/tempo";
import { applyVisualPreset, stillShows } from "../shared/visual-presets";
import {
  AutoplayMemory,
  VIEW_ID_WAIT_MS,
  ViewIdChannel,
  claimAutoplay,
  toolCallKey,
  viewIdOf,
  type KeyValueStore,
} from "../view-memory";
import type { StatusType } from "./state";

export interface LifecycleEditor {
  evaluate(play?: boolean): Promise<unknown>;
  stop(): void;
}

export interface SessionDescriptor {
  id: string;
  origin: string;
  rev: number;
}

export type EarlyPress = { trusted: boolean } | "taken back" | null;

export interface PreparedPattern {
  code: string;
  leftTempo: LeftTempo | null;
  skipped: boolean;
  beats: number | null;
}

export function preparePatternInput(
  rawCode: string,
  options: { bpm?: number; visuals?: unknown; prefersReducedMotion?: boolean } = {},
): PreparedPattern {
  let code = rawCode;
  let nextLeft: LeftTempo | null = null;
  if (options.bpm) {
    const tempo = injectTempo(code, options.bpm);
    code = tempo.code;
    nextLeft = tempo.left;
  }
  const reduced = options.prefersReducedMotion === true;
  const skipped =
    reduced && typeof options.visuals === "string" && options.visuals.startsWith("hydra-");
  code = applyVisualPreset(code, options.visuals, { allowHydra: !reduced });
  const leftTempo = nextLeft && { ...nextLeft, code };
  const beats = nextLeft ? beatsOf(nextLeft.cps) : writtenBeats(code);
  return { code, leftTempo, skipped, beats };
}

/**
 * Whether running `code` should be logged as a human edit in a live session.
 * Skips unchanged initial/programmatic code (`lastLoggedEdit === ""`) and exact
 * repeats of the previous edit, while still logging a revert back to the original
 * programmatic code (e.g. deleting a carried sound line).
 */
export function shouldLogHumanEdit(
  code: string,
  programmaticCode: string,
  lastLoggedEdit: string,
): boolean {
  if (code === lastLoggedEdit) return false;
  if (!lastLoggedEdit && code.trim() === programmaticCode.trim()) return false;
  return true;
}

const LIVE_SESSION_TEXT_RE = /Live session: ([a-z2-7]{16})\./;

export function extractSessionFromResult(
  result: unknown,
  defaultOrigin = DEFAULT_SHARE_ORIGIN,
): SessionDescriptor | null {
  const rec = result as {
    _meta?: { session?: { id?: unknown; origin?: unknown; rev?: unknown } };
    content?: ReadonlyArray<{ type?: unknown; text?: unknown }>;
  } | null;
  const meta = rec?._meta?.session;
  if (meta && typeof meta.id === "string" && typeof meta.origin === "string") {
    return {
      id: meta.id,
      origin: meta.origin,
      rev: typeof meta.rev === "number" ? meta.rev : 0,
    };
  }
  const text = (rec?.content ?? [])
    .map((block) => (block?.type === "text" && typeof block.text === "string" ? block.text : ""))
    .join("\n");
  const named = LIVE_SESSION_TEXT_RE.exec(text);
  return named ? { id: named[1]!, origin: defaultOrigin, rev: 0 } : null;
}

export interface RenderPatternOptions {
  permit?: Promise<boolean>;
  canReplace?: () => boolean;
  onCommit?: () => void;
}

export interface LifecycleHost<TEditor extends LifecycleEditor = LifecycleEditor> {
  store?: () => KeyValueStore | null;
  viewIdWaitMs?: number;
  defaultOrigin?: string;
  loadEditor(): Promise<TEditor>;
  getEditor(): TEditor | null;
  liveCode?(): string;
  putCode(editor: TEditor, code: string): void;
  setStatus(text: string, type?: StatusType): void;
  setStarting?(on: boolean): void;
  pressPlay?(trusted: boolean): Promise<void>;
  withdraw?(): void;
  onTitle?(title: string): void;
  onTheme?(theme: string | undefined): void;
  applyTheme?(code?: string): void;
  onPartial?(): void;
  commitSource?(sentCode: string, prepared: PreparedPattern): void;
  commitCode?(initialBeats: number | null): void;
  cancelStop?(emptyCode: boolean): void;
  bootError?(message: string, retry: () => void): void;
  reducedMotion?(): boolean;
  canMessage?(): boolean;
}

export interface LifecycleController {
  generation: number;
  code: string;
  programmaticCode: string;
  partialCode: string;
  title: string;
  leftTempo: LeftTempo | null;
  playPresses: number;
  earlyPress: EarlyPress;
  overtake(): number;
  setTitle(title: unknown): string;
  fileStem(): string;
  sessionCode(liveCode: string, incomingCode: string): string;
  notePlayPress(): number;
  pressBeforeReady(trusted: boolean, currentlyStarting: boolean): boolean;
  onToolResult(result: unknown): { viewId: string | undefined; session: SessionDescriptor | null };
  onToolInput(args: Record<string, unknown> | undefined, toolCallId?: unknown): Promise<void>;
  onToolPartial(args: Record<string, unknown> | undefined): boolean;
  onToolCancelled(params?: { reason?: string }): string;
  clearPattern(args: { title?: unknown; theme?: unknown }): void;
  teardown(): void;
  renderPattern(args: Record<string, unknown>, options?: RenderPatternOptions): Promise<void>;
}

export function createLifecycleController<TEditor extends LifecycleEditor = LifecycleEditor>(
  host: LifecycleHost<TEditor>,
): LifecycleController {
  const {
    store = () => null,
    viewIdWaitMs = VIEW_ID_WAIT_MS,
    defaultOrigin = DEFAULT_SHARE_ORIGIN,
    loadEditor,
    getEditor,
    liveCode,
    putCode,
    setStatus,
    setStarting,
    pressPlay,
    withdraw,
    onTitle,
    onTheme,
    applyTheme,
    onPartial,
    commitSource,
    commitCode,
    cancelStop,
    bootError,
    reducedMotion,
    canMessage,
  } = host;

  const autoplayMemory = new AutoplayMemory(store);
  const viewIds = new ViewIdChannel();
  let picture: unknown;
  let boot: Promise<void> | null = null;

  const overtake = (): number => {
    withdraw?.();
    return ++ctrl.generation;
  };

  const setTitle = (value: unknown): string => {
    ctrl.title = typeof value === "string" ? value.trim() : "";
    onTitle?.(ctrl.title);
    return ctrl.title;
  };

  const fileStem = (): string => sanitizeFileStem(ctrl.title, "strudel-recording");

  const sessionCode = (currentLive: string, incoming: string): string => {
    if (!stillShows(currentLive, picture)) picture = undefined;
    return applyVisualPreset(incoming, picture, {
      allowHydra: !(reducedMotion?.() ?? false),
    });
  };

  const notePlayPress = (): number => {
    ctrl.earlyPress = null;
    return ++ctrl.playPresses;
  };

  const pressBeforeReady = (trusted: boolean, startingNow: boolean): boolean => {
    ctrl.earlyPress = startingNow ? "taken back" : { trusted };
    const next = !startingNow;
    setStarting?.(next);
    setStatus("loading Strudel…");
    return next;
  };

  const onToolResult = (result: unknown) => {
    const viewId = viewIdOf(result);
    viewIds.put(viewId);
    return { viewId, session: extractSessionFromResult(result, defaultOrigin) };
  };

  const startStreamingBoot = (): Promise<void> => {
    if (boot) return boot;
    const gen = ctrl.generation;
    boot = (async () => {
      try {
        const editor = await loadEditor();
        if (gen !== ctrl.generation) return;
        if (ctrl.partialCode) putCode(editor, ctrl.partialCode);
      } catch {
        boot = null;
      }
    })();
    return boot;
  };

  const onToolPartial = (args: Record<string, unknown> | undefined): boolean => {
    const incoming = args?.code;
    if (typeof incoming !== "string" || incoming.length === 0) return false;
    onPartial?.();
    setStatus("being written…");
    if (typeof args?.title === "string") setTitle(args.title);
    if (typeof args?.theme === "string") onTheme?.(args.theme);
    ctrl.partialCode = incoming;
    const editor = getEditor();
    if (editor) {
      putCode(editor, incoming);
      return true;
    }
    void startStreamingBoot();
    return true;
  };

  const onToolCancelled = (params?: { reason?: string }): string => {
    overtake();
    viewIds.abandon();
    ctrl.partialCode = "";
    boot = null;
    getEditor()?.stop();
    cancelStop?.(!(liveCode?.() ?? ctrl.code));
    const status = `Generation cancelled${params?.reason ? ` (${params.reason})` : ""}.`;
    setStatus(status, "normal");
    return status;
  };

  const clearPattern = (args: { title?: unknown; theme?: unknown }): void => {
    overtake();
    ctrl.code = "";
    ctrl.leftTempo = null;
    ctrl.partialCode = "";
    onTheme?.(typeof args.theme === "string" ? args.theme : undefined);
    setTitle(args.title);
  };

  const teardown = (): void => {
    overtake();
    ctrl.partialCode = "";
    boot = null;
    ctrl.earlyPress = null;
  };

  const renderPattern = async (
    args: Record<string, unknown>,
    options: RenderPatternOptions = {},
  ): Promise<void> => {
    const rawCode = args.code as string | undefined;
    if (!rawCode) return;

    const { permit, canReplace, onCommit } = options;
    const gen = overtake();
    const pressesAtStart = ctrl.playPresses;
    const superseded = () => gen !== ctrl.generation;

    const bpm = args.bpm as number | undefined;
    const autoplay = args.autoplay as boolean | undefined;
    const applyMeta = () => {
      onTheme?.(typeof args.theme === "string" ? args.theme : undefined);
      setTitle(args.title);
    };
    if (!canReplace) applyMeta();

    try {
      setStatus("loading Strudel…");
      if (boot) {
        await boot.catch(() => {});
        if (superseded()) return;
      }

      const prepared = preparePatternInput(rawCode, {
        bpm,
        visuals: args.visuals,
        prefersReducedMotion: reducedMotion?.() ?? false,
      });

      const applySource = () => {
        ctrl.leftTempo = prepared.leftTempo;
        picture = args.visuals;
        ctrl.code = prepared.code;
        ctrl.partialCode = "";
        commitSource?.(rawCode, prepared);
      };

      if (!canReplace) applySource();

      setStatus("Initializing...");
      const editor = await loadEditor();
      if (superseded()) return;

      if (canReplace && !canReplace()) {
        setStatus(
          "The editor changed while loading. Read the current session before editing again.",
          "error",
        );
        return;
      }

      if (canReplace) {
        applyMeta();
        applySource();
        applyTheme?.();
      }

      putCode(editor, prepared.code);
      ctrl.programmaticCode = prepared.code;
      commitCode?.(prepared.beats);
      onCommit?.();

      const mayAutoplay = autoplay !== false && (permit ? await permit : true);
      if (superseded() || ctrl.playPresses !== pressesAtStart) return;

      const early = ctrl.earlyPress;
      ctrl.earlyPress = null;
      if (early && early !== "taken back") {
        setStarting?.(false);
        await pressPlay?.(early.trusted);
      } else if (mayAutoplay && !early) {
        setStatus("Evaluating...");
        await editor.evaluate(true);
      } else {
        setStatus("Ready", "normal");
        if ((canMessage?.() ?? false) && readsQuietly(prepared.code)) {
          await editor.evaluate(false);
        }
      }
    } catch (err) {
      if (superseded()) return;
      const { message } = err as Error;
      setStatus(`Error: ${message}`, "error");
      if (!getEditor()) bootError?.(message, () => void renderPattern(args, options));
    }
  };

  const onToolInput = (
    args: Record<string, unknown> | undefined,
    toolCallId?: unknown,
  ): Promise<void> => {
    const safeArgs = args ?? {};
    const permit = claimAutoplay(
      autoplayMemory,
      toolCallKey(toolCallId, safeArgs),
      viewIds.take(),
      viewIdWaitMs,
    );
    return renderPattern(safeArgs, { permit });
  };

  const ctrl: LifecycleController = {
    generation: 0,
    code: "",
    programmaticCode: "",
    partialCode: "",
    title: "",
    leftTempo: null,
    playPresses: 0,
    earlyPress: null,
    overtake,
    setTitle,
    fileStem,
    sessionCode,
    notePlayPress,
    pressBeforeReady,
    onToolResult,
    onToolInput,
    onToolPartial,
    onToolCancelled,
    clearPattern,
    teardown,
    renderPattern,
  };

  return ctrl;
}
