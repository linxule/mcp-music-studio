// Listens to a piece as the player will: node scripts/hear.mjs score.abc [--wishes '{"style":"jazz"}'] [--wav dir] [--json] [--spoil 'return sounds.slice(1)']
// Renders it in a browser, whole and part by part, and prints what src/hearing/ says about it.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { build } from "vite";
import { buildHearing } from "./build-hearing.mjs";
import { engine } from "./lib/engine.mjs";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { wishes: { type: "string", default: "{}" }, wav: { type: "string" }, spoil: { type: "string" }, json: { type: "boolean" }, cache: { type: "string", default: join(tmpdir(), "music-studio-hear") } } });
const root = new URL("..", import.meta.url), at = (path) => fileURLToPath(new URL(path, root));

export async function open(cache = values.cache) {
  await buildHearing();
  const { output } = (await build({ root: at("."), configFile: false, logLevel: "error", build: { write: false, minify: false, target: "es2022", lib: { entry: at("scripts/lib/hear-entry.ts"), formats: ["iife"], name: "hearing" } } }))[0];
  const browser = await engine.launch(), page = await browser.newPage();
  page.on("pageerror", (error) => console.error(`page: ${error.message}`));
  await page.route("http://page.test/**", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
  // Our own recordings are read from the disk where they are there; the banks are asked for once and kept.
  mkdirSync(cache, { recursive: true });
  await page.route(/\.mp3$/, async (route) => {
    const url = route.request().url(), own = /\/recordings\/1\/(.+)$/.exec(url), headers = { "access-control-allow-origin": "*" };
    const file = own ? at(`worker/static/recordings/1/${own[1]}`) : join(cache, createHash("sha1").update(url).digest("hex"));
    if (existsSync(file)) return route.fulfill({ contentType: "audio/mpeg", headers, body: readFileSync(file) });
    if (own) return route.fulfill({ status: 404, headers });
    const response = await fetch(url);
    if (!response.ok) return route.fulfill({ status: response.status, headers });
    const body = Buffer.from(await response.arrayBuffer());
    writeFileSync(file, body);
    return route.fulfill({ contentType: "audio/mpeg", headers, body });
  });
  await page.goto("http://page.test/");
  await page.addScriptTag({ content: output[0].code });
  return { browser, page };
}

/** What `score` in the page gives back; with `wav`, each sound is written there as 32-bit samples. */
export async function hearScore(page, abc, wishes = {}, wav, spoil) {
  const files = new Map();
  if (wav) {
    mkdirSync(wav, { recursive: true });
    if (!page.keeps) { page.keeps = true; await page.exposeFunction("keepSound", (name, base64) => page.keep(name, Buffer.from(base64, "base64"))); }
    page.keep = (name, bytes) => { if (!files.has(name)) files.set(name, []); files.get(name).push(bytes); };
  }
  const result = await page.evaluate(([abc, wishes, wav, spoil]) => hearing.score(abc, wishes, spoil, wav ? async (name, [l, r]) => {
    const both = new Float32Array(2 * l.length);
    for (let i = 0; i < l.length; i++) { both[2 * i] = l[i]; both[2 * i + 1] = r[i]; }
    const bytes = new Uint8Array(both.buffer);
    let text = "";
    for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    await keepSound(name, btoa(text));
  } : undefined), [abc, wishes, Boolean(wav), spoil]);
  if (wav) writeFileSync(join(wav, "piece.json"), JSON.stringify({ parts: result.heard.parts.map((p) => p.name), bars: result.bars, notes: result.notes }));
  for (const [name, pieces] of files) {
    const data = Buffer.concat(pieces), head = Buffer.alloc(44);
    head.write("RIFF", 0); head.writeUInt32LE(36 + data.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(3, 20); head.writeUInt16LE(2, 22);
    head.writeUInt32LE(44100, 24); head.writeUInt32LE(44100 * 8, 28); head.writeUInt16LE(8, 32); head.writeUInt16LE(32, 34); head.write("data", 36); head.writeUInt32LE(data.length, 40);
    writeFileSync(join(wav, `${name.replace(/[^\w.-]+/g, "-")}.wav`), head);
    appendFileSync(join(wav, `${name.replace(/[^\w.-]+/g, "-")}.wav`), data);
  }
  return result;
}

const n = (x, digits = 1) => (x === null || x === undefined ? "-" : x.toFixed(digits));
const shares = ({ shares, centre }) => `${Object.entries(shares).map(([k, v]) => `${k} ${Math.round(v * 100)}`).join(", ")}; centre ${n(centre, 0)} Hz`;
export function print(name, { heard, ms }) {
  const { loudness: l } = heard;
  console.log(`\n== ${name}: ${n(heard.seconds)} s, ${n(l.integrated)} LUFS, range ${n(l.range)} LU, peak ${n(l.truePeak)} dBTP  (${Object.entries(ms).map(([k, v]) => `${k} ${Math.round(v)} ms`).join(", ")})`);
  console.log(`   ${shares(heard.balance)}; width ${n(heard.image.width, 2)}, leans ${n(heard.image.leans, 2)}, mono -${n(heard.image.lostInMono)} LU`);
  if (heard.course.length) console.log(`   bars: ${heard.course.map((b) => `${b.bar}:${n(b.loudness, 0)}`).join(" ")}`);
  if (heard.course.length) console.log(`   most at: ${heard.course.map((b) => (b.most ? `${n(b.most.hertz, 0)} (${n(100 * b.most.share, 0)}%)` : "-")).join(" ")}`);
  for (const f of heard.faults) console.log(`   ! ${f.kind} x${f.times} ${n(f.decibels)} dB, ${n(f.from, 2)}-${n(f.to, 2)} s, bars ${f.bars.join(",")}`);
  for (const p of heard.parts) {
    console.log(`   ${p.name}: ${n(p.loudness.integrated)} LUFS, ${n(100 * p.share, 0)}% of what is heard, left ${n(p.left, 2)}, phone ${n(p.leftOnPhone, 2)}, ${shares(p.balance)}, width ${n(p.image.width, 2)}, leans ${n(p.image.leans, 2)}`);
    if (p.notes) console.log(`     notes: ${p.notes.told} of ${p.notes.written} told, speak after ${n(p.notes.speaks, 0)} ms${p.notes.off ? `, ALL ${p.notes.off} semitones off` : ""}${p.notes.faults.map((f) => `; bar ${f.bar} at ${n(f.at, 2)} s, ${f.pitch ?? "drum"}: ${f.fault} by ${n(f.by)}`).join("")}`);
    for (const f of p.faults) console.log(`     ! ${f.kind} x${f.times} ${n(f.decibels)} dB, ${n(f.from, 2)}-${n(f.to, 2)} s, bars ${f.bars.join(",")}`);
  }
  for (const c of heard.covered) console.log(`   ~ ${c.part} ${c.by.length ? `covered by ${c.by.join(" and ")}` : "too soft"}, ${n(100 * c.share)}% of what is heard, ${Math.round(c.low)}-${Math.round(c.high)} Hz, bars ${c.bars.join(",")}, ${n(c.left, 2)} left, ${n(c.under)} dB under`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { browser, page } = await open();
  for (const file of positionals) {
    const result = await hearScore(page, readFileSync(file, "utf8"), JSON.parse(values.wishes), values.wav && join(values.wav, basename(file).replace(/\.\w+$/, "")), values.spoil);
    if (values.json) console.log(JSON.stringify({ file, ...result }));
    else print(basename(file), result);
  }
  await browser.close();
}
