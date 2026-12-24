/**
 * @file The world inside QuickJS, which has the language and nothing else. Loaded before Strudel.
 * Time does not pass here: whoever waits is woken as soon as there is nothing else to do, in the
 * order of what they wait for (`wake`).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
const world = globalThis as any;
const nothing = () => undefined;

const waiting = new Map<number, { at: number; run: () => void }>();
let now = 0, last = 0;
const wait = (run: unknown, ms: unknown, ...rest: unknown[]) => {
  if (typeof run === "function") waiting.set(++last, { at: now + Math.max(0, Number(ms) || 0), run: () => run(...rest) });
  return last;
};
/** Wakes whoever is next. False when nobody waits. */
export function wake(): boolean {
  let next: number | null = null;
  for (const [id, { at }] of waiting) if (next === null || at < waiting.get(next)!.at) next = id;
  if (next === null) return false;
  const { at, run } = waiting.get(next)!;
  waiting.delete(next);
  now = Math.max(now, at);
  try { run(); } catch { /* as in a browser, where it would only be reported */ }
  return true;
}

/**
 * What a browser has and this world has not. A piece that needs it is not wrong, it can only not be read
 * here: so whoever asks for one of these gets nothing, and it is noted which it was.
 */
const ELSEWHERE = `Intl Temporal WebAssembly Atomics SharedArrayBuffer URL URLSearchParams TextEncoder TextDecoder Blob File FileReader FormData Headers Request Response
WebSocket EventSource Worker SharedWorker BroadcastChannel MessageChannel MessagePort AbortController AbortSignal Event EventTarget CustomEvent MessageEvent KeyboardEvent MouseEvent PointerEvent
DOMParser XMLSerializer XMLHttpRequest DOMException DOMRect DOMMatrix DOMPoint CSS CSSStyleSheet FontFace HTMLElement HTMLCanvasElement HTMLImageElement HTMLVideoElement HTMLAudioElement Element Node Document
SVGElement customElements CanvasRenderingContext2D WebGLRenderingContext WebGL2RenderingContext OffscreenCanvas ImageData ImageBitmap Path2D createImageBitmap Audio MediaRecorder MediaStream MediaSource
AudioContext webkitAudioContext OfflineAudioContext AudioWorkletNode AudioNode AudioParam AudioBuffer GainNode OscillatorNode BiquadFilterNode AnalyserNode PeriodicWave
crypto atob btoa fetch alert confirm prompt matchMedia getComputedStyle getSelection requestIdleCallback cancelIdleCallback reportError ResizeObserver IntersectionObserver MutationObserver PerformanceObserver
ReadableStream WritableStream TransformStream CompressionStream DecompressionStream indexedDB caches sessionStorage history screen visualViewport scrollTo open close postMessage Notification
DisposableStack AsyncDisposableStack SuppressedError`.split(/\s+/);
let looked: string | null = null;
/** The first of them that was asked for, since `forget`. */
export const missed = (): string | null => looked;
export const forget = (): void => { looked = null; };
/** Whoever puts something of his own there finds that. */
const lacks = (at: object, names: readonly string[], called = "") => {
  for (const name of names) if (!(name in at)) Object.defineProperty(at, name, { configurable: true, get: () => ((looked ??= called + name), undefined), set: (value) => Object.defineProperty(at, name, { configurable: true, writable: true, enumerable: true, value }) });
};

/** How much work this pattern has made so far, in milliseconds of an ordinary machine. Handed in by seal.ts. */
const work: () => number = world.work;
delete world.work;

/** A copy of data, as the browser makes it: what is in it twice is one thing in the copy too. */
function copy(x: any, known = new Map<object, unknown>()): unknown {
  if (typeof x === "function" || typeof x === "symbol") throw new TypeError(`${String(x)} could not be cloned.`);
  if (x === null || typeof x !== "object") return x;
  if (known.has(x)) return known.get(x);
  const keep = <T>(it: T): T => (known.set(x, it), it);
  if (x instanceof Date) return keep(new Date(x.getTime()));
  if (x instanceof RegExp) return keep(new RegExp(x.source, x.flags));
  if (x instanceof ArrayBuffer) return keep(x.slice(0));
  if (ArrayBuffer.isView(x)) { const { buffer, byteOffset, length } = x as Uint8Array; return keep(new (x.constructor as any)(copy(buffer, known), byteOffset, length)); }
  if (x instanceof Error) { const it = keep(new (({ EvalError, RangeError, ReferenceError, SyntaxError, TypeError, URIError } as any)[x.name] ?? Error)(x.message)); return it; }
  if (x instanceof Map) { const it = keep(new Map()); for (const [key, value] of [...x]) it.set(copy(key, known), copy(value, known)); return it; }
  if (x instanceof Set) { const it = keep(new Set()); for (const value of [...x]) it.add(copy(value, known)); return it; }
  if (x instanceof Number || x instanceof String || x instanceof Boolean) return keep(Object(x.valueOf()));
  const it = keep((Array.isArray(x) ? new Array(x.length) : {}) as any);
  for (const key of Object.keys(x)) it[key] = copy(x[key], known);
  return it;
}

Object.assign(world, {
  console: Object.fromEntries("log info warn error debug assert table dir trace group groupCollapsed groupEnd time timeLog timeEnd count countReset clear".split(" ").map((name) => [name, nothing])),
  performance: { now: work },
  setTimeout: wait, clearTimeout: (id: number) => void waiting.delete(id),
  setInterval: () => 0, clearInterval: nothing,
  queueMicrotask: (run: () => void) => void Promise.resolve().then(run),
  structuredClone: (x: unknown) => copy(x),
});
(Error as any).captureStackTrace ??= nothing;
lacks(world, ELSEWHERE);
lacks(Array, ["fromAsync"], "Array.");
lacks(Uint8Array, ["fromBase64", "fromHex"], "Uint8Array.");
lacks(Uint8Array.prototype, ["toBase64", "toHex", "setFromBase64", "setFromHex"], "Uint8Array.prototype.");
