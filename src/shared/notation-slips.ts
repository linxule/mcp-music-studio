/** @file What is wrong in a rhythm, in words that help to mend it. Both servers say it like this: the one that runs a pattern, and the one that only reads whether it parses. */
import { unevenIn } from "./brackets.js";
import { readJs } from "./js.js";

/** The strings that Strudel reads as a rhythm, by where they begin. */
const patternsIn = (code: string) => readJs(code).notCode.filter(({ from }) => /["`]/.test(code.slice(Math.max(0, from - 1), from + 1))).map(({ from, to }) => { const at = /["`]/.test(code[from]!) ? from + 1 : from, end = at > from ? to - 1 : to; return { at, text: code.slice(at, end) }; });
const AROUND = 24;
/** Slips that the brackets do not show, each with where it is found and what is said of it. A string that has one is wrong. */
const SLIPS: [slip: RegExp, says: (found: RegExpExecArray) => string][] = [
  [/([[<({|,])\s*([\]>)}|,])/, ([, open, close]) => `nothing stands between "${open}" and "${close}"; a rest is "~"`],
  [/\([^(),]*\)/, ([it]) => `the "${it.length > 12 ? "( )" : it}" needs a comma between its numbers, as in "bd(3,8)"`],
];
/**
 * The parser of mini-notation lists some twenty signs that it would have liked better, counts lines within
 * the string it was given, and does not say which string that was. Here is which, and what is wrong in it.
 */
export function inNotation(message: string, code: string): { message: string; line: number | null; column: number | null } | null {
  if (!message.startsWith("[mini] parse error")) return null;
  const met = /but "(.*)" found\.?$/s.exec(message)?.[1]?.replace(/^\\(?=.)/, "") ?? "", ends = met === '"' || met === "", all = patternsIn(code);
  type Found = { i: number; says: string; whole?: true } | null;
  /** `sure`: a string in which this is found is wrong. Else it may be right there, and only where there is no other is it known which was meant. */
  const place = (find: (text: string) => Found, sure = false) => {
    const found = all.flatMap(({ at, text }) => { const it = find(text); return it ? [{ at, text, ...it }] : []; });
    if (!found.length || !(sure || found.length === 1)) return null;
    const { at, text, i, says, whole } = found[0]!, before = code.slice(0, at + i);
    const shown = `${i > AROUND ? "…" : ""}${text.slice(Math.max(0, i - AROUND), i + AROUND)}${text.length > i + AROUND ? "…" : ""}`.replace(/\s+/g, " ");
    return { message: `[mini] parse error: ${whole ? "" : `in "${shown}" `}${says}`, line: before.split("\n").length, column: before.length - before.lastIndexOf("\n") - 1 };
  };
  const stray = (sign: string) => place((text) => (text.includes(sign) ? { i: text.indexOf(sign), says: `the "${sign}" does not belong there` } : null));
  return place((text) => { const i = unevenIn(text); return i === null ? null : { i, says: `the "${text[i]}" ${"([{<".includes(text[i]!) ? "is never closed" : "closes nothing"}` }; }, true)
    ?? place((text) => { for (const [slip, says] of SLIPS) { const it = slip.exec(text); if (it) return { i: it.index, says: says(it) }; } return null; }, true)
    // A single quotation mark ends a pattern, and what comes after it is one thing too many.
    ?? (message.includes("end of input") ? stray("'") : null)
    ?? (ends
      ? place((text) => { const last = text.trimEnd(); return !last ? { i: 0, says: 'one string is empty; a rest is "~"', whole: true } : /[*/:%|,]$/.test(last) ? { i: last.length - 1, says: `nothing follows the "${last.at(-1)}"` } : null; })
      : stray(met))
    ?? { message: ends ? "[mini] parse error: a pattern ends too early" : `[mini] parse error: a "${met}" that does not belong where it stands`, line: null, column: null };
}
