/**
 * @file When the chip may draw the next picture, and how fine. The notes are laid out by the same thread a
 * quarter of a second ahead, so whatever took long rests for longer. Where the pictures come late because of
 * the chip, it is given fewer dots; and where it holds up the page, it is given up, and `raster.ts` draws, which
 * holds up nobody. But a machine that was disturbed is not a slow one: whatever was taken away is tried again,
 * soon at first and then less and less often.
 */

/** Milliseconds. What takes less than this is nothing; a chip that holds the page for longer than that is none, whether twice in a row or as a rule. */
const NOTHING = 6, HELD = 120, AS_A_RULE = 50;
/** After a picture everybody else has the thread for so many times as long as it took. */
const RESTS = 2;
/** So many pictures are looked at together. */
const TOGETHER = 12;
/** Dots for one of the page's: the least, as a share of the most. They save the chip work, and the page none. */
const LEAST = 0.5, LESS = 0.75;
/** Before more dots are tried again: twice as long each time that was too early. */
const WAIT = 4_000, LONGEST = 120_000;
/** Pictures that come so long after they might have come late, and so many are left out to see whose fault that is. */
const LATE = 25, LEFT_OUT = 3;
/** How often a chip is tried again that has never shown that it is one. */
const CHANCES = 2;

const middle = (some: number[]) => some.sort((a, b) => a - b)[some.length >> 1]!;

export class Pace {
  /** How fine, along each side: from the least to 1. */
  fine = 1;
  private until = -Infinity;
  private first = true;
  /** So many in a row have held up the page. */
  private stuck = 0;
  /** What the last ones took, and how long after they might have they came. */
  private some: { ms: number; waited: number }[] = [];
  /** Whether the one before was drawn, so that one can say how long this one had to wait. */
  private going = false;
  private chances = CHANCES;
  /** So far apart the page asks for pictures by itself, whatever is drawn; and while that is being looked at, from when on and how many have been left out. */
  private rhythm = 0;
  private looks: { from: number; n: number; waited: number } | null = null;
  /** More dots are tried again then, and if that was too early, after so long. */
  private finer = -Infinity;
  private wait = WAIT;
  private tried = false;

  /** Another chip draws from now on. */
  begins(): void { this.first = true; this.stuck = 0; this.going = false; }

  /** May there be a picture at `now`? */
  may(now: number, music = true): boolean {
    if (now < this.until) return false;
    if (!this.looks || !music) return true;
    const { looks } = this;
    if (looks.n++ === 0) looks.from = now;
    if (looks.n <= LEFT_OUT) return false;
    // Does the page run faster without them? If not, that is its own rhythm: a phone that saves its battery.
    this.rhythm = (now - looks.from) / LEFT_OUT; this.looks = null; this.going = false;
    if (this.late(looks.waited)) this.less(now);
    return true;
  }

  /** The music has stopped: there is time, and everything is tried anew. */
  rested(): void { this.fine = 1; this.until = this.finer = -Infinity; this.wait = WAIT; this.tried = this.going = false; this.some = []; this.looks = null; }

  /** A picture was drawn between `from` and `to`. False: this chip is not worth having. */
  drew(from: number, to: number, music = true): boolean {
    const ms = to - from, waited = this.going ? from - this.until : 0, { first } = this;
    this.until = ms > NOTHING ? to + RESTS * ms : to;
    this.first = false; this.going = music;
    // The first of a chip has its programs to make.
    if (first) return true;
    this.stuck = ms > HELD ? this.stuck + 1 : 0;
    if (this.stuck > 1) return false;
    if (!music) return true;
    this.some.push({ ms, waited });
    if (this.some.length < TOGETHER) return true;
    // The one in the middle: a hiccup says nothing about the others.
    const each = middle(this.some.map((s) => s.ms)), gap = middle(this.some.map((s) => s.waited));
    this.some = [];
    if (each > AS_A_RULE) return false;
    this.chances = CHANCES;
    if (this.late(gap)) { if (this.fine > LEAST) this.looks = { from: to, n: 0, waited: gap }; }
    else if (this.fine < 1 && to >= this.finer) { this.fine = Math.min(1, this.fine / LESS); this.tried = true; }
    return true;
  }
  /** A chip was not worth having. Is it worth another try, when the music rests? */
  again(): boolean { return this.chances-- > 0; }

  private late(waited: number): boolean { return waited > Math.max(LATE, 1.25 * this.rhythm); }
  private less(now: number): void {
    this.fine = Math.max(LEAST, this.fine * LESS);
    // It has gone up a step since it last went down, and that was too early.
    this.wait = this.tried ? Math.min(LONGEST, 2 * this.wait) : now > this.finer + this.wait ? WAIT : this.wait;
    this.finer = now + this.wait; this.tried = false; this.some = [];
  }
}

/** Goes through something long, and the page waits. */
export function atOnce<T>(steps: Iterator<unknown, T>): T { for (;;) { const { done, value } = steps.next(); if (done) return value; } }
/** Whoever else waits for the thread has it, and then we do. A timer would let four milliseconds go by, however short it is. */
export const others = (): Promise<void> => new Promise((on) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); on(); };
  port2.postMessage(null);
});
/** Goes through something long `portion` milliseconds at a time, and then everybody else has the thread for as long as `rests` says. True: to its end, and it was still wanted. */
export async function inPortions(steps: Iterator<unknown>, wanted: () => boolean, rests: () => number, portion = () => PORTION): Promise<boolean> {
  while (wanted()) {
    for (const from = performance.now(), ms = portion(); performance.now() - from < ms; ) if (steps.next().done) return true;
    const ms = rests();
    await (ms ? new Promise((on) => setTimeout(on, ms)) : others());
  }
  return false;
}
/** While music plays they rest for longer than they took. Where somebody waits before an empty stage they do not rest, and take what the notes, laid out a quarter of a second ahead, do not feel. */
export const PORTION = 8, WHILE_IT_PLAYS = RESTS * PORTION, WHILE_IT_IS_EMPTY = 32;
