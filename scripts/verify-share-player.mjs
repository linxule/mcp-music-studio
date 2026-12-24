// Acceptance check for the full player on share links, in a real browser,
// against the real Worker (wrangler dev):
//   - /play?c=… hosts the REAL widget (stage, visuals, controls), with the
//     frame granted mic / motion / MIDI / fullscreen;
//   - nothing plays until Play is pressed, and then it is audible (measured);
//   - downloads are offered (this host implements them);
//   - /s/<id> loads a live session's pattern and joins it as a second screen.
//
//   bun run build
//   (cd worker && bunx cf dev -- --port 8798)
//   bun scripts/verify-share-player.mjs
import { readFileSync } from "node:fs";
import {
  LEVEL_TAP,
  createReporter,
  engine,
  openPage,
  sessionApi,
  sleep,
} from "./lib/verify-harness.mjs";

const ORIGIN = process.env.ORIGIN ?? "http://127.0.0.1:8798";
const { ok, fail } = createReporter();
const api = sessionApi(ORIGIN);

const b64 = (s) => Buffer.from(s, "utf8").toString("base64url");
const CODE = `const vol = fader('vol', { init: 0.9 })\ns("bd*4, hh*8").gain(vol).pianoroll()`;

const browser = await engine.launch({ headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
const { context, page } = await openPage(browser, { viewport: { width: 1000, height: 800 }, initScripts: [LEVEL_TAP] });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));

// ---- /play: the full player ----
const res = await page.goto(`${ORIGIN}/play?c=${b64(CODE)}&title=${encodeURIComponent("Share check")}&bpm=120`);
res.status() === 200 ? ok("/play answers 200") : fail(`/play answered ${res.status()}`);
const frameEl = await page.waitForSelector("#stage iframe", { timeout: 15000 });
const allow = await frameEl.getAttribute("allow");
["autoplay", "microphone", "accelerometer", "gyroscope", "midi", "fullscreen"].every((f) => allow.includes(f))
  ? ok(`frame allow: ${allow}`)
  : fail(`frame allow: ${allow}`);
const frame = await frameEl.contentFrame();
await frame.waitForFunction(() => /Ready|Play/.test(document.getElementById("status")?.textContent ?? ""), null, { timeout: 30000 });
const ui = await frame.evaluate(() => ({
  status: document.getElementById("status")?.textContent,
  stage: !!document.getElementById("stage-btn"),
  viz: !!document.getElementById("viz-btn"),
  editor: globalThis.__player?.ready,
  download: !document.getElementById("download-btn")?.hidden,
  wav: !document.getElementById("save-wav")?.hidden,
  send: !document.getElementById("send-btn")?.hidden,
  code: globalThis.__player?.code ?? "",
}));
ui.editor && ui.stage && ui.viz ? ok("the real widget: editor, Stage and Visuals present") : fail(`widget UI: ${JSON.stringify(ui)}`);
ui.code.includes("setcps(0.5)") && ui.code.includes("fader('vol'") ? ok("code arrived with the 120 bpm tempo applied") : fail(`code: ${ui.code}`);
ui.wav && !ui.download ? ok("a sound file is offered (this host implements downloads), and no recording to save") : fail(`saving: ${JSON.stringify(ui)}`);
!ui.send ? ok("no 'Send to chat' (there is no chat here)") : fail("send-to-chat shown");

// It fills the window and goes back to the page: whoever was sent a link has no chat.
{
  const word = () => frame.textContent("#fullscreen-btn"), after = async (want) => { for (let i = 0; i < 50 && (await word()) !== want; i++) await sleep(100); return word(); };
  await frame.click("#fullscreen-btn");
  const full = await after("Back to the page");
  await frame.click("#fullscreen-btn");
  const back = await after("Fill the window");
  full === "Back to the page" && back === "Fill the window" ? ok("the way out of the full window names the page, and not a chat") : fail(`the full window's words: "${full}", then "${back}"`);
}
await sleep(2500);
const before = await frame.evaluate(() => globalThis.__peak ?? 0);
before < 0.01 ? ok(`silent until Play (peak ${before.toFixed(3)}, status "${ui.status}")`) : fail(`sound before Play: ${before}`);
await frame.click("#play-btn");
await sleep(3000);
const after = await frame.evaluate(() => globalThis.__peak ?? 0);
after > 0.05 ? ok(`Play → audible (peak ${after.toFixed(3)})`) : fail(`no sound after Play (peak ${after})`);
const [file] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }).catch(() => null), frame.click("#save-wav")]);
/\.wav$/.test(file?.suggestedFilename() ?? "") ? ok("it can be saved as a sound file here") : fail(`no sound file: ${file?.suggestedFilename()}`);
const strip = await frame.evaluate(() => document.querySelectorAll(".ms-controls > *").length);
strip === 1 ? ok("the controls strip renders on the share page") : fail(`controls strip: ${strip}`);

// ---- /s/<id>: a live session's second screen ----
const id = await api.create();
await api.update(id, { code: 's("cp*2").gain(0.8)', quantize: 1 });
const sPage = await context.newPage();
const sRes = await sPage.goto(`${ORIGIN}/s/${id}`);
sRes.status() === 200 ? ok(`/s/${id} answers 200`) : fail(`/s answered ${sRes.status()}`);
const sFrame = await (await sPage.waitForSelector("#stage iframe")).contentFrame();
await sFrame.waitForFunction(() => document.getElementById("session-badge")?.textContent === "live with Claude", null, { timeout: 30000 });
ok("the session page's widget joined (it says so)");
await sFrame
  .waitForFunction(() => (globalThis.__player?.code ?? "").length > 0, null, { timeout: 30000 })
  .catch(() => undefined);
const sCode = await sFrame.evaluate(() => globalThis.__player?.code ?? "");
sCode.includes('s("cp*2")') ? ok("it loaded the session's current pattern") : fail(`session code: ${sCode}`);
await sleep(1500);
const state = await api.state(id, "?peek=1");
/player on "?Music Studio share page/.test(state) ? ok("get-session sees the share page as a player") : fail(`state:\n${state}`);
(await (await fetch(`${ORIGIN}/s/aaaaaaaaaaaaaaaa`)).status) === 404 ? ok("an unknown session 404s") : fail("unknown session did not 404");

// ---- what only the real Worker can show: how it counts, and what is served before it is asked ----
// An address of its own in every run: the count is kept for an hour.
const from = `2001:db8:${(Date.now() & 0xffff).toString(16)}:${process.pid.toString(16)}::1`;
const links = await Promise.all(Array.from({ length: 40 }, async (_, i) => {
  const answer = await fetch(`${ORIGIN}/share`, { method: "POST", headers: { "CF-Connecting-IP": from }, body: JSON.stringify({ kind: "play", args: { code: `s("bd*${i + 1}")` } }) });
  await answer.text();
  return answer.status;
}));
const [made, refused] = [200, 429].map((status) => links.filter((s) => s === status).length);
made === 30 && refused === 10 ? ok("of forty links asked for at once from one address, thirty are made") : fail(`links at once: ${links}`);
const icon = await fetch(`${ORIGIN}/icon.png?again=${Date.now()}`), bytes = Buffer.from(await icon.arrayBuffer());
bytes.equals(readFileSync(new URL("../assets/icons/logo-256.png", import.meta.url))) && icon.headers.get("content-type") === "image/png" && icon.headers.get("access-control-allow-origin") === "*" && /max-age=86400/.test(icon.headers.get("cache-control"))
  ? ok("the server's icon is the picture itself") : fail(`icon: ${icon.status} ${bytes.length} ${JSON.stringify([...icon.headers])}`);

const real = errors.filter((e) => !/favicon|AudioContext was not allowed/i.test(e));
real.length ? fail(`console errors: ${real.slice(0, 3).join(" | ")}`) : ok("no console errors");
await browser.close();
