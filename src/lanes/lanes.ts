/**
 * @file The lanes of a running pattern: for each place in the code that makes sound, what it
 * plays in four cycles. Everything is read off the pattern itself, a page at a time.
 */
import { DRUMS } from "../sound/gm";
import type { Ask, Hap, Note, Pattern, Piece } from "../strudel/notes";
import { atTempo, noteOf, pieceOf } from "../strudel/piece";
import { readCode, type Code, type Range } from "./code";
import { PAGE } from "./lit";
import { placesOf, WAY, type Place, type Placed, type Trace } from "./parts";
import { KIT_ORDER, wordFor } from "./words";

export { litAt, PAGE } from "./lit";

/** Work for one page: past this, the lanes say what they have and that there is more. */
const MOST_NOTES = 2000;
const MOST_MS = 40;
/** How far back to look for notes that still sound, where the music has not just come from there. */
const LONGEST = 16;
/** How far to look for parts that come in later. */
const SCOUTED = 64;
/** Every part has its lane under its own line, also in a film of thirty parts. Beyond this a program has written them, and the page says how many more there are. */
export const MOST_LANES = 48;

export interface Lane extends Range {
  id: string;
  place: Place;
  name: string;
  /** The code says that it is silent; its notes are what it would play. */
  silent: boolean;
  /** All that its place in the code plays. When only some of it, other lanes have the rest, and it cannot be silenced alone. */
  whole: boolean;
  /** Sorted by `from`. */
  notes: Note[];
  /** The sounds without a pitch, from the top line to the lowest. */
  rows: string[];
  /** Lowest and highest pitch, over everything read so far; null without one. */
  range: [low: number, high: number] | null;
  /** While it rests, as far as has been read: the cycle in which it comes in again, and the one in which it played last. */
  next: number | null;
  last: number | null;
  /** All it has played so far, a note for each sound: who will stand on the Stage, also while they rest. */
  sounds: Note[];
}

export interface Page {
  /** The first cycle of it. */
  from: number;
  lanes: Lane[];
  /** Where reading stopped, if there was too much to read. */
  until: number;
  reading: Reading;
}

/** The page as one hears it: a note whose sound nobody has is written, and turned all the way down. Its lane, its words and its player follow. */
export const asHeard = (page: Page, silent: (note: Note) => boolean): Page =>
  ({ ...page, lanes: page.lanes.map((lane) => ({ ...lane, notes: lane.notes.map((n) => (silent(n) ? { ...n, gain: 0 } : n)) })) });

/** What plays from one place in the code. */
export interface Part extends Pick<Lane, "id" | "place" | "name" | "silent" | "notes"> {}

type Read<T> = { note: Note; of: T };
type Context = Note["context"];
const read = <T>(notes: readonly Note[], of: (context: Context) => T): Read<T>[] => notes.map((note) => ({ note, of: of(note.context) }));

/**
 * The notes from before a page that last into it. Strudel plays a note at its beginning or
 * not at all, and `cat` may cut the beginning off and leave the rest in the pattern, or the
 * other way round. So: what began on the page before, and what is there now and began earlier,
 * if it did.
 */
function lasting<T>(pattern: Pattern, page: number, before: readonly Read<T>[], of: (context: Context) => T): Read<T>[] {
  const still = before.filter(({ note }) => note.to > page);
  if (page <= PAGE) return still;
  const sounding = (from: number) => pattern.queryArc(from, from + 1 / 1024).slice(0, 200), its = (hap: Hap) => noteOf(hap, null, false);
  const same = (a: Note, b: Note) => a.from === b.from && a.to === b.to && a.pitch === b.pitch && a.sound === b.sound;
  for (const note of sounding(page).map(its)) {
    if (!note || note.from < 0 || note.from >= page - PAGE || still.some((s) => same(s.note, note))) continue;
    const began = sounding(note.from).some((hap) => { const it = hap.hasOnset() ? its(hap) : null; return it && same(it, note); });
    if (began) still.push(...read([note], of));
  }
  return still;
}

/** As they stand in the code, from the top. */
const inCode = (a: Pick<Lane, "place">, b: Pick<Lane, "place">) => a.place.to - b.place.to || a.place.from - b.place.from;
const called = (note: Note) => `${note.sound} ${note.pitch} ${note.from}`;
const byTime = (a: Note, b: Note) => a.from - b.from || (a.pitch ?? 0) - (b.pitch ?? 0);
const mostFrequent = (words: readonly string[]): string | undefined => {
  const counts = new Map<string, number>();
  for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
};

/** What to call a lane that has no name in the code: its instrument, or the kit when it plays several drums. */
export function nameBySound(notes: readonly Note[]): string {
  const words = notes.map((n) => wordFor(n.sound, n.pitch !== null));
  const drums = new Set(words.filter((w) => w.program === DRUMS).map((w) => w.word));
  const rest = words.filter((w) => w.program !== DRUMS).map((w) => w.word);
  return mostFrequent(rest) ?? (drums.size > 1 ? "drums" : [...drums][0] ?? "");
}

/** A note for each sound, the loudest: whoever takes the instrument in hand sounds like that, and the last one may be silent. */
function soundsOf(notes: readonly Note[]): Note[] {
  const found = new Map<string, Note>();
  for (const n of notes) { const key = `${n.sound} ${n.pitch === null}`, was = found.get(key); if (!was || n.gain >= was.gain) found.set(key, n); }
  return [...found.values()];
}

/** Drums as a drummer's part has them, and other sounds above, in the order they come. */
function rowsOf(notes: readonly Note[]): string[] {
  const height = (sound: string) => KIT_ORDER.indexOf(wordFor(sound, false).word);
  return [...new Set(notes.filter((n) => n.pitch === null).map((n) => n.sound))].sort((a, b) => height(a) - height(b));
}

/** A piece, to be read page by page. */
export class Reading {
  readonly code: Code;
  private readonly placed: Placed;
  /** Every lane there has been, so that one keeps its name, its lines and its height while it rests. */
  private readonly lanes = new Map<string, Pick<Lane, "place" | "name" | "rows" | "range" | "sounds">>();

  /** For each of them, page by page, the cycles of its first and its last note there. */
  private readonly entries = new Map<string, Map<number, [first: number, last: number]>>();
  private seen = 0;
  private since = 0;
  private ringing = new Set<string>();
  private readonly turned = new Map<string | null, { from: number; notes: Note[] }>();
  /** Parts that are silent, each as if it were a piece. */
  private readonly alone = new Map<string, Piece>();

  /** `ms`: how long reading one page may take. */
  constructor(readonly piece: Piece, private readonly trace: Trace, private readonly ms = MOST_MS) {
    this.code = readCode(piece.code);
    this.placed = placesOf(this.code, trace, piece.pattern);
    for (const { place, pattern } of this.placed.silent) this.alone.set(place.id, pieceOf({ code: piece.code, cps: piece.cps, parts: [], pattern }));
  }

  /** The same, at the tempo that plays, whatever the code has set. */
  at(cps: number): Reading {
    const piece = atTempo(this.piece, cps);
    if (piece === this.piece) return this;
    const it = new Reading(piece, this.trace, this.ms);
    for (const [id, lane] of this.lanes) it.lanes.set(id, lane);
    return it;
  }

  /**
   * Which voice of the code a note is of, by the calls that it came through; and by the outermost that puts one part after the
   * other, in which part of which running order it is, and how many cycles that says it has.
   */
  wayOf({ context, part }: Pick<Note, "context" | "part">): { voice: string; order?: { call: number; part: number; cycles: number } } {
    const way = (context[WAY] ?? []) as { call?: number; arg?: number }[], voice = JSON.stringify([part, way]);
    for (const { call, arg } of [...way].reverse()) { const cycles = this.trace.calls[call!]?.cycles; if (cycles !== undefined) return { voice, order: { call: call!, part: arg!, cycles } }; }
    return { voice };
  }

  /**
   * It took over from `last` at `since`. A note that should have begun before that is only
   * heard if it had begun already, in what was playing until then.
   */
  after(last: Page | null, since: number): this {
    this.since = since;
    this.ringing = new Set(last?.lanes.flatMap((l) => (l.silent ? [] : l.notes)).filter((x) => x.gain > 0 && x.from < since && x.to > since).map(called));
    return this;
  }

  /** What one pattern plays on a page. What sounded on the page before is at hand when the music has just turned it. */
  private on<T>(id: string | null, piece: Piece, from: number, of: (context: Context) => T, ask: Ask): { notes: Read<T>[]; until: number } {
    const last = this.turned.get(id), far = Math.max(0, from - LONGEST);
    const before = !from ? [] : last?.from === from - PAGE ? last.notes : [...(far < from - PAGE ? piece.notes(far, from - PAGE, ask).notes : []), ...piece.notes(from - PAGE, from, ask).notes];
    const { notes, until } = piece.notes(from, from + PAGE, ask), still = lasting(piece.pattern, from, read(before, of), of);
    // What still sounds is there for the next page too: a note can be longer than one.
    if (last?.from !== from) this.turned.set(id, { from, notes: [...still.map(({ note }) => note), ...notes] });
    return { notes: [...still, ...read(notes, of)], until };
  }

  /** The page with this cycle on it. */
  page(cycle: number): Page {
    const from = Math.max(0, Math.floor(cycle / PAGE) * PAGE), ask = { most: MOST_NOTES, ms: this.ms };
    const { until, notes } = this.on(null, this.piece, from, this.placed.of, ask);
    for (const { note } of notes) if (note.from < this.since && !this.ringing.has(called(note))) note.gain = 0;
    const found = new Map<string, { place: Place; notes: Note[]; silent: boolean }>();
    const add = (place: Place, silent: boolean, notes: Note[]) => {
      const lane = found.get(place.id);
      if (!lane) found.set(place.id, { place, notes, silent });
      else lane.notes.push(...notes);
    };
    for (const { note, of } of notes) add(of, false, [note]);
    for (const { place } of this.placed.silent) if (!found.has(place.id)) add(place, true, this.on(place.id, this.alone.get(place.id)!, from, () => null, ask).notes.map((n) => n.note));
    for (const [id, { place }] of this.lanes) if (!found.has(id)) add(place, false, []);
    const lanes = [...found].map(([id, { place, notes, silent }]): Lane => {
      notes.sort(byTime);
      const before = this.lanes.get(id);
      const pitches = [...(before?.range ?? []), ...notes.flatMap((n) => (n.pitch === null ? [] : [n.pitch]))];
      const lane = {
        place,
        name: place.name ?? before?.name ?? nameBySound(notes),
        rows: rowsOf([...(before?.rows ?? []).map((sound) => ({ sound, pitch: null }) as Note), ...notes]),
        sounds: soundsOf([...(before?.sounds ?? []), ...notes]),
        range: pitches.length ? ([pitches.reduce((a, b) => Math.min(a, b)), pitches.reduce((a, b) => Math.max(a, b))] as [number, number]) : null,
      };
      this.lanes.set(id, lane);
      const entries = this.entries.get(id) ?? new Map<number, [number, number]>(), begun = notes.filter((n) => n.from >= from);
      if (begun.length) this.entries.set(id, entries.set(from, [Math.floor(begun[0]!.from), Math.floor(begun.at(-1)!.from)]));
      const rests = notes.length ? [] : [...entries], ahead = rests.filter(([page]) => page > from), gone = rests.filter(([page]) => page < from);
      return {
        id, from: place.from, to: place.to, silent, whole: this.placed.whole(place), notes, ...lane,
        next: ahead.length ? Math.min(...ahead.map(([, [first]]) => first)) : null,
        last: gone.length ? Math.max(...gone.map(([, [, last]]) => last)) : null,
      };
    });
    lanes.sort(inCode);
    return { from, lanes, until, reading: this };
  }

  /**
   * All that begins from `from` up to `to`, part by part, silent ones too: for a file, a score,
   * an answer. A part that this has not met before is called after its first four bars in here,
   * so whoever wants the lanes' names reads from the start. `read`: its notes, if somebody has them.
   */
  parts(from: number, to: number, ask: Ask = {}, read = this.piece.notes(from, to, ask)): { parts: Part[]; until: number; /** What it threw at `until`. */ problem: string | null } {
    const found = new Map<string, Pick<Part, "place" | "silent" | "notes">>();
    const { notes, until, problem } = read;
    for (const note of notes) {
      const place = this.placed.of(note.context), part = found.get(place.id);
      if (part) part.notes.push(note);
      else found.set(place.id, { place, silent: false, notes: [note] });
    }
    for (const { place } of this.placed.silent) if (!found.has(place.id)) found.set(place.id, { place, silent: true, notes: this.alone.get(place.id)!.notes(from, until, ask).notes });
    const parts = [...found].map(([id, part]): Part => {
      const page = Math.floor((part.notes[0]?.from ?? 0) / PAGE);
      return { id, ...part, name: part.place.name ?? this.lanes.get(id)?.name ?? nameBySound(part.notes.filter((n) => Math.floor(n.from / PAGE) === page)) };
    });
    return { parts: parts.sort(inCode), until, problem };
  }

  /** Read one more page of what is to come, so that a part that comes in later has its lane from the start. False when that is enough. */
  ahead(): boolean {
    if (this.seen >= SCOUTED) return false;
    this.page(this.seen);
    this.seen += PAGE;
    return true;
  }
}
