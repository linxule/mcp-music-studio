// Join the vendored abc2svg source into one module: src/generated/abc2svg.js.
// The order is upstream's own (build.ninja, `abc2svg-$MAJOR.js`).
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "acorn";

const vendor = new URL("../vendor/abc2svg/", import.meta.url);
const target = new URL("../src/generated/abc2svg.js", import.meta.url);
const ORDER = [
  "core/license", "core/abc2svg.js", "core/deco.js", "core/draw.js", "font.js", "core/format.js", "core/front.js",
  "core/music.js", "core/parse.js", "core/subs.js", "core/svg.js", "core/tune.js", "core/lyrics.js", "core/gchord.js",
  "core/tail.js", "core/modules.js", "version.txt",
];

/**
 * A tune comes from anybody, and one process reads those of many. So every loop and every function of the engine counts its
 * turns, and a tune that takes more than any music does is given up, whatever it is in it that never ends. A pattern
 * that a tune brings to find voices by may not repeat anything, and what it costs is counted too.
 */
const COUNTER = `let turns = 0, most = Infinity;
const turn = (many = 1) => { if ((turns += many) > most) throw new RangeError("This tune takes too long"); };
/** From here on the engine has so many turns. */
const allow = (many) => { turns = 0; most = many; };
/** Letters weigh more: each may become something that is kept. */
const weigh = (letters) => turn(letters * 100);
const finds = (text, flags) => {
  const pattern = /[(*+?{\\\\[]/.test(text) ? /(?!)/ : new RegExp(text, flags);
  return { test(where) { where = String(where); turn((where.length * text.length) / 64); return pattern.test(where); } };
};
`;
/** Where one letter of a tune can stand for many: every line read, macros, signs of one's own, and staves that are copied. */
const WEIGHED = {
  uncomment: "weigh(src?.length??0);", expand: "weigh(m.length*(1+Math.abs(b||0)/7));", parse_gchord: "weigh(type.length);",
  get_staves: "weigh(voice_tb.length*10);", do_pscom: "weigh(text.length+(/^\\s*staffbreak/.test(text)?voice_tb.length*10:0));",
};
const LOOPS = new Set(["WhileStatement", "DoWhileStatement", "ForStatement", "ForInStatement", "ForOfStatement"]);

export function counted(code) {
  const TURN = "turn();", edits = [], names = new Map(), weighed = new Set();
  const walk = (node) => {
    if (node.type === "AssignmentExpression" && node.left.property?.name && /Function/.test(node.right.type)) names.set(node.right, node.left.property.name);
    if (LOOPS.has(node.type) || (/Function/.test(node.type) && node.body.type === "BlockStatement")) {
      const { body } = node, name = node.id?.name ?? names.get(node), more = WEIGHED[name] ?? "";
      if (more) weighed.add(name);
      if (body.type === "BlockStatement") edits.push([body.start + 1, body.start + 1, TURN + more]);
      else edits.push([body.start, body.start, `{${TURN}`], [body.end, body.end, "}"]);
    }
    if (node.type === "NewExpression" && node.callee.name === "RegExp" && node.arguments[0].type === "Identifier") edits.push([node.start, node.callee.end, "finds"]);
    for (const value of Object.values(node)) for (const child of Array.isArray(value) ? value : [value]) if (typeof child?.type === "string") walk(child);
  };
  // This would begin again at every place in a row of spaces.
  const TRIMS = "src = src.replace(/\\s+$/, '')";
  if (!code.includes(TRIMS)) throw new Error("The engine no longer cuts the end of a line as it did");
  code = code.replaceAll(TRIMS, "src = src.trimEnd()");
  walk(parse(code, { ecmaVersion: "latest", sourceType: "module" }));
  if (weighed.size !== Object.keys(WEIGHED).length) throw new Error(`Only ${[...weighed]} are weighed: look for the others`);
  let out = "", at = 0;
  for (const [from, to, text] of edits.sort(([a], [b]) => a - b)) {
    out += code.slice(at, from) + text;
    at = to;
  }
  return { code: out + code.slice(at), patterns: edits.filter(([, , text]) => text === "finds").length };
}

export function buildEngine() {
  const sums = new Map(readFileSync(new URL("SHA256SUMS", vendor), "utf8").trim().split("\n").map((line) => line.split(/\s+/).reverse()));
  const parts = ORDER.map((name) => {
    const text = readFileSync(new URL(name, vendor), "utf8");
    if (createHash("sha256").update(text).digest("hex") !== sums.get(name))
      throw new Error(`vendor/abc2svg/${name} is not the official file. Change src/score/engine.ts instead.`);
    // Notes are drawn as shapes (src/page/glyphs.ts), so the font itself is not carried along.
    return name === "font.js" ? `var musicfont = 'url("")'` : text;
  });
  const { code, patterns } = counted(`${parts.join("\n")}\n`);
  if (patterns !== 3) throw new Error(`The engine makes a pattern of the tune's words in ${patterns} places, and not in 3: look at them`);
  const module = `// Built by scripts/build-engine.mjs from vendor/abc2svg, with a counter in every loop. Do not edit.\n${COUNTER}${code}export { Abc, abc2svg, allow, weigh };\n`;
  if (!existsSync(target) || readFileSync(target, "utf8") !== module) writeFileSync(target, module);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) buildEngine();
