/**
 * @file What was played against what was written. For every note: is it there, when, and is it the
 * right one. Asked of one part by itself, before room and limiter, because in the whole a note that
 * is missing hides behind the others.
 *
 * A note is looked for where nobody else can be: at those of its overtones that no other note of the
 * part has too. One that has none to itself, or that ends before it can be told, is left out and
 * counted; nothing is said about it.
 */
import type { Bars, NoteHeard, NotesHeard, Written } from "./heard.js";
import { Row } from "./loudness.js";
import { periodAt } from "./pitch.js";

/** What was found of one note. A value is null when it cannot be told. */
export interface Found {
  note: Written;
  /** Decibels by which the first, third and fifth overtone are under the second: far under it, it sounds an octave higher. */
  odd: number | null;
  /** Decibels beside the other notes of its part, for a gain of 1. */
  level: number | null;
  /** Seconds after its written time at which it is half there. */
  lag: number | null;
  /** And at which the first of it is there, 12 dB under its height: a note that swells has begun long before it is half there. */
  begins: number | null;
  /** Decibels by which it is weaker at its written time than when it begins. An echo of another note can swell behind a soft one. */
  before: number | null;
  /** Semitones that it is too high. Told only of a note that sounds alone. */
  off: number | null;
  /** Seconds that it still sounds after it should have died away, from `HANGS` up. */
  hangs: number | null;
}

export interface Checked {
  found: Found[];
  /** Semitones that the part as a whole is too high; null when that cannot be told. */
  off: number | null;
  /** Beginnings that nobody wrote, in seconds, each with how long after the note before it and how strong beside that, in decibels. */
  extra: { at: number; after: number; strength: number }[];
}

/** The low half of a part is enough for its notes, at a quarter of the rate. */
const QUARTER = 4;
const TAPS = 32;

/** Three regions, each with what is loudest in it in every thousandth of a second: a kick, a snare and a hat are told apart by them. */
const EDGES = [200, 4000];

/** Takes a part in as it comes, and keeps what its notes will be looked for in. */
export class NoteEar {
  private readonly low = new Row();
  private readonly loud = [new Row(), new Row(), new Row()];
  private readonly taps: Float64Array;
  private past = new Float32Array(TAPS);
  private phase = 0;
  private readonly z = new Float64Array(4);
  private readonly a: number[];
  private readonly most = new Float64Array(3);
  private count = 0;
  private ms = 0;

  constructor(private readonly rate: number, private readonly notes: readonly Written[]) {
    this.taps = Float64Array.from({ length: TAPS }, (_, i) => {
      const x = (i - (TAPS - 1) / 2) / QUARTER;
      return (Math.sin(Math.PI * x * 0.85) / (Math.PI * x)) * (0.5 + 0.5 * Math.cos((2 * Math.PI * (i - (TAPS - 1) / 2)) / TAPS)) / QUARTER;
    });
    this.a = EDGES.map((hertz) => 1 - Math.exp((-2 * Math.PI * hertz) / rate));
  }

  push(left: Float32Array, right: Float32Array): void {
    const x = new Float32Array(TAPS + left.length);
    x.set(this.past);
    for (let i = 0; i < left.length; i++) x[TAPS + i] = (left[i]! + right[i]!) / 2;
    for (let i = this.phase; i < left.length; i += QUARTER) {
      let y = 0;
      for (let k = 0; k < TAPS; k++) y += x[i + k + 1]! * this.taps[k]!;
      this.low.push(y);
    }
    this.phase = (this.phase - left.length) % QUARTER;
    if (this.phase < 0) this.phase += QUARTER;
    this.past = x.slice(left.length);
    const { z, most } = this, [a, b] = this.a as [number, number];
    for (let i = 0; i < left.length; i++) {
      const v = x[TAPS + i]!;
      z[0]! += a * (v - z[0]!); z[1]! += a * (z[0]! - z[1]!);
      z[2]! += b * (v - z[2]!); z[3]! += b * (z[2]! - z[3]!);
      most[0] = Math.max(most[0]!, Math.abs(z[1]!));
      most[1] = Math.max(most[1]!, Math.abs(z[3]! - z[1]!));
      most[2] = Math.max(most[2]!, Math.abs(v - z[3]!));
      if (++this.count >= ((this.ms + 1) * this.rate) / 1000) {
        for (let k = 0; k < 3; k++) this.loud[k]!.push(most[k]!);
        most.fill(0);
        this.ms++;
      }
    }
  }

  done(): Checked {
    return check(this.low.done(), this.rate / QUARTER, this.loud.map((row) => row.done()) as [Float32Array, Float32Array, Float32Array], this.notes);
  }
}

const hertz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);
const decibels = (amplitude: number) => 20 * Math.log10(Math.max(1e-7, amplitude));

/** Overtones that are listened to, and how far apart two must be to be told apart, in widths of the window's peak. */
const OVERTONES = 8;
const APART = 1.6;
/** The same for how strong it is, where a neighbour must not be taken for it. */
const SURE = 2;
/** Looks at a note, this many seconds apart, from this long before it to this long after. */
const [EVERY, BEFORE, AFTER] = [0.006, 0.09, 0.24];
/** The slowest player is heard so many seconds after a note's beginning: of one that begins later than this before the end nobody can say that it is missing. */
export const SPEAKS = 0.25;
/** Waves of a note in the longest look at it. */
const WIDE = 90;
/** A note that is still there this many seconds after it should have died away, and all the time from half a second on, and has lost no more than so many decibels since it began, hangs. It is followed no longer than this. */
const [HANGS, KEPT, FOLLOWED] = [1, 15, 8];
/** A note shorter than this has no strength that could be told, in seconds. */
const BRIEF = 0.06;
/** A note rings on after it is let go, and is in the way of others until then: this many seconds if nobody says. */
const RINGS = 0.4;
const overAt = (n: Written) => n.until + (n.rings ?? RINGS);

/** Shifts that are tried, in semitones. An octave is not among them: one below has all the overtones that are looked for, and one above has half of them, which `octave` asks about. */
const SHIFTS = Array.from({ length: 45 }, (_, i) => (i - 22) / 2);
/** Decibels from full scale: a part whose notes are usually this soft is silent. */
const NOTHING = -90;
/** Notes that are asked whether the whole part is in tune. */
const ASKED = 24;

const middle = (xs: readonly number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

/** One note as it was heard: how strong each of the overtones that it has to itself is, and how to look for it elsewhere. */
interface Heard extends Found { strengths: Map<number, number>; elsewhere?: (by: number) => Elsewhere }
/** The note looked for so many semitones away: how strong it is there in decibels, and how completely, which is the mean of the decibels of its overtones. The right pitch has all of them, a wrong one some. */
interface Elsewhere { strong: number; whole: number }

const untold = (note: Written): Heard => ({ note, odd: null, level: null, lag: null, begins: null, before: null, off: null, hangs: null, strengths: new Map() });

function check(x: Float32Array, rate: number, loud: [Float32Array, Float32Array, Float32Array], notes: readonly Written[]): Checked {
  // What was to come after the end of what was heard is not missed, and does not count for how strong such a note usually is.
  const sorted = notes.filter((n) => n.gain > 0 && n.at < x.length / rate).sort((a, b) => a.at - b.at);
  const found: Heard[] = [];
  let first = 0;
  for (let i = 0; i < sorted.length; i++) {
    const note = sorted[i]!;
    while (first < i && overAt(sorted[first]!) + 4 < note.at) first++;
    if (note.at > x.length / rate - SPEAKS) { found.push(untold(note)); continue; }
    if (note.pitch === null || note.bent) { found.push(struck(loud, note, sorted, i)); continue; }
    const near: Written[] = [];
    for (let k = first; k < sorted.length && sorted[k]!.at < note.at + AFTER; k++) if (k !== i && overAt(sorted[k]!) > note.at - BEFORE) near.push(sorted[k]!);
    found.push(tone(x, rate, note, near));
  }
  // An instrument's overtones are not equally strong. What each of them usually is tells how strong a note is of which only some can be heard.
  const kind = ({ sound, bent }: Written) => `${bent ? "bent " : ""}${sound}`;
  for (const one of new Set(sorted.map(kind))) {
    const mine = found.filter((f) => kind(f.note) === one && f.strengths.size), usual = new Map<number, number[]>();
    for (const { strengths } of mine) for (const [h, s] of strengths) usual.get(h)?.push(s) ?? usual.set(h, [s]);
    const normal = new Map([...usual].map(([h, all]) => [h, middle(all)])), best = Math.max(...normal.values());
    for (const f of mine) {
      const strongest = Math.max(...[...f.strengths.keys()].map((h) => normal.get(h)!));
      // Where next to nothing sounds, nothing is said about single notes; nor of one that has only its weak overtones to itself: a filter moves those.
      if (strongest < NOTHING || strongest < best - 12) continue;
      // At another pitch there must be a whole note, and not the last of the one before.
      if (f.off && f.elsewhere!(f.off).strong - decibels(f.note.gain) < best - 15) f.off = null;
      // Those that are strong in this instrument say more than those that are weak.
      const say = [...f.strengths].filter(([h]) => normal.get(h)! > strongest - 20);
      // One strong overtone is enough to know that it is there, even where the others are not what they usually are.
      f.level = Math.max(say.reduce((sum, [h, s]) => sum + s - normal.get(h)!, 0) / say.length, Math.max(...f.strengths.values()) - best);
      if (f.note.once && f.elsewhere && f.level > -KEPT / 2) f.hangs = hanging(x, rate, f, best, sorted);
    }
  }
  const can = found.filter((f) => f.elsewhere && f.strengths.has(1)), asked = can.filter((_, i) => i % Math.ceil(can.length / ASKED) === 0);
  const off = asked.length < 3 ? null : best(SHIFTS.map((by) => {
    const there = asked.map((f) => f.elsewhere!(by));
    return { by, strong: middle(there.map((t) => t.strong)), whole: middle(there.map((t) => t.whole)) };
  }));
  return {
    found: found.map(({ note, level, lag, begins, before, off, hangs, strengths }) => ({ note, odd: oddOf(strengths), level, lag, begins, before, off, hangs })),
    off: off === 0 ? octave(found) ?? 0 : off,
    extra: extras(loud, sorted),
  };
}

/**
 * An octave too high has the right overtones, but only every second one. An instrument may lack its
 * first, as a double bass does; it does not lack the first, the third and the fifth.
 */
const oddOf = (s: Map<number, number>) => (s.has(1) && s.has(2) && s.has(3) ? Math.max(s.get(1)!, s.get(3)!, s.get(5) ?? -Infinity) - s.get(2)! : null);
function octave(found: readonly Heard[]): number | null {
  const odd = found.flatMap((f) => oddOf(f.strengths) ?? []).sort((a, b) => a - b);
  // Three quarters, for an overtone may be hidden where another note sounds an octave too high as well. If fewer, some recordings have the wrong name and others not, and each note is told by itself.
  return odd.length >= 3 && odd[Math.floor(0.75 * (odd.length - 1))]! < -MUTE ? 12 : null;
}
/** Decibels by which overtones that are not there lie under one that is. In 900 notes that were right, on real instruments, it was never more than 19. */
const MUTE = 26;

/** A Hann window, so that a tone of 1 comes out as 1. */
const windowOf = (length: number) => Float64Array.from({ length }, (_, i) => (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / length)) * (4 / length));

/** How strong one frequency is in the samples from `from` on, as a square. */
function strong(x: Float32Array, rate: number, from: number, window: Float64Array, hertz: number): number {
  const turn = (2 * Math.PI * hertz) / rate, c = Math.cos(turn), s = Math.sin(turn);
  let re = 0, im = 0, a = 1, b = 0;
  for (let i = Math.max(0, -from), most = Math.min(window.length, x.length - from); i < most; i++) {
    const v = x[from + i]! * window[i]!, d = a * c - b * s;
    re += v * a; im += v * b;
    b = a * s + b * c;
    a = d;
  }
  return re * re + im * im;
}

/** The overtones of a note, counted from 1, that are this many hertz from every overtone of the others. */
const freeOf = (f0: number, others: readonly number[], apart: number, highest: number): number[] =>
  Array.from({ length: OVERTONES }, (_, i) => i + 1).filter((h) => h * f0 < highest && others.every((o) => Math.abs(h * f0 - Math.max(1, Math.round((h * f0) / o)) * o) > apart));

/** A note with a pitch, by the overtones that it has to itself. */
function tone(x: Float32Array, rate: number, note: Written, near: readonly Written[]): Heard {
  const nothing = untold(note);
  const f0 = hertz(note.pitch!), lasts = note.until - note.at, highest = rate * 0.4;
  const others = near.filter((n) => n.pitch !== null && Math.abs(n.pitch - note.pitch!) > 0.01).map((n) => hertz(n.pitch!));

  // When it begins: short looks, one after the other.
  const seconds = Math.min(0.09, Math.max(0.04, 5 / f0)), window = windowOf(Math.round(seconds * rate));
  const free = freeOf(f0, others, APART / seconds, highest);
  const same = near.filter((n) => n.pitch === note.pitch), again = same.some((n) => n.at <= note.at);
  // Up to where the same note comes again: what is heard then is not this one.
  const next = Math.min(AFTER, ...same.filter((n) => n.at > note.at).map((n) => n.at - note.at - seconds / 2));
  const course = free.length ? Array.from({ length: Math.round((BEFORE + AFTER) / EVERY) + 1 }, (_, i) => {
    const from = Math.round((note.at - BEFORE + i * EVERY) * rate - window.length / 2);
    return Math.sqrt(free.reduce((sum, h) => sum + strong(x, rate, from, window, h * f0), 0));
  }) : [];
  const zero = Math.round(BEFORE / EVERY);
  const high = Math.max(0, ...course.slice(zero, zero + 1 + Math.ceil(Math.max(0, Math.min(next, lasts + seconds / 2)) / EVERY)));
  const before = Math.max(0, ...course.slice(0, Math.max(1, zero - Math.round(seconds / 2 / EVERY))));
  // The same note just before: what rings of it cannot be told from this one unless it swells.
  if (again && high < 1.5 * before) return nothing;
  /** Seconds after its time at which it is this much of the way up, and stays. */
  const reaches = (share: number): number | null => {
    const goal = before + (high - before) * share, up = course.findIndex((v, i) => v >= goal && i >= 1 && course.slice(i, i + 3).every((w) => w >= goal * 0.8));
    return high > 2 * before && up > 0 ? (up - 1 + (goal - course[up - 1]!) / (course[up]! - course[up - 1]! || 1)) * EVERY - BEFORE : null;
  };
  // What begins when another note is written to is that other one: a bell has overtones where nobody expects them.
  const first = reaches(0.25), begins = first !== null && first > BRIEF && near.some((n) => Math.abs(n.at - note.at - first) < seconds / 2) ? null : first;
  const onTime = Math.max(...course.slice(zero, zero + 1 + Math.max(0, Math.floor(((begins ?? 0) - seconds / 2) / EVERY)))), weaker = begins === null ? null : decibels(high) - decibels(onTime);

  // How strong it is: one long look, from just after it has begun, when the stroke of the others beside it is over. The longer, the narrower: a player's note is a sixth of a semitone sharp or flat, and a high one must not fall beside it.
  const long = Math.min(0.16, Math.max(0.05, Math.min(lasts, next + seconds / 2, WIDE / f0) * 0.9)), wide = windowOf(Math.round(long * rate)), own = freeOf(f0, others, SURE / long, highest);
  if (!own.length || lasts < BRIEF) return { ...nothing, lag: reaches(0.5), begins, before: weaker };
  const from = Math.round((note.at + Math.max(0, begins ?? 0) + 0.01) * rate);
  const at = (h: number, by = 0, start = from) => strong(x, rate, start, wide, h * f0 * 2 ** (by / 12));
  // A slow one is asked for its pitch where it is all there, and not while the ones before it still ring.
  const last = Math.round((note.until - long - 0.01) * rate), sum = (start: number, by: number) => own.reduce((all, h) => all + at(h, by, start), 0);
  const there = last > from && sum(last, 0) > sum(from, 0) ? last : from, elsewhere = (by: number): Elsewhere => {
    const all = own.slice(0, 4).map((h) => 10 * Math.log10(Math.max(1e-10, at(h, by, there))));
    return { strong: 10 * Math.log10(Math.max(1e-14, sum(there, by))), whole: all.reduce((a, b) => a + b) / all.length };
  };
  const until = from / rate + long, alone = !near.some((n) => n.at < until && overAt(n) > until - long);
  return {
    note, odd: null, level: null, lag: reaches(0.5), begins, before: weaker, hangs: null, elsewhere,
    // An instrument may lack overtones, or have others than these: as long as the first is where it belongs, the note is.
    off: alone && own[0] === 1 ? (at(1) * 16 > sum(from, 0) && at(1) > at(1, 1) && at(1) > at(1, -1) && at(1) > 1e-8 ? 0 : borne(tuning(elsewhere), note.pitch!, x, rate, there, wide.length)) : null,
    strengths: new Map(own.map((h) => [h, 10 * Math.log10(Math.max(1e-14, at(h))) - decibels(note.gain)])),
  };
}

/** How long a note goes on after its time, `best` being how strong the strongest overtone of its kind usually is. Asked at those of its overtones that nobody has who sounds then. */
function hanging(x: Float32Array, rate: number, { note, strengths }: Heard, best: number, sorted: readonly Written[]): number | null {
  const f0 = hertz(note.pitch!), long = 0.16, window = windowOf(Math.round(long * rate)), over = overAt(note);
  let last: number | null = null;
  for (let after = HANGS / 2; after <= FOLLOWED; after += 0.25) {
    const at = over + after;
    if ((at + long) * rate > x.length) break;
    const others: number[] = [];
    for (const n of sorted) {
      if (n.at >= at + long) break;
      if (n !== note && n.pitch !== null && overAt(n) + HANGS > at) others.push(hertz(n.pitch));
    }
    const free = freeOf(f0, others, SURE / long, rate * 0.4).filter((h) => strengths.has(h));
    // One overtone alone may be somebody else's, who plays with vibrato, and the weak ones are always hidden by something: all that make up this note must be there. Its strengths are for a gain of 1.
    const strongest = Math.max(...free.map((h) => strengths.get(h)!)), own = free.filter((h) => strengths.get(h)! > strongest - KEPT);
    if (own.length < 2 || strongest < best - KEPT || !own.every((h) => 10 * Math.log10(1e-14 + strong(x, rate, Math.round(at * rate), window, h * f0)) > strengths.get(h)! + decibels(note.gain) - KEPT)) break;
    last = after;
  }
  return last !== null && last >= HANGS ? last : null;
}

/** Of the pitches at which about all of the sound is, the one whose overtones are there most completely. The one that was written needs less to be believed. */
function best(tried: readonly ({ by: number } & Elsewhere)[]): number {
  const most = Math.max(...tried.map((t) => t.strong)), written = tried.find((t) => t.by === 0)!;
  const first = tried.filter((t) => t.strong > most - 6).reduce((a, b) => (b.whole > a.whole ? b : a));
  // A sine or a bell has too few overtones to tell one place from another.
  return first.whole > written.whole + 8 && first.whole > first.strong - 25 ? first.by : 0;
}

/** How many semitones a tone is beside where it was looked for, by trying the places around it. */
function tuning(at: (by: number) => Elsewhere): number | null {
  const by = best([...SHIFTS, 12].map((shift) => ({ by: shift, ...at(shift) })));
  if (by) return by;
  const [below, here, above] = [-0.5, 0, 0.5].map((shift) => 10 ** (at(shift).strong / 20)) as [number, number, number], bend = below + above - 2 * here;
  return here >= below && here >= above && bend < 0 ? (0.25 * (below - above)) / bend : null;
}

/** A wrong pitch is told only if the wave comes back as soon as it would at that pitch. A bell has overtones that fit a pitch which nobody hears. */
function borne(off: number | null, pitch: number, x: Float32Array, rate: number, from: number, length: number): number | null {
  if (off === null || Math.abs(off) < 0.75) return off;
  const found = periodAt(x.subarray(from, from + length), rate, [0]);
  return found && Math.abs(12 * Math.log2(rate / found.samples / hertz(pitch)) - off) < 0.5 ? off : null;
}

/** The lowest rise that counts as a beginning. */
const RISE = 2.5;

/** A drum or a noise: something begins there, in one region at least. */
function struck(loud: readonly Float32Array[], note: Written, sorted: readonly Written[], i: number): Heard {
  const ms = Math.round(note.at * 1000);
  // Struck together they are one beginning, and which of them made it cannot be told; soon after another it has none of its own.
  const crowded = [sorted[i - 1], sorted[i + 1]].some((n) => n && Math.abs(n.at - note.at) < 0.04);
  if (crowded) return untold(note);
  let [level, lag] = [0, null as number | null];
  for (const row of loud) {
    const before = highest(row, ms - 30, ms - 6);
    for (let t = ms - 5; t < ms + 120 && t < row.length; t++) {
      if (t < 0 || row[t]! < 1e-4 || row[t]! < RISE * before) continue;
      if (lag === null || t < lag) lag = t;
      break;
    }
  }
  // What has no stroke is there if anything of it is heard before the next begins. What may wait, like rain, or a drum played backwards, may come even later.
  const from = Math.max(ms, lag ?? ms), until = Math.max(from + 60, note.once ? (lag === null ? Math.min(note.until, (sorted[i + 1]?.at ?? Infinity) - 0.01) * 1000 : 0) : overAt(note) * 1000);
  for (const row of loud) level = Math.max(level, highest(row, from, until));
  return { note, odd: null, level: null, lag: lag === null ? null : lag / 1000 - note.at, begins: lag === null ? null : lag / 1000 - note.at, before: null, off: null, hangs: null, strengths: new Map([[0, decibels(level) - decibels(note.gain)]]) };
}

function highest(row: Float32Array, from: number, to: number): number {
  let most = 0;
  for (let i = Math.max(0, Math.round(from)); i < Math.min(row.length, to); i++) if (row[i]! > most) most = row[i]!;
  return most;
}

/** Thousandths of a second to look back: longer than the longest wave, or each of its crests is a beginning. */
const LOOK = 34;

/** Beginnings that nobody wrote: a rise from what sounded before, in two regions at once, with no note near. */
function extras(loud: readonly Float32Array[], sorted: readonly Written[]): Checked["extra"] {
  const length = loud[0]!.length, out: Checked["extra"] = [];
  const most = loud.map((row) => highest(row, 0, length));
  let next = 0;
  for (let t = LOOK; t < length - 10; t++) {
    const rises = loud.filter((row, k) => row[t]! > 0.06 * most[k]! && row[t]! > 3 * highest(row, t - LOOK, t - 1)).length;
    if (rises < 2) continue;
    while (next < sorted.length && sorted[next]!.at * 1000 < t + 40) next++;
    const last = sorted[next - 1];
    if (last && t - last.at * 1000 > 90) {
      const own = loud.map((row) => highest(row, t, t + 25)), before = loud.map((row) => highest(row, last.at * 1000, last.at * 1000 + 25));
      out.push({ at: t / 1000, after: t / 1000 - last.at, strength: decibels(Math.max(...own)) - decibels(Math.max(...before)) });
    }
    t += 40;
  }
  return out;
}


/** Decibels under the others at which a note is not there. */
const MISSING = 28;
/** Seconds that a note may begin after the others of its part do, or before its time. In real scores, slow bows and all, they lay between -0.025 and 0.07. */
const [LATE, EARLY] = [0.08, 0.05];
/** It is late if this many decibels are missing at its written time; if fewer, it is soft, and something else swells. */
const ABSENT = 14;
/** A second stroke as strong as this beside the first, in decibels, and as soon after it, in seconds, was not meant. */
const [AGAIN, SOON] = [12, 0.25];

export function judge({ found, off, extra }: Checked, bars?: Bars): NotesHeard {
  const faults: NoteHeard[] = [];
  const say = ({ id, at, pitch }: Written, fault: NoteHeard["fault"], by: number) => {
    const bar = bars ? bars.at.findLastIndex((from) => from <= at + 0.01) : -1;
    faults.push({ ...(id === undefined ? {} : { id }), at, pitch, bar: bars?.numbers[bar] ?? null, fault, by });
  };
  if (!off) for (const { note, hangs } of found) if (hangs !== null) say(note, "hangs", hangs * 1000);
  const told = found.filter((f) => f.level !== null), lags = found.flatMap((f) => (f.lag === null ? [] : [f.lag])), begun = told.flatMap((f) => (f.begins === null ? [] : [f.begins]));
  // What is said of the whole part is not said again of each of its notes.
  const usual = begun.length ? Math.max(0, middle(begun)) : 0;
  if (!off) for (const [i, { note, level, odd, begins, before, off: own }] of told.entries()) {
    // Where all of them are soft, a filter is closed or somebody plays softly, and none is missing.
    const around = Math.min(0, middle(told.slice(Math.max(0, i - 4), i + 5).map((f) => f.level!)));
    if (odd !== null && odd < -MUTE) say(note, "wrong pitch", 12);
    else if (own !== null && Math.abs(own) >= 0.75) say(note, "wrong pitch", own);
    else if (level! - around < -MISSING) say(note, "missing", -level!);
    else if (!note.once) continue;
    else if (begins !== null && begins > usual + LATE && (before === null || before > ABSENT)) say(note, "late", begins * 1000);
    else if (begins !== null && begins < -EARLY) say(note, "early", -begins * 1000);
  }
  // One that begins again and again is made that way: a crackle, a roll, an echo.
  if (found.every((f) => f.note.once) && extra.length <= Math.max(2, told.length / 8)) for (const { at, after, strength } of extra) if (after < SOON && Math.abs(strength) < AGAIN) {
    const note = found.findLast((f) => f.note.at <= at - after + 1e-3)?.note;
    if (note) say(note, "doubled", after * 1000);
  }
  return { written: found.length, told: told.length, speaks: lags.length ? middle(lags) * 1000 : null, off: off ?? 0, faults: faults.sort((a, b) => a.at - b.at) };
}
