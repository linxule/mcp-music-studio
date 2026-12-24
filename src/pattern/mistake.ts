/**
 * @file Which line a mistake means. A parser says where it stumbled; when a bracket is not closed, that is the next part,
 * or the end of the code, and nobody finds it there.
 */
import { readCode } from "../lanes";
import { CLOSES, unevenIn } from "../shared/brackets";

export interface Mistake {
  /** From 1. */
  line: number;
  /** The character in the code to go to. */
  at: number;
  /** What is wrong, in a few words. */
  text: string;
  /** What the parser itself said, where that is something else. */
  said?: string;
}

/** Where another part begins, a bracket that is still open will not be closed any more. */
const PART = /^(?:[A-Za-z_$][\w$]*\s*:(?!:)|(?:const|let|var)\s)/;

/** The bracket that is opened and never closed, if there is just that wrong with them. `bare` is code without its strings and remarks. */
function unclosed(bare: string): number | null {
  const open: { c: string; at: number; indent: number }[] = [];
  let from = 0;
  for (const line of bare.split("\n")) {
    const indent = line.search(/\S/);
    if (open.length && PART.test(line)) return open.at(-1)!.at;
    for (let i = 0; i < line.length; i++) {
      const c = line[i]!;
      if ("([{".includes(c)) open.push({ c, at: from + i, indent });
      if (!(c in CLOSES)) continue;
      const last = open.at(-1);
      // A bracket at the beginning of a line closes what began at that depth: whatever was opened deeper has been forgotten.
      if (last && i === indent && last.indent > indent && open.some((o) => o.indent === indent)) return last.at;
      if (last?.c !== CLOSES[c]) return null;
      open.pop();
    }
    from += line.length + 1;
  }
  return open.at(-1)?.at ?? null;
}

export function placeOfMistake(message: string, code: string): Mistake | null {
  const lineAt = (at: number) => code.slice(0, at).split("\n").length;
  if (message.startsWith("[mini]")) {
    // It counts lines within the string it was given, and does not say which one that was.
    for (const m of code.matchAll(/"([^"\\\n]*)"|`([^`\\]*)`/g)) {
      const at = unevenIn(m[1] ?? m[2]!);
      if (at !== null) return { line: lineAt(m.index + 1 + at), at: m.index + 1 + at, text: `The brackets in "${m[1] ?? m[2]}" do not match` };
    }
    return null;
  }
  const found = /\s*\((\d+):(\d+)\)/.exec(message);
  if (!found) return null;
  const lines = code.split("\n"), line = Number(found[1]);
  if (line < 1 || line > lines.length) return null;
  const at = lines.slice(0, line - 1).reduce((sum, l) => sum + l.length + 1, 0) + Math.min(Number(found[2]), lines[line - 1]!.length);
  const said = message.replace(found[0], "");
  if (/^Unterminated (?:string|template)/.test(said)) return { line, at, text: "A quotation mark is not closed", said };
  const { bare } = readCode(code), open = unclosed(bare);
  // Before what stopped the parser there is nothing but this, and what stopped it is a part of its own, or the end.
  if (open !== null && open < at && (!bare.slice(at).trim() || PART.test(bare.slice(at)))) return { line: lineAt(open), at: open, text: "A bracket is not closed", said: `${said}, line ${line}` };
  return { line, at, text: said };
}
