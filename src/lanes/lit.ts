/** @file What one needs to draw a lane and light it, without the reader of code: the front page draws one too. */
import type { Note } from "../strudel/notes";

/** How many cycles a lane shows. */
export const PAGE = 4;
/** A sound shorter than this still lights. */
const LIT_CYCLES = 1 / 24;

/** The notes of a lane that are heard at a moment. */
export function litAt(notes: readonly Note[], cycle: number): Note[] {
  const lit: Note[] = [];
  for (const n of notes) {
    if (n.from > cycle) break;
    if (n.gain > 0 && cycle < Math.max(n.to, n.from + LIT_CYCLES)) lit.push(n);
  }
  return lit;
}
