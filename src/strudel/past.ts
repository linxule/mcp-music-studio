/**
 * @file What a piece has said by the time it takes over in its middle: the notes that it has under way then, and the filter
 * of each orbit. That stands until another note sets it, so it may have been said long ago. It is looked up beforehand, a
 * little at a time: the music goes on.
 */
import { breathing } from "./breath.js";
import type { Note, Piece } from "./notes.js";
import { noteOf, PLAYS } from "./piece.js";
import type { Cycle } from "./transport.js";

/** What nobody has said for so many cycles is not looked for. */
const CYCLES = 16;
/** Strudel makes a fraction of a number, and may find itself a little beside the note. */
const BESIDE = 1e-6;

export const orbitOf = ({ controls: { orbit } }: Note): string => String(orbit ?? 1);
/** From 0 to 1, a low pass on one side of the middle and a high pass on the other. */
export const filterOf = ({ controls: { djf } }: Note): number | null => (djf !== null && djf !== undefined && Number.isFinite(Number(djf)) ? Number(djf) : null);

export interface Said {
  /** Those under way, as they are at this moment. */
  held: readonly Note[];
  /** The same note as it was when it began: a pattern may say something else by now, but that is what is heard. */
  begun(note: Note): Note;
  /** By orbit. */
  filters: ReadonlyMap<string, number>;
  /** There was time to look at everything. */
  all: boolean;
}

export class Past {
  /** In the order in which they are played, those that say something of a filter or go on. */
  private notes: Note[] = [];
  /** What has been looked at. */
  private from = 0;
  private to = 0;
  private readonly filters: boolean;

  constructor(private readonly piece: Piece, private readonly cps: number) { this.filters = piece.code.includes("djf"); }

  /** With `begins`, only what is played then: a long note comes in pieces if something in it changes, and only the first of them is heard. */
  private read(from: Cycle, to: Cycle, begins = false): Note[] {
    try {
      return this.piece.pattern.queryArc(from as number, to as number, { _cps: this.cps, cyclist: PLAYS }).flatMap((hap) => (begins && !hap.hasOnset() ? [] : noteOf(hap, null, false) ?? []));
    } catch {
      return []; // It says so when it is asked for its notes.
    }
  }
  /** What begins there. */
  private begin(from: number, to: number): Note[] {
    return this.read(from, to, true).filter((note) => note.from >= from && note.from < to && (filterOf(note) !== null || note.to > to));
  }
  private first(cycle: number): number { return Math.max(0, cycle - (this.filters ? CYCLES : 1)); }

  async look(cycle: number): Promise<void> {
    const breath = breathing();
    this.from = this.to = cycle;
    for (const first = this.first(cycle); this.from > first; ) {
      await breath();
      const from = Math.max(first, this.from - 1);
      this.notes = [...this.begin(from, this.from), ...this.notes];
      this.from = from;
    }
  }

  /** The filters that are set from there to there, whatever they were before. */
  between(from: number, to: number): ReadonlyMap<string, number> {
    return this.filters ? lastOf(this.begin(Math.max(0, from - BESIDE, to - CYCLES), to)) : new Map();
  }

  /**
   * What began in this stretch and is still held at its end. The pattern is asked with the very numbers that the transport asks
   * with, and says itself on which side of an edge a note is: so none comes twice, or not at all.
   */
  heldSince(from: Cycle, to: Cycle): Note[] {
    const [first, end] = [Number(from), Number(to)], near = end - CYCLES > first ? end - CYCLES : from;
    // Of what began before that only what is still in its place is looked for, each at its beginning: a drone, while the page slept.
    const long = near === from ? [] : [...new Set(this.read(end, end + BESIDE).map((note) => note.from))].filter((at) => at > first - BESIDE && at < Number(near));
    const begun = long.flatMap((at) => this.read(at - BESIDE < first ? from : at - BESIDE, Math.min(at + BESIDE, Number(near)), true));
    return [...begun, ...this.read(near, to, true)].filter((note) => note.to > end);
  }

  at(cycle: number): Said {
    const all = this.from <= this.first(this.to);
    // The music has gone on since.
    if (this.filters && cycle > this.to) this.notes.push(...this.begin(this.to, cycle)), (this.to = cycle);
    const known = new Map<string, Note>(), held = this.read(cycle, cycle + BESIDE).filter((note) => note.from < cycle);
    const nameOf = ({ from, sound, variant, pitch }: Note) => [from, sound, variant, pitch].join();
    for (const note of this.notes) known.set(nameOf(note), note);
    const begun = (note: Note): Note => {
      if (!known.has(nameOf(note))) for (const it of this.read(Math.max(0, note.from - BESIDE), note.from + BESIDE, true)) if (it.from === note.from) known.set(nameOf(it), it);
      return known.get(nameOf(note)) ?? note;
    };
    const filters = lastOf([...held.filter((it) => it.from < this.from && filterOf(it) !== null).map(begun), ...this.notes].filter((note) => note.from < cycle));
    return { held, begun, filters, all: all || !this.filters };
  }
}

/** The filter that each orbit has after these notes. Of two that begin together the later one in the code is right, as when they are played. */
function lastOf(notes: readonly Note[]): ReadonlyMap<string, number> {
  const last = new Map<string, Note>();
  for (const note of notes) if (filterOf(note) !== null && !(last.get(orbitOf(note))?.from! > note.from)) last.set(orbitOf(note), note);
  return new Map([...last].map(([orbit, note]) => [orbit, filterOf(note)!]));
}
