// Where the live player gets Strudel from, in a real browser with the policy of a chat: our Worker's file, npm's when
// that does not answer or is not the one, and what the listener reads when neither does.
//
//   bun run build
//   bunx vite --config dev/vite.config.ts --port 5177
//   node scripts/verify-fetched.mjs        # ORIGIN=http://127.0.0.1:8799 also asks the local Worker for the file
import { readFileSync } from "node:fs";
import { LEVEL_TAP, createReporter, engine, loadHarness, openPage, sleep, stageFiguresFile, strudelFile } from "./lib/verify-harness.mjs";

const HARNESS = process.env.HARNESS ?? "http://localhost:5177/";
const { check, finish } = createReporter();
const dist = (name) => readFileSync(new URL(`../dist/${name}`, import.meta.url), "utf8");
const page = dist("strudel-app.html"), ours = "https://music-studio.linxule.com", { name, text: file } = strudelFile(), stagePack = stageFiguresFile();
const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const npm = `https://unpkg.com/mcp-music-studio@${version}/dist/engine/${name}`;

const right = { body: file }, wrong = { body: `${file}\nglobalThis.pwned = 1;` }, gone = { status: 404, body: "" };
const browser = await engine.launch({ headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });

/** A player in a chat, where each address gives what `answers` says for it now; "silence" never answers. */
async function player(answers) {
  const { context, page: tab } = await openPage(browser, { initScripts: [LEVEL_TAP] });
  const asked = [];
  // The harness serves Strudel itself; here it is asked for where a chat asks.
  await tab.route("**/widgets/strudel-app.html", async (route) => route.fulfill({ response: await route.fetch(), body: page }));
  // Serve the Stage figures pack separately so Strudel's source-racing assertions only observe Strudel fetches.
  for (const stageUrl of [`${ours}/engine/${stagePack.name}`, `https://unpkg.com/mcp-music-studio@*/dist/engine/${stagePack.name}`])
    await tab.route(stageUrl, (route) => route.fulfill({ contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: stagePack.text }));
  for (const [who, url] of [["ours", `${ours}/engine/${name}`], ["npm", `https://unpkg.com/mcp-music-studio@*/dist/engine/${name}`]])
    await tab.route(url, async (route) => {
      asked.push(route.request().url());
      const { after = 0, ...answer } = typeof answers[who] === "string" ? {} : answers[who];
      if (answers[who] === "silence") return;
      await sleep(after);
      return route.fulfill({ contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, ...answer });
    });
  const began = Date.now();
  const { frame } = await loadHarness(tab, HARNESS, { args: { code: `note("c3*4").s("sawtooth")`, autoplay: true } });
  const look = (f) => frame().evaluate(f);
  const until = async (f, ms) => { for (let t = 0; t < ms; t += 50) { if (await look(f)) return Date.now() - began; await sleep(50); } return 0; };
  return {
    asked, look, until, answers, frame, close: () => context.close(),
    plays: (ms = 20000) => until(() => globalThis.__player?.playing === true && globalThis.__peak > 0.02, ms),
    says: () => look(() => { const line = document.getElementById("mistake"); return line.hidden ? "" : line.textContent; }),
    told: () => tab.evaluate(() => window.__harness.entries.map((e) => (typeof e === "string" ? e : JSON.stringify(e))).join("\n")),
  };
}

{
  const p = await player({ ours: right, npm: gone });
  check(await p.plays(), "it plays with Strudel from our Worker", await p.says());
  check(p.asked.join() === `${ours}/engine/${name}`, "asked for once, and nobody else", p.asked.join());
  await p.close();
}
{
  const p = await player({ ours: gone, npm: right });
  check(await p.plays(), "it plays with npm's copy when our Worker has none", await p.says());
  check(p.asked.at(-1) === npm && p.asked.length === 2, "which is the same file in this release", p.asked.join());
  await p.close();
}
{
  const p = await player({ ours: wrong, npm: right });
  check((await p.plays()) && !(await p.look(() => globalThis.pwned)), "a file that is not the one does not run, and the other source is asked", await p.says());
  await p.close();
}
{
  const p = await player({ ours: "silence", npm: right });
  const ms = await p.plays();
  check(ms > 4000 && ms < 12000, `a Worker that does not answer costs seconds, not the piece (${ms} ms)`, await p.says());
  await p.close();
}
{
  // Our Worker answers when npm's copy plays already.
  const p = await player({ ours: { ...right, after: 7000 }, npm: right });
  await p.plays();
  const first = await p.look(() => { globalThis.__first = [globalThis[Symbol.for("music-studio: Strudel")], globalThis.__player.engine]; return typeof globalThis.__first[0]; });
  await sleep(4000);
  const [same, on] = await p.look(() => [globalThis[Symbol.for("music-studio: Strudel")] === globalThis.__first[0] && globalThis.__player.engine === globalThis.__first[1], globalThis.__player.playing]);
  check(first === "function" && p.asked.length === 2 && same && on, "whoever answers second is let go", JSON.stringify([first, p.asked.length, same, on]));
  await p.close();
}
{
  const p = await player({ ours: gone, npm: gone });
  await p.until(() => !document.getElementById("mistake").hidden, 15000);
  const said = await p.says();
  check(/could not be fetched, neither from music-studio\.linxule\.com nor from unpkg\.com\. Try again/.test(said), "when neither answers, the player says so", said);
  check(/nothing plays\. Strudel could not be fetched/.test(await p.told()), "and so does it to the model");
  p.answers.ours = right;
  await p.frame().click("#mistake .press, #mistake button");
  check((await p.plays()) && (await p.says()) === "", "and Try again plays it", await p.says());
  await p.close();
}

if (process.env.ORIGIN) {
  const answer = await fetch(`${process.env.ORIGIN}/engine/${name}`), { headers } = answer;
  check(answer.ok && (await answer.text()) === file, "the Worker has the file", String(answer.status));
  // These come from worker/static/_headers, which is for files that no code of ours answers for.
  check(headers.get("access-control-allow-origin") === "*" && /immutable/.test(headers.get("cache-control") ?? "") && /javascript/.test(headers.get("content-type") ?? ""),
    "as a file for everyone, for ever", JSON.stringify([...headers]));
}

await browser.close();
finish();
