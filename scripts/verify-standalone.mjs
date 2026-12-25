// The players as pages of their own, for clients without inline players: the file that
// --render-mode browser saves, opened as a file, and the small page that --render-mode
// html returns, which fetches the player. Each must show the piece, wait, play and save.
//
//   bun run build
//   node scripts/verify-standalone.mjs     # BROWSER=webkit for Safari's engine
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createServer } from "../dist/server.js";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { LEVEL_TAP, createReporter, engine, openPage, sleep } from "./lib/verify-harness.mjs";

const { check, finish } = createReporter();
/** Strudel, wherever it is asked for. */
const ENGINE = "**/engine/strudel-*.js";
const widget = (name) => readFileSync(new URL(`../dist/${name}`, import.meta.url), "utf8");

/** What the local server hands back in a render mode. */
async function answer(name, args, defaultRenderMode, outputDir) {
  const server = createServer({ defaultRenderMode, outputDir });
  const client = new Client({ name: "verify", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(a), server.connect(b)]);
  const result = await client.callTool({ name, arguments: args });
  await client.close();
  return result.content;
}

const browser = await engine.launch({ headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
async function tryPage(name, url, look, prepare = async () => {}) {
  const { context, page } = await openPage(browser, { acceptDownloads: true, initScripts: [LEVEL_TAP] });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await prepare(page);
  await page.goto(url);
  await look(name, page);
  // The licence asks for this one, and there is no host to open it.
  const [source] = await Promise.all([context.waitForEvent("page", { timeout: 5000 }).catch(() => null), page.click("#source-link")]);
  check(/github\.com\/linxule\/mcp-music-studio/.test(source?.url() ?? ""), `${name}: the source link opens`, String(source?.url()));
  check(errors.length === 0, `${name}: no page errors`, errors.join(" | "));
  await context.close();
}
const heard = async (page) => {
  let peak = 0;
  for (let i = 0; i < 80 && peak < 0.02; i++) { await sleep(250); peak = await page.evaluate(() => globalThis.__peak); }
  return peak;
};
/** Press, and read what is saved. */
async function saves(name, page, button, start, file) {
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }).catch(() => null), page.click(button)]);
  const bytes = download ? readFileSync(await download.path()) : Buffer.alloc(0);
  check(bytes.toString("latin1", 0, 4) === start && download.suggestedFilename() === file, `${name}: saves ${file}`, `${download?.suggestedFilename()} ${bytes.length}`);
}

async function score(name, page) {
  const drawn = await page.waitForSelector("rect[data-note]", { timeout: 20000 }).then(() => true, () => false);
  check(drawn && (await page.locator("rect[data-note]").count()) === 9, `${name}: the score is drawn`);
  if (!drawn) return;
  check((await page.locator(".part").count()) >= 3, `${name}: with its style`);
  check(/%%transpose 2/.test(await page.inputValue("#abc-editor")), `${name}: and transposed`);
  check((await page.evaluate(() => document.getElementById("play").dataset.playing)) === "false", `${name}: it waits for a press`);
  await page.click("#play");
  const peak = await heard(page);
  check(peak > 0.02, `${name}: and is heard (peak ${peak.toFixed(3)})`);
  await page.locator("rect[data-note]").first().click();
  await page.waitForSelector("#let-go", { state: "visible", timeout: 5000 });
  check(!(await page.isVisible("#ask-selection-btn")) && !(await page.isVisible("#send")) && !(await page.isVisible("#fullscreen")), `${name}: offers nothing that needs a chat`);
  await saves(name, page, "#save-wav", "RIFF", "On_its_own.wav");
  await saves(name, page, "#save-midi", "MThd", "On_its_own.mid");
}

const TITLE = '</h1><script>globalThis.pwned = 1</script> & "x"';
async function pattern(name, page) {
  const live = () => page.evaluate(() => { const e = globalThis.__player; return e && { code: e.code, started: e.playing, error: document.getElementById("mistake").hidden ? "" : document.getElementById("mistake").textContent, title: document.getElementById("pattern-title").textContent, pwned: globalThis.pwned }; });
  const there = await page.waitForFunction(() => globalThis.__player?.code?.includes("bd*4"), null, { timeout: 45000 }).then(() => true, () => false);
  check(there, `${name}: the code is there`, JSON.stringify(await live()));
  if (!there) return;
  await sleep(1500);
  let now = await live();
  check(now.code.includes("setcps(0.5)") && now.code.includes("pianoroll"), `${name}: with its tempo and its visuals`, now.code);
  check(now.title === TITLE && now.pwned === undefined, `${name}: a title is text`, now.title);
  check(!now.started, `${name}: a stranger's code waits for a press`);
  await page.click("#play-btn");
  const peak = await heard(page);
  now = await live();
  check(peak > 0.02 && now.started && !now.error, `${name}: and is heard (peak ${peak.toFixed(3)})`, now.error);
  await saves(name, page, "#save-wav", "RIFF", "h1_script_globalThis_pwned_1_script_x.wav");
  check(!(await page.isVisible("#send-btn")) && !(await page.isVisible("#fullscreen-btn")), `${name}: offers nothing that needs a chat`);
}

/** A song that is longer than anybody waits for: 64 bars of an A, and 16 of the one two octaves above it, two to a second. */
const SONG = 'setcps(2)\nstack(arrange([64, note("a3")], [16, note("a5")]).s("sine"), s("white*4").gain(rand.range(0, .01)))';
async function song(name, page) {
  await page.waitForFunction(() => globalThis.__player?.code?.includes("arrange"), null, { timeout: 45000 });
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }).catch(() => null), page.click("#save-wav")]);
  const bytes = download ? readFileSync(await download.path()) : Buffer.alloc(44), rate = bytes.readUInt32LE(24), said = await page.locator(".answer").innerText();
  const pitch = (from) => { let ups = 0; const at = (i) => bytes.readInt16LE(44 + 4 * i); for (let i = Math.round(from * rate); i < (from + 0.2) * rate; i++) if (at(i) < 0 && at(i + 1) >= 0) ups++; return ups / 0.2; };
  const seconds = (bytes.length - 44) / 4 / rate, tones = seconds > 39 ? [1.1, 31.6, 32.1, 39.6].map(pitch) : [];
  check(seconds >= 40 && seconds < 41 && tones.map((hz) => Math.round(hz / 220)).join() === "1,1,4,4", `${name}: is saved from its first bar to its last, though chance is in it`, `${seconds.toFixed(1)} s, ${tones.map(Math.round).join(" ")} Hz`);
  check(said.includes("Saved 80 bars"), `${name}: and that is said`, said);
}

const dir = mkdtempSync(join(tmpdir(), "standalone-"));
// The server opens what it saves; here that must not reach anyone's own browser.
for (const name of ["open", "xdg-open"]) writeFileSync(join(dir, name), "#!/bin/sh\n", { mode: 0o755 });
process.env.PATH = `${dir}:${process.env.PATH}`;
for (const [what, tool, args, look, file] of [
  ["score", "play-sheet-music", { title: "On its own", abcNotation: 'X:1\nT:Alone\nM:4/4\nL:1/4\nQ:1/4=140\nK:G\n"G"G B d g|"D"f d A F|"G"G4|]', style: "folk", transpose: 2 }, score, "mcp-app.html"],
  ["pattern", "play-live-pattern", { title: TITLE, code: 's("bd*4, [~ hh]*4")', bpm: 120, visuals: "pianoroll", autoplay: true }, pattern, "strudel-app.html"],
]) {
  const saved = (await answer(tool, args, "browser", dir))[0].text.match(/file:\/\/(\S+\.html)/)[1];
  // A saved page has everything in it but its sounds.
  const asked = [];
  await tryPage(`a saved ${what}`, pathToFileURL(saved).href, look, (p) => p.route(ENGINE, (r) => { asked.push(r.request().url()); return r.abort(); }));
  check(!asked.length, `a saved ${what}: asks nobody for Strudel`, asked.join());
  const small = (await answer(tool, args, "html"))[1].resource.text;
  check(small.length < 2500, `a returned ${what} is small (${small.length} characters)`);
  const page = join(dir, `${what}.html`);
  writeFileSync(page, small);
  await tryPage(`a returned ${what}`, pathToFileURL(page).href, look, async (p) => {
    await p.route(ENGINE, (r) => r.fulfill({ body: widget(`engine/${r.request().url().split("/").at(-1)}`), contentType: "text/javascript", headers: { "access-control-allow-origin": "*" } }));
    await p.route(`https://cdn.jsdelivr.net/npm/mcp-music-studio@*/dist/${file}`, (r) => r.fulfill({ body: widget(file), contentType: "text/plain", headers: { "access-control-allow-origin": "*" } }));
  });
}

await tryPage("a song of 80 bars", pathToFileURL((await answer("play-live-pattern", { title: "Song", code: SONG }, "browser", dir))[0].text.match(/file:\/\/(\S+\.html)/)[1]).href, song);

await browser.close();
finish();
