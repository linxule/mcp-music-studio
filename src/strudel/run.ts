/**
 * @file Runs code and makes a piece of it: what Strudel's `repl()` does around an evaluation, without
 * its scheduler. The player and the server both use this, and differ in how they run JavaScript
 * and in the names they have for it.
 */
import type { Evaluated, EvaluateOptions, Part, Pattern, Piece, Problem, Wrap } from "./engine.js";
import { DEFAULT_CPS, isMuted, pieceOf, through } from "./piece.js";

/* eslint-disable @typescript-eslint/no-explicit-any -- Strudel ships no types */
type Transform = (pattern: Pattern) => Pattern;

/** What the editor needs to know of the code, from Strudel's transpiler. */
export interface Drawn {
  /** The words of the mini-notation, to light up. */
  miniLocations: [from: number, to: number][];
  /** Sliders, and what draws under its own line. */
  widgets: any[];
}

const DRAWN = Symbol.for("music-studio: drawn");

export interface RunnerOptions {
  /** `@strudel/core`. */
  core: any;
  transpiler(code: string): { output: string } & Partial<Drawn>;
  /** All that this code can name. Asked for each time: `register` adds to it. */
  names(code: string): Record<string, unknown>;
  /** Run the body of an async function that sees these names. */
  execute(body: string, scope: Record<string, unknown>): Promise<unknown>;
  /** Around every run: more names, more wrappers, and a place to keep what the code did besides making a pattern. */
  begin?(code: string): Watch;
  /** The tempo now, for `.cpm()`. */
  cps?(): number;
  /** The code has run, and something of it (a tap, a frame) now sets the tempo. */
  onTempo?(cps: number): void;
  onHush?(): void;
}

export interface Watch {
  scope?: Record<string, unknown>;
  methods?: Record<string, Wrap>;
  /** The code has run. What it set going may still be on its way. */
  settle?(): Promise<unknown>;
  /** Null when it came to nothing. */
  end?(piece: Piece | null): void;
}

export type Ran = Evaluated & {
  /** What the last line came to, when it was no pattern, or only set something, and nothing else plays: then the piece is silent. */
  value?: unknown;
};

/** For the whole page: the engine may be a script of its own, and the page has another copy of this file. */
const drawn = ((globalThis as { [DRAWN]?: WeakMap<Piece, Drawn> })[DRAWN] ??= new WeakMap<Piece, Drawn>());
export const drawnBy = (piece: Piece): Drawn => drawn.get(piece) ?? { miniLocations: [], widgets: [] };

/** How long an evaluation holds up the next one: it may be waiting for something that never comes. */
const PATIENCE_MS = 10_000;

export function problemOf(cause: unknown, code: string): Problem {
  const error = cause as { message?: unknown; pos?: unknown } | undefined;
  // The parser says where; what is thrown while the code runs does not.
  const from = typeof error?.pos === "number" && error.pos <= code.length ? error.pos : null;
  return { message: typeof error?.message === "string" ? error.message : String(cause), at: from === null ? null : { from, to: Math.min(from + 1, code.length) }, aborted: false, cause };
}
const givenUp = (signal: AbortSignal): Evaluated => ({ ok: false, problem: { message: "Given up", at: null, aborted: true, cause: signal.reason } });

export function createRunner({ core, transpiler, names, execute, begin, cps: now, onTempo, onHush }: RunnerOptions) {
  const { Pattern, silence, stack, isPattern } = core;
  /** Whatever stands between double quotes is a pattern, also the name in `.p("drums")` and the number in `setcps("1")`. */
  const plain = (value: any): any => (isPattern(value) ? value.__pure ?? value.queryArc(0, 1)[0]?.value : value);

  async function run(code: string, { scope: own = {}, around = {}, methods = {} }: EvaluateOptions): Promise<Ran> {
    let running = true, cps: number | null = null, each: Transform | null = null, unnamed = 0;
    const parts = new Map<string, Part>(), silent: Part[] = [], all: Transform[] = [];

    /** What a line comes to that only sets something: silence, but not one that anybody asked for. */
    const said = silence.fmap((value: unknown) => value);
    const tempo = (value: any, over: number) => {
      const wanted = Number(plain(value)) / over;
      if (!(wanted > 0)) return said;
      if (running) cps = wanted;
      else onTempo?.(wanted);
      return said;
    };
    const hush = () => {
      if (!running) onHush?.();
      parts.clear();
      silent.length = all.length = unnamed = 0;
      each = null;
      return silence;
    };
    const setCps = (value: unknown) => tempo(value, 1), setCpm = (value: unknown) => tempo(value, 60);

    const watch = begin?.(code) ?? {};
    let piece: Piece | null = null;
    const repl: Record<string, unknown> = {
      hush, setCps, setcps: setCps, setCpm, setcpm: setCpm,
      all: (transform: Transform) => (all.push(transform), said),
      each: (transform: Transform) => ((each = transform), said),
      // Against the tempo there is, so it holds only for as long as that does.
      cpm: core.register("cpm", (cpm: number, pattern: any) => pattern._fast(cpm / 60 / (cps ?? now?.() ?? DEFAULT_CPS))),
    };
    const scope: Record<string, unknown> = { ...names(code), ...watch.scope, ...repl, ...own };
    for (const [name, wrap] of Object.entries(around)) scope[name] = wrap(scope[name]);

    const prototype = Pattern.prototype;
    prototype.p = function (this: Pattern, name: unknown) {
      const id = String(plain(name));
      if (isMuted(id)) {
        silent.push({ id, muted: true, pattern: this });
        return silence;
      }
      const key = id.includes("$") ? `${id}${unnamed++}` : id;
      parts.set(key, { id: key, muted: false, pattern: this });
      return this;
    };
    prototype.q = () => silence;
    for (let i = 1; i < 10; i++) {
      for (const name of [`d${i}`, `p${i}`]) Object.defineProperty(prototype, name, { configurable: true, get(this: any) { return this.p(i); } });
      prototype[`q${i}`] = silence;
    }
    const before = [...Object.entries(watch.methods ?? {}), ...Object.entries(methods)].map(([name, wrap]: [string, Wrap]) => {
      const original = prototype[name];
      prototype[name] = wrap(original);
      return () => { prototype[name] = original; };
    });

    try {
      const { output, miniLocations = [], widgets = [] } = transpiler(code);
      const value = await execute(output, scope);
      await watch.settle?.();

      let pattern: any = value, plays = [...parts.values()];
      if (plays.length) {
        // `S$:` plays alone, with others like it.
        const alone = plays.filter(({ id }) => id.length > 1 && id.startsWith("S"));
        if (alone.length) for (const part of plays) part.muted = !alone.includes(part);
        plays = plays.filter((part) => !part.muted);
        const played = plays.map(({ id, pattern: it }) => through(it.withState((state: any) => state.setControls({ id })), id));
        pattern = stack(...(each ? played.map((it) => each!(it)) : played));
      } else if (each && isPattern(pattern)) pattern = (each as Transform)(pattern);
      // With only silent parts nothing plays, whatever the last line came to: `.p()` gave it silence.
      if (all.length) for (const transform of all) pattern = transform(isPattern(pattern) ? pattern : silence);

      const sounds = isPattern(pattern) && (parts.size > 0 || value !== said);
      piece = pieceOf({ code, cps, parts: [...parts.values(), ...silent], pattern: sounds ? pattern : silence });
      drawn.set(piece, { miniLocations, widgets });
      return sounds ? { ok: true, piece } : { ok: true, piece, value };
    } finally {
      running = false;
      before.reverse().forEach((undo) => undo());
      watch.end?.(piece);
    }
  }

  let last: Promise<unknown> = Promise.resolve();
  return async function evaluate(code: string, options: EvaluateOptions = {}): Promise<Ran> {
    const { signal, onStart } = options, before = last;
    let done!: () => void;
    last = new Promise<void>((resolve) => (done = resolve));
    try {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([before, new Promise((resolve) => (timer = setTimeout(resolve, PATIENCE_MS)))]);
      clearTimeout(timer);
      if (signal?.aborted) return givenUp(signal);
      onStart?.();
      const ran = await run(code, options);
      return signal?.aborted ? givenUp(signal) : ran;
    } catch (cause) {
      return signal?.aborted ? givenUp(signal) : { ok: false, problem: problemOf(cause, code) };
    } finally {
      done();
    }
  };
}
