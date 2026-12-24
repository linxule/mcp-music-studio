/**
 * @file Steps that are written and never played. Rhythm comes from the left: in s("sd").n("0 ~ 3 5") the
 * sound is struck once a bar, and three of the four numbers are lost without a word from Strudel.
 * Every note says which places in the code it came from, so this is counted, and not guessed.
 */
import { readJs } from "../shared/js.js";
import { ours, quoted, say } from "../shared/theirs.js";
import type { Note, Range } from "../strudel/notes.js";
import { fault, type Fault } from "./faults.js";

/** Fewer steps than this may be lost on purpose. */
const FEWEST = 4;
/** In these a step is a note. In gain() or pan() there may be more of them than notes, and nothing is missing. */
const CALL = /(?:^|[^\w$])(note|n|s|sound|freq)\s*\(\s*$/;
/** Whatever takes turns, or comes by chance, need not have come yet. */
const TURNS = /[<>?|]|\.\./;

/** Always in quotes, also a chord or a number. */
const quote = (text: string) => ours(quoted(text, 24));

/** `steps`: every word of the mini-notation, where it stands. `notes`: what was read, over `bars` bars. */
export function lostSteps(code: string, steps: readonly (readonly [from: number, to: number])[], notes: readonly Pick<Note, "places">[], bars: number): Fault[] {
  if (bars < 2) return [];
  // In the order of the code, so that those inside a string are found without going through all of them.
  const inOrder = [...steps].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const firstFrom = (at: number) => { let low = 0, high = inOrder.length; while (low < high) { const mid = (low + high) >> 1; if (inOrder[mid]![0] < at) low = mid + 1; else high = mid; } return low; };
  const played = new Set(notes.flatMap((n) => n.places.map((p: Range) => p.from))), out: Fault[] = [];
  for (const { from, to } of readJs(code).notCode) {
    const text = code.slice(from, to), before = code.slice(Math.max(0, from - 40), from).replace(/`$/, ""), call = CALL.exec(before)?.[1];
    if (!call || TURNS.test(text)) continue;
    const own = inOrder.slice(firstFrom(from), firstFrom(to)).filter(([a, b]) => b <= to && !/^[-~_]+$/.test(code.slice(a, b)) && !/[*/!@%:(]/.test(code[a - 1] ?? ""));
    const lost = own.filter(([a]) => !played.has(a)).length;
    if (own.length < FEWEST || lost < own.length / 2) continue;
    // Behind a dot, after another call: that one gives the rhythm. Anywhere else the string may belong to something that is not played.
    const left = /(?:^|[^\w$.])(note|n|s|sound)\s*\(\s*(["'`])([^"'`]*)\2\s*\)\s*\.\s*(?:note|n|s|sound|freq)\s*\(\s*`?$/.exec(code.slice(Math.max(0, from - 200), from));
    // `hh*8` is more than one step, and what silenced it then is something else.
    if (!left || (lost === own.length && /[*!(]/.test(left[3]!))) continue;
    // What stands in it is in quotes in the code too, so both are said as they are written.
    const all = lost === own.length;
    out.push(fault("steps", say`${ours(call)}(${quote(text.replace(/^["'`]|["'`]$/g, ""))}): ${all ? "not one" : lost} of its ${own.length} steps ${all ? "is" : "are not"} heard. Rhythm comes from the left, and there ${ours(left[1]!)}(${quote(left[3]!)}) has too few steps for it. Turned round, ${ours(call)}("...").${ours(left[1]!)}("..."), every step plays.`));
  }
  return out.slice(0, 2);
}
