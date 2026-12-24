/**
 * @file The one reading of a pattern: which part of the code each note comes from, and what that
 * part is called. The lanes on the page, the model's answer, MIDI tracks and sheet music all ask here.
 *
 *   const listener = new Listener();            // once: put it on Strudel, see below
 *   const trace = listener.begin();             // … evaluate the code …
 *   listener.end(trace);
 *   const { parts } = new Reading(piece, trace).parts(0, 16);
 *
 * What it promises:
 * - Every note is in exactly one part, and a part's notes were made by the code it stands under.
 * - A part is called what its author called it (`drums:`, `const bass`), or else what one hears.
 *   The name is the same wherever it is asked for, if one reads from the start.
 * - `silent` is what the code says (`_drums:`, `.hush()`); the notes are then what it would play.
 *   Nothing is silenced anywhere but in the code: so a saved file, a link and the model all know.
 * - Where the code cannot be told apart, notes stay together with the whole statement. It never guesses.
 * - No page and no Strudel is needed for this. What needs a page is in view.ts, editor.ts and staff.ts.
 *
 * The listener hears an evaluation through `stack`, `arrange`, `cat` and `slowcat` (COMBINERS,
 * wrapped with `combiner`), and through `.p()` (`register`) and `.hush()` (`hush`).
 */
export { COMBINERS, readCode, type Code, type Range } from "./code";
export { Listener, type Place, type Trace } from "./parts";
export { litAt, nameBySound, PAGE, Reading, type Lane, type Page, type Part } from "./lanes";
export { muteEdit, type Edit } from "./mute";
export { wordFor, type Word } from "./words";
export { Band, heardAt } from "./band";
