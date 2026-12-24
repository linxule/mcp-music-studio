/**
 * @file When the next picture may be drawn, and how fine. The notes are laid out by the same thread a
 * quarter of a second ahead, so the music never waits for the picture: whatever took long rests for
 * longer, and is drawn with less from then on. Where even the least takes too long, the picture stands
 * still. But a machine that was disturbed is not a slow one: whoever has been quick is forgiven, and
 * whatever was given up is tried again, soon at first and then less and less often.
 */

/** Milliseconds. What takes less than this is nothing, and what takes more than that would soon be heard. */
const NOTHING = 6, HEARD = 120;
/** What a picture may take before it is made of less. Without a chip most of it goes into the solids: fewer dots save little, and are seen. */
const ENOUGH = { chip: 14, plain: 60 };
/** A chip that takes this long for a picture is none, or is worse than none. */
const NO_CHIP = 200;
/** After a picture everybody else has the thread for so many times as long as it took. */
const RESTS = 2;
/** So many pictures are looked at together, and so many quick ones in a row show what a machine can do. */
const TOGETHER = 12;
/** Dots for one of the page's (chip), or for a picture (no chip): the least, as a share of the most. */
const LEAST = { chip: 0.5, plain: 0.3 };
/** Before something is tried again: twice as long each time that was too early. */
const WAIT = 4_000, LONGEST = 120_000;
/** The first time for whoever has shown that they are quick. */
const SOONER = 1_000;
/** Pictures that come further apart than this come late, and so many are left out to see whose fault that is. */
const APART = 25, LEFT_OUT = 3;
/** A chip that has never shown that it is one gets so many chances. */
const CHANCES = 2;
/** Even a moment without notes is not used at once: a second after it has begun to stand still. */
const AT_ONCE = 1_000;

/** When something may be tried again. */
class Later {
  at = -Infinity;
  private ms = WAIT;
  /** `from`: when that began which was too early. */
  put(from: number, now: number, longer = true, first = WAIT): void {
    if (from > this.at + this.ms) this.ms = first; // the last time is long ago
    this.at = now + this.ms;
    if (longer) this.ms = Math.min(LONGEST, 2 * this.ms);
  }
}

const middle = (some: number[]) => some.sort((a, b) => a - b)[some.length >> 1]!;

export class Pace {
  /** How fine, from the least to 1: along each side with a chip, in all without one. */
  fine = 1;
  /** No picture now, while the music goes on. */
  still = false;
  private since = 0;
  private until = -Infinity;
  private last = -Infinity;
  private first = true;
  private stuck = 0;
  private some: { ms: number; apart: number }[] = [];
  /** How many quick ones in a row, and whether there have ever been enough of them. */
  private quick = 0;
  private proven = false;
  private chances = CHANCES;
  private gaveUp = false;
  /** What the last one took that was too much. */
  private took = 0;
  /** So far apart the page asks for pictures by itself, whatever is drawn; and while that is being looked at, from when on and how many have been left out. */
  private rhythm = 0;
  private looks: { from: number; n: number; apart: number } | null = null;
  private pardon = new Later(); private finer = new Later(); private moving = new Later();
  /** It has gone up a step since it last went down. */
  private tried = false;
  constructor(private kind: "chip" | "plain") {}

  /** Another one draws from now on. */
  drawnBy(kind: "chip" | "plain"): void {
    this.first = true; this.stuck = 0;
    if (kind === this.kind) return;
    this.kind = kind; this.proven = false; this.anew();
  }

  /** May there be a picture at `now`? `free`: for how long no note begins. `asked`: somebody has gone where the picture that stands there does not show. */
  may(now: number, music = true, free = 0, asked = false): boolean {
    if (now < this.until) return false;
    if (this.still && music) return asked || now >= this.moving.at || (free > 1.5 * this.took && now > this.since + AT_ONCE);
    if (!this.looks || !music) return true;
    const { looks } = this;
    if (looks.n++ === 0) looks.from = now;
    if (looks.n <= LEFT_OUT) return false;
    // Does the page run faster without them? If not, that is its own rhythm: a phone that saves its battery.
    this.rhythm = (now - looks.from) / LEFT_OUT; this.looks = null; this.last = -Infinity;
    if (this.late(looks.apart)) this.less(now, 0.75);
    return true;
  }

  /** The music has stopped: there is time, and everything is tried anew. True: the chip that was given up, too. */
  rested(): boolean {
    this.anew(); this.until = this.last = -Infinity;
    const again = this.gaveUp && this.chances > 0;
    this.gaveUp = false;
    return again;
  }

  /** A picture was drawn between `from` and `to`. False: this chip is not worth having. */
  drew(from: number, to: number, music = true, asked = false): boolean {
    const ms = to - from, apart = from - this.last, { first, kind } = this, chip = kind === "chip";
    this.until = ms > NOTHING ? to + RESTS * ms : to;
    this.first = false;
    this.last = music ? from : -Infinity;
    // The first of a chip has its programs to make.
    if (chip && first) return true;
    if (!music) {
      // Before the music there may be another reason for a slow one, and two in a row are enough.
      this.stuck = chip && ms > NO_CHIP ? this.stuck + 1 : 0;
      this.shows(ms <= HEARD);
      return this.stuck > 1 ? this.giveUp() : true;
    }
    // Somebody wanted this one, with nobody lit, which is less work: it says nothing about the others, nor when to try them.
    if (this.still && asked) return true;
    // One that could have been heard.
    if (ms > HEARD) return this.tooMuch(from, to);
    if (this.still) { this.still = false; this.some = []; }
    this.shows(true);
    this.some.push({ ms, apart: Number.isFinite(apart) ? apart : 0 });
    if (this.some.length < TOGETHER) return true;
    // The one in the middle: a hiccup says nothing about the others.
    const each = middle(this.some.map((s) => s.ms)), gap = middle(this.some.map((s) => s.apart)), enough = ENOUGH[kind];
    this.some = [];
    if (each > enough) this.less(to, 0.75);
    // A chip may be slow without holding up the thread. Or it is not the chip.
    else if (chip && this.fine > LEAST.chip && this.late(gap)) this.looks = { from: to, n: 0, apart: gap };
    else if (this.fine < 1 && each < enough / 2 && to >= this.finer.at) { this.fine = Math.min(1, this.fine / 0.75); this.tried = true; }
    return true;
  }

  private late(apart: number): boolean { return apart > Math.max(APART, 1.25 * this.rhythm); }

  private shows(quick: boolean): void {
    this.quick = quick ? this.quick + 1 : 0;
    if (this.quick >= TOGETHER) { this.proven = true; if (this.kind === "chip") this.chances = CHANCES; }
  }

  private tooMuch(from: number, now: number): boolean {
    const ms = now - from, steady = this.quick >= TOGETHER, chip = this.kind === "chip";
    this.took = ms; this.some = []; this.looks = null; this.shows(false);
    if (steady && now >= this.pardon.at) { this.pardon.put(from, now); return true; }
    if (chip && !this.proven && (ms > NO_CHIP || this.fine <= LEAST.chip)) return this.giveUp();
    if (this.fine > LEAST[this.kind]) this.less(now, 0);
    else { this.still = true; this.since = now; this.moving.put(from, this.until, true, this.proven ? SOONER : WAIT); }
    return true;
  }
  private giveUp(): false { this.chances--; this.gaveUp = true; return false; }

  private less(now: number, by: number): void {
    this.fine = Math.max(LEAST[this.kind], this.fine * by);
    this.finer.put(now, now, this.tried); this.tried = false; this.some = [];
  }
  private anew(): void {
    this.fine = 1; this.still = this.tried = false; this.some = []; this.looks = null; this.quick = 0;
    this.pardon = new Later(); this.finer = new Later(); this.moving = new Later();
  }
}
