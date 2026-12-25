// Acceptance check for the full player on SCORE share links, in a real browser,
// against the real Worker (wrangler dev):
//   - /score?a=… hosts the REAL sheet widget (from /widget/sheet), notation drawn;
//   - nothing plays until ▶ is pressed, and then it is audible (measured);
//   - the press reaches the widget's state (playPressed), which is what opens
//     play-current-music to a browser agent on this page;
//   - the MIDI and WAV exports save real files through this page's host;
//   - a stored /p/<id> score gets the full player, and an old ?classic=1 link does too;
//   - on a phone one can play along on its side, reach every word, and write in every bar.
//
//   bun run build
//   (cd worker && bunx cf dev -- --port 8798)
//   bun scripts/verify-share-score.mjs
import {
  localWorkerNoise,
  LEVEL_TAP,
  ON_ITS_SIDE,
  createReporter,
  engine,
  onPhone,
  openPage,
  sleep,
} from "./lib/verify-harness.mjs";

const ORIGIN = process.env.ORIGIN ?? "http://127.0.0.1:8798";
const { ok, fail } = createReporter();

const b64 = (s) => Buffer.from(s, "utf8").toString("base64url");
const ABC = `X:1\nT:Share score check\nM:4/4\nL:1/8\nQ:1/4=120\nK:G\n"G"G2B2 d2B2|"C"c2e2 "D"d2A2|"G"B2G2 "D"A2F2|"G"G8|]`;

const browser = await engine.launch({ headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
const { context, page } = await openPage(browser, {
  viewport: { width: 1000, height: 800 },
  acceptDownloads: true,
  initScripts: [LEVEL_TAP],
});
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));

/** The widget's own state, read through the page's AppBridge (what the relay reads). */
const studioState = () =>
  page.evaluate(async () => {
    const result = await globalThis.__share.bridge.callTool({ name: "get-studio-state", arguments: {} });
    return result.structuredContent;
  });

// ---- /score: the full player ----
const res = await page.goto(`${ORIGIN}/score?a=${b64(ABC)}&style=folk&title=${encodeURIComponent("Score check")}`);
res.status() === 200 ? ok("/score answers 200") : fail(`/score answered ${res.status()}`);
const frameEl = await page.waitForSelector("#stage iframe", { timeout: 15000 });
const src = await frameEl.getAttribute("src");
src === "/widget/sheet" ? ok("the page frames /widget/sheet") : fail(`frame src: ${src}`);
const frame = await frameEl.contentFrame();
await frame.waitForSelector("#sheet-music svg", { timeout: 30000 }).catch(() => undefined);
await frame.waitForFunction(() => /▶ to play/.test(document.getElementById("status")?.textContent ?? ""), null, { timeout: 30000 }).catch(() => undefined);
const ui = await frame.evaluate(() => ({
  status: document.getElementById("status")?.textContent ?? "",
  svg: document.querySelectorAll("#sheet-music svg").length,
  notes: document.querySelectorAll("#sheet-music rect[data-note]").length,
  play: !!document.getElementById("play"),
  title: document.getElementById("piece-title")?.textContent ?? "",
  midi: !document.getElementById("save-midi").hidden,
  wav: !document.getElementById("save-wav").hidden,
  send: !document.getElementById("send").hidden,
}));
ui.svg > 0 && ui.notes >= 10 ? ok(`notation rendered (${ui.notes} notes)`) : fail(`notation: ${JSON.stringify(ui)}`);
ui.play ? ok("the player's controls are there") : fail("no ▶ in the widget");
ui.title === "Score check" ? ok("the share's title reached the widget") : fail(`title: "${ui.title}"`);
ui.midi && ui.wav ? ok("WAV and MIDI offered (this host implements downloads)") : fail(`downloads hidden: ${JSON.stringify(ui)}`);
!ui.send ? ok("no 'Send to chat' (there is no chat here)") : fail("send-to-chat shown");

// It fills the window and goes back to the page: whoever was sent a link has no chat.
{
  const word = () => frame.textContent("#fullscreen"), after = async (want) => { for (let i = 0; i < 50 && (await word()) !== want; i++) await sleep(100); return word(); };
  await frame.click("#fullscreen");
  const full = await after("Back to the page");
  await frame.click("#fullscreen");
  const back = await after("Fill the window");
  full === "Back to the page" && back === "Fill the window" ? ok("the way out of the full window names the page, and not a chat") : fail(`the full window's words: "${full}", then "${back}"`);
}

await sleep(2500);
const before = await frame.evaluate(() => globalThis.__peak ?? 0);
before < 0.01 ? ok(`silent until ▶ (peak ${before.toFixed(3)}, status "${ui.status}")`) : fail(`sound before ▶: ${before}`);
const unpressed = await studioState();
unpressed?.playPressed === false && unpressed?.args?.abcNotation?.includes("Share score check")
  ? ok("widget state: score loaded, playPressed false")
  : fail(`state before ▶: ${JSON.stringify(unpressed).slice(0, 300)}`);

// Click INSIDE the frame, after load: the gesture that lets the frame's audio start.
await frame.click("#play");
let after = 0;
for (let i = 0; i < 30 && after <= 0.05; i++) {
  await sleep(500);
  after = await frame.evaluate(() => globalThis.__peak ?? 0);
}
after > 0.05 ? ok(`▶ → audible (peak ${after.toFixed(3)})`) : fail(`no sound after ▶ (peak ${after})`);
let pressed = false;
for (let i = 0; i < 20 && !pressed; i++) {
  pressed = (await studioState())?.playPressed === true;
  if (!pressed) await sleep(250);
}
pressed ? ok("the press reached the widget's state (playPressed) — play-current-music opens to an agent") : fail("playPressed stayed false after ▶");

// ---- MIDI download through this page's host ----
const midiButton = frame.locator("#save-midi");
const [download] = await Promise.all([
  page.waitForEvent("download", { timeout: 15000 }).catch(() => null),
  midiButton.click(),
]);
if (!download) {
  fail("the MIDI button saved nothing");
} else {
  const name = download.suggestedFilename();
  const path = await download.path();
  const { readFileSync } = await import("node:fs");
  const bytes = path ? readFileSync(path) : Buffer.alloc(0);
  name.endsWith(".mid") && bytes.subarray(0, 4).toString("latin1") === "MThd"
    ? ok(`MIDI saved: ${name} (${bytes.length} bytes, MThd header)`)
    : fail(`download: ${name}, ${bytes.length} bytes, header ${bytes.subarray(0, 4).toString("hex")}`);
}

// ---- WAV ----
const [wav] = await Promise.all([
  page.waitForEvent("download", { timeout: 30000 }).catch(() => null),
  frame.click("#save-wav"),
]);
if (!wav) {
  fail("the WAV button saved nothing");
} else {
  const path = await wav.path();
  const { readFileSync } = await import("node:fs");
  const bytes = path ? readFileSync(path) : Buffer.alloc(0);
  wav.suggestedFilename().endsWith(".wav") && bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.length > 44
    ? ok(`WAV saved: ${wav.suggestedFilename()} (${bytes.length} bytes, RIFF header)`)
    : fail(`WAV: ${wav.suggestedFilename()}, ${bytes.length} bytes`);
}

// ---- an old ?classic=1 link, and a stored score ----
const classic = await (await fetch(`${ORIGIN}/score?a=${b64(ABC)}&classic=1`)).text();
classic.includes('"widget":"/widget/sheet"') ? ok("an old ?classic=1 link opens the full player") : fail("?classic=1 did not open the player");
const stored = await (
  await fetch(`${ORIGIN}/share`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind: "score", args: { abcNotation: ABC, style: "waltz" } }),
  })
).json();
if (!stored?.url) {
  fail(`POST /share: ${JSON.stringify(stored)}`);
} else {
  const pPage = await context.newPage();
  await pPage.goto(`${ORIGIN}${new URL(stored.url).pathname}`);
  const pFrame = await (await pPage.waitForSelector("#stage iframe", { timeout: 15000 })).contentFrame();
  const drawn = await pFrame.waitForSelector("#sheet-music svg", { timeout: 30000 }).then(() => true, () => false);
  drawn ? ok("a stored /p/<id> score opens in the full player") : fail("/p/<id> score: no notation");
  await pPage.close();
}

// ---- on a phone ----
{
  // Whoever has taken a part keeps the instrument when the phone is turned, with the line of music under it.
  const phone = await onPhone(browser, `${ORIGIN}/score?a=${b64(ABC)}&style=folk`), { frame } = phone;
  await frame.waitForSelector("#sheet-music svg", { timeout: 30000 });
  await sleep(1000);
  const line = () => frame.evaluate(() => { const { top, bottom } = document.querySelector(".system").getBoundingClientRect(); return { top: Math.round(top), bottom: Math.round(bottom), from: Math.round(document.querySelector(".stage-caption").getBoundingClientRect().bottom), to: Math.round(document.querySelector(".foot").getBoundingClientRect().top) }; });
  const settled = async () => { let now; for (let i = 0; i < 30; i++) { now = [await phone.inSight(".stage-picture"), await line()]; if (now[0].seen >= 100 && now[1].top >= now[1].from - 1 && now[1].bottom <= now[1].to + 1) return [true, now]; await sleep(150); } return [false, now]; };
  await phone.tap("#play-along");
  await phone.tap("#play");
  await sleep(1200);
  await phone.page.setViewportSize(ON_ITS_SIDE);
  const [there, saw] = await settled();
  there ? ok(`playing along, the phone turned on its side: the instrument is there, ${saw[0].wide} by ${saw[0].seen} px, and a whole line of music under it`) : fail(`playing along on a phone on its side: ${JSON.stringify(saw)}`);
  await phone.context.close();
  // Or it is turned first. Given back, and back at the band, the music has the place again.
  const side = await onPhone(browser, `${ORIGIN}/score?a=${b64(ABC)}&style=folk`, { viewport: ON_ITS_SIDE });
  await side.frame.waitForSelector("#sheet-music svg", { timeout: 30000 });
  await sleep(1000);
  const before = await side.inSight(".stage-picture"), first = await side.inSight(".system");
  await side.tap("#play-along");
  await sleep(1200);
  const sat = await side.inSight(".stage-picture");
  await side.tap("#play-along");
  await sleep(300);
  await side.tap(".stage-caption .press:text-matches('back')");
  await sleep(1200);
  const up = await side.inSight(".stage-picture");
  !before.seen && first.seen === first.high && sat.seen >= 100 && !up.seen && !side.errors.length ? ok("on its side the music has the page, and whoever sits down has an instrument") : fail(`a part taken on a phone's side: ${JSON.stringify({ before, first, sat, up, errors: side.errors })}`);
  await side.context.close();
}
for (const [name, program] of [["Melody", 0], ["Right hand", 0], ["Lead", 25], ["Strings", 48], ["Flute", 73]]) {
  const phone = await onPhone(browser, `${ORIGIN}/score?a=${b64(`X:1\nM:4/4\nL:1/4\nK:C\nV:1 name="${name}"\n%%MIDI program ${program}\nCEGc|c4|]\nV:2 name="Cello"\n%%MIDI program 42\nC,4|C,4|]`)}`);
  await phone.frame.waitForSelector("#sheet-music svg", { timeout: 30000 });
  await sleep(1000);
  await phone.tap("#play-along");
  await sleep(1200);
  const words = await phone.frame.evaluate(() => [...document.querySelectorAll(".stage-caption .press")].filter((e) => e.checkVisibility()).map((e) => { const { left, right } = e.getBoundingClientRect(); return { word: e.textContent, left: Math.round(left), right: Math.round(right) }; }));
  words.length >= 4 && words.every(({ left, right }) => left >= 0 && right <= 390) ? ok(`${name}: every word under the instrument is on the page`) : fail(`${name}, under the instrument on a phone: ${JSON.stringify(words)}`);
  await phone.context.close();
}
{
  // A finger writes in whichever bar it touches, and a note it touches raises no keyboard.
  const phone = await onPhone(browser, `${ORIGIN}/score?a=${b64("X:1\nT:Little tune\nM:4/4\nL:1/4\nK:C\nCEGc|cGEC|CEGc|c4|\nCEGc|cGEC|CEGc|c4|]")}`), { frame } = phone;
  await phone.tap("#edit");
  await frame.waitForSelector(".cell", { timeout: 10000 });
  await sleep(600);
  const wrote = [];
  for (const n of [1, 5]) {
    await phone.tap(".cell", n);
    await sleep(400);
    await phone.page.keyboard.type("z");
    await sleep(700);
    wrote.push(await frame.locator(".cell").nth(n).textContent());
  }
  await frame.evaluate(() => document.activeElement.blur());
  await phone.tap("rect[data-note]", 2);
  await sleep(300);
  const [on, chosen] = await frame.evaluate(() => [document.activeElement.id, document.querySelectorAll("#sheet-music .chosen").length]);
  wrote.every((text) => text.length === 5 && text.includes("z")) && on !== "abc-editor" && !phone.errors.length ? ok(`a finger writes in the bar it touches: ${wrote.join(", ")}`) : fail(`writing with a finger: ${JSON.stringify({ wrote, on, chosen, errors: phone.errors })}`);
  await phone.context.close();
}

const real = errors.filter((e) => !/favicon|AudioContext was not allowed/i.test(e) && !localWorkerNoise(e, ORIGIN));
real.length ? fail(`console errors: ${real.slice(0, 3).join(" | ")}`) : ok("no console errors");
await browser.close();
