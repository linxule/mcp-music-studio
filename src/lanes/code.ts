/**
 * @file Where things stand in a pattern's code: its statements, and the arguments of the calls
 * that put parts together (`stack`, `arrange`, `cat`). Nothing here says what sounds; that comes
 * from the running pattern (parts.ts). Brackets, strings and line ends are read, not JavaScript:
 * whoever uses a call checks that it ran as it is written.
 */
import { readJs } from "../shared/js";

export interface Range { from: number; to: number }

export interface Statement extends Range {
  kind: "label" | "const" | "expression" | "other";
  /** The label, or the name that is declared. */
  name: string | null;
  /** Where the name is written. */
  named: Range | null;
  /** What is behind the name; the statement itself, if it has none. */
  body: Range;
}

/** `stack(a, b)`. `arrange([4, a], [8, b])`: an argument is the whole bracket. */
export interface Call extends Range {
  name: string;
  args: Range[];
  /** Inside a function, a block or a choice: it may run never, or many times. */
  loose: boolean;
}

export interface Code {
  text: string;
  /** As long as `text`, with comments blank and `'` for every character of a string: what is left is brackets and names. */
  bare: string;
  statements: Statement[];
  /** In the order they run. */
  calls: Call[];
}

export const COMBINERS = ["stack", "arrange", "cat", "slowcat"] as const;

const OPEN = "([{", CLOSE = ")]}";
/** A line that ends in one of these goes on, and so does the next one if it begins with one. */
const GOES_ON = /(?:[=+\-*/%<>&|^~!?:,([{.]|\b(?:else|do|try|finally|return|case|new|typeof|void|delete|await|throw|in|of|instanceof|extends))$/;
const CARRIES_ON = /^(?:[.,?:=+\-*/%<>&|^()[\]}]|(?:in|instanceof)\b)/;
/** Statements that end with their block, without a semicolon or a new line. */
const WITH_BLOCK = /^(?:if|for|while|do|try|switch|(?:async\s+)?function|class)\b/;
const AFTER_BLOCK = /^(?:else|catch|finally|while)\b/;
const NAME = "[A-Za-z_$][\\w$]*";

function bareOf(text: string): string {
  const out = text.split("");
  for (const { from, to } of readJs(text).notCode) {
    const comment = to - from > 1 && (text.startsWith("//", from) || text.startsWith("/*", from));
    // A line that ends in a comment ends there. One that ends in a string does not: a tune in backticks has many.
    for (let i = from; i < Math.min(to, out.length); i++) if (out[i] !== "\n" || !comment) out[i] = comment ? " " : "'";
  }
  return out.join("");
}

/** For each opening bracket, its closing one (or the end), and for every place the bracket around it. */
function brackets(bare: string): { close: Map<number, number>; around: Int32Array } {
  const close = new Map<number, number>(), around = new Int32Array(bare.length + 1).fill(-1), open: number[] = [];
  for (let i = 0; i < bare.length; i++) {
    around[i] = open.at(-1) ?? -1;
    if (OPEN.includes(bare[i]!)) open.push(i);
    else if (CLOSE.includes(bare[i]!) && open.length) close.set(open.pop()!, i), (around[i] = open.at(-1) ?? -1);
  }
  for (const i of open) close.set(i, bare.length);
  return { close, around };
}

const trimmed = (bare: string, { from, to }: Range): Range => {
  while (from < to && /\s/.test(bare[from]!)) from++;
  while (to > from && /\s/.test(bare[to - 1]!)) to--;
  return { from, to };
};

/** The pieces of `range` between the commas that are its own, without what is empty. */
function byCommas(bare: string, close: Map<number, number>, { from, to }: Range): Range[] {
  const pieces: Range[] = [];
  let start = from;
  for (let i = from; i < to; i++) {
    if (OPEN.includes(bare[i]!)) i = Math.min(close.get(i) ?? to, to);
    else if (bare[i] === ",") pieces.push({ from: start, to: i }), (start = i + 1);
  }
  pieces.push({ from: start, to });
  return pieces.map((piece) => trimmed(bare, piece)).filter((piece) => piece.from < piece.to);
}

/** The text of each statement at the top, where JavaScript itself would end it. */
function split(text: string, bare: string, close: Map<number, number>): Range[] {
  const found: Range[] = [];
  let start = 0;
  const end = (to: number, next: number) => {
    const range = trimmed(bare, { from: start, to });
    if (range.from < range.to) found.push(range);
    start = next;
  };
  for (let i = 0; i < bare.length; i++) {
    const c = bare[i]!;
    if (c === ";") end(i, i + 1);
    else if (OPEN.includes(c)) {
      i = close.get(i)!;
      if (c !== "{") continue;
      const own = bare.slice(start, i).trimStart();
      if (WITH_BLOCK.test(own) && !AFTER_BLOCK.test(bare.slice(i + 1).trimStart())) end(i + 1, i + 1);
    } else if (c === "\n") {
      const before = bare.slice(start, i).trimEnd(), after = i + 1 + bare.slice(i + 1).search(/\S|$/);
      if (!before.trim()) continue;
      const header = /\)$/.test(before) && /^(?:if|for|while)\s*\([^]*\)$/.test(before.trim()) && close.get(start + bare.slice(start).indexOf("(")) === start + before.length - 1;
      const goesOn = (GOES_ON.test(before) && !/(?:\+\+|--)$/.test(before)) || header || CARRIES_ON.test(bare.slice(after)) || text[after] === "`" || AFTER_BLOCK.test(bare.slice(after));
      if (goesOn) i = after - 1;
      else end(i, i + 1);
    }
  }
  end(bare.length, bare.length);
  return found;
}

function named(bare: string, close: Map<number, number>, range: Range): Statement[] {
  const own = bare.slice(range.from, range.to);
  const label = new RegExp(`^(${NAME})\\s*:`).exec(own);
  if (label) {
    const at = range.from;
    return [{ ...range, kind: "label", name: label[1]!, named: { from: at, to: at + label[1]!.length }, body: trimmed(bare, { from: at + label[0].length, to: range.to }) }];
  }
  const word = /^(?:const|let|var)\s+/.exec(own);
  if (word) {
    return byCommas(bare, close, { from: range.from + word[0].length, to: range.to }).map((piece, i): Statement => {
      const from = i ? piece.from : range.from;
      const it = new RegExp(`^(${NAME})\\s*=(?!=)`).exec(bare.slice(piece.from, piece.to));
      if (!it) return { from, to: piece.to, kind: "other", name: null, named: null, body: piece };
      return { from, to: piece.to, kind: "const", name: it[1]!, named: { from: piece.from, to: piece.from + it[1]!.length }, body: trimmed(bare, { from: piece.from + it[0].length, to: piece.to }) };
    });
  }
  return [{ ...range, kind: WITH_BLOCK.test(own) || own.startsWith("{") ? "other" : "expression", name: null, named: null, body: range }];
}

/** Whether what stands at `at` runs once, when its statement does: not in a function, a block or a choice. */
function runsOnce(bare: string, around: Int32Array, statement: Range, at: number): boolean {
  for (let i = at; ; ) {
    const open = around[i]!;
    let from = Math.max(open + 1, statement.from);
    // What is before it, between its own brackets, back to the last comma of theirs.
    let before = "";
    for (let j = i - 1; j >= from; j--) if (around[j] === open || j === open) { if (bare[j] === "," || bare[j] === ";") break; before = bare[j] + before; }
    if (/=>|\?|&&|\|\||\bfunction\b/.test(before)) return false;
    if (open < statement.from) return true;
    if (bare[open] === "{") return false;
    i = open;
    from = 0;
  }
}

export function readCode(text: string): Code {
  const bare = bareOf(text);
  const { close, around } = brackets(bare);
  const statements = split(text, bare, close).flatMap((range) => named(bare, close, range));
  const calls: Call[] = [];
  const call = new RegExp(`(?<![\\w$.])(${COMBINERS.join("|")})\\s*\\(`, "g");
  for (let m = call.exec(bare); m; m = call.exec(bare)) {
    const open = m.index + m[0].length - 1, to = close.get(open)!;
    const statement = statements.find((s) => s.from <= m!.index && m!.index < s.to);
    calls.push({ name: m[1]!, from: m.index, to: to + 1, args: byCommas(bare, close, { from: open + 1, to }), loose: !statement || statement.kind === "other" || !runsOnce(bare, around, statement, m.index) });
  }
  // What is inside a call has run before it.
  calls.sort((a, b) => a.to - b.to);
  return { text, bare, statements, calls };
}

/** Each on lines of its own, so that something can stand under one without standing under another. */
export function apart(text: string, ranges: readonly Range[]): boolean {
  return ranges.length > 1 && ranges.every((r, i) => i === 0 || text.slice(ranges[i - 1]!.to, r.from).includes("\n"));
}

/** The name an expression begins with, if it begins with one: `bass` in `bass.lpf(300)`. */
export const rootName = (code: Code, { from, to }: Range): string | null => new RegExp(`^${NAME}`).exec(code.bare.slice(from, to))?.[0] ?? null;
/** The call an expression begins with. */
export const rootCall = (code: Code, { from }: Range): Call | null => code.calls.find((c) => c.from === from) ?? null;
/** `a` in `[4, a]`, a section of `arrange`. */
export function section(code: Code, range: Range): Range {
  if (code.bare[range.from] !== "[") return range;
  const comma = code.bare.slice(range.from, range.to).search(/,/);
  return comma < 0 ? range : trimmed(code.bare, { from: range.from + comma + 1, to: range.to - 1 });
}
