/**
 * @file The one policy for the `bpm` of play-live-pattern, for the player and for the Worker's pages.
 *
 * The tempo belongs in the code, where everybody can see and change it. So a bpm is written into it:
 *
 * | policy | when | what happens |
 * | --- | --- | --- |
 * | `replaced` | the code sets its tempo once, at the start of a statement, with plain numbers | the numbers are replaced, and nothing else |
 * | `inserted` | it sets none | `setcps(…);` goes before it |
 * | `inserted-ambiguous` | it sets one in some other way: twice, on a condition, with a value to be worked out | the same; where the code's own call comes, that one wins |
 * | `unchanged-ambiguous` | it has a `setcps` of its own, or hands Strudel's on; or it does not parse | nothing: a line before it could break it |
 *
 * In the last case the bpm comes back as `left`. Whoever runs the code asks `tempoAfter(code, left)`
 * after EVERY run, sets the cps it returns and shows its note. It holds for the code it came with, and
 * for what becomes of that until the code sets a tempo that it did not set before.
 */
import type { CallExpression, Expression, SpreadElement } from "acorn";
import { eachNode, readJs, type Node, type Program } from "./js.js";

/** A bpm that could not be written into the code it came with. */
export interface LeftTempo {
  code: string;
  cps: number;
}

export type TempoPolicy = "inserted" | "replaced" | "inserted-ambiguous" | "unchanged-ambiguous";

export interface TempoResult {
  code: string;
  policy: TempoPolicy;
  /** Cycles per second, to 4 decimals. */
  cps: number;
  /** For `tempoAfter`, when `code` does not carry the tempo. */
  left: LeftTempo | null;
}

const round4 = (value: number) => Math.round(value * 10000) / 10000;

/** A cycle is one bar of 4/4 unless told otherwise, as Strudel feels it. */
export const bpmToCps = (bpm: number, quarterNotesPerCycle = 4): number => round4(bpm / 60 / quarterNotesPerCycle);

const isSetter = (node: Node | null | undefined, names: ReadonlySet<string>): boolean => node?.type === "Identifier" && names.has((node as Node & { name: string }).name);
const SETTERS: ReadonlySet<string> = new Set(["setcps", "setcpm"]);

/** Digits and arithmetic: `120 / 60 / 4`. */
function isPlain(node: Expression | SpreadElement | undefined): node is Expression {
  switch (node?.type) {
    case "Literal": return typeof node.value === "number";
    case "UnaryExpression": return /^[-+]$/.test(node.operator) && isPlain(node.argument);
    case "BinaryExpression": return /^[-+*/%]$/.test(node.operator) && node.left.type !== "PrivateIdentifier" && isPlain(node.left) && isPlain(node.right);
    default: return false;
  }
}

/** Where the code calls the setters by one of `names`, and whether it does anything else with those names. */
function uses(program: Program, names: ReadonlySet<string>) {
  const calls: { call: CallExpression; name: string; member: boolean; first: boolean }[] = [];
  const others: { node: Node; parent: Node | null }[] = [];
  const called = new Set<Node>();
  // A line that begins with `[` goes on with `setcps(1)` before it, and still the tempo is set, whatever comes of the rest.
  const starts = new Set(program.body.filter((node) => node.type === "ExpressionStatement").map((node) => node.start));
  eachNode(program, (node, parent) => {
    if (node.type === "CallExpression") {
      const call = node as CallExpression, member = call.callee.type === "MemberExpression", name = call.callee.type === "MemberExpression" ? call.callee.property : call.callee;
      if (!isSetter(name, names)) return;
      called.add(name);
      calls.push({ call, name: (name as Node & { name: string }).name, member, first: starts.has(call.start) });
    } else if (isSetter(node, names) && !called.has(node) && !(parent?.type === "MemberExpression" && (parent as Node & { property: Node }).property === node)) others.push({ node, parent });
  });
  return { calls, others };
}

export function injectTempo(code: string, bpm: number, quarterNotesPerCycle = 4): TempoResult {
  const per = quarterNotesPerCycle > 0 && Number.isFinite(quarterNotesPerCycle) ? quarterNotesPerCycle : 4, cps = bpmToCps(bpm, per);
  if (typeof code !== "string" || !Number.isFinite(bpm) || bpm <= 0) return { code, policy: "unchanged-ambiguous", cps, left: null };
  const { program } = readJs(code);
  const { calls, others } = program ? uses(program, SETTERS) : { calls: [], others: [] };
  if (!program || others.length) return { code, policy: "unchanged-ambiguous", cps, left: { code, cps } };
  const [only] = calls, [value] = only?.call.arguments ?? [];
  if (only && calls.length === 1 && only.first && !only.member && only.call.arguments.length === 1 && isPlain(value)) {
    const asked = only.name === "setcpm" ? round4(bpm / per) : cps;
    return { code: code.slice(0, value.start) + asked + code.slice(value.end), policy: "replaced", cps, left: null };
  }
  // The semicolon counts: a line that begins with `(` or `[` would go on with this one.
  return { code: `setcps(${cps});\n${code}`, policy: calls.length ? "inserted-ambiguous" : "inserted", cps, left: null };
}

/** What the code sets the tempo to, call by call, as written. Null when that cannot be read off it. */
function tempoCalls(code: string): string | null {
  const { program } = readJs(code);
  if (!program) return null;
  const own = new Set<string>(), aliases = new Set<string>();
  let lost = false;
  for (const { node, parent } of uses(program, SETTERS).others) {
    const { type, id, init, left, right } = parent as Node & Partial<Record<"id" | "init" | "left" | "right", Node>>;
    const to = type === "VariableDeclarator" && init === node ? id : type === "AssignmentExpression" && right === node ? left : null;
    if (to?.type === "Identifier") aliases.add((to as Node & { name: string }).name);
    else if (id === node) own.add((node as Node & { name: string }).name);
    else lost = true;
  }
  const { calls } = uses(program, new Set([...SETTERS, ...aliases]));
  const real = calls.filter(({ name, member }) => member || !own.has(name));
  if (lost || !real.every(({ call }) => call.arguments.length === 1 && isPlain(call.arguments[0]))) return null;
  return real.map(({ name, call }) => `${name}(${code.slice(call.arguments[0]!.start, call.arguments[0]!.end).replace(/\s+/g, "")})`).join(";");
}

/** What to set, and say, now that `code` has run. Null: the code keeps its own tempo. */
export function tempoAfter(code: string, left: LeftTempo | null): { cps: number; note: string } | null {
  if (!left) return null;
  const text = (source: string) => source.replace(/\r\n?/g, "\n").trim(); // an editor changes line ends
  if (text(code) !== text(left.code)) {
    const now = tempoCalls(code);
    if (now === null || (now && now !== tempoCalls(left.code))) return null;
  }
  return { cps: left.cps, note: `${Math.round(left.cps * 2400) / 10} bpm, as asked: set at runtime, not in the code` };
}
