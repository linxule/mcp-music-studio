import type { McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import {
  INLINE_CAP,
  resolveFrameSize,
  type FrameSize,
  type HostSizing,
  type InlineCap,
  type SafeAreaInsets,
} from "../frame-size";
import { drawsByHand, themeFor } from "../pattern/look";
import type { WidgetDisplayMode } from "../widget-host";
import type { StatusType } from "./state";

export const SUPPORTED_DISPLAY_MODES = ["inline", "fullscreen"] as const;
export const NARROW_STAGE_PX = 520;
export const NO_ROOM_FOR_MORE_STATUS = "this app has no room for more";
export const KEPT_DISPLAY_MODE_STATUS = "this app kept it as it is";

export interface CompactStageInput {
  width: number;
  platform?: string;
  coarsePointer?: boolean;
  screenShortSide?: number;
}

export function isCompactStage(input: CompactStageInput): boolean {
  if (input.width < NARROW_STAGE_PX) return true;
  if (input.platform === "mobile") return true;
  return (
    input.coarsePointer === true &&
    typeof input.screenShortSide === "number" &&
    input.screenShortSide < NARROW_STAGE_PX
  );
}

export interface EditorThemeChoice {
  wanted: string;
  explicitTheme: boolean;
  ownGround: boolean;
}

export function resolveEditorTheme(options: {
  code: string;
  hostDark: boolean;
  pendingTheme?: string;
}): EditorThemeChoice {
  const explicitTheme = Boolean(options.pendingTheme);
  const wanted = options.pendingTheme || themeFor(options.code, options.hostDark);
  const ownGround = explicitTheme || drawsByHand(options.code);
  return { wanted, explicitTheme, ownGround };
}

export function normalizeSafeAreaInsets(insets: SafeAreaInsets): SafeAreaInsets {
  const clamp = (v: number) => (Number.isFinite(v) ? Math.max(0, v) : 0);
  return {
    top: clamp(insets.top),
    right: clamp(insets.right),
    bottom: clamp(insets.bottom),
    left: clamp(insets.left),
  };
}

export function safeAreaCssVars(
  insets: SafeAreaInsets,
): Record<"--safe-top" | "--safe-right" | "--safe-bottom" | "--safe-left", string> {
  const norm = normalizeSafeAreaInsets(insets);
  return {
    "--safe-top": `${norm.top}px`,
    "--safe-right": `${norm.right}px`,
    "--safe-bottom": `${norm.bottom}px`,
    "--safe-left": `${norm.left}px`,
  };
}

export interface DisplayHost {
  requestMode(mode: WidgetDisplayMode): Promise<{ mode?: WidgetDisplayMode } | undefined>;
  hostContext?(): McpUiHostContext | undefined;
  screenHeight?(): number | undefined;
  inlineCap?: InlineCap;
  hostDark?(): boolean;
  themeDark?(): boolean;
  hasEditor?(): boolean;
  setTheme?(theme: string): void;
  themeSurface?(explicitTheme: boolean, darkTheme: boolean, ownGround: boolean): void;
  setCompact?(compact: boolean): void;
  hostThemeVars?(ctx: McpUiHostContext): void;
  safeInsets?(insets: SafeAreaInsets): void;
  onFrameSize?(size: FrameSize): void;
  onFullscreen?(fullscreen: boolean): void;
  onResized?(): void;
  metrics?(): { coarsePointer?: boolean; screenShortSide?: number };
  setStatus(text: string, type?: StatusType): void;
}

export interface DisplayController {
  mode: WidgetDisplayMode;
  availableModes: readonly string[] | null;
  currentTheme: string | null;
  pendingTheme: string | undefined;
  syncFrameSize(): FrameSize;
  toggleDisplayMode(): Promise<WidgetDisplayMode>;
  onHostContextChanged(ctx: McpUiHostContext): void;
  applyEditorTheme(code?: string): string;
  syncEditorToWidth(width: number): boolean | null;
}

export function createDisplayController(host: DisplayHost): DisplayController {
  const {
    requestMode,
    hostContext,
    screenHeight,
    inlineCap = INLINE_CAP,
    hostDark,
    themeDark,
    hasEditor,
    setTheme,
    themeSurface,
    setCompact,
    hostThemeVars,
    safeInsets,
    onFrameSize,
    onFullscreen,
    onResized,
    metrics,
    setStatus,
  } = host;

  let editorCode = "";
  let editorCompact: boolean | null = null;
  let lastDims: HostSizing["containerDimensions"];
  let lastPlatform: string | undefined;

  const syncFullscreen = () => onFullscreen?.(ctrl.mode === "fullscreen");

  const syncFrameSize = (): FrameSize => {
    const containerDimensions =
      lastDims !== undefined ? lastDims : hostContext?.()?.containerDimensions;
    const size = resolveFrameSize(
      { containerDimensions, displayMode: ctrl.mode },
      screenHeight?.(),
      inlineCap,
    );
    onFrameSize?.(size);
    return size;
  };

  const toggleDisplayMode = async (): Promise<WidgetDisplayMode> => {
    const wanted: WidgetDisplayMode = ctrl.mode === "fullscreen" ? "inline" : "fullscreen";
    if (ctrl.availableModes && !ctrl.availableModes.includes(wanted)) {
      setStatus(NO_ROOM_FOR_MORE_STATUS, "normal");
      return ctrl.mode;
    }
    try {
      const res = await requestMode(wanted);
      if (res?.mode) ctrl.mode = res.mode;
      syncFullscreen();
      syncFrameSize();
      if (wanted === "fullscreen" && ctrl.mode !== "fullscreen") {
        setStatus(KEPT_DISPLAY_MODE_STATUS, "normal");
      }
      onResized?.();
    } catch {
      setStatus(NO_ROOM_FOR_MORE_STATUS, "normal");
      syncFullscreen();
    }
    return ctrl.mode;
  };

  const applyEditorTheme = (code = editorCode): string => {
    editorCode = code;
    const { wanted, explicitTheme, ownGround } = resolveEditorTheme({
      code,
      hostDark: hostDark?.() ?? false,
      pendingTheme: ctrl.pendingTheme,
    });
    if ((hasEditor?.() ?? false) && wanted !== ctrl.currentTheme) {
      try {
        setTheme?.(wanted);
        ctrl.currentTheme = wanted;
      } catch {
        /* Strudel logs unknown theme names and keeps its own */
      }
    }
    themeSurface?.(explicitTheme, themeDark?.() ?? true, ownGround);
    return wanted;
  };

  const onHostContextChanged = (ctx: McpUiHostContext): void => {
    if (ctx.containerDimensions !== undefined) lastDims = ctx.containerDimensions;
    if (ctx.platform !== undefined) lastPlatform = ctx.platform;
    hostThemeVars?.(ctx);
    if (ctx.displayMode) {
      ctrl.mode = ctx.displayMode;
      syncFullscreen();
      onResized?.();
    }
    if (ctx.availableDisplayModes) ctrl.availableModes = ctx.availableDisplayModes;
    if (ctx.theme) applyEditorTheme();
    if (ctx.safeAreaInsets) safeInsets?.(normalizeSafeAreaInsets(ctx.safeAreaInsets));
    if (ctx.displayMode || ctx.containerDimensions) syncFrameSize();
  };

  const syncEditorToWidth = (width: number): boolean | null => {
    if (!(hasEditor?.() ?? false) || width <= 0) return null;
    let compact = width < NARROW_STAGE_PX;
    if (!compact) {
      try {
        const platform = lastPlatform ?? hostContext?.()?.platform;
        const dev = metrics?.() ?? {};
        compact = isCompactStage({
          width,
          platform,
          coarsePointer: dev.coarsePointer,
          screenShortSide: dev.screenShortSide,
        });
      } catch {
        compact = false;
      }
    }
    if (compact === editorCompact) return null;
    editorCompact = compact;
    setCompact?.(compact);
    return compact;
  };

  const ctrl: DisplayController = {
    mode: "inline",
    availableModes: null,
    currentTheme: null,
    pendingTheme: undefined,
    syncFrameSize,
    toggleDisplayMode,
    onHostContextChanged,
    applyEditorTheme,
    syncEditorToWidth,
  };

  return ctrl;
}
