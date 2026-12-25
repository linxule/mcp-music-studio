/**
 * @file A long stretch of a piece, read a cycle at a time. A page that reads a song at once stands still for half a second,
 * and whatever plays meanwhile has its notes a tenth of a second ahead.
 */
import { breathing } from "./breath.js";
import type { Note, Notes, Piece, Tempo } from "./notes.js";
import { changesIn, tempiFrom } from "./piece.js";

/** As `piece.tempo()` has it. */
export type TempoOf = (piece: Piece, from: number, to: number, cps?: number, signal?: AbortSignal) => Promise<Tempo[]>;
/**
 * For one file, whose every step asks for the tempo: what has been read is remembered. Before the next one somebody may have
 * moved the slider that it hangs on, and the pattern is still the same.
 */
export function tempoReader(): TempoOf {
  const known = new Map<Piece["pattern"], { to: number; changes: Tempo[] }>();
  return async (piece, from, to, cps, signal) => {
    const breath = breathing(), read = known.get(piece.pattern) ?? { to: 0, changes: [] };
    known.set(piece.pattern, read);
    while (read.to < to) {
      // Two may read at once: each cycle is told once.
      const next = Math.floor(read.to) + 1;
      read.changes.push(...changesIn(piece.pattern, read.to, next));
      read.to = next;
      await breath();
      signal?.throwIfAborted();
    }
    return tempiFrom(piece, read.changes.filter(({ at }) => at < to), from, cps);
  };
}

/** As `piece.notes()` has them, at these tempi. */
export async function notesOf(piece: Piece, from: number, to: number, cps: readonly Tempo[], signal?: AbortSignal): Promise<Notes> {
  const breath = breathing(), notes: Note[] = [];
  for (let at = from; at < to; at = Math.min(to, Math.floor(at) + 1)) {
    const some = piece.notes(at, Math.min(to, Math.floor(at) + 1), { cps });
    notes.push(...some.notes);
    if (some.problem !== null) return { notes, until: some.until, problem: some.problem };
    await breath();
    signal?.throwIfAborted();
  }
  return { notes, until: to, problem: null };
}
