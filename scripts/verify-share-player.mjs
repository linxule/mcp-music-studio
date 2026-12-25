// Acceptance check for the full player on share links, in a real browser,
// against the real Worker (wrangler dev):
//   - /play?c=… hosts the REAL widget (stage, visuals, controls), with the
//     frame granted mic / motion / MIDI / fullscreen;
//   - nothing plays until Play is pressed, and then it is audible (measured);
//   - downloads are offered (this host implements them);
//   - /s/<id> loads a live session's pattern and joins it as a second screen;
//   - on a phone, upright and on its side, what is watched is seen.
//
//   bun run build
//   (cd worker && bunx cf dev -- --port 8798)
//   bun scripts/verify-share-player.mjs
import { readFileSync } from "node:fs";
import {
  LEVEL_TAP,
  ON_ITS_SIDE,
  createReporter,
  engine,
  onPhone,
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

// ---- in a terminal this page is the only player: the tempo and the picture that were asked for are here, and go on ----
{
  const opens = { seed: 's("bd*4")', bpm: 138, visuals: "pianoroll" }, session = await api.create(opens), tab = await context.newPage();
  const screen = async (page) => {
    await page.goto(`${ORIGIN}/s/${session}`);
    const inside = await (await page.waitForSelector("#stage iframe")).contentFrame();
    await inside.waitForFunction(() => document.getElementById("session-badge")?.textContent === "live with Claude" && (globalThis.__player?.code ?? "").length > 0, null, { timeout: 30000 });
    return inside;
  };
  const beats = (inside) => inside.evaluate(() => Math.round(globalThis.__player.cps * 2400) / 10), text = (inside) => inside.evaluate(() => globalThis.__player.code);
  /** Dots of the picture that are not empty. */
  const drawn = (inside) => inside.evaluate(() => { const c = document.getElementById("test-canvas"); if (!c.width || !c.checkVisibility()) return 0; const { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height); let n = 0; for (let i = 3; i < data.length; i += 4) if (data[i]) n++; return n; });
  const one = await screen(tab);
  // New code before anybody has pressed Play.
  await api.update(session, { code: 's("hh*8")', quantize: 1 });
  await one.waitForFunction(() => globalThis.__player.code.includes("hh*8"), null, { timeout: 10000 });
  await one.click("#play-btn");
  await sleep(3000);
  const first = [await beats(one), (await text(one)).includes("pianoroll"), await drawn(one)];
  first[0] === 138 && first[1] && first[2] > 200 ? ok(`the only screen plays at ${first[0]} with its picture (${first[2]} dots), after an update too`) : fail(`the only screen: ${first} (138, true and dots were asked for)`);
  await api.update(session, { code: 's("cp*4")', quantize: 1 });
  await sleep(4000);
  const again = [await beats(one), (await text(one)).includes('s("cp*4")'), await drawn(one)];
  again[0] === 138 && again[1] && again[2] > 200 ? ok("…and after the next one, while it plays") : fail(`after an update while it plays: ${again}`);
  const second = await context.newPage(), two = await screen(second);
  await two.click("#play-btn");
  await sleep(3000);
  const joined = [await beats(two), (await text(two)).includes('s("cp*4")'), await drawn(two)];
  joined[0] === 138 && joined[1] && joined[2] > 200 ? ok("a second screen joins at the same tempo, with the same picture") : fail(`a second screen: ${joined}`);
  // Who takes the picture out of the text has it out.
  await one.evaluate(async () => { globalThis.__player.code = 's("cp*4")'; await globalThis.__player.evaluate(true); });
  await sleep(2500);
  await api.update(session, { code: 's("hh*4")', quantize: 1 });
  await sleep(3000);
  const without = await text(one), dots = await drawn(one);
  without.includes("hh*4") && !without.includes("pianoroll") && !dots ? ok("a picture that somebody took out of the text stays out") : fail(`the picture came back: ${dots} dots, ${without}`);
  await second.close();
  await tab.close();
}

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

// ---- on a phone ----
const SPACE = `const space = xy('space')\nsetcps(0.5)\nstack(s("bd*4"), note("c3 eb3 g3 bb3").s("sawtooth").lpf(space.x.range(300, 3000))).pianoroll()`;
const BAND = `setcps(0.5)\n$: s("bd sd bd sd")\n$: note("c2 g2 eb2 bb1").s("gm_acoustic_bass")\n$: note("<c4 eb4>*2").s("gm_epiano1")`;
const MUCH = `const rain = fader('rain')\nconst drop = pad('drop')\n${SPACE}`;
/** Until it has come to rest, which takes a phone a moment. */
const atRest = async (look, good) => { let now; for (let i = 0; i < 30; i++) { if (good((now = await look()))) break; await sleep(150); } return now; };
for (const [what, code, seen] of [["a picture", CODE, ".picture"], ["a picture with a field to play in", SPACE, ".picture"], ["the band", BAND, ".over .stage-picture"]]) for (const watch of [false, true]) {
  const phone = await onPhone(browser, `${ORIGIN}/play?c=${b64(code)}${watch ? "&watch" : ""}`);
  await phone.tap(watch ? ".watch-start" : "#play-btn");
  await phone.frame.waitForFunction((s) => document.querySelector(s)?.offsetHeight > 0, seen, { timeout: 20000 });
  if (code === SPACE) await phone.frame.waitForSelector(".ms-xy", { timeout: 20000 });
  if (!watch) { await sleep(1500); await phone.tap("#stage-btn"); }
  const upright = await atRest(() => phone.inSight(seen), (now) => now.seen >= 200);
  await phone.page.setViewportSize(ON_ITS_SIDE);
  // Of the 340 px the line over the player has 40, and its foot 67.
  const side = await atRest(() => phone.inSight(seen), (now) => now.seen >= 185 && now.wide > 500);
  const field = code === SPACE ? await phone.inSight(".ms-xy") : null;
  await phone.page.setViewportSize({ width: 390, height: 664 });
  const again = await atRest(() => phone.inSight(seen), (now) => now.wide < 390 && now.seen >= 200);
  upright.seen >= 200 && side.seen >= 185 && side.seen === side.high && (!field || field.seen === field.high) && again.seen >= 200 && !phone.errors.length
    ? ok(`${what}, ${watch ? "on a page for watching" : "watched"}: ${upright.seen} px high on a phone, ${side.seen} on its side`)
    : fail(`${what}, ${watch ? "on a page for watching" : "watched"} on a phone: ${JSON.stringify({ upright, side, field, again, errors: phone.errors })}`);
  await phone.context.close();
}
// Watched from the end of the page on a phone that lies on its side: what one sees is its beginning.
{
  const phone = await onPhone(browser, `${ORIGIN}/play?c=${b64(CODE)}`, { viewport: ON_ITS_SIDE });
  await phone.tap("#play-btn");
  await sleep(2500);
  await phone.frame.evaluate(() => { document.querySelector(".main").scrollTop = 1e6; document.getElementById("stage-btn").click(); });
  const now = await atRest(() => phone.inSight(".picture"), ({ high, seen }) => high === seen);
  now.high === now.seen && now.seen >= 185 ? ok("chosen at the end of the page, the picture is there at once") : fail(`the picture, chosen at the end of the page: ${JSON.stringify(now)}`);
  await phone.context.close();
}
// Play, and nothing else: what the piece draws stays in sight when it begins to move.
for (const [what, viewport] of [["", undefined], [", on its side", ON_ITS_SIDE]]) {
  const phone = await onPhone(browser, `${ORIGIN}/play?c=${b64(MUCH)}&title=Much`, { viewport });
  await phone.tap("#play-btn");
  await phone.frame.waitForSelector(".lane", { timeout: 20000 });
  await sleep(2000);
  const now = await phone.inSight(".picture");
  now.seen > now.high * 0.8 ? ok(`a phone shows the picture of a piece with much to play with once it plays${what}: ${now.seen} of ${now.high} px`) : fail(`after Play a phone shows ${now.seen} of the ${now.high} px of the picture${what}`);
  await phone.context.close();
}

const real = errors.filter((e) => !/favicon|AudioContext was not allowed/i.test(e));
real.length ? fail(`console errors: ${real.slice(0, 3).join(" | ")}`) : ok("no console errors");
await browser.close();
