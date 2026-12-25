/**
 * @file Reads a pattern without running it or building anything of it: what is left to a server when it
 * cannot run one behind the seal (src/sealed). The JavaScript is parsed, and so is every string that Strudel
 * takes for mini-notation, so a mistake comes back with its line and column. Its time grows with the length
 * of the text and with nothing that the text says ("bd(3,1000000000)" is a short string).
 *
 * @strudel/transpiler is not used for this: it builds every rhythm to find out where its notes stand, and
 * writes code. That it agrees with this on what is a mistake is a law in tests/strudel-reads-as-strudel.test.ts.
 */
import { parse } from "acorn";
import "./hush.js";
// @ts-ignore -- no types published
import { mini2ast } from "@strudel/mini";
import "./heard.js";
import { isTune } from "../strudel/is-tune.js";
import type { StrudelValidationError } from "../shared/strudel-validation-types.js";

type Node = { type: string; start: number } & Record<string, any>;

/**
 * Every string that the player reads as notation, in the order of the text: double quotes, backticks, and what is quoted
 * in tidal`…`. Sheet music is none: what stands in score( ), or a tune wherever it is (src/strudel/abc-strings.ts).
 */
function notationIn(program: Node, isOff: (at: number) => boolean): { text: string; at: number }[] {
  const found: { text: string; at: number }[] = [], open: [Node, inScore: boolean][] = [[program, false]];
  for (let next = open.pop(); next; next = open.pop()) {
    const [node, inScore] = next, look = (nodes: Node[], inside: boolean) => { for (const it of nodes) open.push([it, inside]); };
    if (node.type === "TaggedTemplateExpression") {
      const { quasi, tag } = node;
      if (tag.name === "tidal") for (const it of quasi.quasis[0].value.raw.matchAll(/"([^"]*)"?/g)) found.push({ text: it[1], at: quasi.start + 1 + it.index });
      else look([tag], inScore), look(quasi.expressions, false);
      continue;
    }
    const text = node.type === "TemplateLiteral" ? node.quasis[0].value.raw : node.type === "Literal" ? node.value : undefined;
    if (typeof text === "string" && (inScore || isTune(text))) { look(node.expressions ?? [], false); continue; }
    if (node.type === "TemplateLiteral" && !isOff(node.start)) {
      found.push({ text, at: node.start });
      continue;
    }
    if (node.type === "Literal" && node.raw[0] === '"' && !isOff(node.start)) found.push({ text, at: node.start });
    const inside = (inScore || (node.type === "CallExpression" && node.callee.name === "score")) && !/Function/.test(node.type);
    look(Object.values(node).flat().filter((part) => typeof part?.type === "string"), inside);
  }
  return found.sort((a, b) => a.at - b.at);
}

/**
 * The grammar knows ".." as a range and also as the name of a step. If a group after it is broken it therefore reads
 * it twice, and twice more at every level inside: some twenty levels, a line of text, take gigabytes. A
 * text that could cost more than half a million characters of reading (a tenth of a second) gets ".-" instead, which is
 * only a name, and as long. What is well-formed stays so, and what is broken stays broken; only which of several
 * mistakes is named may differ.
 */
const RANGE_OVER_GROUP = /\.\.(?=\s*[[<{])/g, MOST_READING = 500_000;
function readable(text: string): string {
  if (text.length * 2 ** (text.match(RANGE_OVER_GROUP)?.length ?? 0) <= MOST_READING) return text;
  const open: string[] = [];
  return text.replace(/\.\.(?=\s*[[<{])|[[<{(\])}>]/g, (it) => {
    // In "bd(3 .. [5 7],8)" only a range can stand, so there it is read once as it is.
    if (it === "..") return open.at(-1) === "(" ? it : ".-";
    if ("[<{(".includes(it)) open.push(it); else open.pop();
    return it;
  });
}

/** A syntax or mini-notation error with its position, or null when the code parses. */
export function staticCheckStrudel(code: string): StrudelValidationError | null {
  try {
    const off: { from: number; to: number }[] = [];
    const program = parse(code, {
      ecmaVersion: 2022, allowAwaitOutsideFunction: true, locations: true,
      onComment(_block, said, from, to) { // mini-off … mini-on: what stands between them is no notation
        if (said.trim().startsWith("mini-off")) off.push({ from, to: Infinity });
        else if (said.trim().startsWith("mini-on")) { const last = off.findLast((it) => it.to === Infinity); if (last) last.to = to; }
      },
    }) as unknown as Node;
    for (const { text, at } of notationIn(program, (at) => off.some(({ from, to }) => at >= from && at < to))) mini2ast(`"${readable(text)}"`, at, code);
    return null;
  } catch (err) {
    const e = err as Error & { loc?: { line?: number; column?: number } };
    const message = e?.message ?? String(err);
    const name = e?.name && e.name !== "Error" && !message.startsWith(e.name) ? `${e.name}: ` : "";
    if (typeof e?.loc?.line === "number") {
      return { message: `${name}${message}`, line: e.loc.line, column: e.loc.column };
    }
    const match = /\((\d+):(\d+)\)\s*$/.exec(message);
    return match
      ? { message: `${name}${message}`, line: Number(match[1]), column: Number(match[2]) }
      : { message: `${name}${message}` };
  }
}
