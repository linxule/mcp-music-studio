#!/usr/bin/env bun
/**
 * Strudel's own reference, as the search has it: src/shared/data/strudel-reference.json.
 *
 * It is generated from `@strudel/reference`, the package that strudel.cc's own function list is
 * made of, in the version that belongs to the player. The package is read as data and never run.
 * The texts are Strudel's, AGPL-3.0-or-later (THIRD_PARTY_NOTICES.md); only markup, source
 * positions and what no player of ours can do anything with are left out.
 *
 * Every example is run here first. Of those that fail, or name a sound that the player has not, the
 * reader would only learn what does not work: they are left out.
 *
 * Usage: bun scripts/sync-strudel-reference.mjs <path to @strudel/reference/dist/index.mjs> <version of @strudel/repl it goes with>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { UNHEARD } from "../src/ears/faults.ts";
import { validateStrudelInProcess } from "../tests/helpers/strudel-validate-core.ts";

const [source, version] = process.argv.slice(2);
if (!source || !/^\d+\.\d+\.\d+$/.test(version ?? "")) throw new Error("usage: sync-strudel-reference.mjs <index.mjs> <x.y.z>");
const OUT = join(dirname(fileURLToPath(import.meta.url)), "../src/shared/data/strudel-reference.json");

/** Inside functions of the packages, documented for their own authors. */
const INTERNAL = new Set(["ola-processor.js", "reverbGen.mjs", "util.mjs", "worklets.mjs", "dough.mjs", "wavetable.mjs", "drawLine.mjs"]);
const SKIP = new Set(["Pattern", "Hap", "TimeSpan", "K", "_initialize", "allTransforms", "csoundm", "appWidth", "stateful", "delayspeed"]);
/** Why something that Strudel documents does nothing here. */
const NOT_HERE = {
  "motion.mjs": "motion", "osc.mjs": "osc", "midi.mjs": "midi",
};
/** Where upstream names the arguments in another order than it takes them, or more than it takes. */
const TAKES = {
  swingBy: [["x", "how far the second half of each slice is held back: 1/3 shuffles, 1/6 hardly shows"], ["n", "slices in a cycle: 4 swings 8ths, 8 swings 16ths"]],
  swing: [["n", "slices in a cycle: 4 swings 8ths, 8 swings 16ths"]],
  euclidLegato: [["pulses", ""], ["steps", ""]],
};
/** Where upstream gives a control's other names to another one: `dt` is delaytime, in seconds, and not delaysync, in cycles. */
const ALSO = { delaysync: ["delays", "ds"], delaytime: ["delayt", "dt"] };
/** What upstream has no entry for. */
const ADDED = [{ name: "delaytime", also: ALSO.delaytime, says: "Sets the time of the delay effect in seconds. delaysync says it in cycles, and so follows the tempo.", takes: [["seconds", "delay length in seconds"]], keys: [], examples: ['s("bd bd").delay(.25).delaytime("<.125 .25 .5>")'], tags: [] }];
/** Where what upstream says is not what the player does; each was tried there. */
const SAYS = {
  stretch: "Shifts the pitch of a sample and leaves its length: the pitch is multiplied by 1 + factor, so 0 does nothing, .5 is a fifth up and 1 an octave. Below 0 it goes down, by a quarter of that: -2 is an octave.",
  mode: "How a voicing lies around its anchor. below (as it is without it): the top note is the anchor or under it. duck: under it, never on it, which leaves room for a tune there. above: the lowest note is the anchor or over it. root: the lowest note is the root of the chord, near the anchor. The anchor can stand here too: mode(\"root:g2\").",
  pickRestart: "Like pick, but the pattern that is chosen begins at its own beginning each time: for the sections of a song.",
};
const EXAMPLES = { pickRestart: ['"<verse@4 chorus@4>".pickRestart({\n  verse: s("bd ~ sd ~"),\n  chorus: s("bd*4, ~ cp")\n})'], stretch: ['s("drumloop:5").loopAt(4).stretch(1)'] };
const text = (html = "") => html
  .replace(/<li>/g, "\n- ").replace(/<\/p>\s*<p>/g, "\n").replace(/<[^>]+>/g, "")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
  .replace(/\n{2,}/g, "\n").replace(/[ \t]+/g, " ").trim();

const file = readFileSync(source, "utf8");
const from = file.indexOf("JSON.parse(`") + 12, to = file.lastIndexOf("`)");
if (from < 12 || to < from) throw new Error("this is not how @strudel/reference used to look");
const docs = JSON.parse(file.slice(from, to).replace(/\\([\\`$])/g, "$1"));

const entries = new Map();
for (const d of docs) {
  if (d.kind === "package" || d.undocumented || !d.name || /[#.~<]|^_/.test(d.name) || SKIP.has(d.name) || INTERNAL.has(d.meta?.filename)) continue;
  const comment = d.comment ?? "", tagged = /@tags ([^\n*]+)/.exec(comment)?.[1]?.split(",").map((t) => t.trim()).filter(Boolean) ?? [];
  const entry = {
    name: d.name,
    also: ALSO[d.name] ?? [d.synonyms ?? []].flat().filter((s) => s !== d.name),
    says: SAYS[d.name] ?? text(d.description),
    takes: TAKES[d.name] ?? (d.params ?? []).filter((p) => p.name && !p.name.includes(".")).map((p) => [p.name, text(p.description)]),
    // What a control is configured with: `lfo({ rate, depth })`.
    keys: (d.params ?? []).filter((p) => p.name?.includes(".")).map((p) => [p.name.split(".").at(-1), text(p.description)]),
    examples: [...(EXAMPLES[d.name] ?? []), ...(d.examples ?? []).map((e) => e.trim()).filter(Boolean)],
    tags: tagged,
    not: comment.includes("@superdirtOnly") ? "superdirt" : NOT_HERE[d.meta?.filename] ?? (/\.midi\(|midi/i.test((d.examples ?? []).join()) ? "midi" : undefined),
  };
  if (!entry.says && !entry.examples.length) continue;
  const known = entries.get(entry.name);
  // Two packages may document one name: the fuller text stays.
  if (!known || JSON.stringify(entry).length > JSON.stringify(known).length) entries.set(entry.name, entry);
}
for (const entry of ADDED) if (!entries.has(entry.name)) entries.set(entry.name, entry);
/** Where the player may fetch from: STRUDEL_CSP in src/shared/tool-defs.ts. */
const FETCHED = /https?:\/\/(?!raw\.githubusercontent\.com|cdn\.jsdelivr\.net|unpkg\.com|cdn\.freesound\.org)/;
let left = 0;
for (const entry of entries.values()) {
  if (entry.name in UNHEARD) entry.not ??= "superdirt";
  if (entry.not) continue;
  const run = [];
  for (const code of entry.examples) {
    const says = await validateStrudelInProcess(code, { cycles: 2, timeoutMs: 6000 });
    if (says.ok && !says.unregistered?.length && !says.unknownChords?.length && !FETCHED.test(code)) run.push(code);
    else { left++; console.log(`left out, ${entry.name}: ${says.error?.message ?? says.unregistered ?? says.unknownChords ?? "fetches from elsewhere"}`); }
  }
  entry.examples = run;
}
const lean = [...entries.values()].sort((a, b) => a.name.localeCompare(b.name, "en"))
  .map((e) => Object.fromEntries(Object.entries(e).filter(([, v]) => v && v.length !== 0)));
writeFileSync(OUT, `${JSON.stringify({ _comment: `Generated by scripts/sync-strudel-reference.mjs from @strudel/reference. Do not edit. Texts: Strudel contributors, AGPL-3.0-or-later.`, strudelReplVersion: version, entries: lean }, null, 0).replaceAll('},{"name"', '},\n{"name"')}\n`);
console.log(`${lean.length} entries, ${lean.reduce((n, e) => n + (e.examples?.length ?? 0), 0)} examples; ${left} left out`);
process.exit(0);
