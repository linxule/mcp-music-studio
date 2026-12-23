/** @file Which written notes are sounding at a moment, and what stretch of the music a choice of notes covers. */
import type { Head } from "../score/perform.js";
import type { Score } from "../score/read.js";
import type { Loop } from "../sound/player.js";

export function headsAt(heads: readonly Head[], t: number): Set<number> {
  const on = new Set<number>();
  for (const h of heads) {
    if (h.from > t) break;
    if (t < h.to && !h.rest) on.add(h.id);
  }
  return on;
}

/** From the first chosen note to the end of the last, the first time they are played. */
export function stretchOf(heads: readonly Head[], chosen: ReadonlySet<number>): Loop | null {
  const seen = new Set<number>();
  let stretch = null as Loop | null;
  for (const h of heads) {
    if (!chosen.has(h.id)) continue;
    if (seen.has(h.id)) break; // the repeat comes round
    seen.add(h.id);
    stretch = { from: stretch?.from ?? h.from, to: Math.max(stretch?.to ?? 0, h.to) };
  }
  return stretch;
}

/** Notes are named by where they stand in the ABC. After an edit, the same notes under their new names; one that was rewritten is still that one. */
export function renamed(ids: ReadonlySet<number>, before: string, { abc, voices }: Score): Set<number> {
  const shorter = Math.min(before.length, abc.length);
  let [head, tail] = [0, 0];
  while (head < shorter && before[head] === abc[head]) head++;
  while (tail < shorter - head && before[before.length - 1 - tail] === abc[abc.length - 1 - tail]) tail++;
  const end = abc.length - tail; // of what is new
  const places = new Set([...ids].flatMap((id) => (id < head ? [id] : id >= before.length - tail ? [id + abc.length - before.length] : head < end ? [Math.min(id, end - 1)] : [])));
  return new Set(voices.flatMap((v) => v.notes).filter(({ span }) => [...places].some((p) => p >= span.start && p < span.end)).map((n) => n.id));
}

/** The notes written by the ABC between two offsets. */
export const notesIn = (score: Score, from: number, to: number): Set<number> =>
  new Set(score.voices.flatMap((v) => v.notes).filter((n) => n.span.start < to && n.span.end > from).map((n) => n.id));
