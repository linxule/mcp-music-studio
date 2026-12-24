/**
 * @file Lets a pattern hold sheet music. Strudel makes mini-notation of every string in double quotes or
 * backticks; a tune in ABC is neither. So what stands in `score( )` is left as it is written, and so is
 * a string that begins like a tune, wherever it is. And `score()` is waited for, as `samples()` is.
 */
// @ts-ignore -- no types published
import { registerTranspilerPlugin } from "@strudel/transpiler";
import { isTune } from "./is-tune.js";

/* eslint-disable @typescript-eslint/no-explicit-any -- a syntax tree of any code there is */
type Node = any;

const isScore = (node: Node) => node.type === "CallExpression" && node.callee.type === "Identifier" && node.callee.name === "score";
const written = (value: string): Node => ({ type: "Literal", value, raw: `'${value}'` });

/** The same node, no longer one that Strudel would read. As it is written: a backslash in ABC is ABC. */
function plain(node: Node): void {
  if (node.type === "TemplateLiteral") {
    if (node.quasis.length === 1) replace(node, written(node.quasis[0].value.raw));
    // With `${ }` in it, JavaScript has to put it together.
    else replace(node, { type: "TaggedTemplateExpression", tag: { type: "MemberExpression", object: { type: "Identifier", name: "String" }, property: { type: "Identifier", name: "raw" }, computed: false }, quasi: { ...node } });
  } else if (typeof node.value === "string") node.raw = `'${node.value}'`;
}
function replace(node: Node, by: Node): void {
  const { start, end } = node;
  for (const key of Object.keys(node)) delete node[key];
  Object.assign(node, by, { start, end });
}

function visit(node: Node, parent: Node, inScore: boolean): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) return node.forEach((each) => visit(each, parent, inScore));
  if (typeof node.type !== "string") return;
  const text = node.type === "Literal" ? node.value : node.type === "TemplateLiteral" && parent?.type !== "TaggedTemplateExpression" ? node.quasis[0].value.raw : undefined;
  if (typeof text === "string" && (inScore || isTune(text))) return plain(node);
  if (isScore(node)) {
    visit(node.arguments, node, true);
    if (parent?.type !== "AwaitExpression") replace(node, { type: "AwaitExpression", argument: { ...node } });
    return;
  }
  // A function inside `score( )` is code like any other, and so is what stands in `${ }`.
  const inside = inScore && !/Function|TemplateLiteral/.test(node.type);
  for (const key of Object.keys(node)) if (key !== "type") visit(node[key], node, inside);
}

registerTranspilerPlugin({ walk: () => ({ enter(node: Node) { if (node.type === "Program") visit(node, null, false); } }) });
