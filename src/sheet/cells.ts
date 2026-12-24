/**
 * @file The ABC, shown bar by bar under the staves. The text itself stays in one text box,
 * which has the keyboard, the caret and the undoing; what stands under a bar is a view of a
 * stretch of it. So whatever is typed there is what typing in the plain text would have done.
 */
import { countWhile } from "../score/search.js";
import type { Score, Span } from "../score/read.js";

/** What is typed for one bar of one voice. */
export interface Cell extends Span { voice: number; bar: number }

/** Every bar that has text of its own, in the order of the ABC. */
export const cellsOf = (score: Score): Cell[] =>
  score.voices.flatMap((v, voice) => (v.over === null ? v.bars.flatMap((bar) => (bar.text ? [{ ...bar.text, voice, bar: bar.index }] : [])) : []))
    .sort((a, b) => a.start - b.start);

/**
 * Where the caret is to be seen. In a cell; or `beyond` it, past its bar line on the same line of
 * text, where a new bar would begin; or in a line that belongs to no bar: a title, a voice, words.
 */
export type Place = { cell: Cell; beyond?: Span } | { line: Span };

export function placeOf(abc: string, cells: readonly Cell[], caret: number): Place {
  const end = (from: number) => { const at = abc.indexOf("\n", from); return at < 0 ? abc.length : at; };
  const cell = cells[countWhile(cells, (c) => c.start <= caret) - 1];
  if (cell && caret <= cell.end) return { cell };
  if (cell && caret <= end(cell.end)) {
    const next = cells[cells.indexOf(cell) + 1];
    const beyond = { start: cell.end, end: Math.min(end(cell.end), next?.start ?? Infinity) };
    return { cell, beyond };
  }
  return { line: { start: abc.lastIndexOf("\n", caret - 1) + 1, end: end(caret) } };
}
