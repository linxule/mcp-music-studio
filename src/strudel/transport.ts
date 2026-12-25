/**
 * @file Goes round with a piece: asks it for its notes a little ahead of the music and hands each on
 * with the moment it is due. Strudel's own scheduler (`Cyclist`) does the same for one pattern;
 * this one also knows of a piece that takes over at a bar to come, with its own tempo.
 */
import type { Clock, Hap, Pattern, Piece } from "./engine.js";
import { DEFAULT_CPS } from "./piece.js";

/** Seconds from asking for a note to hearing it. */
export const LATENCY = 0.1;
/** How much is asked for at a time, how often, and how far ahead of that: Strudel's own numbers. */
const STEP = 0.05, EVERY = 0.1, AHEAD = 0.1;
/** A page that draws a lot lets the timer wait. Then more is asked for ahead, up to this much, and little by little less again. */
const MOST_AHEAD = 0.6, CALMING = 0.995;
/** And this far on a page that nobody sees, which may be woken once a second. */
const AWAY_AHEAD = 1.5;
/** Less than this many cycles is nothing. Strudel makes one fraction of both its ends, and finds the note that begins there twice. */
const NOTHING = 1e-9;

export interface TransportOptions {
  /** Seconds, on the clock that notes are due by. It may stand still: then so does the music. */
  now(): number;
  /** Seconds between handing sound over and hearing it. */
  behind?(): number;
  /** Nobody sees the page (src/at-rest.ts). */
  away?(): boolean;
  onNote(hap: Hap, atSeconds: number, cps: number): void;
  /** From this cycle to that one nobody was given any notes: it was too late for them. Said before the next note, with the moment when the first was due. */
  onPassed?(from: number, to: number, atSeconds: number): void;
  onPlaying?(playing: boolean): void;
  /** A piece could not be asked for its notes: silence where they would be. */
  onProblem?(message: string): void;
  setInterval?(tick: () => void, ms: number): unknown;
  clearInterval?(timer: unknown): void;
}

interface Since { cycle: number; seconds: number }
export interface Turn {
  piece: Piece;
  at: number;
  /** Before the first of its notes is asked for. In which cycle, and when that is heard, on the clock that notes are due by. */
  onArrive?(cycle: number, seconds: number): void;
  /** Its bar will not come: the music has stopped, or something else plays there. */
  onGivenUp?(): void;
}
/** Strudel counts in fractions. One that was got from it is given back as it was. */
type Cycle = number | { valueOf(): number };

export class Transport implements Clock {
  piece: Piece | null = null;
  /** Those that wait for their bar, in that order. */
  turns: readonly Turn[] = [];
  private timer: unknown = null;
  /** The next stretch to ask for begins here, in seconds; null before the first. */
  private phase: number | null = null;
  private until: Cycle = 0;
  private ahead = AHEAD;
  private last: number | null = null;
  /** What it was too late for began here. */
  private passed: number | null = null;
  private tempo = DEFAULT_CPS;
  /** Since when it has been so: from here a cycle is counted in seconds. Null when that is still to be seen. */
  private since: Since | null = null;
  /** And before that: what is heard is behind what is asked for. */
  private before: (Since & { tempo: number }) | null = null;

  constructor(private readonly o: TransportOptions) {}

  get playing(): boolean { return this.timer !== null; }

  get cps(): number { return this.tempo; }
  set cps(cps: number) {
    if (cps > 0 && cps !== this.tempo) this.change(cps, null);
  }
  private change(tempo: number, since: Since | null): void {
    if (this.since) this.before = { ...this.since, tempo: this.tempo };
    this.tempo = tempo;
    this.since = since;
  }

  heard(): number | null {
    return this.playing ? this.cycleAt(this.o.now() - LATENCY - (this.o.behind?.() ?? 0)) : null;
  }
  asked(): number | null { return this.playing ? Number(this.until) : null; }

  /** The cycle that Strudel's own scheduler would say it is: ahead of what is heard. */
  now(): number { return this.playing ? this.cycleAt(this.o.now() - STEP) : 0; }

  /** Gives back how to give it up while it waits. */
  play(piece: Piece, { at, ...told }: Partial<Omit<Turn, "piece">> = {}): () => void {
    if (this.playing && at !== undefined && at > Number(this.until)) {
      const turn: Turn = { piece, at, ...told };
      // Who waits for that bar, or a later one, will not be heard. An earlier one still has its bars.
      this.leave((other) => other.at >= at);
      this.turns = [...this.turns, turn];
      return () => this.leave((other) => other === turn);
    }
    this.leave(() => true);
    this.arrive({ piece, at: Number(this.until), ...told }, this.phase ?? this.o.now());
    if (!this.playing) this.start();
    return () => {};
  }
  private leave(who: (turn: Turn) => boolean): void {
    const { turns } = this;
    this.turns = turns.filter((turn) => !who(turn));
    for (const turn of turns) if (who(turn)) turn.onGivenUp?.();
  }

  stop(): void {
    this.piece = null;
    if (this.timer === null) return;
    (this.o.clearInterval ?? ((timer) => clearInterval(timer as number)))(this.timer);
    this.timer = this.phase = this.last = this.passed = this.since = this.before = null;
    this.until = 0;
    this.leave(() => true);
    this.o.onPlaying?.(false);
  }

  private start(): void {
    this.until = 0;
    this.timer = (this.o.setInterval ?? ((tick, ms) => setInterval(tick, ms)))(() => this.go(), EVERY * 1000);
    this.go();
    this.o.onPlaying?.(true);
  }

  private arrive({ piece, at, onArrive }: Turn, seconds: number): void {
    this.piece = piece;
    this.passed = null;
    onArrive?.(at, seconds + LATENCY);
    if (piece.cps !== null) this.cps = piece.cps;
  }

  private cycleAt(seconds: number): number {
    const { since, before } = this;
    if (before && (!since || seconds < since.seconds)) return before.cycle + (seconds - before.seconds) * before.tempo;
    return since ? since.cycle + (seconds - since.seconds) * this.tempo : Number(this.until);
  }
  private secondsAt(cycle: number): number {
    return this.since!.seconds + (cycle - this.since!.cycle) / this.tempo;
  }

  private go(): void {
    // How long a browser lets the timer wait where nobody looks says nothing of the time after that.
    const now = this.o.now(), away = this.o.away?.() ?? false, late = away || this.last === null ? 0 : now - this.last - EVERY;
    this.last = away ? null : now;
    this.ahead = Math.min(MOST_AHEAD, Math.max(AHEAD, this.ahead * CALMING, late * 1.2 + STEP));
    this.phase ??= now + 0.01;
    while (this.playing && this.phase !== null && this.phase < now + EVERY + (away ? AWAY_AHEAD : this.ahead)) {
      this.since ??= { cycle: Number(this.until), seconds: this.phase };
      const end: number = this.phase + STEP;
      this.stretch(end, this.phase < now);
      this.phase = end;
    }
  }

  /** Everything up to `end` seconds. What should have been heard by now is passed over. */
  private stretch(end: number, late: boolean): void {
    // Each time round is another tempo, or another piece. A code that changes them without end gets no further.
    for (let guard = 0; guard < 1000; guard++) {
      const to = this.cycleAt(end), turn = this.turns[0];
      if (to - Number(this.until) < NOTHING) return;
      const stop = turn && turn.at < to ? turn.at : to;
      if (late) this.passed ??= Number(this.until);
      else if (this.passed !== null) this.o.onPassed?.(this.passed, Number(this.until), this.secondsAt(this.passed) + LATENCY), (this.passed = null);
      const changed = late || !this.piece || stop - Number(this.until) < NOTHING ? null : this.ask(this.piece, this.until, stop);
      this.until = changed ?? stop;
      if (changed !== null || stop === to) continue;
      this.turns = this.turns.slice(1);
      // A tempo that begins with the piece begins at its bar, not where the asking has got to.
      const since = { cycle: stop, seconds: this.secondsAt(stop) };
      this.arrive(turn!, since.seconds);
      this.since ??= since;
    }
  }

  /** Hands on the notes of a stretch. Where one of them changes the tempo it stops before that note, and says where. */
  private ask({ pattern }: Piece, from: Cycle, to: number): Cycle | null {
    let haps: Hap[];
    try {
      haps = pattern.queryArc(from as number, to, { _cps: this.tempo, cyclist: "cyclist", propagateExceptions: true });
    } catch (error) {
      this.o.onProblem?.(error instanceof Error ? error.message : String(error));
      return null;
    }
    const tempoOf = (hap: Hap): number | null => {
      const cps = (hap.value as { cps?: unknown } | null | undefined)?.cps;
      return typeof cps === "number" && cps > 0 ? cps : null;
    };
    const due = haps
      .filter((hap) => hap.hasOnset() || hap.context.processParts)
      .map((hap) => ({ hap, at: Number(hap.part.begin), cps: tempoOf(hap) }))
      .sort((a, b) => a.at - b.at || Number(b.cps !== null) - Number(a.cps !== null));
    for (const { hap, at, cps } of due) {
      if (cps !== null && cps !== this.tempo) {
        this.change(cps, { cycle: at, seconds: this.secondsAt(at) });
        return hap.part.begin as Cycle;
      }
      this.o.onNote(hap, this.secondsAt(at) + LATENCY, this.tempo);
    }
    return null;
  }
}

/** What there is to see ahead: of pieces that take turns, each on its side of the bar. */
export function ahead(piece: Piece, turns: readonly Turn[], stack: (...patterns: Pattern[]) => Pattern): Pattern {
  const start = (hap: Hap) => Number((hap.whole ?? hap.part).begin);
  return turns.reduce((before, { piece, at }) => stack(before.filterHaps((hap: Hap) => start(hap) < at), piece.pattern.filterHaps((hap: Hap) => start(hap) >= at)), piece.pattern);
}
