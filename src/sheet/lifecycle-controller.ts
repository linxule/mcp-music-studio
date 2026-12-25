/**
 * @file Pure, DOM-free lifecycle, host-context, frame-sizing, and setting-override
 * controller for the sheet music widget (`src/mcp-app.ts`).
 *
 * Owns tool-input generation tokens (`intent`), `viewUUID` autoplay claiming and
 * cancel abandonment, partial-streaming draft salvage (`ontoolinputpartial` /
 * `ontoolcancelled`), host context & display-mode sizing plans, and setting
 * overrides (`instrument`, `style`, `tempo`, `swing`, `drumIntro`, `transpose`,
 * `soundFont`, per-voice instruments, and per-piece Stage visibility memory).
 */
import {
  INLINE_CAP,
  resolveFrameSize,
  type FrameSize,
  type HostSizing,
  type InlineCap,
  type SafeAreaInsets,
} from "../frame-size.js";
import {
  DEFAULT_SOUNDFONT,
  INSTRUMENTS,
  instrumentNamed,
  isSoundFontName,
  isStyleName,
  prepareToolInput,
  type MusicToolInput,
  type SoundFontName,
} from "../music-logic.js";
import type { Wishes } from "../score/arrange.js";
import { transposed } from "../score/source.js";
import {
  AutoplayMemory,
  ViewIdChannel,
  browserStorage,
  claimAutoplay,
  fnv1a,
  toolCallKey,
  viewIdOf,
  type KeyValueStore,
} from "../view-memory.js";
import type { WidgetDisplayMode } from "../widget-host.js";

/** The pieces whose band was put away. */
export const WITHOUT_BAND_KEY = "music-studio-without-band";
export const MOST_REMEMBERED = 100;
/** In a frame lower than this there is no room for a band over the music. */
export const LOWEST_FOR_A_BAND = 340;
/** Partial ABC can be engraved as a draft once its `K:` header line has closed. */
export const HAS_KEY_HEADER = /^\s*K:.+\n/m;

export type SheetWishes = Wishes & { instrument: number };

export interface HostCapabilitiesState {
  download: boolean;
  message: boolean;
  context: boolean;
}

export interface HostContextSlice extends HostSizing {
  displayMode?: WidgetDisplayMode;
  availableDisplayModes?: readonly string[];
  safeAreaInsets?: SafeAreaInsets;
  toolInfo?: { id?: unknown };
}

export interface FrameLayoutPlan {
  size: FrameSize;
  short: boolean;
  fullscreen: boolean;
  displayMode: WidgetDisplayMode;
}

export interface HostContextUpdatePlan {
  displayMode: WidgetDisplayMode;
  offerWindow?: boolean;
  safeAreaInsets: SafeAreaInsets | null;
  needsRefit: boolean;
}

export interface DisplayModeCommitResult {
  displayMode: WidgetDisplayMode;
  changed: boolean;
  statusMessage: string | null;
}

export type PreparedSheetInput =
  | {
      ok: true;
      mine: number;
      abc: string;
      style: string;
      pieceKey: string;
      stageVisible: boolean;
      wishes: SheetWishes;
    }
  | {
      ok: false;
      mine: number;
      style: string;
      error: string;
      wishes: SheetWishes;
    };

export interface PartialInputDecision {
  startedWriting: boolean;
  writingIntent: number;
  titleChanged: boolean;
  abc: string | null;
  readyToDraft: boolean;
}

export interface CancelToolDecision {
  salvagedArgs: Record<string, unknown> | null;
  message: string;
}

export interface SheetLifecycleOptions {
  storage?: () => KeyValueStore | null;
  inlineCap?: InlineCap;
  lowestForBand?: number;
  initialDisplayMode?: WidgetDisplayMode;
}

export interface SheetLifecycleController {
  readonly intent: number;
  readonly writing: number;
  readonly draft: Readonly<Record<string, unknown>>;
  readonly disposed: boolean;
  readonly toolTitle: string | null;
  readonly wishes: SheetWishes;
  readonly soundFont: SoundFontName;
  readonly pieceKey: string;
  readonly displayMode: WidgetDisplayMode;
  readonly capabilities: Readonly<HostCapabilitiesState>;

  beginIntent(): number;
  isCurrent(mine: number): boolean;
  canAutoplay(mine: number, pressesBefore: number, pressesNow: number): boolean;
  onToolResult(result: unknown): void;
  claimInput(toolId: unknown, args: Record<string, unknown>, waitMs?: number): Promise<boolean>;
  permitForInput(toolId: unknown, args: Record<string, unknown>, waitMs?: number): Promise<boolean> | null;
  prepareInput(args: Record<string, unknown>, overrides?: Pick<Wishes, "override" | "chosen">): PreparedSheetInput;
  onPartialInput(args: Record<string, unknown>, currentSource: string): PartialInputDecision;
  cancelTool(reason: string | undefined, currentSource: string): CancelToolDecision;
  teardown(): void;
  clearToolTitle(): void;
  titleFor(scoreTitle: string | undefined): string;
  setStyle(value: string): SheetWishes;
  assignVoiceInstruments(voices: readonly string[], firstVoiceId: string | undefined, program: number): SheetWishes;
  beginSoundFontChange(name: string): { valid: false } | { valid: true; next: SoundFontName; previous: SoundFontName };
  canCommitSoundFont(name: SoundFontName): boolean;
  revertSoundFont(name: SoundFontName, previous: SoundFontName): boolean;
  withoutBand(): string[];
  rememberBandVisible(visible: boolean, key?: string): void;
  setDisplayMode(mode: WidgetDisplayMode): void;
  nextDisplayMode(): "inline" | "fullscreen";
  commitDisplayMode(wanted: "inline" | "fullscreen", grantedMode?: WidgetDisplayMode): DisplayModeCommitResult;
  computeFrameLayout(hostContext: HostSizing | undefined, screenHeight: number | undefined, viewportHeight: number): FrameLayoutPlan;
  applyHostContext(context: HostContextSlice): HostContextUpdatePlan;
  applyHostCapabilities(can?: { downloadFile?: unknown; message?: unknown; updateModelContext?: unknown } | null): {
    capabilities: Readonly<HostCapabilitiesState>;
    offer: { files: boolean; chat: boolean };
  };
  studioArgs(abcNotation: string): {
    abcNotation: string;
    title: string;
    instrument: string;
    style?: string;
    swing: number;
    drumIntro: number;
  };
  studioSettings(extra: { room: boolean; rate: number; loop: boolean }): {
    soundFont: SoundFontName;
    room: boolean;
    instrumentOverride: boolean;
    warp: number;
    loop: boolean;
    instruments?: Record<string, string>;
  };
}

/** Which serif to take for letters that ours does not have. */
export function scriptForAbc(abc: string): "" | "ja" | "ko" {
  return /[\u3040-\u30ff]/.test(abc) ? "ja" : /[\uac00-\ud7a3]/.test(abc) ? "ko" : "";
}

/** A tempo of its own replaces the listener's warp. */
export function resolveStudioRate(
  args: Record<string, unknown>,
  settings?: Record<string, unknown>,
): number {
  return typeof args.tempo === "number" ? 1 : Number(settings?.warp ?? 100) / 100;
}

/** Parse studio review/apply `settings` into `Wishes` overrides (`override` + per-voice `chosen`). */
export function parseStudioWishOverrides(
  settings?: Record<string, unknown>,
): Pick<Wishes, "override" | "chosen"> {
  const raw = settings?.instruments;
  const entries =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? Object.entries(raw as Record<string, string>).map(
          ([id, name]) => [id, INSTRUMENTS[name] ?? 0] as const,
        )
      : [];
  return {
    override: settings?.instrumentOverride === true,
    ...(entries.length ? { chosen: Object.fromEntries(entries) } : {}),
  };
}

export function createSheetLifecycleController(
  options: SheetLifecycleOptions = {},
): SheetLifecycleController {
  const storage = options.storage ?? browserStorage;
  const inlineCap = options.inlineCap ?? INLINE_CAP;
  const lowestForBand = options.lowestForBand ?? LOWEST_FOR_A_BAND;
  const autoplayMemory = new AutoplayMemory(storage);
  const viewIds = new ViewIdChannel();

  let intent = 0;
  let writing = -1;
  let draft: Record<string, unknown> = {};
  let disposed = false;
  let toolTitle: string | null = null;
  let wishes: SheetWishes = { instrument: 0 };
  let soundFont: SoundFontName = DEFAULT_SOUNDFONT;
  let pieceKey = "";
  let displayMode: WidgetDisplayMode = options.initialDisplayMode ?? "inline";
  let capabilities: HostCapabilitiesState = {
    download: false,
    message: false,
    context: false,
  };

  const isCurrent = (mine: number): boolean => mine === intent && !disposed;

  const withoutBand = (): string[] => {
    try {
      const kept: unknown = JSON.parse(storage()?.getItem(WITHOUT_BAND_KEY) ?? "[]");
      return Array.isArray(kept)
        ? kept.filter((item): item is string => typeof item === "string")
        : [];
    } catch {
      return [];
    }
  };

  const claimInput = (
    toolId: unknown,
    args: Record<string, unknown>,
    waitMs?: number,
  ): Promise<boolean> =>
    claimAutoplay(autoplayMemory, toolCallKey(toolId, args), viewIds.take(), waitMs);

  const canCommitSoundFont = (name: SoundFontName): boolean =>
    soundFont === name && !disposed;

  return {
    get intent() { return intent; },
    get writing() { return writing; },
    get draft() { return draft; },
    get disposed() { return disposed; },
    get toolTitle() { return toolTitle; },
    get wishes() { return wishes; },
    get soundFont() { return soundFont; },
    get pieceKey() { return pieceKey; },
    get displayMode() { return displayMode; },
    get capabilities() { return capabilities; },

    beginIntent: () => ++intent,
    isCurrent,
    canAutoplay: (mine, pressesBefore, pressesNow) =>
      isCurrent(mine) && pressesNow === pressesBefore,

    onToolResult(result) {
      viewIds.put(viewIdOf(result));
    },

    claimInput,

    permitForInput(toolId, args, waitMs) {
      const permit = claimInput(toolId, args, waitMs);
      return args.autoplay === false ? null : permit;
    },

    prepareInput(args, { override = false, chosen: given } = {}) {
      const mine = ++intent;
      const input = prepareToolInput(args as MusicToolInput);
      toolTitle = (typeof args.title === "string" && args.title.trim()) || null;
      wishes = {
        instrument: INSTRUMENTS[input.instrument] ?? 0,
        override,
        ...(given ? { chosen: given } : {}),
        ...(isStyleName(input.style) ? { style: input.style } : {}),
        ...(input.swing ? { swing: input.swing } : {}),
        ...(input.countIn ? { countIn: input.countIn } : {}),
      };
      if (!input.abcNotation) {
        return {
          ok: false,
          mine,
          style: input.style,
          error: "No ABC notation provided",
          wishes,
        };
      }
      const abc = transposed(input.abcNotation, input.transpose);
      pieceKey = fnv1a(input.abcNotation);
      return {
        ok: true,
        mine,
        abc,
        style: input.style,
        pieceKey,
        stageVisible: !withoutBand().includes(pieceKey),
        wishes,
      };
    },

    onPartialInput(args, currentSource) {
      draft = args;
      let startedWriting = false;
      if (writing !== intent) {
        toolTitle = null;
        writing = ++intent;
        startedWriting = true;
      }
      let titleChanged = false;
      if (typeof args.title === "string" && args.title.trim()) {
        toolTitle = args.title.trim();
        titleChanged = true;
      }
      const rawAbc = args.abcNotation;
      const abc = typeof rawAbc === "string" && rawAbc !== currentSource ? rawAbc : null;
      return {
        startedWriting,
        writingIntent: writing,
        titleChanged,
        abc,
        readyToDraft: abc !== null && HAS_KEY_HEADER.test(abc),
      };
    },

    cancelTool(reason, currentSource) {
      const written = writing === intent && HAS_KEY_HEADER.test(currentSource);
      const salvagedArgs = written ? { ...draft, abcNotation: currentSource } : null;
      intent++;
      viewIds.abandon();
      return {
        salvagedArgs,
        message: `Composition cancelled${reason ? ` (${reason})` : ""}.`,
      };
    },

    teardown() {
      intent++;
      disposed = true;
      viewIds.abandon();
    },

    clearToolTitle() {
      toolTitle = null;
    },

    titleFor: (scoreTitle) => toolTitle ?? scoreTitle ?? "",

    setStyle(value) {
      const { style: _, ...rest } = wishes;
      wishes = isStyleName(value) ? { ...rest, style: value } : rest;
      return wishes;
    },

    assignVoiceInstruments(voices, firstVoiceId, program) {
      for (const id of voices) {
        wishes =
          id === firstVoiceId
            ? { ...wishes, instrument: program, override: true }
            : { ...wishes, chosen: { ...wishes.chosen, [id]: program } };
      }
      return wishes;
    },

    beginSoundFontChange(name) {
      if (!isSoundFontName(name)) return { valid: false };
      const previous = soundFont;
      soundFont = name;
      return { valid: true, next: name, previous };
    },

    canCommitSoundFont,

    revertSoundFont(name, previous) {
      if (!canCommitSoundFont(name)) return false;
      soundFont = previous;
      return true;
    },

    withoutBand,

    rememberBandVisible(visible, key = pieceKey) {
      const others = withoutBand().filter((k) => k !== key);
      const next = visible ? others : [...others, key].slice(-MOST_REMEMBERED);
      try {
        storage()?.setItem(WITHOUT_BAND_KEY, JSON.stringify(next));
      } catch {
        /* preference is just not remembered */
      }
    },

    setDisplayMode(mode) {
      displayMode = mode;
    },

    nextDisplayMode: () => (displayMode === "fullscreen" ? "inline" : "fullscreen"),

    commitDisplayMode(wanted, grantedMode) {
      displayMode = grantedMode ?? displayMode;
      const changed = displayMode === wanted;
      return {
        displayMode,
        changed,
        statusMessage: changed ? null : "This host kept the layout as it was",
      };
    },

    computeFrameLayout(hostContext, screenHeight, viewportHeight) {
      const size = resolveFrameSize(
        { ...hostContext, displayMode },
        screenHeight,
        inlineCap,
      );
      const effectiveHeight =
        size.mode === "flow" ? size.maxHeight : (size.height ?? viewportHeight);
      return {
        size,
        short: effectiveHeight < lowestForBand,
        fullscreen: displayMode === "fullscreen",
        displayMode,
      };
    },

    applyHostContext(context) {
      if (context.displayMode) displayMode = context.displayMode;
      const offerWindow = context.availableDisplayModes
        ? context.availableDisplayModes.includes("fullscreen")
        : undefined;
      return {
        displayMode,
        ...(offerWindow !== undefined ? { offerWindow } : {}),
        safeAreaInsets: context.safeAreaInsets ?? null,
        needsRefit: Boolean(context.displayMode || context.containerDimensions),
      };
    },

    applyHostCapabilities(can) {
      capabilities = {
        download: Boolean(can?.downloadFile),
        message: Boolean(can?.message),
        context: Boolean(can?.updateModelContext),
      };
      return {
        capabilities,
        offer: {
          files: capabilities.download,
          chat: capabilities.message,
        },
      };
    },

    studioArgs: (abcNotation) => ({
      abcNotation,
      title: toolTitle ?? "",
      instrument: instrumentNamed(wishes.instrument),
      ...(wishes.style ? { style: wishes.style } : {}),
      swing: wishes.swing ?? 0,
      drumIntro: wishes.countIn ?? 0,
    }),

    studioSettings: (extra) => ({
      soundFont,
      room: extra.room,
      instrumentOverride: wishes.override ?? false,
      warp: extra.rate * 100,
      loop: extra.loop,
      ...(wishes.chosen
        ? {
            instruments: Object.fromEntries(
              Object.entries(wishes.chosen).map(([id, program]) => [
                id,
                instrumentNamed(program),
              ]),
            ),
          }
        : {}),
    }),
  };
}
