/**
 * @file The level of what plays: whose it is, from when on, and how it gets there.
 *
 * Another piece brings its own level. What somebody changes in the piece they hear does not move it: whoever turns a part
 * down wants it softer, and whoever mutes the drums does not want the rest to grow. So a changed piece has the level of
 * the one that it was made from. A code keeps the level that it was heard with for as long as the page is open: after
 * Stop and Play, taken back, and in a file.
 * Only one that has grown much louder comes down again: a piece that somebody writes line by line begins as one soft tone,
 * and with the level of that the whole band would be crushed in the limiter.
 */
import type { Piece } from "./engine.js";
import type { Levels } from "./level.js";

/** A piece that nobody knows begins at a guess. What is found while it plays is reached in this time, the same number of decibels every moment. */
const GLIDE_SECONDS = 2;
/** By then it has settled. What is found later is reached so slowly that nobody hears it move. */
const SETTLED_SECONDS = 5, DECIBELS_A_SECOND = 0.5;
/** A version that is to be turned up: not at once, for what still rings of the one before swells with it. */
const RISE_SECONDS = 1;
/** One that is to be turned down is down when its first note comes. */
const FALL_SECONDS = 0.03;
/** But not by more than this, which is 3 dB. */
const SWELL = 1.41;
/** Decibels by which a changed piece may be louder than the one it was made from; the limiter has room for that. */
const GROWN = 3;
/** The most that levelFor turns anything up. */
const MOST = 2;
/** So many codes are remembered. */
const REMEMBERED = 50;

/** Of 48 pieces no two had more than 55% of their words in common, and none less than 66% with itself after an edit. */
const ALIKE = 0.6;
/** Whether one code is a changed version of the other. */
export function alike(a: string, b: string): boolean {
  const words = (code: string) => code.replace(/\/\/.*$|\/\*[^]*?\*\//gm, "").match(/[\p{L}\p{N}_$.#]+/gu) ?? [];
  const [one, other] = [words(a), words(b)], left = new Map<string, number>();
  for (const word of one) left.set(word, (left.get(word) ?? 0) + 1);
  let both = 0;
  for (const word of other) if (left.get(word)) both++, left.set(word, left.get(word)! - 1);
  return a === b || 2 * both > ALIKE * (one.length + other.length);
}

interface Way { from: number; to: number; begins: number; ends: number }
const whereOn = ({ from, to, begins, ends }: Way, seconds: number) => seconds >= ends ? to : seconds <= begins ? from : from * (to / from) ** ((seconds - begins) / (ends - begins));

/** A gain that knows where it is on its way: not every browser says so. */
export class Glide {
  private way: Way = { from: 1, to: 1, begins: 0, ends: 0 };
  /** Until that begins, this. */
  private before = this.way;

  at(seconds: number): number { return whereOn(seconds < this.way.begins ? this.before : this.way, seconds); }

  to(gain: AudioParam, to: number, begins: number, seconds: number): void {
    // One that has not begun yet never does.
    if (begins > this.way.begins) this.before = this.way;
    const { before } = this, from = whereOn(before, begins);
    gain.cancelScheduledValues(begins);
    // It goes on as it went until then. What ends at that very moment has just been cancelled too.
    if (before.begins < begins && begins <= before.ends) gain.exponentialRampToValueAtTime(from, begins);
    else gain.setValueAtTime(from, begins);
    if (seconds > 0) gain.exponentialRampToValueAtTime(to, begins + seconds);
    else gain.setValueAtTime(to, begins);
    this.way = { from, to, begins, ends: begins + seconds };
  }
}

export interface EvenOptions {
  levels: Pick<Levels, "known" | "of">;
  /** Where to begin with a piece as long as nobody knows. */
  guess(piece: Piece): Promise<number>;
  /** About how loud it is written, in LUFS. Null: nobody can know. */
  loudness(piece: Piece): Promise<number | null>;
  /** The gain of the piece that came last, and what time it is there. */
  gain(): { param: AudioParam; now: number };
  cps(): number;
  /** Settles when somebody sees the page. Rejects when it is given up before. */
  seen(signal: AbortSignal): Promise<void>;
}

/** A piece on its way to being heard. */
export interface Entry {
  /** To be asked before it arrives: what still rings of the one before has no place any more, for that was another piece, or it would swell. */
  another(atSeconds: number): boolean;
  /** Its first note is due at this moment. `anew`: its gain is a new one, for what rings of the one before stays behind with the old. */
  arrive(atSeconds: number, anew: boolean): void;
  /** It will not be heard. */
  leave(): void;
}

export class Even {
  /** Whose level each code had when it was heard last. The latest is at the end. */
  readonly whose = new Map<string, Piece>();
  private heard: string | null = null;
  private search: AbortController | null = null;
  /** The same for one that may have grown. */
  private growth: AbortController | null = null;
  glide = new Glide();

  constructor(private readonly o: EvenOptions) {}

  /** The level a file of this piece has: the one it was heard with, and else its own. */
  of(piece: Piece, cps: number, signal?: AbortSignal): Promise<number> {
    return this.o.levels.of(this.whose.get(piece.code) ?? piece, cps, signal);
  }
  private hears(code: string, whose: Piece): void {
    this.heard = code;
    this.whose.delete(code);
    this.whose.set(code, whose);
    if (this.whose.size > REMEMBERED) this.whose.delete(this.whose.keys().next().value!);
  }

  /** `playing`: something plays that it takes over from, at a bar to come if it `waits`. `own` says whether it brings its own level; else their texts do. */
  async enter(piece: Piece, { playing, waits, own }: { playing: boolean; waits: boolean; own?: boolean }): Promise<Entry> {
    const { levels, cps } = this.o, { heard } = this;
    if (playing && heard !== null && !(own ?? !alike(heard, piece.code))) {
      return {
        another: () => false,
        arrive: () => {
          const whose = this.whose.get(this.heard!)!;
          this.hears(piece.code, whose);
          this.mind(piece, whose);
        },
        leave() {},
      };
    }
    const whose = this.whose.get(piece.code) ?? piece, search = new AbortController();
    let found = levels.known(whose), entered: number | null = null;
    const first = found ?? await this.first(whose);
    const look = async () => {
      await this.o.seen(search.signal);
      found = await levels.of(whose, cps(), search.signal);
      if (entered !== null) this.goes(found, entered);
    };
    const begin = () => void look().catch(() => {});
    // There is time until its bar: with luck it is known by then.
    if (found === undefined && waits) begin();
    // Not `own`: a version that the model sends brings its own level, and a chord cut under it would leave a hole until its next one.
    const another = (atSeconds: number) => this.heard === null || !alike(this.heard, piece.code) || (found ?? first) > SWELL * this.glide.at(atSeconds);
    return {
      another,
      arrive: (atSeconds, anew) => {
        this.search?.abort();
        this.search = search;
        const level = found ?? first, { param, now } = this.o.gain();
        this.hears(piece.code, whose);
        entered = Math.max(now, atSeconds);
        this.mind(piece, whose, entered);
        if (anew) this.glide = new Glide();
        if (anew || !playing) this.glide.to(param, level, now, 0);
        else if (level > this.glide.at(entered)) this.glide.to(param, level, entered, RISE_SECONDS);
        else this.glide.to(param, level, Math.max(now, entered - FALL_SECONDS), Math.min(FALL_SECONDS, entered - now));
        if (found === undefined && !waits) begin();
      },
      leave: () => search.abort(),
    };
  }

  /** The music has stopped, and there is a new gain. Nobody needs to know any more, but whoever goes on by hand is to be as loud as before. */
  stop(): void {
    this.search?.abort();
    this.growth?.abort();
    const { param, now } = this.o.gain();
    this.glide.to(param, this.glide.at(now), now, 0);
  }

  /** To what has been found while it plays: soon, if it has just begun, and else so slowly that nobody hears it. */
  private goes(level: number, entered = -Infinity): void {
    const { param, now } = this.o.gain(), begins = Math.max(now, entered), apart = Math.abs(20 * Math.log10(level / this.glide.at(begins)));
    this.glide.to(param, level, begins, begins - entered < SETTLED_SECONDS ? GLIDE_SECONDS : Math.max(GLIDE_SECONDS, apart / DECIBELS_A_SECOND));
  }

  /** A changed piece with the level of another. If it has grown too loud for that, by its notes and then by its sound, it gets its own. */
  private mind(piece: Piece, whose: Piece, entered?: number): void {
    this.growth?.abort();
    if (whose.code === piece.code) return;
    const { signal } = (this.growth = new AbortController()), { levels, loudness, seen, cps } = this.o;
    void (async () => {
      const before = await loudness(whose), after = await loudness(piece);
      if (before === null || after === null || after - before < GROWN) return;
      await seen(signal);
      const [own, now] = [await levels.of(piece, cps(), signal), await levels.of(whose, cps(), signal)];
      if (signal.aborted || 20 * Math.log10(now / own) < GROWN) return;
      this.whose.set(piece.code, piece);
      this.goes(own, entered);
    })().catch(() => {});
  }

  /** Where it begins while nobody knows. For a version of what was heard: as far from that one's level as one guess is from the other. */
  private async first(piece: Piece): Promise<number> {
    const { levels, guess } = this.o, mine = await guess(piece), heard = this.heard === null ? undefined : this.whose.get(this.heard), known = heard && levels.known(heard);
    if (!known || !alike(heard.code, piece.code)) return mine;
    return Math.min(MOST, (known * mine) / await guess(heard));
  }
}
