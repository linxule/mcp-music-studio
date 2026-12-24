/**
 * @file How loud a pattern is as a whole, found by listening to some of it before anybody does: with one gain it is then
 * as loud as every other piece, and is not crushed by the limiter in front of the loudspeaker.
 *
 * A score is weighed from its notes (src/sound/level.ts). Here a note can be anything. Its notes tell which cycles are the
 * loud ones; the browser renders a few of those, off the page and much faster than they play, and that is weighed. What
 * is chosen depends on the piece alone, never on how quick the machine is.
 */
import { loudnessOf, sums, Weighing } from "../hearing/loudness.js";
import { Peaks } from "../hearing/peaks.js";
import { stripNonCode } from "../shared/viz-detect.js";
import { wordFor } from "../lanes/words.js";
import { diesAway, levelFor } from "../sound/level.js";
import { breathing } from "./breath.js";
import { FURTHEST, loopOf } from "./count.js";
import type { Note, Piece, RenderOptions } from "./engine.js";

/** Read are the cycles of a loop, or else so many, and no more than ten minutes. */
const READ = 256, READ_SECONDS = 600;
/** Rendered are so many of them. */
const HEARD = 6, HEARD_SECONDS = 12;
/** Past the limiter, so that it is the piece that is weighed. */
const UNTOUCHED = 1 / 64;
const RATE = 44_100;

/** How loud a voice is and what a microphone hears, nobody knows before. What waits for a hand is weighed as it sounds untouched, a fader where it stands. */
const ALIVE = /(?<![\w$.])(?:say|sing|mic)\s*\(/;
const isAlive = ({ code }: Piece) => ALIVE.test(stripNonCode(code));

// ----------------------------------------------------- what the notes say

const power = (decibels: number) => 10 ** (decibels / 10), decibels = (power: number) => 10 * Math.log10(power);

/** LUFS at a gain of 1, measured: a tone, what is driven till it cannot get louder, and the first tenth of a second of a drum, which is all there is to it. Of other recordings nobody knows. */
const [TONE, DRIVEN, DRUM, HAT, OTHER] = [-18, -7, -8, -15, -25];
/** And the noises. A crackle is white noise in which only `density` per cent of the samples are not silent (superdough/noise.mjs). */
const NOISES = new Map([["white", -15], ["pink", -28], ["brown", -40], ["crackle", -15]]);
const drum = /(^|_)(s?bd|sd|cp|clap|rim|[lmh]t|bassdrum\w*|kick\w*|snare\w*|tom\w*)$/, hat = /(^|_)(hh|oh|cr|rd|hihat|sh|cb|tb)$/;
/** What is struck or plucked and held is not much louder for being held. */
const STRUCK_SECONDS = 0.35;
const of = (value: unknown, unsaid: number) => (Number.isFinite(Number(value ?? NaN)) ? Number(value) : unsaid);
/** What a note adds, in seconds of 0 LUFS. */
function weightOf({ pitch, sound, gain, from, to, controls }: Note, cps: number): number {
  const hiss = NOISES.get(sound), seconds = Math.min(4, (to - from) / cps);
  if (pitch === null && hiss === undefined) return gain ** 2 * power(drum.test(sound) ? DRUM : hat.test(sound) ? HAT : OTHER) * 0.1;
  const { program } = wordFor(sound, true), lasts = program !== null && diesAway(program) ? Math.min(STRUCK_SECONDS, seconds) : seconds;
  if (of(controls.distort, 0) > 0 || of(controls.shape, 0) > 0) return (of(controls.postgain, 1) * of(controls.distortvol, 1) * of(controls.shapevol, 1)) ** 2 * power(DRIVEN) * lasts;
  const grains = sound === "crackle" ? Math.min(1, of(controls.density, 0.03) / 100) : 1;
  return gain ** 2 * power(hiss ?? TONE) * grains * lasts;
}

interface Cycle { cycle: number; notes: readonly Note[]; cps: number; weight: number }
const loudOf = ({ weight, cps }: Cycle) => weight * cps;
/** Those that count, as in BS.1770: what is 10 dB under the mean does not. */
function counting(cycles: readonly Cycle[]): { cycles: Cycle[]; loudness: number } {
  const mean = (all: readonly Cycle[]) => all.reduce((sum, c) => sum + c.weight, 0) / all.reduce((sum, c) => sum + 1 / c.cps, 0);
  const least = mean(cycles) / 10, loud = cycles.filter((c) => loudOf(c) > least);
  return { cycles: loud, loudness: decibels(mean(loud)) };
}

function read(piece: Piece, cycle: number, before: number): Cycle & { all: readonly Note[] } {
  const { notes: all } = piece.notes(cycle, cycle + 1, { cps: before });
  // The notes say how fast it goes; to ask the piece is to read it from its beginning again.
  const said = all.findLast((n) => Number(n.controls.cps) > 0), cps = said ? Number(said.controls.cps) : before, notes = all.filter((n) => n.gain > 0);
  return { cycle, notes, cps, all, weight: notes.reduce((sum, n) => sum + weightOf(n, cps), 0) };
}

/** The cycles that are looked at before a piece begins that nobody knows: few, for Play does not wait, and also of what comes later. */
const GUESSED = [0, 2, 4, 8, 16, 24, 32, 48];
/** Too soft is the better mistake: that it comes up a little is not heard, and that it goes down is. */
const DOUBT = 2;
/** About how loud a piece is written, in LUFS, from the notes alone and in a moment. Null where nothing sounds, or nobody can know. */
export async function loudnessOfNotes(piece: Piece, cps: number): Promise<number | null> {
  if (isAlive(piece)) return null;
  const cycles: Cycle[] = [], breath = breathing();
  let pace = piece.tempo(0, 1, cps)[0]!.cps;
  for (const cycle of GUESSED) {
    const it = read(piece, cycle, pace);
    pace = it.cps;
    if (it.weight > 0) cycles.push(it);
    await breath();
  }
  return cycles.length ? counting(cycles).loudness : null;
}
/** A first gain. Never louder than the piece is written. */
export async function guess(piece: Piece, cps: number): Promise<number> {
  const loudness = await loudnessOfNotes(piece, cps);
  return loudness === null ? 1 : levelFor(loudness + DOUBT, 0);
}

// ------------------------------------------------------ what is heard

/** Some cycles of a piece, one after the other, as a piece. */
function medley(piece: Piece, some: readonly Cycle[]): Piece {
  const notes = some.flatMap(({ cycle, notes }, i) => notes.map((n): Note => ({ ...n, from: n.from - cycle + i, to: n.to - cycle + i })));
  return Object.create(piece, {
    notes: { value: (from: number, to: number) => ({ notes: notes.filter((n) => n.from >= from && n.from < to), until: to, problem: null }) },
    tempo: { value: () => some.map(({ cps }, at) => ({ at, cps })) },
  }) as Piece;
}

/** As loud as it is without `level`: what is under -70 LUFS counts for nothing, so it is brought back before it is weighed. */
async function weigh(buffer: AudioBuffer, level: number, signal: AbortSignal): Promise<{ whole: number; peak: number } | null> {
  const squares: Float32Array[] = [], breath = breathing(), step = Math.round(buffer.sampleRate / 10);
  let peak = 0;
  for (let c = 0; c < 2; c++) {
    const x = buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1)), weighing = new Weighing(buffer.sampleRate), peaks = new Peaks(buffer.sampleRate);
    for (let from = 0; from < x.length; from += step) {
      const some = x.slice(from, from + step).map((v) => v / level);
      weighing.push(some);
      peaks.push(some);
      await breath();
      signal.throwIfAborted();
    }
    squares.push(weighing.done());
    peak = Math.max(peak, peaks.done().true);
  }
  const { integrated, truePeak } = loudnessOf(sums(squares[0]!, squares[1]!), peak);
  return integrated === null || truePeak === null ? null : { whole: integrated, peak: truePeak };
}

export type Render = (piece: Piece, options: RenderOptions) => Promise<AudioBuffer>;

/** The gain for this piece. 1 where nothing is heard, and where that cannot be known. */
async function find(render: Render, piece: Piece, cps: number, signal: AbortSignal): Promise<number> {
  if (isAlive(piece)) return 1;
  const breath = breathing(), all: (Cycle & { all: readonly Note[] })[] = [];
  for (let seconds = 0, pace = piece.tempo(0, 1, cps)[0]!.cps; all.length < READ && seconds < READ_SECONDS; ) {
    const it = read(piece, all.length, pace);
    all.push(it);
    seconds += 1 / (pace = it.cps);
    if (all.length === FURTHEST) {
      const loop = loopOf(all.flatMap((c) => c.all));
      if (loop && await comesRound(loop, pace)) {
        all.length = loop;
        break;
      }
    }
    await breath();
    signal.throwIfAborted();
  }
  const full = all.filter((c) => c.weight > 0);
  if (!full.length) return 1;
  /** A piece can go round for a long time and then have another part. Every fourth cycle tells, or nearly every part of a song. */
  async function comesRound(loop: number, cps: number): Promise<boolean> {
    for (let cycle = all.length; cycle < READ; cycle += 4) {
      if (Math.abs(read(piece, cycle, cps).weight - all[cycle % loop]!.weight) > 1e-9) return false;
      await breath();
      signal.throwIfAborted();
    }
    return true;
  }
  // Of those that count, in order of what they hold, the one in the middle of each sixth part stands for that part, and
  // the fullest for the last: the highest point of the piece is there. A short loop goes round, for the first moment of what is
  // measured counts less than the others. What the notes of the others weigh, beside theirs, is added.
  const { cycles, loudness } = counting(full), many = Math.max(1, Math.min(HEARD, Math.floor(HEARD_SECONDS * cycles[0]!.cps)));
  const ranked = cycles.sort((a, b) => loudOf(a) - loudOf(b)), some = Array.from({ length: many }, (_, i) => ranked[i === many - 1 ? ranked.length - 1 : Math.floor(((i + 0.5) * ranked.length) / many)]!).sort((a, b) => a.cycle - b.cycle);
  const heard = await weigh(await render(medley(piece, some), { from: 0, to: many, cps, sampleRate: RATE, tailSeconds: 0.5, level: UNTOUCHED, signal }), UNTOUCHED, signal);
  return heard ? levelFor(heard.whole + loudness - counting(some).loudness, heard.peak) : 1;
}

/** So many pieces are remembered, by their code. */
const REMEMBERED = 50;

interface Search { level: Promise<number>; wanted: number; given: AbortController }

export class Levels {
  private readonly found = new Map<string, number>();
  private readonly looking = new Map<string, Search>();

  constructor(private readonly render: Render) {}

  known(piece: Piece): number | undefined { return this.found.get(piece.code); }

  /** Rejects for whoever gives it up, and for nobody else. When nobody waits for it any more it is looked for no further. What cannot be rendered has the guess, and is tried again the next time. */
  of(piece: Piece, cps: number, signal?: AbortSignal): Promise<number> {
    const known = this.known(piece);
    if (signal?.aborted) return Promise.reject(signal.reason);
    if (known !== undefined) return Promise.resolve(known);
    const search = this.looking.get(piece.code) ?? this.look(piece, cps);
    search.wanted++;
    if (!signal) return search.level;
    return new Promise((resolve, reject) => {
      const giveUp = () => {
        reject(signal.reason);
        if (--search.wanted > 0) return;
        this.over(piece.code, search);
        search.given.abort();
      };
      signal.addEventListener("abort", giveUp, { once: true });
      void search.level.then((level) => { signal.removeEventListener("abort", giveUp); resolve(level); });
    });
  }

  private look(piece: Piece, cps: number): Search {
    const { code } = piece, given = new AbortController();
    const level = find(this.render, piece, cps, given.signal).then((gain) => {
      this.found.set(code, gain);
      if (this.found.size > REMEMBERED) this.found.delete(this.found.keys().next().value!);
      return gain;
    }, async (error: unknown) => {
      if (given.signal.aborted) return 1;
      console.debug("The level of this piece is not known:", error);
      return guess(piece, cps).catch(() => 1);
    }).finally(() => this.over(code, search));
    const search: Search = { level, wanted: 0, given };
    this.looking.set(code, search);
    return search;
  }
  private over(code: string, search: Search): void { if (this.looking.get(code) === search) this.looking.delete(code); }
}
