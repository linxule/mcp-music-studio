/** @file The code of a pattern, read by the parser that Strudel reads it with. */
import { parse, tokenizer, tokTypes, type Options } from "acorn";

/** One of acorn's nodes. (Its own types would have to be installed by whoever uses ours.) */
export interface Node { type: string; start: number; end: number }
export interface Program extends Node { body: Node[] }

export interface Js {
  /** Null when it does not parse: then it does not play either. */
  program: Program | null;
  /** The comments, strings, regular expressions and texts of templates. Also in code that is still being written. */
  notCode: { from: number; to: number }[];
}

const TEXT = new Set([tokTypes.string, tokTypes.regexp, tokTypes.template, tokTypes.invalidTemplate, tokTypes.backQuote]);

export function readJs(code: string): Js {
  let notCode: Js["notCode"] = [];
  const add = (from: number, to: number) => { if (to > from) notCode.push({ from, to }); };
  const options = (at: number): Options => ({
    ecmaVersion: 2022,
    allowAwaitOutsideFunction: true,
    onComment: (_block, _text, from, to) => add(at + from, at + to),
    onToken: ({ type, start, end }) => { if (TEXT.has(type)) add(at + start, at + end); },
  });
  try {
    return { program: parse(code, options(0)), notCode };
  } catch { /* read what is there, word by word */ }
  notCode = [];
  for (let at = 0; at < code.length;) {
    try {
      for (const _ of tokenizer(code.slice(at), options(at)));
      break;
    } catch (error) {
      const { message, pos } = error as SyntaxError & { pos: number }, from = at + pos, open = /^Unterminated (comment|template)?/.exec(message);
      const line = code.indexOf("\n", from);
      // A string that is not closed ends with its line. A character that means nothing is passed over; a `#` already was.
      at = !open ? (from > at && code[from - 1] === "#" ? from : from + 1) : open[1] || line < 0 ? code.length : line;
      if (open) add(from, at);
    }
  }
  return { program: null, notCode };
}

/** Every node, and the one it is in. */
export function eachNode(node: Node, visit: (node: Node, parent: Node | null) => void, parent: Node | null = null): void {
  visit(node, parent);
  for (const value of Object.values(node)) {
    for (const child of Array.isArray(value) ? value : [value]) if (typeof child?.type === "string") eachNode(child, visit, node);
  }
}
