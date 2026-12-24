// Makes the index of all that the player can load, src/strudel/sounds/index.json, from what hear.mjs heard.
// Usage: bun scripts/sounds/index.mjs <folder>
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import gm from "@strudel/soundfonts/gm.mjs";
import { fixSampleUrl } from "../../src/shared/sample-url-fix.ts";
import { recorded } from "../../src/sound/recorded.ts";
import { INSTRUMENTS } from "../../src/strudel/instrument-names.ts";
import { MEASURE_LENGTH, pack } from "../../src/strudel/sounds/measures.ts";
import { HELD, shelf, takesOf } from "../../src/strudel/sounds/shelf.ts";

const folder = process.argv[2];
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const here = (path) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const heard = read(`${folder}/heard.json`), ranges = read(`${folder}/ranges.json`);
const median = (all) => all.toSorted((a, b) => a - b)[all.length >> 1];

/** Where each name is from: the first list that has it, as in the player. */
const SOURCES = [
  [/tidal-drum-machines/, "machines"], [/dough-samples/, "piano"], [/Dirt-Samples/, "dirt"], [/VCSL/, "vcsl"], [/mrid/, "mridangam"], [/uzu-drumkit/, "uzu"],
];
const sourceOf = new Map();
for (const { _base, ...sounds } of read(here("src/strudel/maps.json")).packs) for (const name of Object.keys(sounds)) sourceOf.set(name, SOURCES.find(([base]) => base.test(_base))[1]);
// One in a pack may be somebody else's.
sourceOf.set("numbers", "kahn").set("brk", "amen");
for (const { name, taken } of INSTRUMENTS) sourceOf.set(taken ? `studio_${name}` : name, "studio");
for (const name of Object.keys(shelf)) sourceOf.set(name, "shelf");

/** hear.mjs holds a note for one second: what still sounds when it is let go lasts as long as its note. */
const A_NOTE = 1;
const holds = (m) => m.note !== undefined && m.lasts > 0.9 * A_NOTE && m.lasts < 1.35 * A_NOTE && Math.abs(m.falls ?? 99) < 12;
/** Two tones that do not fit come round together far below both: a cowbell has no bass note. */
const beats = (m) => m.shares.sub + m.shares.bass < 0.02 && m.pitch < 50;
const measures = (m, name) => ({
  seconds: HELD.has(name) || holds(m) ? Infinity : m.lasts, attack: 1000 * m.rises, bright: m.centre, low: m.shares.sub + m.shares.bass, tone: 1 - m.noise,
  // Of what is played by notes: 60, and by how much it sounds above the one that was asked for.
  pitch: m.pitch === null ? null : m.note !== undefined ? 60 + m.pitch - m.note : beats(m) ? null : m.pitch, loud: m.loud, top: m.reach, grain: m.grain,
});

const names = new Map(), silent = [];
for (const [key, m] of Object.entries(heard)) {
  const [, name, variant, note] = /^(.+):(\d+)(?:@(.+))?$/.exec(key), one = names.get(name) ?? names.set(name, { takes: [], notes: [] }).get(name);
  if (m.problem) { silent.push(key); if (note === undefined) one.takes[variant] = null; continue; }
  if (note === undefined) one.takes[variant] = m;
  if (variant === "0" && m.note !== undefined) one.notes.push(m);
}

/** So many semitones above what is written does it sound, by most of its notes, and how far one of them is off that, in cents. */
function tuning(notes) {
  const off = notes.filter((m) => m.pitch !== null).map((m) => m.pitch - m.note);
  if (off.length < 3) return [0, 0];
  const most = median(off), near = off.filter((o) => Math.abs(o - most) < 0.9);
  if (near.length < 0.6 * off.length) return [0, 0];
  // In a stroke with much noise in it the pitch of a high bar is not found to the cent.
  const shift = Math.round(most), sure = notes.filter((m) => m.pitch !== null && m.noise < 0.02).map((m) => Math.abs(m.pitch - m.note - shift)).filter((o) => o < 0.9);
  return [shift, sure.length > 2 ? Math.round(100 * Math.max(...sure)) : 0];
}

// ------------------------------------------- what has to be fetched for a note
const packs = Object.assign({}, ...read(here("src/strudel/maps.json")).packs.toReversed().map(({ _base, ...sounds }) => Object.fromEntries(Object.entries(sounds).map(([name, files]) => [name, Object.values(files).map((file) => _base + file)]))));
const programs = new Map(INSTRUMENTS.map(({ name, program, taken }) => [taken ? `studio_${name}` : name, program]));
const unknown = [];
const bytes = (file) => (existsSync(file) ? statSync(file).size : (unknown.push(file), 0));
const kept = (url) => bytes(`${folder}/kept/${createHash("sha1").update(new URL(fixSampleUrl(url.replaceAll("#", "%23"))).href).digest("hex")}`);
function kilobytes(name, variant, note) {
  const own = shelf[name], sum = (files) => files.reduce((n, file) => n + bytes(here(`worker/static/sounds/1/${file}`)), 0);
  if (own) return (Array.isArray(own) ? sum(takesOf(own[variant]).at(-1)) : median(Object.values(own).map((ways) => sum(takesOf(ways[variant]).at(-1))))) / 1024;
  if (gm[name]) return kept(`https://felixroos.github.io/webaudiofontdata/sound/${gm[name][variant]}.js`) / 1024;
  if (programs.has(name)) return bytes(here(`worker/static/recordings/1/${recorded(programs.get(name), note).file}.mp3`)) / 1024;
  if (!packs[name]) return 0;
  // Of an instrument one note was measured in each place; they are much alike.
  return (note === undefined ? kept(packs[name][variant]) : median(packs[name].map((url) => { const file = `${folder}/kept/${createHash("sha1").update(new URL(fixSampleUrl(url.replaceAll("#", "%23"))).href).digest("hex")}`; return existsSync(file) ? statSync(file).size : NaN; }).filter((n) => n))) / 1024;
}
/** From which soundfont a variant is, where that one states its terms: `f` for FluidR3, `g` for GeneralUser GS. */
const fontOf = (file) => (/FluidR3/.test(file) ? "f" : /GeneralUserGS/.test(file) ? "g" : "-");

const rows = [];
for (const [name, { takes, notes }] of names) {
  const source = sourceOf.get(name) ?? (name.startsWith("gm_") ? "gm" : "synth");
  // What a recording that nobody hears is like is not worth knowing, only that it is so.
  const nothing = pack({ seconds: 0, attack: 0, bright: 0, low: 0, tone: 0, pitch: null, loud: -99, top: 0, grain: -99, kilobytes: 0 });
  const packed = takes.map((m, i) => (m ? pack({ ...measures(m, name), loud: i === 0 && notes.length ? median(notes.map((n) => n.loud)) : m.loud, kilobytes: kilobytes(name, i, m.note) }) : nothing)).join("");
  if (!ranges[name]) { rows.push([name, source, packed]); continue; }
  // What is on the shelf was put on its note partial by partial (cut.py), which is finer than this.
  const [shift, sour] = source === "shelf" ? [0, 0] : tuning(notes), loud = notes.map((n) => n.loud), uneven = loud.length ? Math.round(Math.max(...loud) - Math.min(...loud)) : 0;
  const own = ranges[name].map(([low, high]) => [Math.ceil(low), Math.floor(high)]), same = own.every(([low, high]) => low === own[0][0] && high === own[0][1]);
  const odd = shift || uneven > 12 || sour > 20 ? [[shift, uneven > 12 ? uneven : 0, sour > 20 ? sour : 0]] : [];
  rows.push([name, source, packed, same ? own[0] : own.flat(), ...(gm[name] ? [odd[0] ?? 0, gm[name].map(fontOf).join("")] : odd)]);
}
const text = `[\n${rows.map((row) => JSON.stringify(row)).join(",\n")}\n]\n`;
writeFileSync(here("src/strudel/sounds/index.json"), text);
// The same without the measures, for pages that only name the makers (whose.ts).
const theirs = rows.filter(([, source]) => !["shelf", "synth"].includes(source)), named = {};
for (const [name, source] of theirs) if (!["gm", "machines"].includes(source)) (named[source] ??= []).push(name);
const table = {
  // With the short names that Strudel has for them.
  machines: [...new Set(theirs.filter(([, source]) => source === "machines").map(([name]) => name.slice(0, name.lastIndexOf("_"))))].flatMap((bank) => [bank, ...[read(here("src/strudel/maps.json")).aliases[bank] ?? []].flat()]).join(" "),
  gm: Object.fromEntries(theirs.filter(([, source]) => source === "gm").map(([name]) => [name, gm[name].map(fontOf).join("")])),
  names: Object.fromEntries(Object.entries(named).map(([source, all]) => [source, all.join(" ")])),
};
writeFileSync(here("src/strudel/sounds/whose.json"), `${JSON.stringify(table, null, 1)}\n`);
console.log(`${rows.length} sounds, ${rows.reduce((n, [, , m]) => n + m.length / MEASURE_LENGTH, 0)} recordings, ${text.length} characters`);
if (unknown.length) console.log(`size not known: ${unknown.length}, ${unknown.slice(0, 3)}`);
console.log("nobody hears:", silent.join(", "));
