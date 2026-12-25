/** @file Much is asked for, and a few things are done at a time: in the order in which they were asked for, and what is wanted now before all that was wanted elsewhere. */

/** What is done for one wish. What was begun for the one before goes on, but takes no place. */
interface Round { busy: number }
interface Waiting { name: string; go(round: Round): void }

export class Turns {
  /** Who waits for a free place, and behind them who asked before somebody wanted something else. */
  private line: Waiting[] = [];
  private later: Waiting[] = [];
  private round: Round = { busy: 0 };
  /** Under way, of all rounds. */
  private out = 0;

  /** `idle`: a place is free, and nobody waits for it. */
  constructor(private readonly atOnce: number, private readonly idle?: () => void) {}

  /** Somebody wants something else now. What was asked for before stands in nobody's way: it comes after. */
  anew(): void {
    this.later = [...this.line, ...this.later];
    this.line = [];
    this.round = { busy: 0 };
  }

  /** What was asked for before is wanted now as well. */
  sooner(name: string): void {
    if (!this.later.some((it) => it.name === name)) return;
    this.line.push(...this.later.filter((it) => it.name === name));
    this.later = this.later.filter((it) => it.name !== name);
    this.next();
  }

  async take<T>(name: string, work: () => Promise<T>): Promise<T> {
    const round = await new Promise<Round>((go) => { this.line.push({ name, go }); this.next(); });
    try {
      return await work();
    } finally {
      round.busy -= 1;
      this.out -= 1;
      this.next();
    }
  }

  next(): void {
    const { round } = this;
    for (let it; round.busy < this.atOnce && (it = this.line.shift() ?? (this.out < this.atOnce ? this.later.shift() : undefined)); ) {
      round.busy += 1;
      this.out += 1;
      it.go(round);
    }
    if (this.out < this.atOnce) this.idle?.();
  }
}
