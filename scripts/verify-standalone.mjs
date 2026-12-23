// The sheet player as a page of its own, for clients without inline players: the file
// that --render-mode browser saves, opened as a file, and the small page that
// --render-mode html returns, which fetches the player. Both must draw, play and save.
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
const widget = readFileSync(new URL("../dist/mcp-app.html", import.meta.url), "utf8");
const args = { title: "On its own", abcNotation: 'X:1\nT:Alone\nM:4/4\nL:1/4\nQ:1/4=140\nK:G\n"G"G B d g|"D"f d A F|"G"G4|]', style: "folk", transpose: 2 };

/** What the local server hands back in a render mode. */
async function answer(defaultRenderMode, outputDir) {
  const server = createServer({ defaultRenderMode, outputDir });
  const client = new Client({ name: "verify", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(a), server.connect(b)]);
  const result = await client.callTool({ name: "play-sheet-music", arguments: args });
  await client.close();
  return result.content;
}

const browser = await engine.launch({ headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
async function tryPage(name, url, prepare = async () => {}) {
  const { context, page } = await openPage(browser, { acceptDownloads: true, initScripts: [LEVEL_TAP] });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await prepare(page);
  await page.goto(url);
  const drawn = await page.waitForSelector("rect[data-note]", { timeout: 20000 }).then(() => true, () => false);
  check(drawn && (await page.locator("rect[data-note]").count()) === 9, `${name}: the score is drawn`);
  if (!drawn) return;
  check((await page.locator("#parts .part").count()) >= 3, `${name}: with its style`);
  check(/%%transpose 2/.test(await page.inputValue("#abc-editor")), `${name}: and transposed`);
  check((await page.evaluate(() => document.getElementById("play").dataset.playing)) === "false", `${name}: it waits for a press`);
  await page.click("#play");
  let peak = 0;
  for (let i = 0; i < 40 && peak < 0.02; i++) { await sleep(250); peak = await page.evaluate(() => globalThis.__peak); }
  check(peak > 0.02, `${name}: and is heard (peak ${peak.toFixed(3)})`);
  await page.click("#more-toggle");
  for (const [button, start, end] of [["#save-wav", "RIFF", ".wav"], ["#save-midi", "MThd", ".mid"]]) {
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }).catch(() => null), page.click(button)]);
    const bytes = download ? readFileSync(await download.path()) : Buffer.alloc(0);
    check(bytes.toString("latin1", 0, 4) === start && download.suggestedFilename() === `On_its_own${end}`, `${name}: saves ${end}`, `${download?.suggestedFilename()} ${bytes.length}`);
  }
  check(errors.length === 0, `${name}: no page errors`, errors.join(" | "));
  await context.close();
}

const dir = mkdtempSync(join(tmpdir(), "standalone-"));
// The server opens what it saves; here that must not reach anyone's own browser.
for (const name of ["open", "xdg-open"]) writeFileSync(join(dir, name), "#!/bin/sh\n", { mode: 0o755 });
process.env.PATH = `${dir}:${process.env.PATH}`;
const saved = (await answer("browser", dir))[0].text.match(/file:\/\/(\S+\.html)/)[1];
await tryPage("the saved file", pathToFileURL(saved).href);

const small = (await answer("html"))[1].resource.text;
check(small.length < 2500, `the returned page is small (${small.length} characters)`);
const page = join(dir, "small.html");
writeFileSync(page, small);
await tryPage("the returned page", pathToFileURL(page).href, (p) =>
  p.route("https://cdn.jsdelivr.net/npm/mcp-music-studio@*/dist/mcp-app.html", (r) => r.fulfill({ body: widget, contentType: "text/plain", headers: { "access-control-allow-origin": "*" } })));

await browser.close();
finish();
