import { detectViz, drawLayerIds } from "../shared/viz-detect";
import * as widgetState from "./state";

interface LayersHost {
  /** Where the canvases are: the picture over the code. */
  picture: HTMLElement;
  vizCanvas: HTMLCanvasElement;
  /** The picture has come or gone, or is all there is to see. */
  changed(): void;
  hasAudioApi(): boolean;
  installAudioReactiveGlobals(): void;
  startAnalyserLoop(): void;
  setHydraActive(active: boolean): void;
  prefersReducedMotion(): boolean;
}

/** Own the canvas stack; eval-scope/renderer lifetime remains in the entry. */
let picture: LayersHost["picture"];
let vizCanvas: LayersHost["vizCanvas"];
let changed: LayersHost["changed"];
let hasAudioApi: LayersHost["hasAudioApi"];
let installAudioReactiveGlobals: LayersHost["installAudioReactiveGlobals"];
let startAnalyserLoop: LayersHost["startAnalyserLoop"];
let setHydraActive: LayersHost["setHydraActive"];
let prefersReducedMotion: LayersHost["prefersReducedMotion"];

export function initLayers(host: LayersHost): void {
  ({
    picture, vizCanvas, changed, hasAudioApi, installAudioReactiveGlobals,
    startAnalyserLoop, setHydraActive, prefersReducedMotion,
  } = host);

}

/** A canvas that the code has asked for, Hydra's or one of its own: into the picture, at its size, before anything draws on it. */
export function placeCanvas(canvas: HTMLCanvasElement, id: string): void {
  if (id === "hydra-canvas") adoptHydraCanvas(canvas);
  else adoptDrawLayer(canvas);
}

// Pending late re-apply of the Hydra resolution (see syncVizCanvasSize).
let hydraLateResize: ReturnType<typeof setTimeout> | null = null;
// Hydra renders at this many CSS px wide at most, then upscales (pixelated).
// 960px is plenty for a widget and keeps the GPU cost low inside the
// inline iframe; strudel.cc itself defaults to pixelRatio 1 at window size.
const HYDRA_MAX_WIDTH = 960;

let vizResizeObserver: ResizeObserver | null = null;

// =============================================================================
// The picture
// =============================================================================

/**
 * Match the canvas backing store to the picture's CSS size × devicePixelRatio so
 * Strudel's pianoroll/scope render crisply (it reads canvas.width/height every
 * frame and clears with clearRect). The ext-apps iframe makes window.innerWidth
 * unreliable, so we measure the element directly (+ ResizeObserver).
 */
export function syncVizCanvasSize(): void {
  if (!widgetState.vizVisible) return;
  const w = picture.clientWidth;
  const h = picture.clientHeight;
  if (w === 0 || h === 0) return;
  const dpr = window.devicePixelRatio || 1;
  const bw = Math.round(w * dpr);
  const bh = Math.round(h * dpr);
  if (vizCanvas.width !== bw) vizCanvas.width = bw;
  if (vizCanvas.height !== bh) vizCanvas.height = bh;
  syncDrawLayerSizes();
  if (!widgetState.hydraActive) return;
  syncHydraCanvasSize(w, h);
  // getDrawContext installed its own debounced (200ms) window-resize handler
  // that rewrites the Hydra canvas to innerWidth × innerHeight without telling
  // hydra-synth, which would leave the viewport stretched. Re-apply after it.
  if (hydraLateResize !== null) clearTimeout(hydraLateResize);
  hydraLateResize = setTimeout(() => {
    hydraLateResize = null;
    if (widgetState.hydraActive && widgetState.vizVisible) {
      syncHydraCanvasSize(picture.clientWidth, picture.clientHeight);
    }
  }, 320);
}

// -----------------------------------------------------------------------------
// Hydra (WebGL) layer
//
// @strudel/hydra@1.3.0's initHydra() reads (verified against the live bundle,
// and pinned by tests/hydra-contract.test.ts against the real source):
//
//   async function initHydra(opts = {}) {
//     if (latestOptions && JSON.stringify(latestOptions) !== JSON.stringify(opts))
//       document.getElementById("hydra-canvas")?.remove();
//     latestOptions = opts;
//     if (!document.getElementById("hydra-canvas")) {
//       const { canvas } = getDrawContext("hydra-canvas", { contextType: "webgl", ... });
//       await import("https://unpkg.com/hydra-synth");
//       hydra = new Hydra({ ...opts, canvas });
//       if (feedStrudel) { getDrawContext().canvas.style.display = "none"; ... }
//     }
//     return hydra;
//   }
//
// Note what the guard covers: with UNCHANGED options the whole block is skipped
// and the existing instance is returned as-is. So anything that block does —
// the feedStrudel hide, and the engine construction that starts a render loop —
// must be re-established by our wrapper, or a second Ctrl+Enter on the same
// pattern silently loses it.
//
// So the ELEMENT'S EXISTENCE is Hydra's own "already initialised" flag. Any
// pre-created #hydra-canvas turns initHydra() into a silent no-op: no engine, no
// osc/o0 globals, and the pattern dies on "osc is not defined". We therefore let
// getDrawContext() create the canvas (it prepends a position:fixed, full-viewport
// element to <body>) and ADOPT it into .picture the instant it appears.
//
// Adoption runs from a MutationObserver, whose callback is a microtask queued
// during the synchronous getDrawContext() call — comfortably before the
// `await import(...)` that precedes `new Hydra(...)`. That matters because
// hydra-synth reads canvas.width/height in its constructor, so the capped
// backing-store size must be in place by then.
//
// Teardown goes through clearHydra() (also in eval scope), which hushes the
// synth, REMOVES the canvas, and restores the Strudel `speed` / `shape` globals
// that hydra-synth's makeGlobal clobbered. We must NOT put a canvas back
// afterwards, or the next initHydra() no-ops again.
// -----------------------------------------------------------------------------

export function getHydraCanvas(): HTMLCanvasElement | null {
  return document.getElementById("hydra-canvas") as HTMLCanvasElement | null;
}

/** Panel size capped at HYDRA_MAX_WIDTH CSS px, aspect preserved. */
function cappedHydraSize(w: number, h: number): [number, number] {
  const scale = Math.min(1, HYDRA_MAX_WIDTH / Math.max(1, w));
  return [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
}

/**
 * Pull Hydra's freshly created canvas out of <body> and into the visuals stack,
 * under the 2D #test-canvas, and give it the capped backing-store size before
 * hydra-synth's constructor reads it.
 *
 * getDrawContext() writes an inline `position:fixed; top:0; left:0; width:100%;
 * height:100%` style; dropping the whole attribute (our CSS class re-applies
 * image-rendering:pixelated) is what turns it from a viewport overlay into an
 * in-flow backdrop.
 */
export function adoptHydraCanvas(c: HTMLCanvasElement): void {
  if (c.parentElement !== picture) {
    c.removeAttribute("style");
    c.className = "viz-canvas hydra-canvas";
    picture.insertBefore(c, vizCanvas);
  }
  const [rw, rh] = cappedHydraSize(picture.clientWidth, picture.clientHeight);
  if (c.width !== rw || c.height !== rh) {
    c.width = rw;
    c.height = rh;
  }
}

// -----------------------------------------------------------------------------
// Extra 2D layers — getDrawContext('layer2')
//
// Every 2D painter clears its canvas each frame, so two visuals on the default
// #test-canvas erase each other. Strudel's answer is a canvas per visual:
// `.pianoroll({ ctx: getDrawContext('layer2') })`. getDrawContext() creates
// that canvas the same way it creates Hydra's — a position:fixed, full-viewport
// child of <body> — and our stray-canvas rule used to hide it, so the second
// layer never showed. Now it is adopted like #hydra-canvas: into the visuals
// stack, over #test-canvas, sized with it. A layer the next pattern no longer
// names is removed (only #test-canvas is cleared upstream, so a stale layer
// would otherwise sit over the new pattern), and a stop clears them all.
// -----------------------------------------------------------------------------

/** Canvases a pattern created with getDrawContext('id'), adopted into the stack. */
const drawLayers = new Set<HTMLCanvasElement>();
/** Pending re-apply after getDrawContext's own debounced resize handler. */
let drawLayerLateResize: ReturnType<typeof setTimeout> | null = null;

function adoptDrawLayer(c: HTMLCanvasElement): void {
  if (c.parentElement !== picture) {
    c.removeAttribute("style");
    c.className = "viz-canvas viz-layer";
    c.setAttribute("aria-hidden", "true");
    // Over #test-canvas, in creation order.
    picture.appendChild(c);
  }
  drawLayers.add(c);
  sizeDrawLayer(c);
}

function sizeDrawLayer(c: HTMLCanvasElement): void {
  if (c.width === vizCanvas.width && c.height === vizCanvas.height) return;
  const w = picture.clientWidth;
  const h = picture.clientHeight;
  if (w === 0 || h === 0) return;
  const dpr = window.devicePixelRatio || 1;
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
}

/** Size every layer like #test-canvas, now and after getDrawContext's resize handler. */
function syncDrawLayerSizes(): void {
  if (drawLayers.size === 0) return;
  drawLayers.forEach(sizeDrawLayer);
  if (drawLayerLateResize !== null) clearTimeout(drawLayerLateResize);
  drawLayerLateResize = setTimeout(() => {
    drawLayerLateResize = null;
    drawLayers.forEach(sizeDrawLayer);
  }, 320);
}

/**
 * After an evaluation: hide (and clear) the layers this pattern no longer
 * names, and show the ones it does. Hidden, not removed: getDrawContext()
 * finds a canvas by id and reuses it, while a removed one is re-created with a
 * SECOND window-resize listener (upstream never removes the first, which keeps
 * the detached canvas alive — Codex).
 */
export function pruneDrawLayers(code: string): void {
  const keep = drawLayerIds(code);
  for (const layer of Array.from(drawLayers)) {
    if (!layer.isConnected) {
      drawLayers.delete(layer);
      continue;
    }
    // A computed id (null) — can't tell which are in use, so show them all.
    const used = keep === null || keep.includes(layer.id);
    if (!used) clearLayer(layer);
    layer.classList.toggle("viz-layer-idle", !used);
  }
}

function clearLayer(layer: HTMLCanvasElement): void {
  try {
    layer.getContext("2d")?.clearRect(0, 0, layer.width, layer.height);
  } catch { /* a layer used as a WebGL context has no 2d; hiding it is enough */ }
}

/** A stop: the layers' last frames would otherwise stay painted. */
export function clearDrawLayers(): void {
  drawLayers.forEach(clearLayer);
}


/**
 * Resize the live Hydra layer. Once hydra-synth is running, writing
 * canvas.width/height behind its back desyncs its viewport, so go through the
 * setResolution() global it installs.
 *
 * getDrawContext() also registered its OWN debounced (200ms) window-resize
 * handler that resets the canvas to innerWidth × innerHeight without telling
 * Hydra. syncVizCanvasSize() schedules a late re-apply so ours lands last.
 */
export function syncHydraCanvasSize(w: number, h: number): void {
  const c = getHydraCanvas();
  if (!c) return;
  const [rw, rh] = cappedHydraSize(w, h);
  const setRes = (window as any).setResolution;
  if (typeof setRes === "function") {
    try {
      setRes(rw, rh);
      return;
    } catch { /* fall through to a direct resize */ }
  }
  if (c.width !== rw || c.height !== rh) {
    c.width = rw;
    c.height = rh;
  }
}

/** Show the picture, or put it away. */
export function applyVizVisibility(): void {
  picture.hidden = !widgetState.vizVisible;
  if (widgetState.vizVisible) {
    // It has a size from the next frame on.
    requestAnimationFrame(syncVizCanvasSize);
    // The analyser loop stops itself a second after the visuals go; showing
    // them again must restart it, or an onPaint() reading `a` froze (Codex).
    if (hasAudioApi()) startAnalyserLoop();
  }
  changed();
}

/** `#abc` / `#aabbcc` / `rgb()` / `rgba()` → [r, g, b], or null if unparseable. */
function parseCssColor(value: string): [number, number, number] | null {
  const text = value.trim();
  const hex = /^#([0-9a-f]{3,8})$/i.exec(text);
  if (hex) {
    let digits = hex[1];
    if (digits.length === 3 || digits.length === 4) {
      digits = digits.slice(0, 3).split("").map((c) => c + c).join("");
    }
    if (digits.length < 6) return null;
    return [
      parseInt(digits.slice(0, 2), 16),
      parseInt(digits.slice(2, 4), 16),
      parseInt(digits.slice(4, 6), 16),
    ];
  }
  const fn = /^rgba?\(([^)]+)\)$/i.exec(text);
  if (fn) {
    const parts = fn[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    if (parts.length >= 3 && parts.slice(0, 3).every((n) => Number.isFinite(n))) {
      return [parts[0], parts[1], parts[2]];
    }
  }
  return null;
}

/**
 * What a picture of the author's own stands on: the ground of the theme it was drawn for. One
 * of Strudel's (a piano roll, a scope) is ink on the page, and needs none.
 */
export function groundPicture(own: boolean): void {
  picture.classList.toggle("plate", own);
  picture.style.removeProperty("--plate");
  const rgb = themeGround();
  if (own && rgb) picture.style.setProperty("--plate", `rgb(${rgb.join(", ")})`);
}
/** The background of the editor's theme, in red, green and blue. */
const themeGround = () => parseCssColor(getComputedStyle(document.documentElement).getPropertyValue("--background"));
/** Whether the editor's theme is light on dark. */
export function themeIsDark(): boolean {
  const [r, g, b] = themeGround() ?? [0, 0, 0];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
}

/** Only what stands over the code, as large as there is room; or the code as well. */
export function applyStageMode(): void {
  const main = document.querySelector(".main")!;
  main.classList.toggle("stage-on", widgetState.stageMode);
  main.scrollTop = 0; // the word for it is at the end of the page, and what it brings at the beginning
  if (widgetState.stageMode) requestAnimationFrame(syncVizCanvasSize);
  changed();
}

/** Bring in the layers the given pattern asks for. */
export function stageVisuals(code: string): void {
  const intent = detectViz(code);
  // Stage the Hydra layer BEFORE evaluation so the canvas Hydra creates is
  // adopted and sized while hydra-synth is still importing.
  setHydraActive(intent.hydra);
  if (intent.any) {
    // Make `a` resolvable before the first frame, and start reading the master
    // bus (see the audio-reactive section). Any visual, not only Hydra: a
    // hand-drawn onPaint() reading a.fft used to see zeros.
    installAudioReactiveGlobals();
    startAnalyserLoop();
  }
  if (!widgetState.vizManual) {
    // Less motion: a moving picture does not come by itself, but it can be asked for.
    widgetState.setVizVisible(intent.any && !prefersReducedMotion());
    applyVizVisibility();
  }
  if (intent.any && widgetState.vizVisible) {
    // applyVizVisibility() defers sizing to the next frame; Hydra may init
    // sooner than that (it only awaits the hydra-synth import), so size now.
    syncVizCanvasSize();
  }
}

/** Current primary visual surfaces; Hydra is never created by this accessor.
 * Named extra 2D layers remain owned by this module. */
export function getVisualCanvases(): { hydra: HTMLCanvasElement | null; viz: HTMLCanvasElement } {
  return { hydra: getHydraCanvas(), viz: vizCanvas };
}

/**
 * The stage's layers bottom to top, as the video recorder composites them:
 * Hydra, #test-canvas unless feedStrudel hid it (Hydra already shows it), then
 * the named 2D layers this pattern still uses.
 */
export function getVisualLayers(): HTMLCanvasElement[] {
  const hydra = getHydraCanvas();
  const out: HTMLCanvasElement[] = hydra ? [hydra] : [];
  if (vizCanvas.style.display !== "none") out.push(vizCanvas);
  drawLayers.forEach((layer) => {
    if (layer.isConnected && !layer.classList.contains("viz-layer-idle")) out.push(layer);
  });
  return out;
}

/** The picture's size in CSS px and the ground it stands on, for the recorder. */
export function stageFrame(): { width: number; height: number; background: string } {
  return { width: picture.clientWidth, height: picture.clientHeight, background: getComputedStyle(picture).backgroundColor };
}

export function observeVisualSize(onResize: () => void): void {
  // Keep the canvas backing store DPR-correct as the editor/iframe resizes.
  vizResizeObserver = new ResizeObserver(() => {
    syncVizCanvasSize();
    onResize();
  });
  vizResizeObserver.observe(picture);
}

export function disconnectVisualObservers(): void {
  vizResizeObserver?.disconnect();
  vizResizeObserver = null;
  if (hydraLateResize !== null) {
    clearTimeout(hydraLateResize);
    hydraLateResize = null;
  }
}

export function removeDrawLayers(): void {
  drawLayers.forEach((layer) => layer.remove());
  drawLayers.clear();
}
