/** @file The engine of a page: engine.ts says what it does, this puts it together. */
import * as core from "@strudel/core";
import { cleanupDraw, Drawer, getDrawContext } from "@strudel/draw";
import { transpiler } from "@strudel/transpiler";
import * as heard from "superdough";
import { everyWhile, goes } from "../at-rest.js";
import { kept } from "../sound/kept.js";
import "./abc-strings.js";
import { keepChords } from "./chord-names.js";
import type { Editor, EditorOptions, Engine, EngineOptions, EvaluateOptions, Evaluated, Hap, Instrument, Light, Note, Pattern, Piece, PlayOptions, RenderOptions } from "./types.js";
import { Even } from "./even.js";
import { createHydra } from "./hydra.js";
import { guess, Levels, loudnessOfNotes } from "./level.js";
import { execute, fetchRare, names, namesFor, publish, reset } from "./names.js";
import { recordings } from "./instruments.js";
import { loaders, Unfetched } from "./loaders.js";
import { Past } from "./past.js";
import { elsewhere, noteOf } from "./piece.js";
import { render } from "./render.js";
import { createRunner, problemOf, type Watch } from "./run.js";
import { Scores } from "./score.js";
import { missingFrom, register, SETTINGS, Sound, type Setting } from "./sound.js";
import { browserKeep, createOwnSoundsApi, isOwnName } from "./sounds/mine.js";
import { supply } from "./supply.js";
import { ahead, Transport, type Turn } from "./transport.js";

/** Of `@strudel/repl`, with the packages it is made of. */
export const VERSION = "1.4.0";
/** When music begins from silence it waits this long for the sounds of its first cycle. A kick that comes late does not come. */
const FIRST_SOUNDS_MS = 1500;
/** And an evaluation this long for the lists of sounds that the code itself asks for. */
const LISTS_MS = 4000;
/** And what takes over in the middle this long until it is known what it has said before. */
const PAST_MS = 500;
/** What painters see of the time around now, in cycles. */
const AROUND = [-2, 2], NOW = [0, 0];

const within = (ms: number, work: Promise<unknown>) => Promise.race([work, new Promise((resolve) => setTimeout(resolve, ms))]);
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export type { Light } from "./types.js";

/** The clock of the sound goes on in steps. */
const LATE_MS = 50;

/** What code did besides making a pattern. It holds from when the piece plays, not from when the code ran. */
interface Asides { settings: Setting[]; drawings: { pattern: Pattern; args: unknown[] }[]; hydra: boolean }

/** What fetched.ts has to do before it can make one; here it is all there. */
export const prepare = (): void => {};

export async function createEngine({ canvas, onCanvas, onShaderFrame, master, even = false, sight, onPlaying, onNote, onMissing, onLate, onUnfetched, onFetched, onProblem }: EngineOptions): Promise<Engine> {
  /** By their pattern, which some of a piece has in common with all of it. */
  const asides = new WeakMap<Pattern, Asides>();
  /** Lists of sounds on their way. */
  const lists = new Set<Promise<unknown>>();
  const fetching = <T>(list: Promise<T>): Promise<T> => {
    lists.add(list);
    void list.catch(() => {}).finally(() => lists.delete(list));
    return list;
  };
  const listed = () => within(LISTS_MS, Promise.allSettled(lists));

  let sound: Sound | null = null;
  const sounding = () => (sound ??= Sound.heard(master));
  /** What has been said of the piece that plays, and by sound the files that it goes without. Another one, or none, begins with an empty list. */
  let said = { once: new Set<string>(), without: new Map<string, Set<string>>() };
  const forget = () => { said = { once: new Set(), without: new Map() }; };
  const once = (what: string, say: () => void, of = said) => { if (of === said && !of.once.has(what)) of.once.add(what), say(); };
  const problem = (error: unknown, of = said) => { const message = messageOf(error); once(message, () => onProblem?.(message), of); };
  /** Notes that go without a file that could not be fetched, whatever plays, until it comes. Asked for each kind of note at every frame. */
  const lacking = new Map<string, Set<string>>();
  const called = ({ sound, variant, pitch }: Note) => `${sound}:${variant} ${pitch}`;
  const lacks = (note: Note, url: string) => void lacking.set(called(note), (lacking.get(called(note)) ?? new Set()).add(url));
  /** Its name may have another file behind it by now. */
  const found = (note: Note) => void lacking.delete(called(note));
  const unfetched = (note: Note, url: string, of: typeof said) => {
    lacks(note, url);
    const { sound, variant } = note;
    const name = variant ? `${sound}:${variant}` : sound, files = of.without.get(name) ?? new Set<string>();
    of.without.set(name, files.add(url));
    if (files.size === 1) once(`unfetched ${name}`, () => onUnfetched?.(name), of);
  };
  loaders.problem = problem;
  loaders.recovered = (url) => {
    for (const [note, files] of lacking) if (files.delete(url) && !files.size) lacking.delete(note);
    for (const [name, files] of said.without) if (files.delete(url) && !files.size) onFetched?.(name);
  };

  const transport = new Transport({
    now: () => sounding().context.currentTime,
    behind: () => { const { outputLatency, baseLatency } = sounding().context as AudioContext; return outputLatency || baseLatency || 0; },
    onNote: (hap, atSeconds, cps) => { const of = said; void note(hap, atSeconds, cps, of).catch((error) => problem(error, of)); },
    // Those that are held join in, the others are gone by, and what they all said of filters stands.
    onPassed(from, to, atSeconds) {
      const { piece, cps } = transport, of = said;
      if (!piece) return;
      const past = new Past(piece, cps);
      for (const it of past.heldSince(from, to)) if (!elsewhere(it)) void playNote(it, atSeconds + (it.from - Number(from)) / cps, cps, of).catch((error) => problem(error, of));
      sounding().passed(past.between(Number(from), Number(to)), atSeconds);
    },
    onProblem: problem,
    away: () => sight?.away ?? false,
    setInterval: (tick, ms) => everyWhile(sounding().context, tick, ms, sight),
    clearInterval: (stop) => (stop as () => void)(),
    onPlaying(playing) {
      core.setIsStarted(playing);
      if (playing) drawer.start(scene);
      else {
        supplies.stop();
        // What Strudel's own page says then: MIDI instruments that were started stop, and so does code that makes its sound itself.
        window.postMessage("strudel-stop", "*"); // a page that is a file has no address to name
        forget();
        core.reset_state();
        drawer.stop();
        cleanupDraw(true);
        for (const light of lights) light([], 0);
      }
      onPlaying?.(playing);
    },
  });

  async function note(hap: Hap, atSeconds: number, cps: number, of = said): Promise<void> {
    const { onSchedule } = hap.context as { onSchedule?: (hap: Hap, at: number, cps: number) => unknown };
    if (!elsewhere(hap)) {
      const it = noteOf(hap, null, false);
      if (!it) throw new Error(`"${String(hap.value)}" makes no sound: put .note() or .s() behind it`);
      await playNote(it, atSeconds, cps, of);
    }
    await onSchedule?.(hap, atSeconds, cps);
  }
  async function playNote(it: Note, atSeconds: number, cps: number, of: typeof said): Promise<void> {
    const { context } = sounding(), missing = sounding().missing(it), intime = context.currentTime < atSeconds;
    if (missing !== null) {
      if (!lists.size) once(`sound ${missing}`, () => onMissing?.(missing), of);
      return;
    }
    onNote?.(it);
    // Its moment goes by, and it is still being waited for.
    const late = () => { if (intime && context.currentTime > atSeconds && transport.playing) once(`late ${it.sound}`, () => onLate?.(it.sound), of); };
    const timer = setTimeout(late, (atSeconds - context.currentTime) * 1000 + LATE_MS);
    try {
      await sounding().play(it, atSeconds, cps);
      found(it);
      late();
    } catch (error) {
      if (!(error instanceof Unfetched)) throw error;
      unfetched(it, error.url, of);
    } finally {
      clearTimeout(timer);
    }
  }

  /** So many files are being made, or listened to, and whether somebody has asked meanwhile to let go of what they need. */
  let rendering = 0, letGo = false;

  /** What Strudel's own drawing takes for its scheduler. */
  const scene = {
    now: () => transport.now(),
    get pattern(): Pattern {
      const { piece, turns } = transport;
      if (!piece || !turns.length) return piece?.pattern ?? core.silence;
      if (joint?.turns !== turns) joint = { turns, pattern: ahead(piece, turns, core.stack) };
      return joint.pattern;
    },
  };
  /** Made once for the same turns: a picture asks at every frame. */
  let joint: { turns: readonly Turn[]; pattern: Pattern } | null = null;
  const place = onCanvas ?? ((own: HTMLCanvasElement) => {
    own.width = innerWidth;
    own.height = innerHeight;
    own.style.cssText += "pointer-events:none;position:fixed;inset:0;width:100%;height:100%";
    document.body.prepend(own);
  });
  const hydra = createHydra({ place, onFrame: onShaderFrame });
  /** Strudel's, but that a new canvas goes where the page wants it. */
  const drawContext = (id = "test-canvas", options?: { contextType?: string }) => {
    if (document.getElementById(id)) return getDrawContext(id, options);
    const own = document.createElement("canvas");
    own.id = id;
    place(own, id);
    return own.getContext(options?.contextType ?? "2d", { willReadFrequently: true });
  };
  const lights = new Set<Light>();
  if (canvas) canvas.id = "test-canvas";
  const context2d = canvas?.getContext("2d", { willReadFrequently: true });
  const drawer = new Drawer((haps: Hap[], cycle: number, _: unknown, painters?: ((...args: unknown[]) => void)[]) => {
    for (const light of lights) light(haps, cycle);
    painters?.forEach((paint) => paint(context2d, cycle, haps, AROUND));
  }, NOW);

  function arrived(piece: Piece): void {
    const { settings = [], drawings = [], hydra: shader = false } = asides.get(piece.pattern) ?? {};
    if (!shader) {
      hydra.clear();
      publish(false);
    }
    forget();
    sounding().set(settings);
    core.setPattern(piece.pattern);
    joint = null;
    cleanupDraw(true);
    for (const { pattern, args } of drawings) pattern.draw(...args);
    drawer.setDrawTime(piece.pattern.getPainters().length ? AROUND : NOW);
    drawer.invalidate(scene);
  }

  core.setTime(() => transport.now());
  core.setClockTime(() => sounding().context.currentTime);
  core.setCpsFunc(() => transport.cps);
  core.setScheduleFunc((hap: Hap, atSeconds: number, cps: number) => note(hap, atSeconds, cps));
  publish(false);

  function begin(code: string): Watch {
    let running = true;
    // The picture of code that was only shown goes with it. What plays keeps its own until the next piece arrives.
    if (!transport.playing && !/\binitHydra\b/.test(code)) hydra.clear();
    const aside: Asides = { settings: [], drawings: [], hydra: false };
    // With what the last piece may have registered.
    publish(hydra.running);
    reset();
    // Precedence for own names (`mine`, `my_*`): inline `samples({ mine: 'data:...' })` wins within
    // that piece (superdough overwrites soundMap[name]); otherwise a held sound plays; otherwise the
    // stand-in. Reinstate held/stand-in registrations and drop stale inline own-name samples from an
    // earlier piece before this code runs, and put them back if evaluation fails.
    const soundMap = heard.soundMap.get() as Record<string, unknown>;
    const priorOwn = new Map<string, unknown>();
    for (const key of Object.keys(soundMap)) if (isOwnName(key)) priorOwn.set(key, soundMap[key]);
    for (const [key, instrument] of ownInstruments) {
      if ((soundMap[key] as { data?: { type?: string } } | undefined)?.data?.type !== "ours") register(key, instrument);
    }
    for (const key of Object.keys(soundMap)) {
      if (isOwnName(key) && !ownInstruments.has(key) && (soundMap[key] as { data?: { type?: string } } | undefined)?.data?.type !== "ours") {
        delete soundMap[key];
      }
    }
    const read = scores.begin();
    const later = Object.fromEntries(SETTINGS.map((name) => [name, (...args: unknown[]) => (running ? void aside.settings.push([name, args]) : heard[name](...args))]));
    const listing = Object.fromEntries(["samples", "tables", "aliasBank", "doughsamples"].map((name) => [name, (...args: unknown[]) => fetching((names[name] as (...a: unknown[]) => Promise<unknown>)(...args))]));
    return {
      scope: {
        ...later, ...listing,
        score: read.score,
        loadWorklets: () => sounding().ready(),
        getDrawContext: drawContext,
        initHydra: (options?: Record<string, unknown>) => ((aside.hydra = true), hydra.init(options)),
        clearHydra: hydra.clear,
      },
      methods: { voicing: keepChords, draw: () => function (this: Pattern, ...args: unknown[]) { aside.drawings.push({ pattern: this, args }); return this; } },
      settle: listed,
      end(piece) {
        running = false;
        read.end(piece);
        if (piece) asides.set(piece.pattern, aside);
        else {
          const current = heard.soundMap.get() as Record<string, unknown>;
          for (const key of Object.keys(current)) if (isOwnName(key) && !priorOwn.has(key)) delete current[key];
          for (const [key, value] of priorOwn) current[key] = value;
        }
      },
    };
  }

  const ownInstruments = new Map<string, Instrument>();
  const isInlineOwn = (name: string): boolean => {
    const existing = heard.getSound(name) as { data?: { type?: string } } | undefined;
    return existing !== undefined && existing.data?.type !== "ours";
  };
  const ownSounds = createOwnSoundsApi({
    register(name, instrument) {
      const key = name.toLowerCase();
      ownInstruments.set(key, instrument);
      // Do not clobber an active piece's inline `samples({ mine: 'data:...' })` (for instance if
      // `restore()` finishes after `evaluate()`); the next evaluation without inline samples reinstates it.
      if (!isInlineOwn(key)) register(name, instrument);
    },
    shaping: heard as never,
    // Lazy: do not create the AudioContext until an own sound is decoded, built, or metered.
    context: () => sounding().context,
    keep: browserKeep(),
    inline: isInlineOwn,
  });

  const scores = new Scores({
    samples: recordings, shaping: heard as never, register, problem,
    has: (name) => heard.getSound(name) !== undefined,
    script: async () => (await import("../generated/score-js.js")).SCORE_JS,
    now: () => ({ cps: transport.cps, pieces: [...(transport.piece ? [transport.piece] : []), ...transport.turns.map(({ piece }) => piece)] }),
  });

  const evaluate = createRunner({
    core, transpiler, execute, begin,
    names: namesFor,
    cps: () => transport.cps,
    onTempo: (cps) => { transport.cps = cps; },
    onHush: () => engine.stop(),
  });

  /** Who was asked to play last has given up. What plays goes on, and needs its sounds. */
  const goOn = () => {
    const piece = transport.playing ? engine.playing : null;
    if (piece) void supplies.follow(piece, transport.asked() ?? 0);
    else supplies.stop();
  };

  /** The last one to ask to play, or to stop, is the one who is right. */
  let asked = 0;
  const load = async (piece: Pick<Piece, "cps" | "notes">, from: number, to: number) => {
    await listed();
    const { notes } = piece.notes(from, to, { most: 500, cps: transport.cps });
    await Promise.allSettled(notes.map((it) => sounding().load(it, piece.cps ?? transport.cps).then(() => found(it), (error) => { if (error instanceof Unfetched) lacks(it, error.url); })));
  };

  const supplies = supply(load, transport, () => goes(sounding().context));

  const rendered = (piece: Piece, options: RenderOptions) => render(piece, { cps: transport.cps, ...options }, (context) => Sound.into(context, master), asides.get(piece.pattern)?.settings ?? []);
  /** A page that nobody sees has other work to leave alone. */
  const seen = (signal: AbortSignal) => new Promise<void>((resolve, reject) => {
    const look = () => { if (document.visibilityState !== "hidden") over(resolve); }, over = (settle: () => void) => { document.removeEventListener("visibilitychange", look); settle(); };
    document.addEventListener("visibilitychange", look);
    signal.addEventListener("abort", () => over(() => reject(signal.reason)), { once: true });
    look();
  });
  const evenly = !even ? null : new Even({
    levels: new Levels((piece, options) => rendered(piece, { ...options, sampleRate: sounding().context.sampleRate })), seen,
    guess: (piece) => guess(piece, transport.cps),
    loudness: (piece) => loudnessOfNotes(piece, transport.cps),
    cps: () => transport.cps,
    gain: () => { const { level, context } = sounding(); return { param: level, now: context.currentTime }; },
  });
  const levelOf = async (piece: Piece, cps = transport.cps, signal?: AbortSignal) => evenly ? evenly.of(piece, cps, signal) : 1;

  const engine: Engine = {
    version: VERSION,
    check(code) {
      try {
        transpiler(code);
        return null;
      } catch (error) {
        return problemOf(error, code);
      }
    },
    async evaluate(code: string, options?: EvaluateOptions): Promise<Evaluated> {
      await fetchRare(code).catch(problem);
      const ran = await evaluate(code, options);
      // A bar of a quartet that comes late is eight bars of silence, so it is played before anybody hears the piece.
      if (ran.ok) await scores.ready(ran.piece, transport.cps, options?.signal);
      return ran;
    },
    async play(piece: Piece, { at, own, onArrive, signal }: PlayOptions = {}) {
      const mine = ++asked, past = new Past(piece, piece.cps ?? transport.cps);
      const first = transport.playing ? null : within(FIRST_SOUNDS_MS, load(piece, 0, 1));
      /** Its sounds have until its bar, and those of what plays have been sent for. */
      const from = (cycle: number) => { void supplies.follow(piece, cycle); return past.look(cycle); };
      await Promise.all([sounding().ready().catch(problem), first, at === undefined && within(PAST_MS, from(transport.asked() ?? 0))]);
      const entry = mine === asked && !signal?.aborted ? await evenly?.enter(piece, { playing: transport.playing, waits: at !== undefined, own }) : undefined;
      if (mine !== asked) return entry?.leave(), false;
      if (signal?.aborted) return entry?.leave(), goOn(), false;
      const bar = typeof at === "function" ? at() : at;
      if (bar !== undefined) void from(bar);
      return new Promise<boolean>((resolve) => {
        // It may arrive before `play` has come back.
        let giveUp = () => {};
        const given = () => giveUp(), over = (arrived: boolean) => { signal?.removeEventListener("abort", given); resolve(arrived); };
        signal?.addEventListener("abort", given, { once: true });
        giveUp = transport.play(piece, {
          at: bar,
          onArrive(cycle, seconds) {
            const another = entry?.another(seconds) ?? false;
            sounding().arrive(piece, past.at(cycle), seconds, transport.cps, another);
            entry?.arrive(seconds, another);
            onArrive?.();
            arrived(piece);
            scores.forget();
            over(true);
          },
          onGivenUp() {
            entry?.leave();
            scores.forget();
            over(false);
            if (mine === asked) goOn();
          },
        });
      });
    },
    stop() {
      asked++;
      supplies.stop();
      if (sound) sound.silence(), evenly?.stop();
      transport.stop();
      scores.forget();
    },
    get playing() { return transport.turns.at(-1)?.piece ?? transport.piece; },
    clock: transport,
    get cps() { return transport.cps; },
    set cps(cps) { transport.cps = cps; scores.forget(); },
    get audio() { return sounding().context as AudioContext; },
    get output() { return sounding().output; },
    sounds: {
      ready: Promise.resolve(),
      has: (name) => heard.getSound(name) !== undefined,
      names: () => Object.keys(heard.soundMap.get()),
      register,
      // Somebody looks again.
      load: (...what) => (letGo = false, load(...what)),
      taken: (note) => sounding().taken(note, transport.cps),
      // Asked of players that nobody has seen yet, too: they get no clock for it.
      silent: (note) => missingFrom(heard.getSound, note) !== null || lacking.has(called(note)),
    },
    own: ownSounds,
    async render(piece: Piece, options: RenderOptions) {
      rendering++;
      try {
        await listed();
        return await rendered(piece, { ...options, level: options.level ?? await levelOf(piece, options.cps, options.signal) });
      } finally {
        if (!--rendering && letGo) {
          letGo = false;
          if (!transport.playing) engine.rest();
        }
      }
    },
    levelOf,
    async editor(parent: HTMLElement, options?: EditorOptions): Promise<Editor> {
      const { createEditor } = await import("./editor.js");
      return createEditor(parent, options, (light) => (lights.add(light), () => lights.delete(light)));
    },
    rest() {
      // A file that is being made needs its sounds to the end, whoever looks.
      if (rendering) return void (letGo = true);
      kept.clear();
      scores.rest();
    },
    async dispose() {
      engine.stop();
      hydra.clear();
      lights.clear();
      void (sound?.context as AudioContext | undefined)?.close();
      heard.setAudioContext(null);
      heard.setSuperdoughAudioController(null);
      sound = null;
    },
  };
  return engine;
}
