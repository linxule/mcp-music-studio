// Plays one hit of every sound that the player knows, as the player plays it, and writes down what is heard:
// a drum as it is, an instrument at several of its notes.
// Usage: bun scripts/sounds/hear.mjs <folder> [names, by comma]     writes <folder>/heard.json, and goes on where it stopped
//        bun scripts/sounds/hear.mjs <folder> gm_flute:2@60-72      says what these notes of it are like, and keeps nothing
// What is fetched from the network, once, is kept in <folder>/kept.
// All of it takes a quarter of an hour. SECONDS=90 stops after so many and ends with 75: there is more to hear, call it again.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { chromium } from "playwright";
import gm from "@strudel/soundfonts/gm.mjs";
import { strudel } from "../lib/strudel.mjs";
import { rangeOf } from "../../src/sound/recorded.ts";
import { INSTRUMENTS } from "../../src/strudel/instrument-names.ts";
import { ROOMS, shelfSounds } from "../../src/strudel/sounds/shelf.ts";

const [folder, only] = process.argv.slice(2);
const root = fileURLToPath(new URL("../..", import.meta.url));
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const FONTS = "https://felixroos.github.io/webaudiofontdata/sound/";

// ------------------------------------------------------------- the network
mkdirSync(`${folder}/kept`, { recursive: true });
/** What is behind an address; of our own, what is in this tree. */
async function got(url) {
  const { pathname } = new URL(url), ours = /^https:\/\/music-studio\.linxule\.com\//.test(url) && join(root, "worker/static", decodeURIComponent(pathname));
  const kept = ours || `${folder}/kept/${createHash("sha1").update(url).digest("hex")}`;
  if (existsSync(kept)) return readFileSync(kept);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  const body = Buffer.from(await response.arrayBuffer());
  writeFileSync(kept, body);
  console.log("  fetched", url);
  return body;
}

// ------------------------------------------------------------ what to play
const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midi = (note) => { const [, l, s, o] = /^([A-Ga-g])([#sbf]?)(-?\d)$/.exec(note); return NOTE[l.toUpperCase()] + ({ "#": 1, s: 1, b: -1, f: -1 }[s] ?? 0) + 12 * (Number(o) + 1); };
/** Where one listens to an instrument first: at middle C, a bass two octaves lower. Some have neither. */
const HOME = { glockenspiel: 84, xylophone: 72, timpani: 45 };
const home = (name, has) => {
  const wish = HOME[name.replace(/^(gm|studio)_/, "")] ?? (/bass(?!oon)|tuba|contra/.test(name) ? 40 : 60);
  return has.reduce((a, b) => (Math.abs(b - wish) < Math.abs(a - wish) ? b : a));
};
/** So many of them, the first and the last among them, evenly between. */
const some = (all, most) => (all.length <= most ? all : Array.from({ length: most }, (_, i) => all[Math.round((i * (all.length - 1)) / (most - 1))]));
const every = (low, high) => Array.from({ length: high - low + 1 }, (_, i) => low + i);

/** `[key, name, variant, note]`; the note at home comes first, and the key says so. */
const asks = [], ranges = {};
const ask = (name, i, notes) => {
  if (!notes) return asks.push([`${name}:${i}`, name, i]);
  const at = home(name, notes);
  (ranges[name] ??= [])[i] = [notes[0], notes.at(-1)];
  asks.push([`${name}:${i}`, name, i, at]);
  // Below and above that nobody writes for them.
  if (i === 0) for (const note of some(notes.filter((n) => n >= 24 && n <= 100), 7)) if (note !== at) asks.push([`${name}:0@${note}`, name, 0, note]);
};
for (const { _base, ...sounds } of read(join(root, "src/strudel/maps.json")).packs) for (const [name, files] of Object.entries(sounds)) {
  if (Array.isArray(files)) files.forEach((_, i) => ask(name, i));
  else ask(name, 0, Object.keys(files).map(midi).sort((a, b) => a - b));
}
for (const [name, files] of Object.entries(gm)) for (const [i, file] of files.entries()) {
  const text = (await got(`${FONTS}${file}.js`)).toString("latin1"), has = new Set();
  // Strudel looks for the first that goes up to the key or to the one below it. For a key that none has it plays nothing.
  for (const [, low, high] of text.matchAll(/keyRangeLow:(\d+)\s*,\s*keyRangeHigh:(\d+)/g)) for (const n of every(Number(low), Math.min(127, Number(high) + 1))) has.add(n);
  ask(name, i, [...has].sort((a, b) => a - b));
}
for (const { name, program, taken } of INSTRUMENTS) {
  const [low, high] = rangeOf(program);
  ask(taken ? `studio_${name}` : name, 0, every(Math.ceil(low), Math.floor(high)));
}
for (const name of ["sine", "triangle", "square", "sawtooth", "supersaw", "pulse", "z_sine", "z_sawtooth", "z_triangle", "z_square", "z_tan"]) ask(name, 0, every(24, 96));
for (const name of ["white", "pink", "brown", "crackle", "sbd", "bytebeat", "z_noise"]) ask(name, 0);
for (const [name, files] of Object.entries(shelfSounds)) {
  if (ROOMS.has(name)) continue;
  if (Array.isArray(files)) files.forEach((_, i) => ask(name, i));
  else Object.values(files)[0].forEach((_, i) => ask(name, i, Object.keys(files).map(midi).sort((a, b) => a - b)));
}
writeFileSync(`${folder}/ranges.json`, JSON.stringify(ranges));

const out = `${folder}/heard.json`, heard = existsSync(out) ? read(out) : {};
const asked = /^(\w+)(?::(\d+))?@(\d+)-(\d+)$/.exec(only ?? "");
const wanted = asked ? every(Number(asked[3]), Number(asked[4])).map((note) => [`${note}`, asked[1], Number(asked[2] ?? 0), note]) : asks.filter(([key, name]) => (only ? only.split(",").includes(name) : !heard[key]));
console.log(`${asks.length} to be heard, ${wanted.length} now`);

// ---------------------------------------------------------------- the page
const outDir = mkdtempSync(join(tmpdir(), "hear-"));
await build({ root: join(root, "dev"), logLevel: "error", plugins: [strudel(root), viteSingleFile()], build: { target: "es2022", outDir, rollupOptions: { input: join(root, "dev/measure.html") } } });
const html = readFileSync(join(outDir, "measure.html"));
const server = createServer((_, response) => { response.setHeader("content-type", "text/html"); response.end(html); }).listen(0, "127.0.0.1");
await new Promise((ready) => server.once("listening", ready));

const browser = await chromium.launch();
const context = await browser.newContext();
await context.route((url) => url.protocol === "https:", async (route) => {
  const answer = await got(route.request().url()).then((body) => ({ body }), (problem) => (console.log(" ", problem.message), { status: 404, body: "" }));
  return route.fulfill({ ...answer, headers: { "access-control-allow-origin": "*" } });
});

/** What a page has decoded stays in it: a new one every so often. */
const AT_ONCE = 60;
const until = Date.now() + 1000 * (process.env.SECONDS ?? Infinity);
let more = false;
for (let from = 0; from < wanted.length; from += AT_ONCE) {
  if ((more = Date.now() > until)) break;
  const page = await context.newPage();
  let now;
  page.on("pageerror", (error) => console.log("  page:", now, error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => window.hit);
  for (const [key, name, i, note] of wanted.slice(from, from + AT_ONCE)) {
    now = key;
    const code = `${note === undefined ? "" : `note(${note}).`}s('${name}').n(${i}).gain(1)`;
    // What cannot be decoded is waited for without end.
    const listen = (seconds) => Promise.race([
      page.evaluate(([code, seconds]) => hit(code, seconds), [code, seconds]).catch((error) => ({ problem: String(error) })),
      new Promise((late) => setTimeout(late, 30_000, { problem: "nothing after 30 seconds" })),
    ]);
    let it = await listen(5);
    // What is still there after a while may have its loudest yet to come: wolves, clouds.
    if (note === undefined && it.lasts > 3) it = await listen(20);
    if (asked) console.log(note, it.problem ?? `${it.loud.toFixed(1)} LUFS, ${it.pitch?.toFixed(2)}, centre ${Math.round(it.centre)} Hz`);
    else heard[key] = { ...(note !== undefined && { note }), ...it };
  }
  await page.close();
  if (!asked) writeFileSync(out, JSON.stringify(heard));
}
await browser.close();
server.close();
if (more) process.exit(75);
const problems = Object.entries(heard).filter(([, it]) => it.problem);
console.log(`${Object.keys(heard).length} heard, ${problems.length} not:`);
for (const [key, { problem }] of problems) console.log(`  ${key} ${problem}`);
