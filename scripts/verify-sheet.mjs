// Acceptance check for the sheet music player, in a real browser, through the real
// widget (dev harness, no Worker needed). It does what listeners do: play, pause,
// seek, pick notes, loop a passage, mute a part, change style and instrument while it
// plays, edit, download, and come back to a widget the host has rebuilt.
//
//   bun run build
//   bunx vite --config dev/vite.config.ts --port 5177
//   node scripts/verify-sheet.mjs          # BROWSER=webkit for Safari's engine
import { BROWSER, createReporter, engine, loadHarness, openPage, sleep } from "./lib/verify-harness.mjs";

const HARNESS = process.env.HARNESS ?? "http://localhost:5177/";
const { check, finish } = createReporter();

// A meter on what comes out, and every sound handed to the audio clock: when it was
// due, by the page's own clock.
const PROBES = `(() => {
  if (!globalThis.BaseAudioContext) return;
  const desc = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'destination');
  const taps = new WeakMap();
  globalThis.__peak = 0; globalThis.__sum = 0; globalThis.__n = 0; globalThis.__starts = [];
  Object.defineProperty(BaseAudioContext.prototype, 'destination', { configurable: true, get() {
    if (this instanceof OfflineAudioContext) return desc.get.call(this);
    let t = taps.get(this);
    if (!t) {
      const real = desc.get.call(this), g = this.createGain(), a = this.createAnalyser(), buf = new Float32Array(2048);
      a.fftSize = 2048; g.connect(real); g.connect(a);
      Object.defineProperty(g, 'maxChannelCount', { value: real.maxChannelCount || 2 });
      setInterval(() => {
        a.getFloatTimeDomainData(buf);
        let p = 0, s = 0;
        for (const v of buf) { p = Math.max(p, Math.abs(v)); s += v * v; }
        __peak = Math.max(__peak, p); __sum += s / buf.length; __n++;
      }, 20);
      t = g; taps.set(this, t);
    }
    return t;
  } });
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (when = 0, ...rest) {
    if (!(this.context instanceof OfflineAudioContext)) __starts.push(performance.now() + 1000 * Math.max(0, when - this.context.currentTime));
    return start.call(this, when, ...rest);
  };
})();`;

// Two voices in one rhythm, so a muted one is measurable; 160 to the minute, so a loop comes round soon.
const BAR = 1.5;
const TOP = "c2 d2 e2 f2 | g2 a2 b2 c'2 | c'2 b2 a2 g2 | f2 e2 d2 c2 |]";
const ABC = `X:1\nT:Practice Check\nM:4/4\nL:1/8\nQ:1/4=160\nK:C\nV:1\nV:2 clef=bass\n[V:1] ${TOP}\n[V:2] C,2 E,2 G,2 C2 | G,,2 B,,2 D,2 G,2 | A,,2 C,2 E,2 A,2 | F,,2 A,,2 C,2 F,2 |]`;

const browser = await engine.launch({ headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
const { page } = await openPage(browser, { viewport: { width: 1000, height: 1000 }, initScripts: [PROBES] });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const load = (args, preset = "abc-basic") => loadHarness(page, HARNESS, { preset, args, frameMatch: "mcp-app" });
let { frame } = await load({ title: "Practice Check", abcNotation: ABC });
/** The widget's frame, which a rebuilt widget replaces. */
const f = () => frame();

const until = async (what, ms = 15000) => {
  for (let t = 0; t < ms; t += 50) {
    const got = await what();
    if (got) return got;
    await sleep(50);
  }
  return null;
};
const isPlaying = () => f().evaluate(() => document.getElementById("play")?.dataset.playing === "true");
const playing = (want = true, ms) => until(async () => (await isPlaying()) === want, ms);
const status = () => f().evaluate(() => document.getElementById("status").textContent);
const press = (id) => f().click(`#${id}`);
const position = () => f().evaluate(() => Number(document.getElementById("seek").value));
const resetMeter = () => f().evaluate(() => { __peak = 0; __sum = 0; __n = 0; });
const meter = () => f().evaluate(() => ({ peak: __peak, rms: Math.sqrt(__sum / Math.max(1, __n)) }));
const heard = async (ms) => { await resetMeter(); await sleep(ms); return meter(); };
const editor = () => f().evaluate(() => {
  const e = document.getElementById("abc-editor");
  return { from: e.selectionStart, to: e.selectionEnd, text: e.value.slice(e.selectionStart, e.selectionEnd) };
});
const chosen = (text) => until(async () => (await editor()).text === text, 3000);
/** Offsets of the notes of a voice in the ABC: what the page calls them. */
const idsOf = (line) => [...ABC.slice(ABC.indexOf(line)).split("\n")[0].matchAll(/[A-Ga-g][,']*\d/g)].map((m) => ABC.indexOf(line) + m.index);
const [top, bass] = [idsOf(TOP), idsOf("C,2 E,2")];
const box = (id) => f().locator(`rect[data-note="${id}"]`).first();
/** The bars, from 0, of the top voice's notes that are lit. */
const litBar = () => f().evaluate((ids) => {
  const lit = [...document.querySelectorAll("[data-note].sounding")].map((e) => ids.indexOf(Number(e.dataset.note))).filter((i) => i >= 0);
  return lit.length ? Math.floor(lit[0] / 4) : null;
}, top);
/** The bars that light up over some time, each once in a row. */
async function barsLit(ms) {
  const seen = [];
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) {
    const bar = await litBar();
    if (bar !== null && seen.at(-1) !== bar) seen.push(bar);
  }
  return seen;
}
/** The host fits the frame to each height the widget reports, a frame or two later; a click aimed meanwhile lands elsewhere (#60). */
const frameSettled = () => f().waitForFunction(() => {
  const root = document.documentElement, inline = root.style.height;
  root.style.height = "max-content";
  const want = Math.ceil(root.getBoundingClientRect().height);
  root.style.height = inline;
  return Math.abs(innerHeight - want) <= 1;
}, null, { polling: 50, timeout: 5000 }).catch(() => {});
const pick = async (id, modifiers = []) => { await frameSettled(); await box(id).click({ modifiers }); };
const pickThrough = async (from, to, text) => { await pick(from); await sleep(150); await pick(to, ["Shift"]); return chosen(text); };
const log = () => page.evaluate(() => window.__harness.log?.map?.((e) => e.text) ?? [...document.querySelectorAll("#log div")].map((d) => d.textContent));

// ── The page, and autoplay ──────────────────────────────────────────────────
await f().waitForSelector("rect[data-note]", { timeout: 30000 });
check((await f().locator("rect[data-note]").count()) === 32, "every note is on the page");
check(!(await f().locator("#piece-title:not([hidden])").count()), "a title the page already shows is not shown twice");
check(await playing(), "a tool call plays by itself");
check(/Playing/.test(await status()), "…and says so", await status());
check((await heard(800)).peak > 0.02, "…and is heard");
await press("play");
check(await playing(false), "Pause pauses it");
check((await status()) === "Paused", "…and says so", await status());
await sleep(1500);
check((await heard(300)).peak < 0.002, "…and nothing sounds after that");

// ── Picking notes ───────────────────────────────────────────────────────────
await resetMeter();
await pick(top[2]);
check(await chosen("e2"), "clicking a note selects its ABC", JSON.stringify(await editor()));
await sleep(900);
check((await meter()).peak > 0.02, "…and sounds it");
check(!(await isPlaying()), "…and does not start the tune");
check(/Selected e2/.test(await status()), "…and the status names it", await status());
await f().evaluate(() => { document.getElementById("studio-review-panel").open = true; });
await press("review-capture");
await f().waitForFunction(() => document.getElementById("review-selection")?.hidden === false, null, { timeout: 5000 }).catch(() => {});
const passage = await f().evaluate(() => document.getElementById("review-selected")?.textContent ?? "");
check(passage.includes("e2") && !passage.includes("d2"), "the review panel can use the clicked note", passage);
await press("review-clear").catch(() => {});
await f().evaluate(() => { document.getElementById("studio-review-panel").open = false; });

await press("edit");
await pick(bass[5]);
check(await chosen("B,,2"), "with the editor open, a click finds a bass note's ABC", JSON.stringify(await editor()));
check((await f().evaluate(() => document.activeElement?.id)) === "abc-editor", "…and a mouse goes to the editor with it");
check(await pickThrough(top[4], top[7], "g2 a2 b2 c'2"), "Shift-click chooses up to there", JSON.stringify(await editor()));
check((await f().locator("rect[data-note].chosen").count()) === 4, "…and the page marks them");
const before = await editor();
await box(top[9]).scrollIntoViewIfNeeded();
await frameSettled();
const middle = ({ x, y, width, height }) => [x + width / 2, y + height / 2];
await page.mouse.move(...middle(await box(top[9]).boundingBox()));
await page.mouse.down();
await page.mouse.move(...middle(await box(top[11]).boundingBox()), { steps: 5 });
await page.mouse.up();
await sleep(200);
check((await editor()).from === before.from, "a press that moves away picks nothing, not even the note it ends on", JSON.stringify(await editor()));

// ── Loop ────────────────────────────────────────────────────────────────────
check(await pickThrough(top[4], top[11], "g2 a2 b2 c'2 | c'2 b2 a2 g2"), "bars 2 and 3 are chosen");
await press("loop");
check(await playing(), "Loop plays what is chosen");
check(/Looping the selection/.test(await status()), "…and says so", await status());
const round = await barsLit(3.4 * 2 * BAR * 1000);
const wraps = round.filter((b, i) => b === 1 && round[i - 1] === 2).length;
check(wraps >= 2 && round.every((b) => b === 1 || b === 2), `it goes round, and stays inside (${wraps} times: ${round.join(" ")})`);
// A chord written before the passage moves its notes along the ABC. It is still the same passage.
await f().fill("#abc-editor", ABC.replace(TOP, `"Am"${TOP}`));
await until(() => f().evaluate(() => [...document.querySelectorAll("#sheet-music text")].some((t) => t.textContent === "Am")), 4000);
const litNow = () => f().evaluate(() => [...document.querySelectorAll("[data-note]")].findIndex((e) => e.classList.contains("sounding")));
const lit = new Set();
for (const end = Date.now() + 2.2 * 2 * BAR * 1000; Date.now() < end; await sleep(40)) lit.add(await litNow());
lit.delete(-1);
check(Math.min(...lit) === 4 && Math.max(...lit) === 11 && (await isPlaying()), "a chord added before it leaves the same passage going round", [...lit].join(" "));
await f().fill("#abc-editor", ABC);
await until(() => f().evaluate(() => ![...document.querySelectorAll("#sheet-music text")].some((t) => t.textContent === "Am")), 4000);
await sleep(300);
const both = await heard(2 * BAR * 1000);
await f().locator("#parts .part").nth(1).click();
await sleep(900);
const one = await heard(2 * BAR * 1000);
check(one.rms < both.rms * 0.8, `muting the bass makes it quieter (${both.rms.toFixed(4)} → ${one.rms.toFixed(4)})`);
check((await barsLit(2000)).every((b) => b === 1 || b === 2) && (await isPlaying()), "…and the loop goes on");
await f().locator("#parts .part").nth(1).click();
await press("loop");
check(await pickThrough(top[8], top[15], "c'2 b2 a2 g2 | f2 e2 d2 c2"), "the last two bars are chosen");
await press("loop");
const last = await barsLit(2.6 * 2 * BAR * 1000);
check(last.filter((b, i) => b === 2 && last[i - 1] === 3).length >= 2 && (await isPlaying()), "a loop through the end of the tune goes round too", last.join(" "));
await press("loop");

// ── Seeking ─────────────────────────────────────────────────────────────────
const seekTo = async (part) => {
  await frameSettled();
  const b = await f().locator("#seek").boundingBox();
  await page.mouse.click(b.x + 7 + (b.width - 14) * part, b.y + b.height / 2);
};
if (await isPlaying()) await press("play");
await playing(false);
await seekTo(0.78);
check((await litBar()) === 3, "seeking while paused moves the light to bar 4", String(await litBar()));
await press("play");
await playing();
await sleep(200);
check((await litBar()) === 3 && (await position()) > 3 * BAR, "…and Play goes on from there");
await seekTo(0.27);
await sleep(300);
check((await litBar()) === 1 && (await isPlaying()), "seeking while it plays keeps playing, from there", String(await litBar()));
await press("play");
await playing(false);
const paused = await position();
await sleep(400);
check(Math.abs((await position()) - paused) < 0.01, "a pause keeps the place");
await press("play");
await playing();
check((await position()) >= paused - 0.01 && (await position()) < paused + 1, "…and Play takes it up", `${paused} → ${await position()}`);

// ── Style, instrument, sound and tempo, while it plays ──────────────────────
({ frame } = await load({ abcNotation: 'X:1\nM:4/4\nL:1/4\nQ:1/4=100\nK:C\n"C"C E G c|"F"A F "G"G B,|"Am"A c e a|"F"f c "G"d B|"C"c4|]' }));
await f().waitForSelector("rect[data-note]", { timeout: 30000 });
await playing();
await sleep(1200);
const was = await position();
await f().selectOption("#style-select", "bossa");
await sleep(700);
check((await isPlaying()) && (await position()) > was && (await position()) < was + 2.5, "a new style joins in where the music is", `${was} → ${await position()}`);
const parts = await f().locator("#parts .part").allTextContents();
check(["Bass", "Chords", "Drums"].every((p) => parts.includes(p)), "…with its bass, chords and drums", parts.join(", "));
check(await f().evaluate(() => performance.getEntriesByType("resource").some((r) => /percussion-mp3/.test(r.name))), "…and its drums are fetched");
await f().selectOption("#instrument-select", "Flute");
check(await until(() => f().evaluate(() => performance.getEntriesByType("resource").some((r) => /flute-mp3/.test(r.name))), 5000), "a new instrument is fetched at once");
check(await isPlaying(), "…and the music goes on");
await press("play");
await playing(false);
const still = await position();
await f().selectOption("#style-select", "jazz");
await sleep(500);
check(!(await isPlaying()) && Math.abs((await position()) - still) < 0.01, "a style chosen while paused starts nothing and keeps the place");
await f().click("button[title=Slower]");
check((await f().textContent("#pace")) === "95 bpm", "Slower slows it", await f().textContent("#pace"));
await press("pace");
check((await f().textContent("#pace")) === "100 bpm", "…and a press on the tempo goes back to the score's");

// ── Editing ─────────────────────────────────────────────────────────────────
await press("edit");
await press("play");
await playing();
const notes = () => f().locator("rect[data-note]").count();
const drawn = await notes();
await f().fill("#abc-editor", "X:1\nM:4/4\nL:1/4\nK:C\nC E G ^|]");
check(await until(() => f().evaluate(() => /Line 5/.test(document.getElementById("editor-message").textContent)), 4000), "a mistake is explained under the editor, with its line", await f().textContent("#editor-message"));
check((await notes()) === drawn && (await isPlaying()), "…while the last good page stays, and plays on");
const reports = async () => (await log()).filter((l) => /update-model-context/.test(l) && /edited the ABC/.test(l)).length;
await sleep(800);
const told = await reports();
await f().fill("#abc-editor", 'X:1\nM:4/4\nL:1/4\nQ:1/4=40\nK:C\n"C"C E G c|"G"d B G D|"C"C4|]');
check(await until(async () => (await notes()) === 9, 4000), "a corrected edit is on the page", String(await notes()));
check(await f().evaluate(() => document.getElementById("editor-message").hidden), "…and the message is gone");
check(await isPlaying(), "…and it still plays");
check(await until(async () => (await reports()) === told + 1, 6000), "…and the chat is told once", `${told} → ${await reports()}`);
check(await f().evaluate(async () => {
  // The start of a corrected note, then the rest of it: the half is not called a mistake.
  const e = document.getElementById("abc-editor"), message = document.getElementById("editor-message");
  const type = (text) => { e.value = text; e.dispatchEvent(new Event("input", { bubbles: true })); };
  type("X:1\nM:4/4\nL:1/4\nK:C\nC E G c|]");
  await new Promise((r) => setTimeout(r, 900));
  let said = false;
  const watch = new MutationObserver(() => { said ||= !message.hidden; });
  watch.observe(message, { attributes: true, childList: true });
  type("X:1\nM:4/4\nL:1/4\nK:C\nC E G ^|]");
  await new Promise((r) => setTimeout(r, 250));
  type("X:1\nM:4/4\nL:1/4\nK:C\nC E G ^c|]");
  await new Promise((r) => setTimeout(r, 900));
  watch.disconnect();
  return !said && message.hidden;
}), "half a note, on the way to a whole one, is not called a mistake");
await f().fill("#abc-editor", 'X:1\nM:4/4\nL:1/4\nQ:1/4=100\nK:C\n"C"C E G c|"G"d B G D|"C"C4|]');
await until(async () => (await notes()) === 9, 4000);

// ── Downloads ───────────────────────────────────────────────────────────────
await press("more-toggle");
const file = async (button) => {
  const n = await page.evaluate(() => window.__harness.downloads.length);
  await press(button);
  await page.waitForFunction((n) => window.__harness.downloads.length > n, n, { timeout: 30000 });
  return Buffer.from(await page.evaluate(() => window.__harness.lastDownload[0].resource.blob), "base64");
};
const wav = await file("save-wav");
const seconds = (wav.length - 44) / (wav.readUInt16LE(22) * 2 * wav.readUInt32LE(24));
let peak = 0;
for (let i = 44; i + 1 < wav.length; i += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(i)));
check(wav.toString("latin1", 0, 4) === "RIFF" && seconds > 7.2 && seconds < 11 && peak > 1000, `the WAV is the piece (${seconds.toFixed(1)} s for 7.2 s of music, peak ${(peak / 32768).toFixed(2)})`);
const partChips = f().locator("#parts .part");
for (let i = 0; i < (await partChips.count()); i++) await partChips.nth(i).click();
const hushed = await file("save-wav");
let left = 0;
for (let i = 44; i + 1 < hushed.length; i += 2) left = Math.max(left, Math.abs(hushed.readInt16LE(i)));
check(left < 10, "…and leaves out the parts that are muted", String(left));
for (let i = 0; i < (await partChips.count()); i++) await partChips.nth(i).click();
const midi = await file("save-midi");
check(midi.toString("latin1", 0, 4) === "MThd" && midi.includes("MTrk"), "the MIDI is a MIDI file");

// ── Fullscreen ──────────────────────────────────────────────────────────────
await press("fullscreen");
check(await until(() => f().evaluate(() => document.getElementById("fullscreen").getAttribute("aria-pressed") === "true"), 3000), "fullscreen, and the button shows it");
check(await f().evaluate(() => document.querySelector(".main").getBoundingClientRect().height <= innerHeight + 1), "…and the player fits the frame");
await press("fullscreen");
check(await until(() => f().evaluate(() => document.getElementById("fullscreen").getAttribute("aria-pressed") === "false"), 3000), "…and the same button leaves it");

// ── A widget the host rebuilt, a call that must not play, a cancelled one ───
if (await isPlaying()) await press("play");
await page.click("#replay");
await sleep(500);
await until(() => f()?.locator("rect[data-note]").count(), 10000);
await sleep(1500);
check(!(await isPlaying()), "the same call in a rebuilt widget does not play again");
check(/▶ to play/.test(await status()), "…and says how to", await status());
({ frame } = await load({ abcNotation: ABC, autoplay: false }));
await f().waitForSelector("rect[data-note]", { timeout: 30000 });
await sleep(1200);
check(!(await isPlaying()), "a host that wants a press first gets one");
await page.fill("#args", JSON.stringify({ abcNotation: ABC }));
await page.click("#send-partial");
check(await until(() => f().evaluate(() => document.getElementById("status").textContent === "Composing…"), 3000), "notation shows as it is written");
await page.click("#send");
await playing();
await page.click("#cancel");
check(await playing(false, 3000), "a cancelled call stops");
check(/cancelled/.test(await status()), "…and says so", await status());
await f().selectOption("#style-select", "rock");
await sleep(700);
check(!(await isPlaying()), "…and a change after it does not start the music again");
await press("play");
check(await playing(), "…and what is on the page can still be played");
await press("play");
await page.click("#send");
await page.click("#cancel");
await sleep(2500);
check(!(await isPlaying()), "a call cancelled at once never plays");
// Some hosts send the result late; the player waits for it before it plays by itself.
await page.evaluate((args) => window.__harness.bridge.sendToolInput({ arguments: args }), { abcNotation: ABC.replace("Practice", "Late") });
await until(() => f().evaluate(() => /Late Check/.test(document.getElementById("sheet-music").textContent)), 4000);
await page.click("#cancel");
await sleep(5000);
check(!(await isPlaying()), "…nor does one cancelled after it is drawn and before the host has answered");

// One bar and one bar's count-in, a second each. Round again means the bar, not the count.
({ frame } = await load({ autoplay: false, drumIntro: 1, abcNotation: "X:1\nM:4/4\nL:1/4\nQ:1/4=240\nK:C\nc4|]" }));
await f().waitForSelector("rect[data-note]", { timeout: 30000 });
await sleep(1200);
await f().evaluate(() => { __starts.length = 0; });
await press("loop");
if (!(await isPlaying())) await press("play");
await playing();
await sleep(5500);
const struck = await f().evaluate(() => __starts.length);
check(struck >= 8 && struck <= 11, "a loop does not count in again", `${struck} sounds in five and a half seconds`);

// ── A score that names its own instrument, and words at the edge of the page ─
({ frame } = await load({ autoplay: false, abcNotation: `X:1\nM:4/4\nL:1/4\nK:C\n%%MIDI program 60\nCDEF|GABc|cBAG|FED"^a long remark that runs well past the end of the line"C|\nCDEF|]` }));
await until(async () => (await f().locator("rect[data-note]").count()) === 20);
check((await f().inputValue("#instrument-select")) === "French Horn", "the menu shows the instrument the score names", await f().inputValue("#instrument-select"));
await f().selectOption("#instrument-select", "Banjo");
check(await until(() => f().evaluate(() => performance.getEntriesByType("resource").some((r) => /banjo-mp3/.test(r.name))), 5000), "…and another choice replaces it");
const remark = await f().evaluate(() => {
  const words = [...document.querySelectorAll("#sheet-music text")].find((t) => /long remark/.test(t.textContent));
  const box = words.getBoundingClientRect();
  return { right: Math.round(box.right), page: Math.round(words.ownerSVGElement.getBoundingClientRect().right) };
});
check(remark.right <= remark.page + 1, "words over the last note of a line stay on the page", JSON.stringify(remark));

// ── A slow connection ───────────────────────────────────────────────────────
let open;
const gate = new Promise((done) => { open = done; });
await page.route("**/midi-js-soundfonts/**", async (route) => { await gate; await route.continue(); });
({ frame } = await load({ autoplay: false, abcNotation: ABC.replace("K:C", "%%MIDI program 11\nK:C") }));
await until(() => f().locator("rect[data-note]").count());
await press("play");
check(await until(async () => /Loading sounds/.test(await status()), 3000), "while sounds load, it says so", await status());
await press("play");
open();
check(await playing(), "…and pressing again meanwhile does not turn it off");
// A new instrument that takes its time: the old one plays on, and then it changes.
let open2;
const gate2 = new Promise((done) => { open2 = done; });
await page.unroute("**/midi-js-soundfonts/**");
await page.route("**/tuba-mp3/**", async (route) => { await gate2; await route.continue(); });
await press("loop");
await f().selectOption("#instrument-select", "Tuba");
const meanwhile = await heard(1500);
check(meanwhile.peak > 0.01 && (await isPlaying()), "a new instrument that is slow to load leaves no hole in the music");
open2();
await sleep(1500);
check((await isPlaying()) && (await f().inputValue("#instrument-select")) === "Tuba", "…and joins when it is here");
let open3;
const gate3 = new Promise((done) => { open3 = done; });
await page.route("**/MusyngKite/**", async (route) => { await gate3; await route.continue(); });
await press("more-toggle");
await f().selectOption("#soundfont-select", "musyngkite");
const between = await heard(1500);
check(between.peak > 0.01 && (await isPlaying()), "another sound bank that is slow to load leaves none either");
open3();
await sleep(1500);
const fresh = await heard(1500);
check(fresh.peak > 0.01 && (await isPlaying()), "…and the music goes on in it");
await page.route("**/midi-js-soundfonts/abcjs/**", (route) => route.abort());
await f().selectOption("#soundfont-select", "dry");
check(await until(async () => /still playing/.test(await status()), 5000), "a sound bank that cannot be had is said to be", await status());
check((await isPlaying()) && (await f().inputValue("#soundfont-select")) === "musyngkite", "…and the music goes on in the one there is");
await page.unroute("**/midi-js-soundfonts/abcjs/**");
await f().selectOption("#soundfont-select", "default");
await press("more-toggle");
await press("loop");
await press("play");
await page.unroute("**/tuba-mp3/**");
await page.unroute("**/MusyngKite/**");

// ── Two lines in one voice are one part ─────────────────────────────────────
({ frame } = await load({ autoplay: false, abcNotation: "X:1\nM:4/4\nL:1/4\nQ:1/4=120\nK:C\nCDEF&E4|GABc&G4|CDEF&E4|" }));
await until(() => f().locator("rect[data-note]").count());
const chips = await f().locator("#parts .part").allTextContents();
check(chips.join() === "" || chips.join() === "Melody", "a second line written with & is not a part of its own", chips.join());

// ── More than can be played ─────────────────────────────────────────────────
({ frame } = await load({ abcNotation: `X:1\nM:4/4\nL:1/8\nK:C\n|:${"CDEF".repeat(2000)}|[1-99 C4:|]` }));
check(await until(async () => /more than 5,000 bars/.test(await status()), 15000), "a score with more in it than can be played says so", await status());
await sleep(1500);
check(!(await isPlaying()) && (await heard(300)).peak < 0.001, "…and does not play");

// ── A fermata on the first note, and a part joined on the Stage ─────────────
({ frame } = await load({ autoplay: false, abcNotation: 'X:1\nM:4/4\nL:1/4\nQ:1/4=100\nK:C\n"C"!fermata!CDEF|"G"GABc|"C"c4|]', style: "rock" }));
await until(() => f().locator("rect[data-note]").count());
check(/100/.test(await f().locator("#pace").textContent()), "a fermata on the first note does not change the tempo shown", await f().locator("#pace").textContent());
await press("stage-toggle");
const drumsOn = () => f().evaluate(() => [...document.querySelectorAll("#parts .part")].find((b) => b.textContent === "Drums")?.getAttribute("aria-pressed"));
await f().waitForSelector('.stage-svg g[data-obj="percussion"]', { timeout: 10000 });
await sleep(1000); // the Stage arrives with a movement
await f().locator('.stage-svg g[data-obj="percussion"] .p').first().click({ force: true });
await f().locator('.stage-btn[data-act="join"]').click({ timeout: 5000 });
check(await until(async () => (await drumsOn()) === "false", 3000), "joining the drums mutes them");
await f().selectOption("#style-select", "");
await until(async () => (await drumsOn()) === undefined, 3000);
await f().selectOption("#style-select", "rock");
check(await until(async () => (await drumsOn()) === "true", 3000), "…and they are back when the band has gone and come again", String(await drumsOn()));
await press("stage-toggle");

// ── Editing in an instrument that takes its time ────────────────────────────
let open4;
const gate4 = new Promise((done) => { open4 = done; });
await page.route("**/oboe-mp3/**", async (route) => { await gate4; await route.continue(); });
await press("loop");
await press("play");
await playing();
await press("edit");
await f().fill("#abc-editor", (await f().inputValue("#abc-editor")).replace("K:C\n", "K:C\n%%MIDI program 68\n"));
const editing = await heard(1500);
check(editing.peak > 0.01 && (await isPlaying()), "an edit that needs new sounds leaves no hole while they come");
open4();
check(await until(async () => (await f().inputValue("#instrument-select")) === "Oboe", 5000), "…and they join", await f().inputValue("#instrument-select"));
await sleep(500);
check((await isPlaying()) && /Playing/.test(await status()), "…and it says it is playing, because it is", await status());
await press("edit");
await press("loop");
await press("play");
await page.unroute("**/oboe-mp3/**");

// ── A drum that does not exist ──────────────────────────────────────────────
({ frame } = await load({ autoplay: false, abcNotation: "X:1\nM:4/4\nL:1/4\nQ:1/4=240\nK:C\nV:1\nCDEF|GABc|\nV:2\n%%MIDI channel 10\nC,,,DCD|C,,,DCD|" }));
await until(() => f().locator("rect[data-note]").count());
await resetMeter();
await press("play");
check((await playing()) && (await heard(1200)).peak > 0.02, "one drum the kit does not have silences only itself", await status());
await press("play");

// ── Sounds that cannot be fetched ───────────────────────────────────────────
const sounds = "**/midi-js-soundfonts/**";
await page.route(sounds, (route) => route.fulfill({ status: 503, body: "" }));
({ frame } = await load({ abcNotation: ABC.replace("K:C", "%%MIDI program 60\nK:C") }));
check(await until(async () => /Couldn't load sounds/.test(await status())), "sounds that will not load are reported", await status());
check(!(await isPlaying()), "…and nothing pretends to play");
await page.unroute(sounds);
await press("play");
check(await playing(), "…and Play tries again");
check((await heard(1000)).peak > 0.01, "…and is heard");

// ── Every label can be read, pressed or not ─────────────────────────────────
/** Controls whose words stand out too little from what is behind them (WCAG contrast under 4). */
const unreadable = (where) => where.evaluate(() => {
  const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgb = (layers) => { canvas.clearRect(0, 0, 1, 1); for (const c of layers) { canvas.fillStyle = c; canvas.fillRect(0, 0, 1, 1); } return [...canvas.getImageData(0, 0, 1, 1).data]; };
  const light = ([r, g, b]) => [r, g, b].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  return [...document.querySelectorAll(".chip")].filter((e) => e.checkVisibility()).filter((e) => {
    const behind = [];
    for (let x = e; x; x = x.parentElement) behind.unshift(getComputedStyle(x).backgroundColor);
    const [a, b] = [light(rgb(behind)), light(rgb([...behind, getComputedStyle(e).color]))].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05) < 4;
  }).map((e) => e.textContent);
});
for (const id of ["loop", "stage-toggle", "edit", "more-toggle"]) if ((await f().getAttribute(`#${id}`, "aria-pressed")) === "false") await press(id);
for (const theme of ["light", "dark"]) {
  await page.evaluate((theme) => window.__harness.bridge.setHostContext({ theme }), theme);
  await sleep(200);
  const bad = await unreadable(f());
  check(bad.length === 0, `every control can be read in the ${theme} theme`, bad.join(", "));
}

// ── A phone ─────────────────────────────────────────────────────────────────
await page.selectOption("#frame-width", { index: 3 });
await sleep(700);
const phone = await f().evaluate(() => ({ width: innerWidth, wide: document.documentElement.scrollWidth, page: Math.max(...[...document.querySelectorAll("#sheet-music svg")].map((s) => s.getBoundingClientRect().right)) }));
check(phone.width < 420 && phone.wide <= phone.width && phone.page <= phone.width, "on a phone the page is drawn again to fit", JSON.stringify(phone));

await f().evaluate(() => { document.getElementById("editor-pane").hidden = false; });
check(await f().evaluate(() => { const e = document.getElementById("abc-editor"); return e.value.split("\n").some((l) => l.length > 60) && e.scrollWidth <= e.clientWidth; }), "…and long lines of ABC wrap, so all of them can be read");

// ── The local studio, which dresses the player its own way ──────────────────
const { page: studio } = await openPage(browser, { viewport: { width: 1300, height: 900 } });
await studio.goto(new URL("studio.html", HARNESS).href);
await studio.locator("button", { hasText: "Written score" }).click();
const inStudio = await until(async () => { const w = studio.frames().find((x) => x.url().includes("mcp-app")); return w && (await w.locator("rect[data-note]").count()) ? w : null; });
check(Boolean(inStudio), "the studio shows its score");
if (inStudio) {
  await inStudio.click("#more-toggle");
  const bad = await unreadable(inStudio);
  check(bad.length === 0, "…and every control in it can be read", bad.join(", "));
}

// ── A browser that lets nothing sound until it is touched, as most do ───────
// Playwright's evaluate and click count as a touch, so this goes through the raw
// protocol until the one real click. WebKit without a window has no such policy.
if (BROWSER === "chromium") {
  const strict = await engine.launch({ headless: true });
  const { context, page: quiet } = await openPage(strict, { viewport: { width: 1000, height: 1000 }, initScripts: [PROBES] });
  const cdp = await context.newCDPSession(quiet);
  const run = async (expression) => (await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: false })).result.value;
  await quiet.goto(HARNESS);
  await until(() => run(`document.getElementById("state").textContent.startsWith("connected")`));
  await run(`(async () => { await __harness.usePreset("abc-basic"); __harness.setArgs(${JSON.stringify({ abcNotation: ABC })}); await __harness.send(); })()`);
  const state = () => run(`(() => { const d = __harness.doc, p = d.getElementById("play"), b = p.getBoundingClientRect(), o = __harness.frame.getBoundingClientRect();
    return { playing: p.dataset.playing, status: d.getElementById("status").textContent, peak: __harness.win.eval("__peak"), x: o.x + b.x + b.width / 2, y: o.y + b.y + b.height / 2 }; })()`);
  await sleep(2500);
  const shy = await state();
  check(shy.playing === "false" && shy.peak < 0.001 && /▶ to play/.test(shy.status), "a tune the browser holds back does not pretend to play", JSON.stringify(shy));
  await quiet.mouse.click(shy.x, shy.y);
  await sleep(1500);
  const touched = await state();
  check(touched.playing === "true" && touched.peak > 0.01, "…and one press on Play lets it be heard, and does not pause it", JSON.stringify(touched));
  await strict.close();
}

const real = errors.filter((e) => !/ResizeObserver loop/.test(e));
check(real.length === 0, "no page errors", real.join("\n"));
await browser.close();
finish();
