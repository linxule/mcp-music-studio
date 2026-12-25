import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { applySafeAreaInsets, type FrameSize } from "../src/frame-size";
import {
  KEPT_DISPLAY_MODE_STATUS,
  NO_ROOM_FOR_MORE_STATUS,
  SUPPORTED_DISPLAY_MODES,
  createDisplayController,
  isCompactStage,
  resolveEditorTheme,
  safeAreaCssVars,
} from "../src/strudel-app/display-controller";
import { createLifecycleController } from "../src/strudel-app/lifecycle-controller";
import { createPlaybackCoordinator } from "../src/strudel-app/playback-coordinator";
import type { StatusType } from "../src/strudel-app/state";
import type { WidgetDisplayMode } from "../src/widget-host";

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), "utf8");

const ABC_CSS = read("src/mcp-app.css");
const ABC_HTML = read("mcp-app.html");
const MARKS_CSS = read("src/marks/marks.css");
const STRUDEL_CSS = read("src/strudel-app.css");

const rules = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

describe("display mode, container sizing, safe-area & responsive layout (both widgets)", () => {
  it.each([["mcp-app", ABC_CSS], ["strudel-app", STRUDEL_CSS]])("%s keeps clear of notches and clips sideways overflow", (label, css) => {
    const cleanCss = rules(css);
    // The page itself, and what stands at the foot of it.
    const main = [...cleanCss.matchAll(/(?:^|\n)\.main(?: > \.foot)? \{[^}]*\}/g)].join("");
    for (const side of ["top", "right", "bottom", "left"]) expect(main, `${label} --safe-${side}`).toContain(`var(--safe-${side}, 0px)`);
    const htmlRule = cleanCss.match(/(^|\n)html \{[^}]*\}/)?.[0] ?? "";
    expect(htmlRule).toContain("overflow-x: clip;");
    expect(htmlRule + (rules(MARKS_CSS).match(/\nhtml \{[^}]*\}/)?.[0] ?? "")).toContain("text-size-adjust: 100%;");
  });

  // The sheet player's is checked in a browser: scripts/verify-sheet.mjs.
  it("strudel-app toggles display mode safely and follows host context", async () => {
    expect(SUPPORTED_DISPLAY_MODES).toEqual(["inline", "fullscreen"]);

    const statuses: Array<{ text: string; type?: StatusType }> = [];
    const fullscreenStates: boolean[] = [];
    const frameSizes: FrameSize[] = [];
    const appliedInsets: Array<{ top: number; right: number; bottom: number; left: number }> = [];
    let resizeNotifications = 0;
    let nextGrant: (() => Promise<{ mode?: WidgetDisplayMode } | undefined>) = async () => ({
      mode: "fullscreen",
    });

    const requestMode = vi.fn((mode: WidgetDisplayMode) => {
      void mode;
      return nextGrant();
    });

    const display = createDisplayController({
      requestMode,
      screenHeight: () => 1000,
      onFullscreen: (full) => fullscreenStates.push(full),
      onFrameSize: (size) => frameSizes.push(size),
      onResized: () => {
        resizeNotifications++;
      },
      safeInsets: (insets) => appliedInsets.push(insets),
      setStatus: (text, type) => statuses.push({ text, type }),
    });

    // Initial inline flow sizing up to INLINE_CAP (70% of 1000px = 700px).
    expect(display.syncFrameSize()).toEqual({ mode: "flow", maxHeight: 700 });

    // Toggle inline -> fullscreen when granted by host.
    await expect(display.toggleDisplayMode()).resolves.toBe("fullscreen");
    expect(requestMode).toHaveBeenLastCalledWith("fullscreen");
    expect(display.mode).toBe("fullscreen");
    expect(fullscreenStates.at(-1)).toBe(true);
    expect(frameSizes.at(-1)).toEqual({ mode: "fill", height: null });
    expect(resizeNotifications).toBe(1);

    // Toggle fullscreen -> inline when granted by host.
    nextGrant = async () => ({ mode: "inline" });
    await expect(display.toggleDisplayMode()).resolves.toBe("inline");
    expect(display.mode).toBe("inline");
    expect(fullscreenStates.at(-1)).toBe(false);
    expect(frameSizes.at(-1)).toEqual({ mode: "flow", maxHeight: 700 });

    // Host declines fullscreen by returning its current mode ("inline"): trust granted mode and tell the user.
    nextGrant = async () => ({ mode: "inline" });
    await expect(display.toggleDisplayMode()).resolves.toBe("inline");
    expect(display.mode).toBe("inline");
    expect(statuses.at(-1)).toEqual({ text: KEPT_DISPLAY_MODE_STATUS, type: "normal" });

    // Host rejects requestDisplayMode (e.g. -32601 method not found): report no room and keep button synced.
    nextGrant = async () => {
      throw new Error("-32601 Method not found");
    };
    await expect(display.toggleDisplayMode()).resolves.toBe("inline");
    expect(statuses.at(-1)).toEqual({ text: NO_ROOM_FOR_MORE_STATUS, type: "normal" });
    expect(fullscreenStates.at(-1)).toBe(false);

    // Host context restricts availableDisplayModes to ["inline"]: guard short-circuits before RPC.
    requestMode.mockClear();
    display.onHostContextChanged({
      availableDisplayModes: ["inline"],
      containerDimensions: { maxHeight: 540 },
      safeAreaInsets: { top: 44, right: 0, bottom: 34, left: -4 },
    });
    expect(frameSizes.at(-1)).toEqual({ mode: "flow", maxHeight: 540 });
    expect(appliedInsets.at(-1)).toEqual({ top: 44, right: 0, bottom: 34, left: 0 });
    expect(safeAreaCssVars({ top: 44, right: 0, bottom: 34, left: -4 })).toEqual({
      "--safe-top": "44px",
      "--safe-right": "0px",
      "--safe-bottom": "34px",
      "--safe-left": "0px",
    });

    // Safe-area insets publish --safe-* custom properties rather than overwriting inline padding.
    const props = new Map<string, string>();
    const fakeRoot = {
      style: {
        padding: "",
        setProperty: (k: string, v: string) => void props.set(k, v),
      },
    } as unknown as HTMLElement;
    applySafeAreaInsets({ top: 44, right: 0, bottom: 34, left: 0 }, fakeRoot);
    expect(fakeRoot.style.padding).toBe("");
    expect(Object.fromEntries(props)).toEqual({
      "--safe-top": "44px",
      "--safe-right": "0px",
      "--safe-bottom": "34px",
      "--safe-left": "0px",
    });

    await expect(display.toggleDisplayMode()).resolves.toBe("inline");
    expect(requestMode).not.toHaveBeenCalled();
    expect(statuses.at(-1)).toEqual({ text: NO_ROOM_FOR_MORE_STATUS, type: "normal" });

    // Host context pushes fullscreen directly.
    display.onHostContextChanged({
      displayMode: "fullscreen",
      availableDisplayModes: ["inline", "fullscreen"],
    });
    expect(display.mode).toBe("fullscreen");
    expect(fullscreenStates.at(-1)).toBe(true);
    expect(frameSizes.at(-1)).toEqual({ mode: "fill", height: 540 });
  });

  it("brings its own faces, with one of the system's behind each", () => {
    for (const [name, last] of [["text", "serif"], ["title", "serif"], ["mono", "monospace"]])
      expect(MARKS_CSS).toMatch(new RegExp(`--${name}: "Studio [^;]*, ${last};`));
  });

  it("the sheet player's height never feeds back into itself, and its page scrolls by hand", () => {
    const css = rules(ABC_CSS);
    expect(css).not.toMatch(/max-height:\s*\d+vh/);
    expect(css).toContain("max-height: var(--frame-max-height, none)");
    expect(css).not.toContain("scroll-behavior");
    expect(ABC_HTML).toMatch(/<section class="sheet-section" tabindex="0" aria-label="Sheet music">/);
    expect(read("src/abc-guide.ts")).toContain("Put section labels on the first bar of a line and keep them short");
  });

  it("strudel widget wraps its words, grows only to its cap, and keeps editor wrapping/theme ephemeral", () => {
    const css = rules(STRUDEL_CSS);
    expect(css).toMatch(/\.last \.more \{[^}]*flex-wrap: wrap;/);
    expect(rules(MARKS_CSS)).toMatch(/\.last \.press \{[^}]*white-space: nowrap;/);
    expect(css).not.toMatch(/max-height:\s*\d+vh/);
    expect(css).not.toMatch(/min-height:\s*3\d\dpx/);
    expect(css).toContain("max-height: var(--frame-max-height, none)");
    expect(css).toContain('[data-frame="fill"] .main');
    // The code is as long as it is; the page around it scrolls, never a box inside the page.
    expect(css).toMatch(/\.cm-editor, \.cm-scroller \{ height: auto !important;/);

    expect(read("src/strudel-app/layers.ts")).toMatch(
      /new ResizeObserver\(\(\) => \{\s*syncVizCanvasSize\(\);\s*onResize\(\);/,
    );

    // Compact stage triggers on narrow frames, host platform === "mobile" (even when wide), or coarse phone screens.
    expect(isCompactStage({ width: 480, platform: "desktop" })).toBe(true);
    expect(isCompactStage({ width: 700, platform: "mobile" })).toBe(true);
    expect(isCompactStage({ width: 700, coarsePointer: true, screenShortSide: 390 })).toBe(true);
    expect(isCompactStage({ width: 700, platform: "desktop", coarsePointer: false, screenShortSide: 900 })).toBe(false);

    // Ephemeral editor theme selection: pendingTheme || themeFor(code, hostDark), applied without persistent storage.
    expect(resolveEditorTheme({ code: 's("bd*4")', hostDark: true })).toEqual({
      wanted: "blackscreen",
      explicitTheme: false,
      ownGround: false,
    });
    expect(resolveEditorTheme({ code: 's("bd*4")', hostDark: false })).toEqual({
      wanted: "whitescreen",
      explicitTheme: false,
      ownGround: false,
    });
    expect(resolveEditorTheme({ code: "await initHydra()\nosc(10).out()", hostDark: false })).toEqual({
      wanted: "strudelTheme",
      explicitTheme: false,
      ownGround: true,
    });
    expect(
      resolveEditorTheme({ code: 's("bd*4")', hostDark: true, pendingTheme: "githubLight" }),
    ).toEqual({
      wanted: "githubLight",
      explicitTheme: true,
      ownGround: true,
    });

    const appliedThemes: string[] = [];
    const compactUpdates: boolean[] = [];
    let hostDark = false;
    const display = createDisplayController({
      requestMode: async () => undefined,
      hostContext: () => ({ platform: "mobile" }),
      hasEditor: () => true,
      hostDark: () => hostDark,
      themeDark: () => hostDark,
      setTheme: (theme) => appliedThemes.push(theme),
      setCompact: (compact) => compactUpdates.push(compact),
      setStatus: () => {},
    });

    expect(display.syncEditorToWidth(680)).toBe(true);
    expect(display.syncEditorToWidth(680)).toBeNull();
    expect(compactUpdates).toEqual([true]);

    display.applyEditorTheme('s("bd*4")');
    display.applyEditorTheme('s("hh*8")');
    hostDark = true;
    display.onHostContextChanged({ theme: "dark" });
    display.pendingTheme = "githubLight";
    display.applyEditorTheme('s("hh*8")');
    expect(appliedThemes).toEqual(["whitescreen", "blackscreen", "githubLight"]);
  });
});

describe("the Strudel widget", () => {
  it("stops on a cancel, and says so", async () => {
    const statuses: Array<{ text: string; type?: StatusType }> = [];
    const editor = {
      evaluate: vi.fn(async () => {}),
      stop: vi.fn(),
    };
    let editorReady = false;
    let resolveLoad!: (ed: typeof editor) => void;
    const loadPromise = new Promise<typeof editor>((resolve) => {
      resolveLoad = (ed) => {
        editorReady = true;
        resolve(ed);
      };
    });

    const playback = createPlaybackCoordinator();
    const lifecycle = createLifecycleController({
      loadEditor: () => loadPromise,
      getEditor: () => (editorReady ? editor : null),
      putCode: vi.fn(),
      setStatus: (text, type) => statuses.push({ text, type }),
      withdraw: () => playback.withdraw(),
    });

    lifecycle.onToolPartial({ code: 's("bd' });
    expect(lifecycle.partialCode).toBe('s("bd');
    const pendingInput = lifecycle.onToolInput({ code: 's("bd*4")' });
    const genBeforeCancel = lifecycle.generation;

    const cancelledMsg = lifecycle.onToolCancelled({ reason: "stopped by user" });
    expect(cancelledMsg).toBe("Generation cancelled (stopped by user).");
    expect(lifecycle.generation).toBeGreaterThan(genBeforeCancel);
    expect(lifecycle.partialCode).toBe("");
    expect(statuses.at(-1)).toEqual({
      text: "Generation cancelled (stopped by user).",
      type: "normal",
    });

    resolveLoad(editor);
    await pendingInput;
    expect(editor.evaluate).not.toHaveBeenCalled();

    lifecycle.onToolCancelled();
    expect(editor.stop).toHaveBeenCalledOnce();
    expect(statuses.at(-1)).toEqual({ text: "Generation cancelled.", type: "normal" });

    playback.followMusic(true, {
      started: true,
      audioState: "running",
      recording: false,
      hasError: false,
    });
    expect(
      playback.followMusic(false, {
        started: false,
        audioState: "running",
        recording: false,
        hasError: false,
      }),
    ).toEqual({ text: "Ready", type: "normal" });

    playback.followMusic(true, {
      started: true,
      audioState: "running",
      recording: false,
      hasError: false,
    });
    expect(
      playback.followMusic(false, {
        started: false,
        audioState: "running",
        recording: false,
        hasError: true,
        stopMissing: () => false,
      }),
    ).toBeNull();
  });
});
