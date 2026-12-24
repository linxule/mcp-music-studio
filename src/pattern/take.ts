/** @file What is being played along, kept until somebody wants it: nobody has to say beforehand that they are about to play well. */
import type { Beat } from "./beat";
import { linesOf, type Press } from "./new-line";

/** Longer without a note, and the next one begins another try. */
const PAUSE = 2;
/** What is remembered of a long try: its end. */
const MOST = 8;
/** Fingers of one chord are not let go in order. */
const TOGETHER = 0.01;

export class Take {
  private readonly players = new Map<string, Press[]>();
  private run: number | undefined;
  /** When the last note was let go, in the piece's cycles. */
  last = -Infinity;

  /** A note that has just been let go. Times are the piece's cycles. */
  add(player: string, press: Press): void {
    // They thought about it; or the piece was stopped and began again: notes come in the order in which they are let go.
    if (press.from - this.last > PAUSE || press.run !== this.run || press.to < this.last - TOGETHER) this.clear();
    this.run = press.run;
    this.last = Math.max(this.last, press.to);
    this.players.set(player, [...(this.players.get(player) ?? []), press]);
    this.only((p) => p.from > this.last - MOST);
  }

  private only(test: (press: Press) => boolean): void {
    for (const [id, all] of this.players) {
      const left = all.filter(test);
      if (left.length) this.players.set(id, left);
      else this.players.delete(id);
    }
  }

  /** What was let go by then is in the code now. */
  forget(until: number): void {
    this.only((p) => p.to > until);
    if (this.empty) this.clear();
  }

  clear(): void {
    this.players.clear();
    this.last = -Infinity;
  }

  get empty(): boolean { return this.players.size === 0; }

  /** A line of code for everybody who played; for a kit, one for each drum that sounds in a way of its own. */
  lines(cps: number, code = "", beat: Partial<Beat> = {}): string[] {
    return [...this.players.values()].flatMap((presses) => linesOf([...presses].sort((a, b) => a.from - b.from), cps, code, beat));
  }
}
