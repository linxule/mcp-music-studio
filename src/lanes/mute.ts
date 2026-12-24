/**
 * @file A part is silenced in the code, so that the code goes on telling the truth: `_drums:` is
 * Strudel's own way to silence `drums:`, and `.hush()` its way for anything without a label.
 */
import type { Code } from "./code";
import type { Lane } from "./lanes";

export interface Edit { from: number; to: number; insert: string }

const HUSH = ".hush()";

/** What to change in the code to silence a lane, or to let it sound again. Null where that would silence others too, or the code has no word for it. */
export function muteEdit(code: Code, { whole, place: { kind, statement, body } }: Pick<Lane, "whole" | "place">): Edit | null {
  if (!whole) return null;
  if (kind === "label") {
    const { from, to } = statement.named!, name = code.text.slice(from, to);
    if (name.startsWith("_")) return { from, to: from + 1, insert: "" };
    if (name.endsWith("_")) return { from: to - 1, to, insert: "" };
    return { from, to: from, insert: "_" };
  }
  const own = code.text.slice(body.from, body.to);
  if (own.endsWith(HUSH)) return { from: body.to - HUSH.length, to: body.to, insert: "" };
  return takesCall(code.bare.slice(body.from, body.to)) ? { from: body.to, to: body.to, insert: HUSH } : null;
}

/** Whether `.hush()` behind it is about all of it: one chain of calls, or a function that gives back one. */
function takesCall(bare: string): boolean {
  let depth = 0, own = "";
  for (const c of bare) {
    if (")]}".includes(c)) depth--;
    own += depth > 0 ? "" : c;
    if ("([{".includes(c)) depth++;
  }
  // What is in the brackets is gone; what is left may be `(phrase) => note().s()`.
  const chain = own.replace(/^(?:\(\)|[\w$]+)\s*=>\s*/, "").replace(/\s+(?=\.)|(?<=\.)\s+/g, "");
  return /^(?:'+|[A-Za-z_$][\w$]*)(?:\.[\w$]+|\(\)|\[\])*$/.test(chain);
}
