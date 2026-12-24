/**
 * @file The player listens to a piece by itself: it renders it with the browser's offline renderer, and
 * a thread of its own hears it. Nothing is played, nothing that plays is disturbed, and nothing is kept.
 *
 * Both pages call one function each, `hearScore` and `hearPattern`, and get what was heard, or null:
 * it was given up, or this browser has no threads for it. Then nothing is known, and whoever asked says so.
 * Of a pattern on a slow device `parts` may be empty: there was time for the whole and not for each.
 */
import { HEARING_JS } from "../generated/hearing-js.js";
import type { Samples } from "../sound/samples.js";
import type { Bars, Heard, Written } from "./heard.js";
import { barsOf, notesOf, partsOf, RATE, secondsOf as lengthOf, soundOf, type Playable } from "./score.js";
import type { Answer, Begin, End, Take } from "./worker.js";

export interface Options {
  /** Another piece came, or the player goes. */
  signal?: AbortSignal;
  /** Milliseconds after which no more is rendered. What was heard by then is told, and is an excerpt. */
  most?: number;
}

/** Long enough for three minutes of music on a computer, or one on a slow phone. */
const MOST = 20_000;
/**
 * And this much music, in seconds of all parts together: four minutes of a quartet, one of an orchestra, and on what is
 * held in the hand a third of it. What notes are looked for in stays until the end, some 80 KB a second for each part, and
 * what was rendered until the browser clears it away. Measured in Chromium: three minutes of a quartet took 700 MB for a
 * moment, 270 of them in use.
 */
const mostPartSeconds = () => (globalThis.matchMedia?.("(pointer: coarse)").matches ? 320 : 960);

/** One thread for one piece. */
class Listening {
  private constructor(private readonly worker: Worker, private readonly url: string) {}

  static async start(begin: Begin["begin"]): Promise<Listening | null> {
    let url = "";
    try {
      url = URL.createObjectURL(new Blob([HEARING_JS], { type: "text/javascript" }));
      const it = new Listening(new Worker(url), url);
      if ((await it.answer()) !== "ready") throw new Error("It did not begin");
      it.worker.postMessage({ begin } satisfies Begin);
      return it;
    } catch (error) {
      console.debug("Nobody can listen here:", error);
      URL.revokeObjectURL(url);
      return null;
    }
  }

  private answer(): Promise<Answer> {
    return new Promise((done, failed) => {
      this.worker.onmessage = ({ data }: MessageEvent<Answer>) => (typeof data === "object" && "error" in data ? failed(new Error(data.error)) : done(data));
      this.worker.onerror = (event) => failed(new Error(event.message || "The thread was not allowed"));
    });
  }

  /** The samples are handed over, not copied. */
  async take(slice: Take): Promise<void> {
    const all = [...(slice.mix ?? []), ...(slice.before ?? []), ...slice.parts.flatMap((channels) => channels ?? [])];
    this.worker.postMessage(slice, [...new Set(all.map((x) => x.buffer as ArrayBuffer))]);
    await this.answer();
  }

  async end(end: End["end"]): Promise<Heard> {
    this.worker.postMessage({ end } satisfies End);
    return ((await this.answer()) as { heard: Heard }).heard;
  }

  stop(): void {
    this.worker.terminate();
    URL.revokeObjectURL(this.url);
  }
}

/** The bars that were heard as far as `seconds`. */
function until({ at, numbers }: Bars, seconds: number): Bars {
  const whole = at.slice(1).filter((end) => end <= seconds + 0.01).length;
  return { at: at.slice(0, whole + 1), numbers: numbers.slice(0, whole) };
}

async function heardBy(listening: Listening, signal: AbortSignal | undefined, work: () => Promise<Heard | null>): Promise<Heard | null> {
  const stop = () => listening.stop();
  signal?.addEventListener("abort", stop, { once: true });
  try {
    return signal?.aborted ? null : await Promise.race([work(), new Promise<null>((done) => signal?.addEventListener("abort", () => done(null), { once: true }))]);
  } finally {
    signal?.removeEventListener("abort", stop);
    stop();
  }
}

/** A score, as the player would play it at the written tempo with nobody muted. All its recordings are fetched. */
export async function hearScore(playable: Playable, samples: Samples, { signal, most = MOST, room = true }: Options & { room?: boolean } = {}): Promise<Heard | null> {
  const notes = notesOf(playable), parts = partsOf(playable.performance).map(({ name }) => ({ name, notes: notes.filter((n) => n.part === name) }));
  const listening = await Listening.start({ rate: RATE, parts });
  if (!listening) return null;
  const of = lengthOf(playable, room);
  return heardBy(listening, signal, async () => {
    const began = performance.now();
    let [taking, seconds, excerpt] = [Promise.resolve(), 0, false];
    for await (const slice of soundOf(playable, samples, { room, signal })) {
      // One slice is heard while the next is rendered, and there are never more than two.
      await taking;
      seconds += slice.mix[0].length / RATE;
      taking = listening.take(slice);
      if ((excerpt = seconds < of - 0.01 && (performance.now() - began > most || seconds * parts.length > mostPartSeconds()))) break;
    }
    await taking;
    if (signal?.aborted || !seconds) return null;
    return listening.end({ bars: until(barsOf(playable), seconds), excerpt, ...(excerpt ? { of } : {}) });
  });
}

// What is needed of a pattern and of its engine, src/strudel/engine.ts: this file does not depend on it.
export interface Note { from: number; to: number; pitch: number | null; sound: string; variant: number; gain: number; places: readonly { from: number }[]; controls: Readonly<Record<string, unknown>> }
export interface Piece<N extends Note> { notes(from: number, to: number): { notes: readonly N[] }; tempo(from: number, to: number, cps?: number): { at: number; cps: number }[] }
export interface Renders<P> {
  render(piece: P, options: { from: number; to: number; cps?: number; sampleRate?: number; tailSeconds?: number; signal?: AbortSignal }): Promise<AudioBuffer>;
}

/** The same piece with some of its notes. Those that make another part step back still do, but are not heard. */
const some = <N extends Note, P extends Piece<N>>(piece: P, has: (note: N) => boolean): P =>
  Object.create(piece, { notes: { value: (...asked: [from: number, to: number]) => {
    const all = piece.notes(...asked);
    return { ...all, notes: all.notes.flatMap((note) => (has(note) ? [note] : note.controls.duckorbit === undefined ? [] : [{ ...note, controls: { ...note.controls, postgain: 0 } }])) };
  } } }) as P;

/** A part of a pattern, as the page calls it, and which notes are its own. */
export interface Lane<N> { name: string; has(note: N): boolean }

export interface Cycles {
  from: number;
  to: number;
  /** For a piece that names no tempo. */
  cps: number;
}

/** After its last cycle a pattern goes on: this much more is heard, so that what rings has rung. */
const TAIL = 0.5;

/** Some cycles of a pattern, whole and lane by lane. Cycles are called bars, and the first is bar 1. */
export async function hearPattern<N extends Note, P extends Piece<N>>(engine: Renders<P>, piece: P, lanes: readonly Lane<N>[], { from, to, cps }: Cycles, { signal, most = MOST }: Options = {}): Promise<Heard | null> {
  const seconds = secondsOf(piece, from, to, cps), { notes } = piece.notes(from, to), ducked = duckedOf(notes, seconds);
  // Who has nothing to play in these cycles, or is turned all the way down, is not listened for.
  const parts = lanes.filter(({ has }) => notes.some((n) => has(n) && n.gain > 0)).map(({ name, has }) => ({ name, has, notes: notes.filter(has).map((note) => ({ ...writtenOf(note, name, seconds), ...(ducked(note) ? { gain: 0 } : {}) })) }));
  if (!parts.length) return null;
  const listening = await Listening.start({ rate: RATE, parts: parts.map(({ name, notes }) => ({ name, notes })) });
  if (!listening) return null;
  // What is given up here goes on in the engine until it is told so, and so does what takes too long.
  const late = new AbortController(), stop = () => late.abort(), timer = setTimeout(stop, most);
  signal?.addEventListener("abort", stop, { once: true });
  const render = async (what: P) => {
    const buffer = await engine.render(what, { from, to, cps, sampleRate: RATE, tailSeconds: TAIL, signal: late.signal }).catch((error: unknown) => { if (!late.signal.aborted) throw error; });
    return buffer && Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, c) => buffer.getChannelData(c).slice());
  };
  try {
    return await heardBy(listening, signal, async () => {
      const began = performance.now(), mix = await render(piece);
      if (!mix) return null;
      await listening.take({ mix, parts: [] });
      const begun = performance.now();
      let taken = 0;
      for (const { has } of parts) {
        // On a slow device it is seen after the first part that there is no time for all of them.
        const now = performance.now(), each = taken && (now - begun) / taken;
        const channels = now - began + each * (parts.length - taken) < most && (await render(some<N, P>(piece, has)));
        if (!channels) break;
        await listening.take({ parts: parts.map((_, i) => (i === taken ? channels : undefined)) });
        taken++;
      }
      const cycles = Array.from({ length: to - from }, (_, i) => from + i);
      // Half the parts say nothing about who covers whom: all of them, or none, and then the whole by itself.
      return listening.end({ bars: { at: [...cycles, to].map(seconds), numbers: cycles.map((c) => c + 1) }, excerpt: true, whole: taken < parts.length });
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

/** Seconds from the first cycle to any other. */
function secondsOf(piece: Pick<Piece<Note>, "tempo">, from: number, to: number, cps: number): (cycle: number) => number {
  let sum = 0;
  const steps = piece.tempo(from, to, cps).map((tempo, i, all) => {
    if (i) sum += (tempo.at - all[i - 1]!.at) / all[i - 1]!.cps;
    return { ...tempo, seconds: sum };
  });
  return (cycle) => { const step = steps.findLast((s) => s.at <= cycle) ?? steps[0]!; return step.seconds + (cycle - step.at) / step.cps; };
}

const number = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);

/** Which notes begin while another makes their orbit step back: they were meant to be hardly heard. */
export function duckedOf(notes: readonly Note[], seconds: (cycle: number) => number): (note: Note) => boolean {
  const list = (x: unknown) => String(x ?? "").split(/[:,]/).filter(Boolean);
  const longest = (x: unknown) => Math.max(0, ...list(x).map(Number).filter(Number.isFinite));
  const ducks = notes.filter((n) => n.controls.duckorbit !== undefined).map(({ from, controls: c }) => ({ at: seconds(from), until: seconds(from) + longest(c.duckonset) + (longest(c.duckattack) || 0.1), orbits: list(c.duckorbit) }));
  return ({ from, controls }) => { const at = seconds(from), orbit = String(controls.orbit ?? 1); return ducks.some((d) => d.orbits.includes(orbit) && at >= d.at - 1e-3 && at < d.until); };
}

/** Controls that leave a sound its overtones. With any other nothing is said about its pitch. */
const STRAIGHT = /^(s|n|i|id|note|gain|velocity|postgain|pan|room\w*|delay(time|feedback)?|orbit|clip|duration|attack|decay|sustain|release|bank|color|cps|cut|duck\w*|compressor\w*|anchor|mode|dictionary|octave|analyze|label|markcss)$/;
/** A low-pass filter so far above a note, as a factor, leaves alone what is asked of it. */
const ABOVE = 6;
const bent = ({ pitch, controls }: Note) => Object.entries(controls).some(([name, value]) => value !== undefined && !STRAIGHT.test(name) && !(name === "cutoff" && pitch !== null && number(value) > ABOVE * 440 * 2 ** ((pitch - 69) / 12)));

export function writtenOf(note: Note, part: string, seconds: (cycle: number) => number): Written {
  const { release, room, delay, delaytime, delayfeedback } = note.controls;
  // An echo sounds as long as it takes to fall by 30 dB.
  const echo = number(delay) > 0 ? (number(delaytime) || 0.25) * Math.min(12, 3.5 / -Math.log10(Math.min(0.98, Math.max(0.05, number(delayfeedback) || 0.5)))) : 0;
  return {
    at: seconds(note.from), until: seconds(note.to), pitch: note.pitch, part, gain: note.gain, sound: `${note.sound}:${note.variant}`, ...(bent(note) ? { bent: true } : {}),
    rings: Math.min(8, 0.1 + number(release) + (number(room) > 0 ? 0.8 : 0) + echo), id: note.places[0]?.from,
  };
}
