// A score that is made a pattern must play in the pattern player as it ships: convert-abc-to-strudel names our
// recorded instruments (`.s("violin")`), and only a player on our own engine has them. No other check would notice.
//
//   bun run build
//   bunx vite --config dev/vite.config.ts --port 5177
//   node scripts/verify-convert.mjs
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { createReporter, cycleLevelTap, engine, loadHarness, openPage, sleep } from "./lib/verify-harness.mjs";

const HARNESS = process.env.HARNESS ?? "http://localhost:5177/", RECORDINGS = fileURLToPath(new URL("../worker/static/recordings/1/", import.meta.url));
const { check, finish } = createReporter();

/** As an AI asks for it, from the server as it is installed. */
async function converted(abcNotation) {
  const server = spawn(process.execPath, [fileURLToPath(new URL("../dist/index.js", import.meta.url)), "--stdio"], { stdio: ["pipe", "pipe", "ignore"] });
  const send = (message) => server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  try {
    send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check", version: "0" } } });
    for await (const line of createInterface({ input: server.stdout })) {
      const { id, result, error } = JSON.parse(line);
      if (error) throw new Error(error.message);
      if (id === 1) {
        send({ method: "notifications/initialized" });
        send({ id: 2, method: "tools/call", params: { name: "convert-abc-to-strudel", arguments: { abcNotation } } });
      }
      if (id !== 2) continue;
      const said = result.content.map((c) => c.text ?? "").join("\n"), code = said.split("\n\n").find((part) => part.startsWith("setcps("));
      if (!code) throw new Error(`There is no pattern in the converter's answer: ${said}`);
      return code;
    }
  } finally {
    server.kill();
  }
}

// One bar each, so that each can be heard by itself.
const PLAYERS = { Violin: [40, "violin"], Clarinet: [71, "clarinet"], Horn: [60, "horn"], Piano: [0, "piano"] };
const browser = await engine.launch({ headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
for (const [name, [program, sound]] of Object.entries(PLAYERS)) {
  const code = await converted(`X:1\nM:4/4\nL:1/4\nQ:1/4=120\nK:C\nV:1 name="${name}"\n%%MIDI program ${program}\nC E G c|G E C2|]\n`);
  const { context, page } = await openPage(browser, { viewport: { width: 900, height: 900 }, initScripts: [cycleLevelTap()] });
  await page.route("**/recordings/1/*", (route) => { const file = RECORDINGS + route.request().url().split("/").pop(); return existsSync(file) ? route.fulfill({ body: readFileSync(file), contentType: "audio/mpeg", headers: { "access-control-allow-origin": "*" } }) : route.fulfill({ status: 404 }); });
  const { frame } = await loadHarness(page, HARNESS, { args: { code, autoplay: true } });
  let levels = [];
  for (let t = 0; t < 20_000 && levels.length < 150; t += 250) {
    await sleep(250);
    levels = await frame().evaluate(() => (globalThis.__levels ?? []).filter(([peak]) => peak > 0.005));
  }
  const told = await page.evaluate(() => window.__harness.entries.map((e) => (typeof e === "string" ? e : JSON.stringify(e))).filter((e) => e.includes("update-model-context")).join("\n"));
  check(code.includes(`"${sound}"`) && levels.length >= 150 && !/no sound|not (?:be )?found|missing/i.test(told), `a tune for ${name.toLowerCase()} sounds as a pattern in the player that ships`, `${code.split("\n").at(-1)}: ${levels.length} moments with sound; ${/[^"\\]*(?:no sound|not (?:be )?found|missing)[^"\\]*/i.exec(told)?.[0] ?? "nothing reported"}`);
  await context.close();
}
await browser.close();
finish();
