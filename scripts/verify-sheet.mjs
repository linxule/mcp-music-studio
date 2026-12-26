// Acceptance check for the sheet music player, in a real browser, through the real
// widget (dev harness, no Worker needed). It does what listeners do: play, pause,
// seek, pick notes, loop a passage, mute a part, change style and instrument while it
// plays, edit, download, and come back to a widget the host has rebuilt.
//
//   bun run build
//   bunx vite --config dev/vite.config.ts --port 5177
//   node scripts/verify-sheet.mjs          # BROWSER=webkit for Safari's engine
import { BROWSER, createReporter, engine, loadHarness, openPage, sleep, testTone } from "./lib/verify-harness.mjs";

const HARNESS = process.env.HARNESS ?? "http://localhost:5177/";
const { check, finish } = createReporter();

// A meter on what comes out, and every sound handed to the audio clock: when it was
// due, by the page's own clock.
const PROBES = `(() => {
  if (!globalThis.BaseAudioContext) return;
  const desc = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'destination');
  const taps = new WeakMap();
  globalThis.__contexts = [];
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
      t = g; taps.set(this, t); __contexts.push(this);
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
/** However many processors this machine has, the page is told so many. */
const cores = (many) => `Object.defineProperty(Navigator.prototype, "hardwareConcurrency", { configurable: true, get: () => ${many} });`;
const { page } = await openPage(browser, { viewport: { width: 1000, height: 1000 }, initScripts: [PROBES, cores(8)] });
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
check((await f().evaluate(() => [...document.querySelectorAll(".main h1, .main text")].filter((e) => e.checkVisibility() && /Practice Check/.test(e.textContent)).length)) === 1, "the title is on the page, once");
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
check(/Looping bars 2 to 3/.test(await status()), "…and says so", await status());
const round = await barsLit(3.4 * 2 * BAR * 1000);
const wraps = round.filter((b, i) => b === 1 && round[i - 1] === 2).length;
check(wraps >= 2 && round.every((b) => b === 1 || b === 2), `it goes round, and stays inside (${wraps} times: ${round.join(" ")})`);
// A chord written before the passage moves its notes along the ABC. It is still the same passage.
await f().fill("#abc-editor", ABC.replace(TOP, `"Am"${TOP}`));
await until(() => f().evaluate(() => [...document.querySelectorAll("#sheet-music text")].some((t) => t.textContent === "Am")), 4000);
const litNow = () => f().evaluate(() => { const all = [...document.querySelectorAll("[data-note]")]; return all.flatMap((e, i) => (e.classList.contains("sounding") ? [i] : [])); });
const lit = new Set();
for (const end = Date.now() + 2.2 * 2 * BAR * 1000; Date.now() < end; await sleep(40)) for (const i of await litNow()) lit.add(i);
const within = Array.from({ length: 8 }, (_, i) => i + 4).flatMap((i) => [i, i + top.length]); // bars 2 and 3, the bass with them
check(lit.size === within.length && within.every((i) => lit.has(i)) && (await isPlaying()), "a chord added before it leaves the same passage going round, in both parts", [...lit].join(" "));
await f().fill("#abc-editor", ABC);
await until(() => f().evaluate(() => ![...document.querySelectorAll("#sheet-music text")].some((t) => t.textContent === "Am")), 4000);
await sleep(300);
const both = await heard(2 * BAR * 1000);
await f().click('.part[data-part="voice 2"]');
await sleep(900);
const one = await heard(2 * BAR * 1000);
check(one.rms < both.rms * 0.8, `muting the bass makes it quieter (${both.rms.toFixed(4)} → ${one.rms.toFixed(4)})`);
check((await barsLit(2000)).every((b) => b === 1 || b === 2) && (await isPlaying()), "…and the loop goes on");
await f().click('.part[data-part="voice 2"]');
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
const band = () => f().locator(".part").allTextContents();
check(await until(async () => { const parts = await band(); return ["bass", "chords", "drums"].every((p) => parts.includes(p)); }, 8000), "…with its bass, chords and drums", (await band()).join(", "));
check(await f().evaluate(() => performance.getEntriesByType("resource").some((r) => /percussion-mp3/.test(r.name))), "…and its drums are fetched");
/** An instrument is chosen where it is drawn: under it. The first voice's menu is #instrument-select. */
const menuOf = (voice) => f().locator(`[data-who="voice ${voice}"] select`);
await f().selectOption("#instrument-select", "Flute");
// From our recordings, or from the bank where our Worker has none.
check(await until(() => f().evaluate(() => performance.getEntriesByType("resource").some((r) => /flute-(sus|mp3)/.test(r.name))), 5000), "a new instrument is fetched at once");
check(await isPlaying(), "…and the music goes on");
await press("play");
await playing(false);
const still = await position();
await f().selectOption("#style-select", "jazz");
await sleep(500);
check(!(await isPlaying()) && Math.abs((await position()) - still) < 0.01, "a style chosen while paused starts nothing and keeps the place");
await press("pace-slower");
check(/= 95$/.test(await f().textContent("#pace")), "Slower slows it", await f().textContent("#pace"));
await press("pace-reset");
check(/= 100$/.test(await f().textContent("#pace")), "…and the way back goes to the score's");

// ── Nothing in the strip moves because something was pressed ────────────────
{
  const beside = 1000 - (await f().evaluate(() => innerWidth));
  const places = () => f().evaluate(() => JSON.stringify([...document.querySelectorAll(".foot :is(.verb, .play, #seek, #pace b)")].map((e) => { const { x, y, width } = e.getBoundingClientRect(); return [e.id || e.localName, ...[x, y, width].map(Math.round)]; })));
  for (const width of [320, 390, 760]) {
    await page.setViewportSize({ width: width + beside, height: 1000 });
    await sleep(400);
    const [before, moved] = [await places(), []];
    const after = async (what) => { await sleep(250); if ((await places()) !== before) moved.push(`${what}: ${await places()}, and before ${before}`); };
    for (const id of ["pace-slower", "pace-reset", "pace-faster", "pace-reset", "loop", "loop", "play-along", "play-along"]) { await press(id); await after(id); }
    await f().locator("rect[data-note]").first().click();
    await after("a note");
    check(!moved.length && (await f().locator("#let-go").isVisible()), `at ${width} px everything in the strip stays where it is`, moved.join(" | "));
    // What is open lies over the page, and still there is a place to scroll to for everything in its last lines.
    if (await isPlaying()) await press("play"); // or the page goes with the music
    const covered = await f().evaluate(async () => {
      const page = document.querySelector(".main"), left = new Set([...document.querySelectorAll(".last :is(button, a, select)")].filter((it) => it.offsetParent));
      for (let top = page.scrollHeight - page.clientHeight; left.size && top > -20; top -= 20) {
        page.scrollTo({ top, behavior: "instant" });
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        for (const it of left) {
          const { x, y, width: w, height: h } = it.getBoundingClientRect();
          if (it.contains(document.elementFromPoint(x + w / 2, y + h / 2))) left.delete(it);
        }
      }
      return [...left].map((it) => it.textContent.slice(0, 30));
    });
    check(!covered.length, `…and nothing on the page is out of reach at ${width} px`, covered.join(", "));
    await press("let-go");
  }
  // From close by the picture keeps its size, whatever goes on under it, and the staff that plays is in sight.
  await page.setViewportSize({ width: 390 + beside, height: 600 });
  await press("play-along");
  await sleep(1200);
  const seen = () => f().evaluate(() => {
    const [picture, words, foot] = [".stage-picture", ".stage-caption", ".foot"].map((s) => document.querySelector(s).getBoundingClientRect());
    const staff = [...(document.querySelector(".sounding")?.closest(".system") ?? document.querySelector(".system")).querySelectorAll(".slW")].map((line) => line.getBoundingClientRect()).sort((a, b) => a.top - b.top)[0];
    return { wide: Math.round(picture.width), high: Math.round(picture.height), inSight: staff.top >= words.bottom - 1 && staff.bottom <= foot.top + 1 };
  });
  const close = await seen();
  await press("play");
  await playing();
  await sleep(1500);
  const plays = await seen();
  check(plays.inSight && plays.wide === close.wide && plays.high === close.high, "from close by, Play leaves the picture its size, with a staff in sight", JSON.stringify([close, plays]));
  await press("play");
  await playing(false);
  await press("play-along");
  await page.setViewportSize({ width: 1000, height: 1000 });
  await sleep(400);
}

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
const partChips = f().locator(".part");
for (let i = 0; i < (await partChips.count()); i++) await partChips.nth(i).click();
const hushed = await file("save-wav");
let left = 0;
for (let i = 44; i + 1 < hushed.length; i += 2) left = Math.max(left, Math.abs(hushed.readInt16LE(i)));
check(left < 10, "…and leaves out the parts that are muted", String(left));
for (let i = 0; i < (await partChips.count()); i++) await partChips.nth(i).click();
const midi = await file("save-midi");
check(midi.toString("latin1", 0, 4) === "MThd" && midi.includes("MTrk"), "the MIDI is a MIDI file");

// ── What the model is told ──────────────────────────────────────────────────
const toldLast = () => page.evaluate(() => window.__harness.lastModelContext?.content?.map((c) => c.text).join("\n") ?? "");
check(await until(async () => /^Measured in the player \(/m.test(await toldLast()), 40000), "a piece that was played has been listened to, and the model is told how it sounds", await toldLast());
await f().fill("#abc-editor", ABC.replace(TOP, `"Am"${TOP}`));
check(await until(async () => /user edited the ABC/.test(await toldLast()), 5000), "an edit is told at once", await toldLast());
check(await until(async () => /user edited the ABC[^]*\nMeasured in the player/.test(await toldLast()), 40000), "…and how it sounds now, with it", await toldLast());
await f().fill("#abc-editor", ABC);
{
  // On a slow device playing comes first: it is listened to when the music rests. Where it is not, the model hears why.
  const small = async (script, name) => {
    const { context, page: held } = await openPage(browser, { viewport: { width: 1000, height: 1000 }, initScripts: [script] });
    const { frame: inside } = await loadHarness(held, HARNESS, { preset: "abc-basic", args: { title: name, abcNotation: ABC, autoplay: false }, frameMatch: "mcp-app" });
    const says = () => held.evaluate(() => window.__harness.lastModelContext?.content?.map((c) => c.text).join("\n") ?? "");
    const plays = () => inside().evaluate(() => document.getElementById("play").dataset.playing === "true");
    await until(async () => (await inside().locator("rect[data-note]").count()) > 0);
    return { context, inside, says, plays };
  };
  const one = await small(cores(2), "On a small device");
  await sleep(3000);
  check(!(await one.plays()) && (await one.says()) === "", "nothing is said of a piece that nobody has played", await one.says());
  await one.inside().click("#loop"); // and it plays
  await until(one.plays);
  await sleep(6000);
  const during = await one.says();
  check((await one.plays()) && during === "How this version sounds has not been measured yet.", "while it plays on a slow device, playing comes first", during);
  await one.inside().click("#play");
  check(await until(async () => /^Measured in the player \(/.test(await one.says()), 60000), "…and when it rests, it is listened to", await one.says());
  await one.context.close();
  const two = await small("Object.defineProperty(Navigator.prototype, 'connection', { configurable: true, get: () => ({ saveData: true }) });", "Saving data");
  await two.inside().click("#play");
  check(await until(async () => /has not been measured: this device is set to save data\.$/.test(await two.says())), "where it is not listened to, the model is told why", await two.says());
  await two.context.close();
}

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
// It comes in faster than anybody could draw it, and is drawn meanwhile. Written, the page is at its beginning.
const LONG = `X:1\nT:Written Down\nT:line by line\nC:Anon.\nO:Ireland\nM:4/4\nL:1/4\nQ:"Freely" 1/4=97\nK:C\nV:1 name="Solo Violin"\n${"CDEF|GABc|cBAG|FEDC|\n".repeat(12)}`;
const drawnWhile = await page.evaluate(async (abc) => {
  const seen = new Set();
  for (let n = 120; n < abc.length; n += 12) {
    window.__harness.bridge.sendToolInputPartial({ arguments: { abcNotation: abc.slice(0, n) } });
    await new Promise((done) => setTimeout(done, 30));
    seen.add(window.__harness.doc.querySelectorAll("rect[data-note]").length);
  }
  return [...seen];
}, LONG);
check(drawnWhile.length >= 5, "…a line at a time, however fast it comes", drawnWhile.join(" "));
await page.evaluate((args) => window.__harness.bridge.sendToolInput({ arguments: args }), { abcNotation: LONG, autoplay: false });
await until(async () => (await f().locator("rect[data-note]").count()) === 192, 5000);
check(await until(() => f().evaluate(() => !document.querySelector(".foot.empty") && document.querySelector(".main").scrollTop === 0), 4000), "…and once it is written, the page is at its beginning");
check((await f().evaluate(() => [document.getElementById("piece-title").innerText, document.querySelector(".how").textContent, document.getElementById("composer").textContent].join(" / ").replace(/\n+/g, ", "))) === "Written Down, line by line / Freely / Music: Anon. (Ireland)", "a second title, how it is to be played and where it is from are on the page", await f().evaluate(() => document.getElementById("piece-title").innerText));
check(await f().evaluate(() => { const who = document.querySelector(".stage-name"), { left, right } = who.getBoundingClientRect(); return /^Solo Violin:\s+violin/.test(who.innerText) && left >= 0 && right <= innerWidth; }), "…and somebody alone is named under what they play", await f().evaluate(() => document.querySelector(".stage-name")?.innerText.slice(0, 40)));
await page.click("#send");
await playing();
await page.click("#cancel");
check(await playing(false, 3000), "a cancelled call stops");
check(/cancelled/.test(await status()), "…and says so", await status());
await f().selectOption("#instrument-select", "Violin");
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
await until(() => f().evaluate(() => /Late Check/.test(document.getElementById("piece-title").textContent)), 4000);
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

// ── The page itself ─────────────────────────────────────────────────────────
// Sixty bars for two, longer than any frame: the band stays at the top and what one can do at the foot, and the score goes by between them.
const DUET = `X:1\nT:Sixty Bars\nC:Nobody\nM:4/4\nL:1/4\nQ:1/4=240\nK:C\nV:1 name="Violin"\n${"CDEF|GABc|cBAG|FEDC|\n".repeat(15)}V:2 clef=bass name="Cello"\n%%MIDI program 42\n${"C,4|E,4|G,4|C,4|\n".repeat(15)}`;
({ frame } = await load({ autoplay: false, abcNotation: DUET }));
await f().waitForSelector("rect[data-note]", { timeout: 30000 });
await frameSettled();
const seenAt = (selector) => f().evaluate((selector) => {
  const e = document.querySelector(selector), { top, bottom, height } = e.getBoundingClientRect(), main = document.querySelector(".main").getBoundingClientRect();
  return { top: top - main.top, bottom: bottom - main.top, height, frame: main.height, inSight: top >= main.top - 1 && bottom <= main.bottom + 1 };
}, selector);
const scrolled = () => f().evaluate(() => Math.round(document.querySelector(".main").scrollTop));
const names = () => f().locator(".part").allTextContents();
check((await names()).join() === "Violin,Cello" && (await f().locator("#composer").textContent()) === "Music: Nobody", "the players are named in the margin, and who wrote it is said", (await names()).join());
check((await seenAt(".ruler")).inSight, "the position is in sight, though the end of the score is not", JSON.stringify(await seenAt(".ruler")));
const atRest = await seenAt(".stage-room"), plus = await seenAt('[data-act="in"]');
await f().locator(".sheet-section").focus();
await page.keyboard.press("Space");
check(await playing(), "Space plays");
await until(async () => (await scrolled()) > 500, 20000);
const small = await seenAt(".stage-room");
check(small.inSight && small.top < 40 && small.height < atRest.height * 0.8, "the band stays at the top, smaller, while the score goes by", `${atRest.height} → ${JSON.stringify(small)}`);
const plusNow = await seenAt('[data-act="in"]');
check(plusNow.height === plus.height && plusNow.height >= 24 && plusNow.inSight, "…and what one zooms with stays as large as it was", JSON.stringify([plus, plusNow]));
const DOING = ["play", "loop", "pace-slower", "pace-faster", "play-along", "save-wav"];
const notSeen = async () => { const out = []; for (const id of DOING) if (!(await seenAt(`#${id}`)).inSight) out.push(id); return out.join(); };
check((await notSeen()) === "", "what most people want to do stays in sight", await notSeen());
const over = await page.locator("iframe").boundingBox();
await page.mouse.move(over.x + over.width / 2, over.y + over.height / 2);
await page.mouse.wheel(0, -3000);
await sleep(2500);
const away = await scrolled();
await sleep(2500);
check((await scrolled()) === away && (await seenAt("#play")).inSight, "whoever scrolls away is left there, with Play in sight", `${away} → ${await scrolled()}`);
await page.keyboard.press("Space");
check(await playing(false), "…and Space pauses");
await f().locator(".bar", { hasText: "9" }).first().click();
check(Math.abs((await position()) - 8) < 0.1, "a press on the number of a bar goes there", String(await position()));
await f().click('.part[data-part="voice 2"]');
const grey = () => f().evaluate(() => [...document.querySelectorAll(".system")].map((s) => [...s.querySelectorAll(".slW")].map((l) => l.classList.contains("tacet"))).join(" "));
check(/^(false,true ?)+$/.test(await grey()), "a silent part is grey on every line", await grey());
check(await f().evaluate(() => { const [own, other] = [".tacet.sW", ".sW:not(.tacet)"].map((s) => document.querySelectorAll(`.system:first-child ${s}`).length); return own === 0 && other > 0; }), "…and nothing of the other is"); // whole notes have no stems
await f().click('.part[data-part="voice 2"]');
check(!/true/.test(await grey()), "…until it is heard again");
check((await menuOf(2).inputValue()) === "Cello" && (await f().inputValue("#instrument-select")) === "Violin", "under every instrument stands what it is", await menuOf(2).inputValue());
await menuOf(2).selectOption("Bassoon");
check(await until(() => f().evaluate(() => performance.getEntriesByType("resource").some((r) => /bassoon-(sus|mp3)/.test(r.name))), 5000), "…where another can be chosen");
await sleep(300);
check((await menuOf(1).inputValue()) === "Violin", "…for them alone", await menuOf(1).inputValue());
await f().focus(".stage");
await page.keyboard.press("2");
const heardNow = () => f().evaluate(() => [...document.querySelectorAll(".part[data-part]")].map((b) => (b.getAttribute("aria-pressed") === "true" ? b.textContent : "-")).join());
await press("only");
check((await heardNow()) === "-,Cello", "close to a player, one press lets only them be heard", await heardNow());
await press("only");
check((await heardNow()) === "Violin,Cello", "…and another everybody again", await heardNow());
await press("silence");
check((await heardNow()) === "Violin,-", "…or silences them", await heardNow());
await press("silence");
await f().click('[data-act="back"]');
const all = [...DUET.slice(DUET.indexOf("CDEF|")).split("\n")[0].matchAll(/[A-Ga-g]/g)].map((m) => DUET.indexOf("CDEF|") + m.index);
await pick(all[5]);
check(/^Bar 2:/.test(await f().locator(".passage").textContent()) && (await seenAt(".passage")).inSight, "one note stands for its bar, and what can be done with it is in sight", await f().locator(".passage").textContent());
await pick(all[9]);
check((await editor()).text === "ABc|cB" && /^From bar 2 to bar 3:/.test(await f().locator(".passage").textContent()), "a press on another takes all between", `${(await editor()).text} / ${await f().locator(".passage").textContent()}`);
await press("loop");
await playing();
check((await f().locator(".page .round").count()) === 2, "a passage that goes round wears its signs");
await press("let-go");
check(!(await f().locator(".passage").isVisible()) && (await f().locator(".page .round").count()) === 2, "…and what is chosen can be let go, while it goes round");
await press("loop");
check((await f().locator(".page .round").count()) === 0 && (await isPlaying()), "…until Loop is pressed again, and the music goes on");
await press("play");

// Loop takes four bars at once, where the listener is, and either end can be taken hold of.
const goes = () => f().evaluate(() => { const [from, to] = ["from", "to"].map((side) => document.querySelector(`.ruler .end[data-side=${side}]`)); return document.getElementById("loop").getAttribute("aria-pressed") === "true" && !from.hidden ? `${from.ariaValueNow} to ${to.ariaValueNow}` : "nothing"; });
await f().locator(".bar", { hasText: "9" }).first().click();
await press("loop");
check((await goes()) === "9 to 12" && (await playing()), "one press on Loop takes four bars, from where the listener is", await goes());
await f().locator(".bar").filter({ hasText: /^17$/ }).click();
check((await goes()) === "17 to 20", "…and it goes along to another place", await goes());
const line = await f().evaluate(() => { const [a, b] = [...document.querySelectorAll(".ruler .numbered")].map((e) => e.getBoundingClientRect().left); return (b - a) / 8; });
const drag = async (grip, by) => { const at = await grip.boundingBox(), y = at.y + at.height - 12, x = at.x + at.width / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + by / 2, y, { steps: 3 }); await page.mouse.move(x + by, y, { steps: 5 }); await page.mouse.up(); };
await drag(f().locator('.ruler .end[data-side="to"]'), 4 * line);
check((await goes()) === "17 to 24", "…an end can be dragged on the ruler", await goes());
await f().locator('.ruler .end[data-side="from"]').press("ArrowRight");
check((await goes()) === "18 to 24", "…or moved from the keyboard", await goes());
await frameSettled();
const width = await f().evaluate(() => { const [a, b] = [...document.querySelectorAll(".page .round")].map((e) => e.getBoundingClientRect().left); return Math.abs(b - a); });
if (await f().locator('#sheet-music > .end[data-side="from"]').isVisible()) await drag(f().locator('#sheet-music > .end[data-side="from"]'), width / 4);
check(/^(19|20) to 24$/.test(await goes()), "…or on the music itself", await goes());
await press("loop");
check((await goes()) === "nothing", "…and a second press ends it", await goes());
await press("play");
await playing(false);
await press("stage-toggle");
check(!(await f().locator(".stage-room").isVisible()) && (await f().locator("[data-who]").count()) === 2, "the band can be put away, and its players still have their names");
await page.click("#replay");
await sleep(500);
await until(() => f()?.locator("rect[data-note]").count(), 10000);
check(!(await f().locator(".stage-room").isVisible()), "…and for that piece it stays away");
({ frame } = await load({ autoplay: false, abcNotation: "X:1\nT:Wrong\nM:4/4\nL:1/4\nK:C\nCDEF|\nGAB^|]" }));
await f().waitForSelector("#editor-message:not([hidden])", { timeout: 30000 });
check(await f().locator(".stage-room").isVisible(), "…and another piece has its band");
await f().click("#editor-message .press");
check((await f().isVisible("#abc-editor")) && (await editor()).text === "GAB^|]", "the line a mistake is on opens in the notation", JSON.stringify(await editor()));

// ── Repeats in what goes round, the keyboard, and what stays where it is ─────
{
  const TWICE = `X:1\nT:Again\nM:4/4\nL:1/4\nQ:1/4=240\nK:C\nV:1 name="High"\nV:2 name="Low" clef=bass\n[V:1] |:CDEF|GABc:||:cBAG|FEDC:|${"CDEF|".repeat(5)}\n[V:2] |:C,4|G,4:||:C,4|G,4:|${"C,4|".repeat(5)}\n`;
  ({ frame } = await load({ autoplay: false, abcNotation: TWICE }));
  await until(() => f().locator("rect[data-note]").count());
  await press("loop");
  await playing();
  const places = [];
  for (let i = 0; i < 90; i++) { places.push(await position()); await sleep(60); }
  check((await goes()) === "1 to 4" && Math.min(...places) >= 1.95 && Math.max(...places) > 5.3 && Math.max(...places) <= 6.05, "bars 1 to 4 go round, each of them, though they are repeated two by two", `${await goes()}, heard from ${Math.min(...places)} to ${Math.max(...places)}`);
  await press("play");
  await playing(false);
  await f().evaluate(() => { const seek = document.getElementById("seek"); seek.value = "5"; for (const type of ["input", "change"]) seek.dispatchEvent(new Event(type, { bubbles: true })); });
  const lastEnd = f().locator('.ruler .end[data-side="to"]');
  await lastEnd.press("ArrowLeft");
  await lastEnd.press("ArrowLeft");
  const paused = await f().evaluate(() => ({ at: Number(document.getElementById("seek").value), clock: document.getElementById("clock").textContent, lit: document.querySelectorAll(".page .sounding").length }));
  check((await goes()) === "1 to 2" && Math.abs(paused.at - 2) < 0.05 && paused.clock === "0:02" && paused.lit > 0 && paused.lit <= 4, "while it rests, a moved end takes the clock and the light along, to the time through that was heard last", `${await goes()}, ${JSON.stringify(paused)}`);
  const limits = await f().evaluate(() => [...document.querySelectorAll(".ruler .end")].map((e) => [e.ariaValueMin, e.ariaValueNow, e.ariaValueMax].join(" ")));
  check(limits.join() === "1 1 2,1 2 9", "each end says how far it can go", limits.join());
  await press("loop");
  const menus = await f().evaluate(() => [...document.querySelectorAll("select")].filter((e) => /^Instrument/.test(e.ariaLabel)).map((e) => e.ariaLabel));
  check(menus.length === 2 && menus.some((name) => /High/.test(name)) && menus.some((name) => /Low/.test(name)), "each menu of instruments says whose it is", menus.join());
  const files = await page.evaluate(() => window.__harness.downloads.length);
  const VERBS = ["loop", "pace-slower", "pace-faster", "play-along", "save-wav"];
  const lefts = () => f().evaluate((ids) => ids.map((id) => Math.round(document.getElementById(id).getBoundingClientRect().left)).join(), VERBS);
  const stood = [await lefts()];
  await f().focus("#save-wav");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter"); // once more, while it is being made
  for (let i = 0; i < 12; i++) { stood.push(await lefts()); await sleep(100); }
  await page.waitForFunction((n) => window.__harness.downloads.length > n, files, { timeout: 30000 });
  await sleep(300);
  stood.push(await lefts());
  check(new Set(stood).size === 1, "nothing at the foot moves while a file is made, or after", [...new Set(stood)].join(" / "));
  check((await f().evaluate(() => document.activeElement?.id)) === "save-wav", "…whoever is on Save with the keyboard is still there", await f().evaluate(() => document.activeElement?.id));
  check((await page.evaluate(() => window.__harness.downloads.length)) === files + 1, "…and two presses make one file");
  // Being written, a page can be seen and not heard: nobody knows yet what the rest of it says.
  await page.fill("#args", JSON.stringify({ abcNotation: TWICE.replace("CDEF", "^c'DEF") }));
  await page.click("#send-partial");
  await until(async () => (await status()) === "Composing…", 3000);
  await until(() => f().locator("rect[data-note]").count(), 5000);
  const sounded = await f().evaluate(() => __starts.length);
  await frameSettled();
  await f().locator("rect[data-note]").first().click();
  await sleep(500);
  check((await f().evaluate(() => __starts.length)) === sounded, "a note of a piece that is still being written does not sound like the piece before it");
}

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
// A delayed success must actually succeed: otherwise the old bank can keep
// playing through both changes and the last failure tests the wrong fallback.
const sample = { body: testTone(), contentType: "audio/wav", headers: { "access-control-allow-origin": "*" } };
const after = (gate) => async (route) => { await gate; await route.fulfill(sample); };
let open;
const gate = new Promise((done) => { open = done; });
await page.route("**/midi-js-soundfonts/**", after(gate));
({ frame } = await load({ autoplay: false, abcNotation: ABC.replace("K:C", "%%MIDI program 11\nK:C") }));
await until(() => f().locator("rect[data-note]").count());
await press("play");
check(await until(async () => /Loading sounds/.test(await status()), 3000), "while sounds load, it says so", await status());
const button = () => f().evaluate(() => { const b = document.getElementById("play"); return `${b.getAttribute("aria-label")}${b.hasAttribute("data-loading") ? ", loading" : ""}`; });
check((await button()) === "Stop loading, loading", "…and the button shows that a press would stop it", await button());
await press("play");
check(/Paused/.test(await status()) && (await button()) === "Play", "…which it does", `${await status()} / ${await button()}`);
await press("play");
check(/Loading sounds/.test(await status()) && (await button()) === "Stop loading, loading", "another press waits again", `${await status()} / ${await button()}`);
await press("play");
open();
await sleep(1200);
check(!(await isPlaying()) && (await heard(300)).peak < 0.002, "…and once stopped, the sounds that come do not start it");
await press("play");
check(await playing(), "…but Play does");
// A new instrument that takes its time: the old one plays on, and then it changes.
let open2;
const gate2 = new Promise((done) => { open2 = done; });
await page.unroute("**/midi-js-soundfonts/**");
await page.route("**/tuba-mp3/**", after(gate2));
await press("loop");
await f().selectOption("#instrument-select", "Tuba");
const meanwhile = await heard(1500);
check(meanwhile.peak > 0.01 && (await isPlaying()), "a new instrument that is slow to load leaves no hole in the music");
open2();
await sleep(1500);
check((await isPlaying()) && (await f().inputValue("#instrument-select")) === "Tuba", "…and joins when it is here");
let open3;
const gate3 = new Promise((done) => { open3 = done; });
await page.route("**/MusyngKite/**", after(gate3));
await f().selectOption("#soundfont-select", "musyngkite");
const between = await heard(1500);
check(between.peak > 0.01 && (await isPlaying()), "another sound bank that is slow to load leaves none either");
open3();
await sleep(1500);
const fresh = await heard(1500);
check(fresh.peak > 0.01 && (await isPlaying()) && (await f().inputValue("#soundfont-select")) === "musyngkite",
  "…and the music goes on in it", await status());
await page.route("**/midi-js-soundfonts/abcjs/**", (route) => route.abort());
await f().selectOption("#soundfont-select", "dry");
check(await until(async () => /still playing MusyngKite/.test(await status()), 5000), "a sound bank that cannot be had is said to be", await status());
check((await isPlaying()) && (await f().inputValue("#soundfont-select")) === "musyngkite" && (await heard(1000)).peak > 0.01,
  "…and the music goes on in the one there is", await status());
await page.unroute("**/midi-js-soundfonts/abcjs/**");
await f().selectOption("#soundfont-select", "default");
await press("loop");
await press("play");
await page.unroute("**/tuba-mp3/**");
await page.unroute("**/MusyngKite/**");

// ── Two lines in one voice are one part ─────────────────────────────────────
({ frame } = await load({ autoplay: false, abcNotation: "X:1\nM:4/4\nL:1/4\nQ:1/4=120\nK:C\nCDEF&E4|GABc&G4|CDEF&E4|" }));
await until(() => f().locator("rect[data-note]").count());
const chips = await f().locator(".part").allTextContents();
check(chips.length < 2, "a second line written with & is not a part of its own", chips.join());

// ── Whatever arrives when, what is seen, what is heard and what is saved are one piece ──
// Every note lasts a second, so a piece is as many seconds long as it has notes; and each has a length of its own.
({ frame } = await load({ autoplay: false, abcNotation: "X:1\nT:First\nL:1/4\nQ:1/4=60\nK:C\nC|" }));
const lengthOf = (k) => 3 + k;
const pieceOf = (k) => `X:1\nT:Piece ${lengthOf(k)}\nM:4/4\nL:1/4\nQ:1/4=60\nK:C\n${Array.from({ length: lengthOf(k) }, (_, i) => "CDEFGABc"[i % 8]).join(" ")}|]\n`;
const seenNow = () => f().evaluate(() => {
  const [minutes, seconds] = document.getElementById("length").textContent.split(":").map(Number);
  const lit = [...document.querySelectorAll("[data-note].sounding")].map((e) => e.dataset.note);
  return { empty: document.querySelector(".foot").classList.contains("empty"), notes: document.querySelectorAll("rect[data-note]").length, long: minutes * 60 + seconds, title: document.getElementById("piece-title").textContent, at: Number(document.getElementById("seek").value), lit };
});
let dice = Number(process.env.SEED ?? 20261223);
const throwDice = (n) => { dice = (dice * 1103515245 + 12345) % 2147483648; return Math.floor((dice / 2147483648) * n); };
const files = await page.evaluate(() => window.__harness.downloads.length);
const [told2, torn] = [[], []];
const bridge = (what, args) => page.evaluate(([what, args]) => window.__harness.bridge[what](args), [what, args]);
const EVENTS = {
  part: (k) => { const abc = pieceOf(k); return bridge("sendToolInputPartial", { arguments: { abcNotation: abc.slice(0, abc.length - 3 - throwDice(6)) } }); },
  whole: (k) => bridge("sendToolInput", { arguments: { abcNotation: pieceOf(k), autoplay: false } }),
  cancel: () => bridge("sendToolCancelled", {}),
  edit: (k) => f().evaluate((abc) => { const e = document.getElementById("abc-editor"); e.value = abc; e.dispatchEvent(new Event("input", { bubbles: true })); }, pieceOf(k)),
  save: () => f().evaluate(() => document.getElementById("save-wav").click()),
  play: () => f().evaluate(() => document.getElementById("play").click()),
};
for (let i = 0; i < 60; i++) {
  const [what, k] = [Object.keys(EVENTS)[throwDice(6)], throwDice(9)];
  told2.push(`${what} ${k}`);
  await EVENTS[what](k);
  await sleep(throwDice(3) * 150);
  const now = await seenNow();
  if (!now.empty && (now.long !== now.notes || (now.title.startsWith("Piece") && now.title.length > 6 && Number(now.title.slice(6)) < now.notes))) torn.push(`${told2.slice(-4).join(", ")} → ${JSON.stringify(now)}`);
  if (now.lit.length > 1) torn.push(`${told2.slice(-4).join(", ")} → ${now.lit.length} notes lit in one voice`);
}
await sleep(3000);
check(torn.length === 0, "whatever arrives when, the page and the player have the same piece", torn.slice(0, 3).join(" | "));
const savedAs = (await page.evaluate((n) => window.__harness.downloads.slice(n).map(([{ resource }]) => [resource.uri.split("/").at(-1), resource.blob.length, resource.blob.slice(0, 64)]), files)).map(([name, length, head]) => {
  const wav = Buffer.from(head, "base64");
  return { name, over: ((length * 3) / 4 - 44) / (wav.readUInt16LE(22) * 2 * wav.readUInt32LE(24)) - Number(/(\d+)/.exec(name)?.[1]) };
}).filter(({ over }) => over === over);
// The last note rings on in the room, for as long in one piece as in another.
const ringing = savedAs.map((s) => s.over);
check(savedAs.length > 1 && Math.max(...ringing) - Math.min(...ringing) < 0.3, `…and a file has the name of the music in it (${savedAs.length} files)`, JSON.stringify(savedAs));

// ── More than can be played ─────────────────────────────────────────────────
({ frame } = await load({ abcNotation: `X:1\nM:4/4\nL:1/8\nK:C\n|:${"CDEF".repeat(2000)}|[1-99 C4:|]` }));
check(await until(async () => /more than 5,000 bars/.test(await status()), 15000), "a score with more in it than can be played says so", await status());
await sleep(1500);
check(!(await isPlaying()) && (await heard(300)).peak < 0.001, "…and does not play");

// ── A fermata on the first note, and a part joined on the Stage ─────────────
({ frame } = await load({ autoplay: false, abcNotation: 'X:1\nM:4/4\nL:1/4\nQ:1/4=100\nK:C\n"C"!fermata!CDEF|"G"GABc|"C"c4|]', style: "rock" }));
await until(() => f().locator("rect[data-note]").count());
check(/100/.test(await f().locator("#pace").textContent()), "a fermata on the first note does not change the tempo shown", await f().locator("#pace").textContent());
const drumsOn = () => f().evaluate(() => document.querySelector('.part[data-part="drums"]')?.getAttribute("aria-pressed"));
await f().waitForFunction(() => document.querySelector(".stage")?.stage?.state.players.some((p) => p.id === "drums" && p.box), null, { timeout: 10000 });
await f().evaluate(() => {
  const stage = document.querySelector(".stage"), at = stage.stage.whereIs("drums", "sound"), canvas = stage.querySelector(".stage-picture");
  for (const type of ["pointerdown", "pointerup", "click"]) canvas.dispatchEvent(new PointerEvent(type, { button: 0, pointerId: 1, pointerType: "mouse", bubbles: true, clientX: at.x, clientY: at.y }));
});
await f().locator('[data-act="join"]').click({ timeout: 5000 });
check(await until(async () => (await drumsOn()) === "false", 3000), "joining the drums mutes them");
await f().selectOption("#style-select", "");
await until(async () => (await drumsOn()) === undefined, 3000);
await f().selectOption("#style-select", "rock");
check(await until(async () => (await drumsOn()) === "true", 3000), "…and they are back when the band has gone and come again", String(await drumsOn()));

// ── Editing in an instrument that takes its time ────────────────────────────
let open4;
const gate4 = new Promise((done) => { open4 = done; });
await page.route("**/oboe-mp3/**", async (route) => { await gate4; await route.continue(); });
if (await f().locator('[data-act="back"]').isVisible()) await f().click('[data-act="back"]');
await press("loop");
await playing();
await press("edit");
await f().fill("#abc-editor", (await f().inputValue("#abc-editor")).replace("K:C\n", "K:C\n%%MIDI program 68\n"));
const editing = await heard(1500);
check(editing.peak > 0.01 && (await isPlaying()), "an edit that needs new sounds leaves no hole while they come");
open4();
check(await until(async () => (await f().inputValue("#instrument-select")) === "Oboe", 5000), "…and they join", await f().inputValue("#instrument-select"));
await sleep(500);
check((await isPlaying()) && /Playing/.test(await status()), "…and it says it is playing, because it is", await status());
await page.unroute("**/oboe-mp3/**");
// …and one that takes too long stops the music, which can be told not to come back.
let open5;
const gate5 = new Promise((done) => { open5 = done; });
await page.route("**/english_horn-mp3/**", async (route) => { await gate5; await route.continue(); });
await f().fill("#abc-editor", (await f().inputValue("#abc-editor")).replace("program 68", "program 69"));
check(await until(async () => /Loading sounds/.test(await status()), 6000), "an edit whose sounds take long says it is loading", await status());
await press("play");
check(/Paused/.test(await status()), "…and Play stops the wait", await status());
open5();
await sleep(1200);
check(!(await isPlaying()) && (await button()) === "Play", "…so nothing starts when they come", `${await status()} / ${await button()}`);
await page.unroute("**/english_horn-mp3/**");
await press("edit");
await press("loop");

// ── The last press wins ─────────────────────────────────────────────────────
await press("play");
await playing();
await f().evaluate(() => {
  const editor = document.getElementById("abc-editor");
  editor.value = editor.value.replace("program 69", "program 73");
  editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true })); // apply it, and play
  document.getElementById("play").click(); // no: stop
});
check(await until(async () => (await f().inputValue("#instrument-select")) !== "English Horn", 5000), "an edit asked for with Play is applied", await f().inputValue("#instrument-select"));
await sleep(800);
check(!(await isPlaying()) && (await button()) === "Play", "…and a stop pressed meanwhile still counts", `${await status()} / ${await button()}`);

// ── A press somewhere else ──────────────────────────────────────────────────
// Audio is taken away, as a phone call does, and comes back with a key in the editor. A click on
// Play that comes without a press, as a screen reader's does, then does what the button says.
({ frame } = await load({ autoplay: false, abcNotation: `X:1\nM:4/4\nL:1/4\nQ:1/4=60\nK:C\n${"CDEF|GABc|".repeat(8)}` }));
await until(() => f().locator("rect[data-note]").count());
await press("play");
await playing();
await press("edit");
await f().evaluate(() => __contexts.at(-1).suspend());
check(await until(async () => (await button()) === "Play", 3000), "music that cannot be heard shows Play", await button());
await f().locator("#abc-editor").press("ArrowRight");
check(await until(async () => (await button()) === "Pause", 3000), "…a key anywhere brings it back", await button());
await f().evaluate(() => document.getElementById("play").click());
await sleep(300);
check((await button()) === "Play" && /Paused/.test(await status()), "…and a click without a press still pauses it", `${await status()} / ${await button()}`);

// ── A drum that does not exist ──────────────────────────────────────────────
({ frame } = await load({ autoplay: false, abcNotation: "X:1\nM:4/4\nL:1/4\nQ:1/4=240\nK:C\nV:1\nCDEF|GABc|\nV:2\n%%MIDI channel 10\nC,,,DCD|C,,,DCD|" }));
await until(() => f().locator("rect[data-note]").count());
await resetMeter();
await press("play");
check((await playing()) && (await heard(1200)).peak > 0.02, "one drum the kit does not have silences only itself", await status());
await press("play");
({ frame } = await load({ autoplay: false, abcNotation: "X:1\nL:1/4\nK:C\n%%MIDI channel 10\nC,,D,,C,,D,,|" }));
await until(() => f().locator("rect[data-note]").count());
check(!(await f().isVisible("#instrument-select")), "a drum part offers no other instrument: it would change nothing");

// ── Real strings ────────────────────────────────────────────────────────────
/** A second and a half of A4 as a file. The Worker that is tested against may not have the recordings yet. */
const tone = (() => {
  const [rate, n] = [22050, 66150];
  const wav = Buffer.alloc(44 + 2 * n);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + 2 * n, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(2 * rate, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(2 * n, 40);
  for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * 440 * i) / rate)), 44 + 2 * i);
  return wav;
})();
const DUO = 'X:1\nM:4/4\nL:1/4\nQ:1/4=120\nK:C\nV:1 name="Vln I"\nA4|A4|A4|"^pizz."AAAA|]\nV:2 name="Cello"\nA,,4-|A,,4-|A,,4|A,,4|]';
const recordings = "**/recordings/1/**";
let asked = [];
await page.route(recordings, (route) => {
  asked.push(route.request().url().split("/").at(-1));
  return route.fulfill({ body: tone, contentType: "audio/wav", headers: { "access-control-allow-origin": "*" } });
});
({ frame } = await load({ autoplay: false, abcNotation: DUO }));
await until(() => f().locator("rect[data-note]").count());
check((await f().inputValue("#instrument-select")) === "Violin", "a voice called Vln I is a violin", await f().inputValue("#instrument-select"));
await resetMeter();
await press("play");
check((await playing()) && (await heard(3000)).peak > 0.02, "real strings are heard", await status());
check(["violin-arco-", "violin-pizz-", "cello-arco-"].every((set) => asked.some((file) => file.startsWith(set))), "…bowed, plucked and low, each from its own recording", asked.join(" "));
await press("play");
await page.unroute(recordings);
await page.route(recordings, (route) => route.fulfill({ status: 404, body: "", headers: { "access-control-allow-origin": "*" } }));
asked = [];
page.on("request", (request) => /violin-mp3|cello-mp3|pizzicato_strings-mp3/.test(request.url()) && asked.push(request.url()));
({ frame } = await load({ autoplay: false, abcNotation: DUO }));
await until(() => f().locator("rect[data-note]").count());
await resetMeter();
await press("play");
check((await playing()) && (await heard(1500)).peak > 0.02, "without them the bank's strings play", await status());
check(["violin-mp3", "cello-mp3", "pizzicato_strings-mp3"].every((set) => asked.some((url) => url.includes(set))), "…bowed and plucked", [...new Set(asked.map((url) => url.split("/").at(-2)))].join(" "));
await press("play");
await page.unroute(recordings);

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
  // What a chat host has behind a page that is let through (dev/host.css).
  const host = document.documentElement.dataset.theme === "light" ? "#ffffff" : "#262624";
  const against = (e, ink) => {
    const behind = [];
    for (let x = e; x; x = x.parentElement) behind.unshift(getComputedStyle(x).backgroundColor);
    const [a, b] = [light(rgb([host, ...behind])), light(rgb([host, ...behind, ink]))].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  };
  // Every word on the page, and the line under each that can be pressed: it is the only sign that it can.
  const words = [...document.querySelectorAll(".main :is(h1, p, span, button, a, figcaption, .name)")].filter((e) => e.checkVisibility({ checkOpacity: true }) && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()));
  return [
    ...words.filter((e) => against(e, getComputedStyle(e).color) < 4.5).map((e) => e.textContent),
    ...document.querySelectorAll(".press:not(.choice > *)").values().filter((e) => e.checkVisibility({ checkOpacity: true }) && !e.disabled && !(e.matches(".name") && !e.matches(".part"))).filter((e) => {
      const { textDecorationLine, textDecorationColor, borderBottomWidth, borderBottomColor } = getComputedStyle(e);
      const line = textDecorationLine === "underline" ? textDecorationColor : borderBottomWidth !== "0px" ? borderBottomColor : null;
      return !line || against(e, line) < 3;
    }).map((e) => `the line under ${e.textContent}`),
  ];
});
for (const id of ["loop", "edit"]) if ((await f().getAttribute(`#${id}`, "aria-pressed")) === "false") await press(id);
for (const theme of ["light", "dark"]) {
  await page.evaluate((theme) => window.__harness.bridge.setHostContext({ theme }), theme);
  await sleep(500); // colours take a moment
  const bad = await unreadable(f());
  check(bad.length === 0, `every word can be read in the ${theme} theme, and the line under it seen`, bad.join(", "));
}

// ── A phone ─────────────────────────────────────────────────────────────────
await page.selectOption("#frame-width", { index: 3 });
await sleep(700);
const phone = await f().evaluate(() => ({ width: innerWidth, wide: document.documentElement.scrollWidth, page: Math.max(...[...document.querySelectorAll("#sheet-music svg")].map((s) => s.getBoundingClientRect().right)) }));
check(phone.width < 420 && phone.wide <= phone.width && phone.page <= phone.width, "on a phone the page is drawn again to fit", JSON.stringify(phone));

await f().evaluate(() => { document.getElementById("editor-pane").hidden = false; });
check(await f().evaluate(() => { const e = document.getElementById("abc-editor"); return e.value.split("\n").some((l) => l.length > 60) && e.scrollWidth <= e.clientWidth; }), "…and long lines of ABC wrap, so all of them can be read");

// ── Whose staff the page goes with ─────────────────────────────────────────
{
  const many = [1, 2, 3, 4, 5, 6, 7, 8], EIGHT = `X:1\nT:Eight\nM:4/4\nL:1/4\nQ:1/4=150\n%%staves [${many.join(" ")}]\nK:C\n${many.map((v) => `V:${v}\n${"CDEF|GFED|".repeat(12)}\n`).join("")}`;
  const { context, page: narrow } = await openPage(browser, { viewport: { width: 1000, height: 640 }, initScripts: [PROBES, cores(8)] });
  const { frame: inside } = await loadHarness(narrow, HARNESS, { preset: "abc-basic", args: { title: "Eight", abcNotation: EIGHT, autoplay: false }, frameMatch: "mcp-app" });
  await until(async () => (await inside().locator(".name.part").count()) === 8);
  for (let who = 0; who < 7; who++) await inside().locator(".name.part").nth(who).click();
  await inside().click("#play");
  const looks = await inside().evaluate(async () => {
    const out = [];
    let [line, since, tall] = [null, 0, 0];
    for (const end = performance.now() + 17000; performance.now() < end; await new Promise((next) => setTimeout(next, 50))) {
      const system = document.querySelector(".sounding")?.closest(".system");
      if (system !== line) [line, since] = [system, performance.now()];
      if (!system || performance.now() - since < 900) continue; // the page is on its way there
      const staff = [...system.querySelectorAll(".slW")].map((it) => it.getBoundingClientRect()).sort((a, b) => a.top - b.top).at(-1);
      const [over, under] = [document.querySelector(".stage-caption").getBoundingClientRect().bottom, document.querySelector(".foot").getBoundingClientRect().top];
      tall = system.offsetHeight - (under - over);
      out.push(staff.top >= over - 1 && staff.bottom <= under + 1);
    }
    return { seen: out.filter(Boolean).length, all: out.length, tall };
  });
  check(looks.all > 100 && looks.tall > 0 && looks.seen === looks.all, "seven of eight are silent: the staff of the eighth is in sight, though there is no room for all", JSON.stringify(looks));
  await context.close();
}

// ── What stands beside the music has its room there ────────────────────────
for (const width of ["820", "380"]) {
  const NAMES = ["Marimba", "Trombone", "Saxophone", "Violoncello", "Glockenspiel", "Clarinet in Bb", "Flute"];
  const { context, page: narrow } = await openPage(browser, { viewport: { width: 1300, height: 900 }, initScripts: [PROBES] });
  const abcNotation = `X:1\nT:Long Names\nM:4/4\nL:1/4\n%%score [${NAMES.map((_, i) => i + 1).join(" ")}]\nK:C\n${NAMES.map((name, i) => `V:${i + 1} nm="${name}"\nCDEF|GFED|`).join("\n")}\n`;
  const { frame: inside } = await loadHarness(narrow, HARNESS, { preset: "abc-basic", args: { title: "Long Names", abcNotation, autoplay: false }, frameMatch: "mcp-app" });
  await narrow.selectOption("#frame-width", width);
  await until(async () => (await inside().locator(".name.part").count()) === NAMES.length && (await inside().evaluate((w) => innerWidth === w, Number(width))));
  await sleep(700);
  const names = await inside().evaluate(() => [...document.querySelectorAll(".name.part")].map((name) => {
    const text = document.createRange(), staff = Math.min(...[...name.closest(".system").querySelectorAll(".slW")].map((it) => it.getBoundingClientRect().left));
    text.selectNodeContents(name.firstElementChild);
    const [word, sign] = [text, name.querySelector(".sign")].map((it) => it.getBoundingClientRect());
    return { name: name.innerText.trim(), from: Math.round(word.left), to: Math.round(Math.max(word.right, sign.right) - staff), size: parseFloat(getComputedStyle(name.firstElementChild).fontSize) };
  }));
  const ends = names.map((it) => it.to);
  check(names.every((it) => it.from >= 0 && it.size >= 9) && Math.max(...ends) - Math.min(...ends) <= 1 && Math.max(...ends) < 0, `long names keep to the margin, and to one edge in ${width} px`, JSON.stringify(names));
  await context.close();
}
// ── The score is seen first, and then the band. Nothing under it moves ─────
for (const many of [4, 8, 20]) {
  const PROGRAMS = [73, 40, 42, 0, 71, 41, 24, 56, 72, 68, 70, 65, 60, 57, 58, 47, 12, 46, 43, 11];
  // After each picture of the page: where its first staff is, and whether the band is there.
  const watch = `(() => {
    const seen = globalThis.__staff = [], after = new MessageChannel();
    after.port1.onmessage = () => {
      const staff = document.querySelector("#sheet-music svg"), stage = document.querySelector(".stage")?.stage;
      if (staff?.getBoundingClientRect().height > 4) seen.push([Math.round(staff.getBoundingClientRect().top), stage?.state.pictures ?? 0]);
    };
    const next = () => { after.port2.postMessage(0); requestAnimationFrame(next); };
    requestAnimationFrame(next);
  })()`;
  const { context, page: narrow } = await openPage(browser, { viewport: { width: 1300, height: 900 }, initScripts: [PROBES, watch] });
  const abcNotation = `X:1\nT:Many\nM:4/4\nL:1/4\nK:C\n${PROGRAMS.slice(0, many).map((p, i) => `V:${i + 1}\n%%MIDI program ${p}\nCDEF|GFED|\n`).join("")}`;
  // As narrow as a phone before there is anything in it.
  await narrow.goto(HARNESS);
  await narrow.waitForFunction(() => document.getElementById("state").textContent.startsWith("connected"));
  await narrow.evaluate(() => __harness.usePreset("abc-basic"));
  await narrow.selectOption("#frame-width", "380");
  await narrow.evaluate((args) => { __harness.setArgs(args); return __harness.send(); }, { title: "Many", abcNotation, autoplay: false });
  const inside = () => narrow.frames().find((it) => it.url().includes("mcp-app"));
  const came = await until(() => inside().evaluate(() => (__staff.at(-1)?.[1] ?? 0) > 0), 20000);
  await sleep(700);
  const { stood, before, wide } = await inside().evaluate(() => ({ stood: [...new Set(__staff.map(([top]) => top))], before: __staff.filter(([, pictures]) => !pictures).length, wide: innerWidth }));
  check(came && before > 0 && wide < 420 && stood.length === 1, `the staves stand still on a phone when ${many} players come`, JSON.stringify({ stood, before, wide }));
  await context.close();
}
{
  // The sign of a repeat, at every bar and in the middle of one: at the beginning of a row and after a bar line, before a note and before an accidental.
  ({ frame } = await load({ autoplay: false, abcNotation: `X:1\nT:Room for the Sign\nM:4/4\nL:1/4\nQ:1/4=120\nK:C\n${"BAcB|BcAB|^Bcd=B|_BA,cB|B/A/c/B/ cc|".repeat(4)}\n` }));
  await until(async () => (await f().locator("rect[data-note]").count()) === 88);
  /** How many of its dots and lines, the heavy one too, lie on something that is printed in a staff. */
  const onInk = () => f().evaluate(() => {
    const box = (e) => e.getBoundingClientRect(), staves = [...document.querySelectorAll(".page .slW")].map(box);
    const ink = [...document.querySelectorAll(".page path:not(.slW, .bW, .bthW, .sW, .stroke, .halo, .round *)")].map(box).filter((q) => q.width && staves.some((s) => q.top < s.bottom - 1 && q.bottom > s.top + 1));
    const heavy = [...document.querySelectorAll("#sheet-music > .end")].map((end) => { const { right, top, bottom } = box(end); return { left: right - 2, right, top: top + 24, bottom }; });
    return [...[...document.querySelectorAll(".page .round :is(circle, path)")].map(box), ...heavy].filter((it) => ink.some((q) => q.left < it.right - 0.3 && q.right > it.left + 0.3 && q.top < it.bottom && q.bottom > it.top)).length;
  });
  await press("loop");
  await playing();
  const from = f().locator('.ruler .end[data-side="from"]'), to = f().locator('.ruler .end[data-side="to"]'), bad = [];
  for (let bar = 4; bar < 20; bar++) await to.press("ArrowRight");
  for (let bar = 1; bar <= 20; bar++) {
    const [dots, on] = [await f().locator(".page .round circle").count(), await onInk()];
    if (dots !== 4 || on) bad.push(`bar ${await from.getAttribute("aria-valuenow")}: ${on} of ${dots}`);
    if (bar < 20) await from.press("ArrowRight");
  }
  check(bad.length === 0 && (await from.getAttribute("aria-valuenow")) === "20", "the sign of a repeat stands beside the notes at every bar, and never on one", bad.join(", "));
  await press("loop");
  await press("play");
  // From one note to another within a bar: quarters, an accidental, eighths.
  const boxes = f().locator("rect[data-note]"), within = [];
  for (const [a, b] of [[1, 2], [9, 11], [17, 18]]) {
    await frameSettled();
    await boxes.nth(a).click();
    await sleep(600); // two presses, not a double one
    await boxes.nth(b).click();
    await press("loop");
    within.push([await f().locator(".page .round circle").count(), await onInk()].join());
    await press("loop");
    await press("let-go");
  }
  check(within.every((it) => it === "4,0"), "…and so it does in the middle of a bar", within.join(" "));
  if (await isPlaying()) await press("play");
  // How loud it is begins to the left of the note, and is no reason to stand on the metre.
  for (const metre of ["4/4", "12/8"]) {
    ({ frame } = await load({ autoplay: false, abcNotation: `X:1\nT:Loud and Soft\nM:${metre}\nL:1/4\nK:D\nV:1\n!mf!f4|!p!e4|f4|e4|\nV:2 clef=bass\n!mp!D,4|A,,4|D,4|A,,4|\n` }));
    await until(async () => (await f().locator("rect[data-note]").count()) === 8);
    await press("loop");
    await playing();
    const [dots, on] = [await f().locator(".page .round circle").count(), await onInk()];
    check(dots === 8 && on === 0, `…and at the beginning, between the metre ${metre} and the first note`, `${on} of ${dots}`);
    await press("loop");
    await press("play");
  }
}

// ── The notation: as one text, and under the bars ───────────────────────────
await page.selectOption("#frame-width", { index: 0 });
{
  const onIts = () => f().evaluate(() => {
    const [text, box] = ["pre", "textarea"].map((tag) => document.querySelector(`#editor-pane ${tag}`)), [a, b] = [text, box].map((e) => e.getBoundingClientRect()), [p, q] = [text, box].map((e) => getComputedStyle(e));
    return { apart: Math.max(...["left", "top", "width", "height"].map((side) => Math.abs(a[side] - b[side]))), type: p.font === q.font && p.letterSpacing === q.letterSpacing && p.whiteSpace === q.whiteSpace, clear: q.color };
  });
  ({ frame } = await load({ autoplay: false, abcNotation: ABC }));
  await until(async () => (await f().locator("rect[data-note]").count()) === 32);
  await press("edit");
  const laid = await onIts();
  check(laid.apart < 1 && laid.type && /, 0\)$/.test(laid.clear), "two staves: the notation is one text, and what is typed lies exactly on what is seen", JSON.stringify(laid));

  const TUNE = `X:1\nT:One Line\nM:4/4\nL:1/4\nQ:1/4=120\nK:G\n"G"GABc|"D"d2 cB|\nw: so la ti do\nAGFE|G4|\nGABc|d2 cB|AGFE|G4|]\n`;
  ({ frame } = await load({ autoplay: false, abcNotation: TUNE }));
  await until(async () => (await f().locator("rect[data-note]").count()) === 24);
  await press("edit");
  const cells = f().locator(".cell:not(.line)");
  check((await cells.allTextContents()).join("/") === '"G"GABc/"D"d2 cB/AGFE/G4/GABc/d2 cB/AGFE/G4' && !(await f().locator("#editor-pane pre").isVisible()), "one staff: each bar has its own text under it", (await cells.allTextContents()).join("/"));
  const under = await f().evaluate(() => [...document.querySelectorAll(".system")].every((row) => { const svg = row.querySelector(".slW").getBoundingClientRect(); return [...row.querySelectorAll(".cell")].every((c) => c.getBoundingClientRect().top > svg.bottom - 1); }));
  check(under, "…below its staff");

  /** Where the caret is seen, and what is wrong with that, if anything is. */
  const seen = () => f().evaluate(() => {
    const e = document.getElementById("abc-editor"), caret = document.querySelector(".caret"), at = e.selectionEnd;
    if (!caret) return e.selectionStart === at ? "no caret" : "";
    const home = caret.parentElement, text = home.firstChild, x = caret.getBoundingClientRect(), range = new Range();
    let [k, near] = [0, Infinity];
    for (let i = 0; i <= text.length; i++) { range.setStart(text, i); range.setEnd(text, i); const r = range.getBoundingClientRect(), d = Math.abs((r.left || home.getBoundingClientRect().left) - x.left); if (d < near) [k, near] = [i, d]; }
    const shown = text.data.replaceAll("\u21b5", "\n"), is = e.value.slice(at - k, at - k + shown.length);
    if (is !== shown) return `the caret is after ${JSON.stringify(shown.slice(0, k))}, and the text has ${JSON.stringify(e.value.slice(Math.max(0, at - k), at))}`;
    const box = e.getBoundingClientRect();
    if (Math.abs(box.left - x.left) > 2 || Math.abs(box.top - x.top) > 4) return `the text box is at ${box.left}, ${box.top}, the caret at ${x.left}, ${x.top}`;
    const from = document.querySelector(".stage-room").getBoundingClientRect().bottom, to = document.querySelector(".foot").getBoundingClientRect().top;
    return x.top < from - 1 || x.bottom > to + 1 ? `the caret at ${x.top} is not between ${from} and ${to}` : "";
  });
  // A press beside the letters is meant for that bar too: a bar is much wider than what one writes for it.
  const missed = [];
  for (let n = 0; n < 8; n++) {
    await cells.nth(n).evaluate((cell) => cell.scrollIntoView({ block: "center", behavior: "instant" }));
    for (let last = NaN, now = 0; last !== now; await sleep(120)) [last, now] = [now, await f().evaluate(() => document.querySelector(".main").scrollTop)]; // it stands still
    const beside = await cells.nth(n).evaluate((cell) => {
      const row = cell.closest(".system"), next = [...row.querySelectorAll(".cell")].find((other) => other.getBoundingClientRect().left > cell.getBoundingClientRect().left), letters = document.createRange();
      letters.selectNodeContents(cell.firstChild);
      const [from, to] = [letters.getBoundingClientRect().right, next ? next.getBoundingClientRect().left : row.getBoundingClientRect().right];
      const bar = document.querySelector(".main").getBoundingClientRect().right - 20; // the scrollbar lies over the page there
      return { x: Math.min(from + (to - from) * 0.8, bar), y: cell.getBoundingClientRect().top + 15, room: to - from, beside: Math.min(from + (to - from) * 0.8, bar) > from };
    });
    const frameAt = await page.locator("#widget-frame").boundingBox();
    await page.mouse.click(frameAt.x + beside.x, frameAt.y + beside.y);
    const at = await f().evaluate((n) => {
      const cell = document.querySelectorAll(".cell:not(.line)")[n], e = document.getElementById("abc-editor");
      return [document.querySelector(".caret")?.parentElement === cell, e.selectionStart === e.selectionEnd && e.value.slice(0, e.selectionEnd).endsWith(cell.firstChild.data)];
    }, n);
    if (beside.room < 10 || !beside.beside || !at.every(Boolean)) missed.push(`bar ${n + 1}, ${Math.round(beside.room)} px beside it: ${at}`);
  }
  check(!missed.length, "a press beside the letters of a bar puts the caret at their end", missed.join("; "));

  const text = () => f().inputValue("#abc-editor");
  const into = async (n, part) => { const b = await cells.nth(n).boundingBox(); await page.mouse.click(b.x + b.width * part, b.y + b.height / 2); };
  await into(2, 0.99);
  await page.keyboard.type("|c4");
  await until(async () => (await f().locator("rect[data-note]").count()) === 25, 4000);
  check((await text()).includes("AGFE|c4|G4") && (await cells.count()) === 9 && (await cells.nth(3).textContent()) === "c4", "a new bar is written where one is, and gets its own place", (await cells.allTextContents()).join("/"));
  for (let i = 0; i < 3; i++) await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
  check(await until(async () => (await text()) === TUNE, 3000), "…and is taken back as in any text", JSON.stringify(await text()));
  await sleep(700); // the page goes to where the caret is
  const [from, to] = [await cells.nth(4).boundingBox(), await cells.nth(5).boundingBox()];
  await page.mouse.move(from.x + 1, from.y + 14);
  await page.mouse.down();
  await page.mouse.move(to.x + 12, to.y + 14, { steps: 6 });
  await page.mouse.up();
  check(/^GABc\|d2?$/.test((await editor()).text) && (await f().locator("rect[data-note].chosen").count()) >= 5, "a drag over two bars chooses their text and their notes", JSON.stringify(await editor()));
  await f().locator("rect[data-note]").nth(8).click();
  await page.keyboard.type("e");
  check(await until(async () => (await text()).includes("AeFE|G4|\nG"), 3000), "a note that is pressed can be written over", await text());

  // Whatever somebody presses, the caret is seen where they write, and says the truth.
  await f().evaluate((abc) => { const e = document.getElementById("abc-editor"); e.value = abc; e.dispatchEvent(new Event("input", { bubbles: true })); }, TUNE);
  await sleep(400);
  const KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Backspace", "Delete", "Enter", ...(process.platform === "darwin" ? ["Meta+ArrowLeft", "Meta+ArrowRight"] : ["Home", "End"]), "A", "b", "c", "d2", " ", "|", '"', "z", "^", "[", "]", "e'"];
  let wrong = "", steps = [];
  for (let i = 0; i < 90 && !wrong; i++) {
    const key = KEYS[throwDice(KEYS.length)], many = await cells.count();
    if (throwDice(5) === 0 && many) {
      // One that is in the open, and pressed as a hand would: nothing is scrolled for it.
      const n = throwDice(many), there = await cells.nth(n).evaluate((e) => { const b = e.getBoundingClientRect(), [x, y] = [b.left + b.width / 2, b.top + b.height / 2]; return document.elementFromPoint(x, y)?.closest(".cell") === e; });
      const b = there && (await cells.nth(n).boundingBox());
      if (b) { steps.push(`cell ${n}`); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); }
    }
    else { steps.push(key); await (key.length > 2 || KEYS.indexOf(key) < 9 ? page.keyboard.press(key) : page.keyboard.type(key)); }
    if (!(await until(async () => !(wrong = await seen()), 2500))) break;
  }
  check(!wrong, `the caret is where the writing is, after each of ${steps.length} keys and presses`, `${wrong}, after ${steps.slice(-8).join(", ")} in ${JSON.stringify(await text())}`);
  if (BROWSER === "chromium") {
    // A way of typing that puts letters together before it gives them.
    await f().evaluate((abc) => { const e = document.getElementById("abc-editor"); e.value = abc; e.dispatchEvent(new Event("input", { bubbles: true })); }, TUNE);
    await sleep(400);
    await f().evaluate(() => { document.querySelector(".main").scrollTop = 0; });
    await sleep(300);
    await into(0, 0.01);
    const keys = await page.context().newCDPSession(page);
    await page.keyboard.type('"^');
    await keys.send("Input.imeSetComposition", { text: "man", selectionStart: 3, selectionEnd: 3 });
    const forming = await cells.first().textContent();
    await sleep(300);
    await keys.send("Input.insertText", { text: "慢" });
    await page.keyboard.type('"');
    check(/^"\^man/.test(forming) && (await until(async () => (await cells.first().textContent()) === '"^慢""G"GABc', 3000)) && !(await seen()), "Chinese can be written there", `${forming}, then ${await cells.first().textContent()}, ${await seen()}`);
  }
  /** To the top as somebody goes there, with the wheel: a page that is only set there does not know that it was a hand. */
  const scrolledTo = () => f().evaluate(() => Math.round(document.querySelector(".main").scrollTop));
  const wheelUp = async () => {
    const at = await page.locator("#widget-frame").boundingBox(), y = await f().evaluate(() => document.querySelector(".foot").getBoundingClientRect().top - 40);
    await page.mouse.move(at.x + 200, at.y + y);
    await page.mouse.wheel(0, -3000);
    return until(async () => (await scrolledTo()) === 0, 2000);
  };
  /** In the window, exactly after so many letters of a bar, where the caret will stand. A bar that has just been drawn anew is asked for again: the old one is nowhere. */
  const after = async (n, letter) => {
    for (;;) {
      const there = await cells.nth(n).evaluate((cell, k) => { const range = document.createRange(); range.setStart(cell.firstChild, k - 1); range.setEnd(cell.firstChild, k); const { right, top, height } = range.getBoundingClientRect(); return cell.isConnected && { x: right + 0.5, y: top + height / 2 }; }, letter);
      if (!there) continue;
      const at = await page.locator("#widget-frame").boundingBox();
      return [at.x + there.x, at.y + there.y];
    }
  };
  // A double click picks up what one writes for a note, wherever the caret already is: the first of the two puts it under the mouse.
  await f().evaluate((abc) => { const e = document.getElementById("abc-editor"); e.value = abc; e.dispatchEvent(new Event("input", { bubbles: true })); }, TUNE);
  await sleep(600);
  await wheelUp();
  await sleep(300);
  const picked = [];
  for (const [n, letter] of [[0, 1], [1, 2], [0, 4], [1, 1]]) {
    await page.mouse.dblclick(...(await after(n, letter)));
    await sleep(700); // or two of them are four
    picked.push(await f().evaluate(() => { const e = document.getElementById("abc-editor"); return e.value.slice(e.selectionStart, e.selectionEnd); }));
  }
  check(picked.every((word) => word && !/[\s|]/.test(word)), "a double click under a bar picks up what stands there", JSON.stringify(picked));
  // The page stands still under a hand: also where a line lies half beneath the band, and would come out from there for whoever goes into it.
  const chosenText = async () => (await editor()).text;
  const halfBeneath = async () => {
    await f().evaluate(() => { const e = document.getElementById("abc-editor"), at = e.value.lastIndexOf("AGFE"); e.focus(); e.setSelectionRange(at, at); document.dispatchEvent(new Event("selectionchange")); });
    await sleep(900);
    // The band becomes lower as the page goes, and so this takes a few steps.
    for (let k = 0; k < 12; k++) {
      const more = await f().evaluate(() => { const more = document.querySelector(".cell:not(.line)").closest(".system").getBoundingClientRect().top - document.querySelector(".stage-room").getBoundingClientRect().bottom + 40; if (Math.abs(more) > 8) document.querySelector(".main").scrollTop += more; return more; });
      await sleep(150);
      if (Math.abs(more) <= 8) break;
    }
    return scrolledTo();
  };
  const [from2, twice] = [await halfBeneath(), await after(0, 1)];
  await page.mouse.move(...twice);
  // As quick as a hand is, and not as a machine.
  for (const clickCount of [1, 2]) { if (clickCount === 2) await sleep(150); await page.mouse.down({ clickCount }); await page.mouse.up({ clickCount }); }
  await sleep(900);
  const [double, went] = [await chosenText(), await scrolledTo()];
  await halfBeneath();
  const [begins, ends] = [await after(0, 3), await after(0, 6)];
  await page.mouse.move(...begins);
  await page.mouse.down();
  await sleep(200);
  await page.mouse.move(...ends, { steps: 4 });
  await sleep(200);
  await page.mouse.up();
  const drawn = await chosenText();
  check(double === '"G"GABc' && drawn === "GAB" && went < from2 - 10, "the page stands still for a double click and a drag, and then the line comes out from beneath the band", JSON.stringify([double, drawn, from2, went]));
  // Whoever has written and turns the wheel is not fetched back by what the page still has to say of it. When they write again, their line is there.
  await halfBeneath();
  await f().evaluate(() => { const e = document.getElementById("abc-editor"), at = e.value.lastIndexOf("AGFE"); e.setSelectionRange(at, at); document.dispatchEvent(new Event("selectionchange")); });
  await sleep(700);
  await page.keyboard.type("c");
  await sleep(100);
  const up = await wheelUp();
  await sleep(1500);
  const stayed = await scrolledTo();
  await page.keyboard.type("d");
  const back = await until(async () => (await scrolledTo()) > 0 && !(await seen()), 3000);
  check(up && stayed === 0 && back, "whoever scrolls away from where they write stays there until they write again", JSON.stringify([up, stayed, back, await seen()]));
  for (let i = 0; i < 2; i++) await page.keyboard.press("Backspace");
  await until(async () => (await text()) === TUNE, 3000);
  await sleep(700);
  // And in a line that belongs to no bar, which shows itself while the caret is in it.
  await f().evaluate(() => { const e = document.getElementById("abc-editor"); e.focus(); e.setSelectionRange(3, 3); document.dispatchEvent(new Event("selectionchange")); });
  await f().locator(".cell.line").waitFor({ timeout: 3000 });
  const inLine = await f().locator(".cell.line").evaluate((line) => { const range = document.createRange(); range.setStart(line.firstChild, 0); range.setEnd(line.firstChild, 1); const { right, top, height } = range.getBoundingClientRect(); return { x: right + 0.5, y: top + height / 2 }; });
  const frameAt = await page.locator("#widget-frame").boundingBox();
  await page.mouse.dblclick(frameAt.x + inLine.x, frameAt.y + inLine.y);
  await sleep(300);
  const word = await f().evaluate(() => { const e = document.getElementById("abc-editor"); return [e.value.slice(e.selectionStart, e.selectionEnd), document.querySelector(".cell.line").firstChild.textContent]; });
  check(word[0].length > 1 && word[1].startsWith(word[0]), "…and in a line that has no bar", JSON.stringify(word));
  await press("all-notation");
  check((await f().locator(".cell").count()) === 0 && (await onIts()).apart < 1, "all of it can be shown as one text", JSON.stringify(await onIts()));
  await f().evaluate(() => { document.documentElement.dataset.audition = ""; });
  check(!(await f().locator(".last").isVisible()), "a preview is for listening: no last lines");
  await f().evaluate(() => { delete document.documentElement.dataset.audition; });
}

// ── The local studio, which dresses the player its own way ──────────────────
const { page: studio } = await openPage(browser, { viewport: { width: 1300, height: 900 } });
await studio.goto(new URL("studio.html", HARNESS).href);
await studio.locator("button", { hasText: "Written score" }).click();
const inStudio = await until(async () => { const w = studio.frames().find((x) => x.url().includes("mcp-app")); return w && (await w.locator("rect[data-note]").count()) ? w : null; });
check(Boolean(inStudio), "the studio shows its score");
if (inStudio) {
  const bad = await unreadable(inStudio);
  check(bad.length === 0, "…and every control in it can be read", bad.join(", "));
}

// ── A slow connection, and a player made further down the chat ──────────────
{
  const { context, page: slow } = await openPage(browser, { viewport: { width: 1000, height: 900 }, initScripts: [PROBES] });
  let asked = 0, lag = 0;
  await slow.route(/\.mp3/, async (route) => { asked++; await sleep(lag); await route.continue().catch(() => {}); });
  // Out of sight from the beginning, until somebody comes to it.
  await slow.addInitScript(() => { if (top === self) addEventListener("DOMContentLoaded", () => document.head.append(Object.assign(document.createElement("style"), { textContent: "iframe { margin-top: 4000px !important; }" }))); });
  const far = Array(23).fill("C2 E2 G2 c2").join(" | ");
  const { widget: w } = await loadHarness(slow, HARNESS, { preset: "abc-basic", args: { title: "Far down", abcNotation: `X:1\nM:4/4\nL:1/8\nQ:1/4=100\nK:C\n%%MIDI program 73\n${far} | _b2 _a2 _g2 _e2 |]`, autoplay: false }, frameMatch: "mcp-app" });
  await w.waitForFunction(() => document.querySelectorAll("[data-note]").length > 60, null, { timeout: 30_000 });
  await sleep(1500);
  const before = asked;
  await slow.evaluate(() => document.querySelector("iframe").scrollIntoView());
  check((await until(() => asked > 0, 5000)) && before === 0, "a player that comes into sight gets its first sounds ready, and not before", `${before}, then ${asked}`);
  // Longer than the clock of the sound stays awake for nothing.
  lag = 4000;
  await w.evaluate(() => [...document.querySelectorAll("[data-note]")].at(-2).scrollIntoView({ block: "center" }));
  const { x, y } = await w.evaluate(() => { const b = [...document.querySelectorAll("[data-note]")].at(-2).getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
  const frame = await (await slow.$("iframe")).boundingBox();
  await slow.mouse.click(frame.x + x, frame.y + y);
  await sleep(1000);
  await w.evaluate(() => { __peak = 0; });
  const late = await until(async () => (await w.evaluate(() => __peak)) > 0.005, 8000);
  check(late, "a note whose recording takes four seconds is heard when it comes", JSON.stringify(await w.evaluate(() => ({ peak: __peak, starts: __starts.length, clock: __contexts.map((c) => c.state) }))));
  await context.close();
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
