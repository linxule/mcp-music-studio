/** @file Which written notes are sounding at a moment, and what stretch of the music a choice of notes covers. */
import type { Head } from "../score/perform.js";
import type { Score } from "../score/read.js";
import type { Loop } from "../sound/player.js";

export function headsAt(heads: readonly Head[], t: number): Set<number> {
  const on = new Set<number>();
  for (const h of heads) {
    if (h.from > t) break;
    if (t < h.to) on.add(h.id);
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

/** The notes written by the ABC between two offsets. */
export const notesIn = (score: Score, from: number, to: number): Set<number> =>
  new Set(score.voices.flatMap((v) => v.notes).filter((n) => n.span.start < to && n.span.end > from).map((n) => n.id));
