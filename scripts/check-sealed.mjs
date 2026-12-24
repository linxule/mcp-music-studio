// What no pattern may do to a server (scripts/lib/sealed-limits.mjs), on whatever runs this script: node or bun.
//   bun scripts/build-sealed.mjs --child && node scripts/check-sealed.mjs [-v]      this computer
//   node scripts/check-sealed.mjs [-v] https://…/mcp                                 a Worker, with the limits that it has there
import { existsSync } from "node:fs";
import { limits } from "./lib/sealed-limits.mjs";

const more = new URL("./lib/sealed-law.mjs", import.meta.url), { hostile } = existsSync(more) ? await import(more) : { hostile: null };
if (!hostile) console.log("scripts/lib/sealed-law.mjs is not here: only the limits are checked.");
const url = process.argv.find((it) => /^https?:/.test(it)), verbose = process.argv.includes("-v");

/** What a Worker says in its answer, as the local reader would give it. */
let asked = 0, unread = 0;
async function overHttp(code) {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++asked, method: "tools/call", params: { name: "play-live-pattern", arguments: { code } } }) });
  const text = await response.text();
  if (!response.ok) return `no answer, but HTTP ${response.status}: ${text.slice(0, 120)}`;
  const { result } = JSON.parse(text.startsWith("{") ? text : text.split("data: ")[1]), said = result.content[0].text;
  if (/could not run the pattern just now/.test(said)) unread++;
  return result.isError ? { ok: false, error: { message: (/failed to evaluate: (.*?)\. Nothing will play/s.exec(said)?.[1] ?? said).replace(/^"|"$/g, "") } } : { ok: true, reading: said.replace(/https?:\S+/g, "") };
}

const local = url ? null : await import(new URL("../dist/checks/strudel-validate.js", import.meta.url));
const failed = [], costs = [];
await limits(local?.validateStrudelCode ?? overHttp, (truth, says) => { if (!truth) { failed.push(says); console.error(`NOT SO: ${says}`); } }, (name, ms, said) => {
  costs.push([ms, name]);
  if (verbose) console.log(`${String(Math.round(ms)).padStart(6)} ms  ${name}  ${said.ok ? "ran" : JSON.stringify(said.error?.message ?? said).slice(0, 110)}`);
}, hostile);
await local?.shutdownStrudelValidation();
costs.sort((a, b) => b[0] - a[0]);
const where = url ?? (process.versions.bun ? `Bun ${process.versions.bun}` : `Node ${process.versions.node}`);
console.log(`${where}: ${costs.length} patterns, the slowest ${costs.slice(0, 3).map(([ms, name]) => `${name} ${(ms / 1000).toFixed(1)} s`).join(", ")}; ${unread ? `${unread} times it answered that it could not run a pattern; ` : ""}${failed.length ? `${failed.length} NOT SO` : "all of it holds"}`);
process.exit(failed.length ? 1 : 0);
