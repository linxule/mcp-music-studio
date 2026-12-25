// The sheet widget's Stage, in a real browser through the real widget (dev
// harness, no Worker): the band appears with one figure for each part, the
// transport lights what plays, a press on an instrument sounds it, pressing an
// instrument looks closer. At the end, a long run of joining, muting and editing
// while the music plays: what is lit is what the audio graph lets through.
//
//   bun run build
//   bunx vite --config dev/vite.config.ts --port 5177
//   node scripts/verify-score-stage.mjs [shot.png]     # BROWSER=webkit for Safari's engine
import {
  BROWSER,
  createReporter,
  engine,
  loadHarness,
  openPage,
  sleep,
} from "./lib/verify-harness.mjs";

const HARNESS = process.env.HARNESS ?? "http://localhost:5177/";
const SHOT = process.argv[2];
const { check } = createReporter();

const STARTS = `(() => {
  globalThis.__starts = [];
  globalThis.__sources = [];
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (!(this.context instanceof OfflineAudioContext)) {
      globalThis.__starts.push(performance.now());
      globalThis.__sources.push({ node: this, from: args[0] ?? 0, to: Infinity });
    }
    return start.apply(this, args);
  };
  const stop = AudioScheduledSourceNode.prototype.stop;
  AudioScheduledSourceNode.prototype.stop = function (when = 0) {
    const source = globalThis.__sources.findLast((s) => s.node === this);
    if (source) source.to = Math.max(when, this.context.currentTime);
    return stop.call(this, when);
  };
  const { connect, disconnect } = AudioNode.prototype;
  AudioNode.prototype.connect = function (to, ...rest) { this.__to = to; return connect.call(this, to, ...rest); };
  AudioNode.prototype.disconnect = function (...args) { this.__to = null; return disconnect.apply(this, args); };
})();`;

// A French keyboard, and a MIDI one. Each request for MIDI brings inputs of its own, as a browser's does.
const KEYBOARDS = `(() => {
  const french = new Map(Object.entries({ KeyA: "q", KeyQ: "a", KeyW: "z", KeyZ: "w", Semicolon: "m" }));
  Object.defineProperty(navigator, "keyboard", { configurable: true, value: { getLayoutMap: async () => french } });
  const inputs = [], others = [], send = (to, bytes) => to.forEach((input) => input.onmidimessage?.({ data: new Uint8Array(bytes) }));
  navigator.requestMIDIAccess = async () => { const input = { name: "Test keys" }, other = { name: "Other keys" }; inputs.push(input); others.push(other); return { inputs: new Map([["in", input], ["other", other]]) }; };
  globalThis.__midi = (...bytes) => send(inputs, bytes);
  globalThis.__otherMidi = (...bytes) => send(others, bytes);
})();`;

const browser = await engine.launch({ headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
const { page } = await openPage(browser, {
  viewport: { width: 1100, height: 1100 },
  deviceScaleFactor: 2,
  initScripts: [STARTS, KEYBOARDS],
});
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const { widget: f } = await loadHarness(page, HARNESS, {
  preset: "abc-quintet",
  frameMatch: "/widgets/mcp-app",
});
f.on?.("pageerror", (e) => errors.push(String(e)));
await f.waitForSelector("#sheet-music rect[data-note]", { timeout: 30000 });

// The band is there from the start.
/** The band is on the page and drawn. */
const drawnIn = (where) => where.waitForFunction(() => document.querySelector(".stage")?.stage?.state.players[0]?.box, null, { timeout: 15000 });
check(await drawnIn(f).then(() => true, () => false), "the Stage is there from the start");
/** What the Stage says of its players: where they are, what sounds, is theirs to play, is held, comes next. */
const band = (where = f) => where.evaluate(() => document.querySelector(".stage").stage.state);
const player = async (id) => (await band()).players.find((p) => p.id === id);
/** How much of the drawing has a colour: vermilion is what sounds, violet your hand. */
const coloured = (where = f) => where.evaluate(() => {
  const c = document.querySelector(".stage-picture"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let [sound, hand] = [0, 0];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { const [r, g, b] = [d[i], d[i + 1], d[i + 2]]; if (r > 120 && r - b > 60 && r - g > 40) sound++; else if (r - g > 18 && b - g > 18) hand++; }
  return { sound, hand };
});
/** A pointer on a player's key, or on what else is at that point. */
const point = (type, who, what, init) => f.evaluate(([type, who, what, init]) => {
  const stage = document.querySelector(".stage"), at = stage.stage.whereIs(who, what);
  stage.querySelector(".stage-picture").dispatchEvent(new PointerEvent(type, { button: 0, isPrimary: true, bubbles: true, clientX: at.x + (init.dx ?? 0), clientY: at.y + (init.dy ?? 0), ...init }));
}, [type, who, what, init]);
/** Until something new has been drawn, or for as long as that could take on a slow machine; at rest there may be nothing. */
const newPicture = () => f.evaluate(() => new Promise((done) => {
  const { stage } = document.querySelector(".stage"), from = stage.state.pictures, end = performance.now() + (document.getElementById("play")?.dataset.playing === "true" ? 5000 : 700);
  const look = () => (stage.state.pictures > from + 1 || performance.now() > end ? done() : requestAnimationFrame(look));
  look();
}));
/** What is under a hand, in the next picture: `state` is what was last drawn. */
const held = async (who) => {
  await newPicture();
  return (await player(who))?.held.join() ?? "";
};
const [CELLO, VIOLIN, PIANO] = ["voice 4", "voice 3", "voice 5"];
/** The word that silences a part, in the margin or in the heading. */
const PART = ".part[data-part]";
/** The figures from left to right, by the part each plays. */
const row = async () => (await band()).players.map((p) => ({ id: p.id, x: p.box.left + p.box.right })).sort((a, b) => a.x - b.x).map((p) => p.id.replace("voice ", "")).join(" ");
check((await row()) === "5 1 2 3 4", "five figures for five voices: the piano at the left, the others from left to right as they are heard", await row());
check((await f.getAttribute(".stage-picture", "aria-label")) === "The band: Flute, Clarinet, Violin, Cello, Piano", "…called what the page calls them", await f.getAttribute(".stage-picture", "aria-label"));

// Play: something lights within a few seconds. The tool call autoplays, so ▶
// is pressed only if it is not already playing (a press would pause it).
const lit = async () => (await band()).players.flatMap((p) => p.sounds.map((key) => `${p.id}:${key}`));
const playing = () => f.evaluate(() => document.getElementById("play")?.dataset.playing === "true");
// Autoplay waits for the samples, which takes seconds on a loaded runner; a
// press while they load would pause it, so give autoplay the same 15 s the
// score-click check does before pressing.
const waitPlaying = async (ms = 15000) => {
  for (let t = 0; t < ms; t += 100) {
    if (await playing()) return true;
    await sleep(100);
  }
  return false;
};
if (!(await waitPlaying())) {
  await f.click("#play");
  await waitPlaying(5000);
}
check(await playing(), "the score is playing");
let seen = new Set(), hints = 0;
const next = async () => (await band()).players.reduce((n, p) => n + p.next.length, 0);
for (let i = 0; i < 40; i++) {
  for (const k of await lit()) seen.add(k.split(":")[0]);
  hints += await next();
  await sleep(150);
}
check(seen.size >= 4, "playing lights at least four instruments", [...seen].join(", "));
// One moment may have a single short note in it: the most of three seconds in which the picture moves.
let most = 0;
for (let i = 0; i < 30 && most <= 200; i++) { most = Math.max(most, (await coloured()).sound); await sleep(100); }
check(most > 200, "…in vermilion, on the drawing", `${most} pixels`);
check(hints === 0, "across the band, only what sounds is lit: nothing hints at the next note", `${hints} hints`);
if (SHOT) await f.locator(".stage").screenshot({ path: SHOT });
if (await playing()) await f.click("#play"); // pause
await sleep(600);

// From the whole band a piano is pressed to look closer; close by, its keys are.
const mouse = { pointerId: 1, pointerType: "mouse" }, before = await f.evaluate(() => globalThis.__starts.length);
const settled = async () => {
  const at = () => f.evaluate(() => { const { arrived, pictures } = document.querySelector(".stage").stage.state; return { arrived, pictures }; });
  // Where it was going to is known with the next picture; without a graphics chip there are a few in a second.
  await newPicture();
  for (const end = Date.now() + 10000; Date.now() < end; await sleep(40)) if ((await at()).arrived) break;
  await newPicture();
};

const pressed = async (who, what) => { for (const type of ["pointerdown", "pointerup", "click"]) await point(type, who, what, mouse); };
await pressed(PIANO, { key: "k60" });
await settled();
check((await f.evaluate(() => document.querySelector(".stage").classList.contains("close"))) && (await f.evaluate(() => globalThis.__starts.length)) === before, "from the whole band a key is too small to be meant: the piano comes closer");
await point("pointerdown", PIANO, { key: "k60" }, mouse);
await sleep(60);
// A grand's key, and the string that it strikes.
check((await held(PIANO)) === "k60,w60", "a mouse press goes down at once", await held(PIANO));
check((await coloured()).hand > 50, "…in violet, on the drawing", JSON.stringify(await coloured()));
await point("pointerup", PIANO, { key: "k60" }, mouse);
await sleep(2500);
const after = await f.evaluate(() => globalThis.__starts.length);
check(after > before, "a pressed key sounds", `${before} → ${after} source starts`);
// While a mouse holds a key down, two fingers come and go: the key is let go of when the mouse is.
// WebKit on a computer lets nobody make up a finger.
if (BROWSER === "chromium") {
  await point("pointerdown", PIANO, { key: "k60" }, mouse);
  await f.evaluate(() => {
    const target = document.querySelector(".stage-picture"), { left, top } = target.getBoundingClientRect(), touches = [1, 2].map((identifier) => new Touch({ identifier, target, clientX: left + 40 * identifier, clientY: top + 20 }));
    target.dispatchEvent(new TouchEvent("touchstart", { touches, targetTouches: touches, changedTouches: touches, bubbles: true, cancelable: true }));
    target.dispatchEvent(new TouchEvent("touchend", { touches: [], targetTouches: [], changedTouches: touches, bubbles: true, cancelable: true }));
  });
  await point("pointerup", PIANO, { key: "k60" }, mouse);
  await sleep(700);
  check((await held(PIANO)) === "", "two fingers strand no key that a mouse holds", await held(PIANO));
}
// Slide along the keys without letting go.
await point("pointerdown", PIANO, { key: "k60" }, mouse);
await point("pointermove", PIANO, { key: "k62" }, mouse);
check((await held(PIANO)) === "k62,w62", "a mouse slides from key to key", await held(PIANO));
await point("pointerup", PIANO, { key: "k62" }, mouse);

// Touch: a tap plays on lift; a finger that moves (a scroll) plays nothing.
const touch = { pointerId: 7, pointerType: "touch" };
await sleep(400);
await point("pointerdown", PIANO, { key: "k62" }, touch);
await sleep(40);
check((await held(PIANO)) === "", "a touch does not press until it lifts");
// Lift and read in one in-page step: a WebKit protocol round trip can take longer than a press shows.
check(await f.evaluate(async (who) => {
  const stage = document.querySelector(".stage"), at = stage.stage.whereIs(who, { key: "k62" });
  stage.querySelector(".stage-picture").dispatchEvent(new PointerEvent("pointerup", { button: 0, isPrimary: true, bubbles: true, clientX: at.x, clientY: at.y, pointerId: 7, pointerType: "touch" }));
  stage.stage.draw();
  return stage.stage.state.players.find((p) => p.id === who).held.includes("k62");
}, PIANO), "a tap presses on lift");
await sleep(2500);
const n0 = await f.evaluate(() => globalThis.__starts.length);
await point("pointerdown", PIANO, { key: "k62" }, { ...touch, pointerId: 8 });
await point("pointermove", PIANO, { key: "k62" }, { ...touch, pointerId: 8, dy: 60 });
await point("pointerup", PIANO, { key: "k62" }, { ...touch, pointerId: 8, dy: 60 });
await sleep(1500);
check((await f.evaluate(() => globalThis.__starts.length)) === n0, "a scroll that starts on a key plays nothing");
await f.click('[data-act="back"]');
await settled();

// Press the cello where it is no string: the close-up opens.
const sizeOf = async (who) => { const { box } = await player(who); return box.bottom - box.top; };
const fromAfar = await sizeOf(CELLO);
await pressed(CELLO, "sound");
await f.waitForFunction(() => document.querySelector(".stage")?.classList.contains("close"), null, { polling: 100, timeout: 5000 }).catch(() => {});
check(await f.evaluate(() => document.querySelector(".stage")?.classList.contains("close")), "pressing an instrument looks closer");
await settled();
const hands = await sizeOf(CELLO);
check(hands > fromAfar * 2, "…and it is larger", `${fromAfar.toFixed(0)} → ${hands.toFixed(0)}`);
await f.click('[data-act="mode"]');
await settled();
const whole = await sizeOf(CELLO);
check(whole < hands * 0.8, "whole frames the entire instrument", `${hands.toFixed(0)} → ${whole.toFixed(0)} tall`);
await f.click('[data-act="in"]');
await settled();
const zin = await player(CELLO);
check(zin.box.bottom - zin.box.top > whole * 1.3, "+ zooms in", `${whole.toFixed(0)} → ${(zin.box.bottom - zin.box.top).toFixed(0)}`);
// A real mouse drag turns wherever it begins, on the paper or on whoever stands beside, and nobody is gone to: neither where it began nor where it ends.
const lefts = async () => (await band()).players.map((p) => p.box.left);
/** Who the title says one is with: first of all, and without the menu in it, which knows every instrument by name. */
const named = () => f.evaluate(() => { const who = document.querySelector(".stage-who").cloneNode(true); who.querySelectorAll("select").forEach((menu) => menu.remove()); return who.textContent.trim(); });
/** A point where nobody is ("paper"), on one of `who`'s own keys ("own"), on somebody else's key ("key") or on somebody else ("other"), with so much room to the right or to the left of it: for the mouse, and so in the whole page. */
const spot = async (who, what, room = 0) => {
  const at = await f.evaluate(([who, what, room]) => {
    const { stage } = document.querySelector(".stage"), b = document.querySelector(".stage-picture").getBoundingClientRect();
    for (let y = 0.88; y > 0.12; y -= 0.02) for (let x = 6; x < b.width - 6; x += 3) {
      const [on, ...beside] = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => stage.whoIsAt(b.left + x + dx, b.top + b.height * y + dy));
      // Not on its very edge: Safari's engine gives a mouse whole pixels.
      if (beside.some((o) => o?.player !== on?.player || o?.key !== on?.key)) continue;
      if (x + room > 8 && x + room < b.width - 8 && (what === "paper" ? !on : on && (what === "own") === (on.player === who) && (what === "other" || on.key))) return { x, y: b.height * y, ...on };
    }
    return null;
  }, [who, what, room]);
  const box = await f.locator(".stage-picture").boundingBox();
  return at && { ...at, x: box.x + at.x, y: box.y + at.y };
};
const heldBy = async () => (await band()).players.flatMap((p) => p.held.map((key) => `${p.id}:${key}`)).join();
for (const beside of [false, true]) {
  const where = beside ? "on a neighbour's key" : "where nobody is";
  let by = 148, from = await spot(CELLO, beside ? "key" : "paper", by);
  if (!from) from = await spot(CELLO, beside ? "key" : "paper", (by = -148));
  check(from, `there is a place ${where} to begin a drag`, JSON.stringify(from));
  if (!from) continue;
  const straight = await lefts();
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by, from.y, { steps: 5 });
  await newPicture();
  const playing = await heldBy();
  await page.mouse.up();
  await settled();
  const aside = await lefts();
  check(Math.max(...aside.map((x, i) => Math.abs(x - straight[i]))) > 60 && !playing, `a drag that begins ${where} looks from another side`, `${aside.map((x, i) => (x - straight[i]).toFixed(0)).join(", ")}; held: ${playing}`);
  check((await named()).startsWith("cello") && (await f.evaluate(() => document.querySelector(".stage").classList.contains("close"))), "…and one is still close to the cello", await named());
}
// A double press on empty paper comes closer, and goes to nobody.
{
  const at = await spot(CELLO, "paper"), size = await sizeOf(CELLO);
  if (at) await page.mouse.dblclick(at.x, at.y);
  await settled();
  check(at && (await named()).startsWith("cello") && (await sizeOf(CELLO)) > size * 1.3, "a double press on paper comes closer, and goes to nobody", `${size.toFixed(0)} → ${(await sizeOf(CELLO)).toFixed(0)}; ${await named()}`);
}
// Along one's own keys, and let go above a neighbour: with the first player who has both in the picture.
{
  const back = async () => { await f.click('[data-act="back"]'); await settled(); };
  let me = "", here = "", own = null, other = null;
  const views = [];
  for (me of ["voice 1", "voice 2", VIOLIN, PIANO]) {
    await back();
    await pressed(me, "sound");
    await settled();
    here = await named();
    for (let i = 0; i < 4 && !(own && other) && here && (await named()) === here; i++) {
      if (i) await f.click('[data-act="out"]');
      await settled();
      [own, other] = [await spot(me, "own"), await spot(me, "other")];
      views.push(`${here.slice(0, 8)}: ${own?.key} and ${other?.player}`);
    }
    if (own && other) break;
  }
  check(own && other, "somebody has a key to slide from, and a neighbour", views.join("; "));
  if (own && other) {
    await page.mouse.move(own.x, own.y);
    await page.mouse.down();
    await newPicture();
    const playing = await heldBy();
    await page.mouse.move(other.x, other.y, { steps: 6 });
    await page.mouse.up();
    await settled();
    check(playing.startsWith(me) && (await named()) === here, "whoever slides off their own keys stays where they are", `${playing}; ${await named()}`);
    // A press that does not move goes to them.
    const next = await spot(me, "other");
    await page.mouse.click(next.x, next.y);
    await settled();
    const there = await named();
    check(there && there !== here, "a press on a neighbour goes to them", there);
  }
  await back();
  await pressed(CELLO, "sound");
  await settled();
  check((await named()).startsWith("cello"), "…and one comes back to the cello", await named());
}
// Join the cello: its voice goes quiet in the playback and shows as your part;
// the computer keyboard plays it, held notes and chords sounding together.
const celloOn = () => f.evaluate(() => [...document.querySelectorAll(".part[data-part]")].find((b) => /cello/i.test(b.textContent))?.getAttribute("aria-pressed"));
check((await celloOn()) === "true", "the cello voice plays before joining");
await f.click('[data-act="join"]');
await sleep(400);
check(await f.evaluate(() => document.querySelector(".stage")?.classList.contains("joined")), "join takes the part");
check((await celloOn()) === "false", "joining mutes that voice in the playback");
let yours = false;
for (let i = 0; i < 40 && !yours; i++) {
  await sleep(150);
  yours = (await player(CELLO)).yours.length > 0;
}
check(yours, "the joined part shows as yours while the band plays");
// Whoever has sat down plays when a finger lands, and lets go when it lifts.
{
  await settled();
  const finger = { pointerId: 9, pointerType: "touch" }, landed = [];
  // Near the nut the strings lie closer together than a finger is wide.
  for (const string of ["s1f2", "s2f4"]) {
    await point("pointerdown", CELLO, { key: string }, finger);
    await sleep(60);
    landed.push(await held(CELLO));
    await point("pointerup", CELLO, { key: string }, finger);
    await sleep(700);
  }
  check(landed[0].includes("s1f2") && landed[1].includes("s2f4") && (await held(CELLO)) === "", "while you play yourself a finger is heard when it lands", `${landed.join(" and ")} / ${await held(CELLO)}`);
}
await sleep(1500); // the part's samples were fetched on join
// A real keyboard: Musical Typing by default, a d g = C E G. Joining has put the focus on the Stage.
check(await f.evaluate(() => document.activeElement === document.querySelector(".stage")), "joining leaves the keyboard on the Stage, not on the word that was pressed");
const celloDown = async () => { await newPicture(); return (await player(CELLO)).held.length; };
const s0 = await f.evaluate(() => globalThis.__starts.length);
for (const k of ["a", "d", "g"]) await page.keyboard.down(k);
await sleep(600);
const s1 = await f.evaluate(() => globalThis.__starts.length);
check(s1 - s0 >= 3, "a three-key chord sounds three notes at once", `${s1 - s0} source starts`);
check((await celloDown()) > 0, "the held notes show on the instrument");
for (const k of ["a", "d", "g"]) await page.keyboard.up(k);
await sleep(200);
check((await celloDown()) === 0, "letting go releases them");
// Let go of a key while Shift is down: the hold is the physical key, so it still releases.
await page.keyboard.down("s");
await page.keyboard.down("Shift");
await page.keyboard.up("s");
await page.keyboard.up("Shift");
await sleep(150);
check((await celloDown()) === 0, "a key let go with Shift down still releases");
// The other layout: two rows (z s x d c … / q 2 w 3 e …).
await f.click('[data-act="keys"]');
await page.keyboard.down("z");
await sleep(150);
check((await celloDown()) > 0, "two rows: z plays");
await page.keyboard.up("z");
await f.click('[data-act="keys"]'); // back to Musical Typing (the choice is remembered)
await f.click('[data-act="join"]');
await sleep(400);
check((await celloOn()) === "true", "leaving gives the voice back");
// The seat is where one is: every way back to the band leaves it, and the part is heard again.
for (const [how, go] of [["the word", () => f.click('[data-act="back"]')], ["minus", async () => { for (let i = 0; i < 14; i++) await f.evaluate(() => document.querySelector('[data-act="out"]').click()); }]]) {
  await f.focus(".stage");
  await page.keyboard.press("4");
  await settled();
  await f.click('[data-act="join"]');
  await settled();
  const sat = (await celloOn()) === "false";
  await go();
  await settled();
  const now = await f.evaluate(() => ({ joined: document.querySelector(".stage").classList.contains("joined"), whole: document.querySelector(".stage").stage.state.whole }));
  check(sat && !now.joined && now.whole && (await celloOn()) === "true", `back to the band by ${how}, and the part is the band's again`, JSON.stringify([sat, now, await celloOn()]));
}
await f.focus(".stage");
await page.keyboard.press("4");
await settled();

// A voice muted before joining is the listener's: leaving keeps it muted.
await f.evaluate(() => [...document.querySelectorAll(".part[data-part]")].find((b) => /cello/i.test(b.textContent)).click());
await sleep(400);
await f.click('[data-act="join"]');
await sleep(300);
await f.click('[data-act="join"]');
await sleep(300);
check((await celloOn()) === "false", "a voice muted before joining stays muted after leaving");
await f.evaluate(() => [...document.querySelectorAll(".part[data-part]")].find((b) => /cello/i.test(b.textContent)).click());
await sleep(300);

// What holds a note, and what lets it go. The band is paused: every start from here on is a note played by hand.
const down = held;
const partOn = (who) => f.evaluate((who) => [...document.querySelectorAll(".part[data-part]")].find((b) => new RegExp(who, "i").test(b.textContent))?.getAttribute("aria-pressed") === "true", who);
const starts = () => f.evaluate(() => globalThis.__starts.length);
const midi = async (...bytes) => { await f.evaluate((bytes) => globalThis.__midi(...bytes), bytes); await sleep(200); };
// The other way in, from the strip under the music: the next letter is played, with no press in between.
{
  await f.click("#play-along");
  await sleep(1500);
  const before = await starts();
  await page.keyboard.down("d");
  await sleep(400);
  check((await starts()) > before, "after Play along the next letter sounds");
  await page.keyboard.up("d");
  await f.click("#play-along");
  await sleep(400);
  check(!(await f.evaluate(() => document.querySelector(".stage")?.classList.contains("joined"))), "Play along pressed again hands the part back");
}
const [ON, OFF, G2, A4] = [0x90, 0x80, 43, 69];
await f.click('[data-act="join"]');
await f.focus(".stage");

for (const other of ["Alt", "Meta"]) { // macOS reports no key let go while Cmd is down, so Cmd itself lets go
  await page.keyboard.down("s");
  await page.keyboard.down(other);
  if (other === "Alt") await page.keyboard.up("s");
  await sleep(100);
  check((await down(CELLO)) === "", `${other} strands no note`);
  await page.keyboard.up(other);
  await page.keyboard.up("s");
}

await page.keyboard.down("a");
const american = await down(CELLO);
await page.keyboard.up("a");
const type = (event) => f.evaluate((event) => document.querySelector(".stage").dispatchEvent(new KeyboardEvent(event, { code: "KeyA", key: "q", bubbles: true })), event);
await type("keydown");
const french = await down(CELLO);
await type("keyup");
check(american !== "" && french === american, "a key plays by where it is, not by what is printed on it", `${american} / ${french}`);

await f.click('[data-act="midi"]');
await f.click('[data-act="midi"]');
await f.focus(".stage");
await sleep(200);
const before2 = await starts();
await midi(ON, G2, 100);
const byMidi = await down(CELLO);
check((await starts()) - before2 === 1, "a MIDI note sounds once, however often midi is pressed", `${(await starts()) - before2} source starts`);
await page.keyboard.down("g");
await page.keyboard.up("g");
check(byMidi !== "" && (await down(CELLO)) === byMidi, "a note held from two places stays down until both let go", `${byMidi} / ${await down(CELLO)}`);
await f.evaluate((bytes) => globalThis.__otherMidi(...bytes), [ON, G2, 100]);
await f.evaluate((bytes) => globalThis.__otherMidi(...bytes), [OFF, G2, 0]);
await sleep(400);
check((await down(CELLO)) === byMidi, "a key held on two MIDI keyboards stays down until both let go", `${byMidi} / ${await down(CELLO)}`);
await page.keyboard.down("d");
const both = await down(CELLO);
await f.focus("#play");
check(both !== byMidi && (await down(CELLO)) === byMidi, "leaving the Stage lets go of its letters, and not of the MIDI keyboard", `${both} / ${await down(CELLO)}`);
await page.keyboard.up("d");
/** Whether two moments of the music, with the same key held, look the same. */
const still = () => f.evaluate(() => {
  const { stage } = document.querySelector(".stage"), c = document.querySelector(".stage-picture"), at = (t) => { stage.draw(t); return [JSON.stringify(stage.state.players.map((p) => p.sounds)), c.toDataURL()]; };
  stage.place({ at: "all", height: 260 });
  // Moments in which the same notes go on. A light that is just going out makes a difference of its own.
  let [same, of] = [0, 0];
  for (let t = 0.4; t < 6; t += 0.13) { const [a, b, d] = [at(t), at(t + 0.05), at(t + 0.1)]; if (a[0] !== b[0] || b[0] !== d[0]) continue; of++; if (a[1] === d[1]) same++; }
  stage.place(null);
  return [same, of];
});
await page.emulateMedia({ reducedMotion: "reduce" });
await sleep(200);
const calm = await still();
await page.emulateMedia({ reducedMotion: null });
await sleep(200);
const alive = await still();
check(calm[0] > 3 && alive[0] === 0, "under reduced motion no bow and no string moves", `${calm[0]} of ${calm[1]} pairs of pictures the same, and ${alive[0]} of ${alive[1]} without it`);
await midi(OFF, G2, 0);
check((await down(CELLO)) === "", "and a MIDI key let go releases it");

await f.focus(".stage");
await page.keyboard.press("3"); // looks at the violin
await f.click('[data-act="join"]');
await sleep(300);
check(!(await partOn("violin")) && (await partOn("cello")), "join on another instrument takes that part and gives the first one back");
await midi(ON, A4, 100);
await f.selectOption("#style-select", "folk");
const drummer = (there) => f.waitForFunction((there) => document.querySelector(".stage").stage.state.players.some((p) => p.id === "drums") === there, there, { timeout: 15000 });
await drummer(true);
await sleep(150);
check((await down(VIOLIN)) !== "", "a note held while the band changes stays down");
await midi(OFF, A4, 0);
await f.selectOption("#style-select", "");
await drummer(false);
await f.click("#stage-toggle");
await sleep(300);
check(await partOn("violin"), "hiding the Stage gives the voice back");
const before3 = await starts();
await midi(ON, A4, 100);
check((await starts()) === before3, "and the MIDI keyboard plays nothing then");
await midi(OFF, A4, 0);
await f.click("#stage-toggle");

await f.focus(".stage");
await page.keyboard.press("5"); // the piano: its keys carry letters
await f.click('[data-act="join"]');
await sleep(300);
const { letters } = await player(PIANO);
check(letters.startsWith("QZSED"), "the keys carry the letters of the listener's own keyboard", letters);
await f.click('[data-act="join"]');

await f.focus('[data-act="back"]');
await page.keyboard.press("Enter");
await sleep(500);
check(await f.evaluate(() => !document.querySelector(".stage")?.classList.contains("close")), "…and it steps back to the band");
check(await f.evaluate(() => document.activeElement?.classList.contains("stage")), "and leaves the keyboard on the Stage");

// The arrows reach everybody, however many there are.
{
  const met = new Set();
  for (let i = 0; i < 5; i++) { await page.keyboard.press("ArrowRight"); met.add(await f.evaluate(() => document.querySelector(".stage.close .stage-name")?.dataset.who)); }
  check(met.size === 5 && !met.has(undefined), "the arrow keys go from one player to the next, to all of them", [...met].join(", "));
  await page.keyboard.press("Escape");
  await settled();
}

// The way in and the way out, in any order: whoever was pressed, wherever it was zoomed, dragged and resized to,
// every way out ends at the whole band, in the middle and uncut.
const whereabouts = () => f.evaluate(() => {
  const panel = document.querySelector(".stage-picture").getBoundingClientRect(), { players, whole } = document.querySelector(".stage").stage.state, all = players.map((p) => p.box);
  // They have just taken other seats, and there is no picture of that yet.
  if (all.some((box) => !box)) return { whole: false };
  const [l, t, r, b] = [Math.min(...all.map((a) => a.left)), Math.min(...all.map((a) => a.top)), Math.max(...all.map((a) => a.right)), Math.max(...all.map((a) => a.bottom))];
  const cut = Math.max(panel.left - l, panel.top - t, r - panel.right, b - panel.bottom);
  const off = Math.max(Math.abs((l + r) / 2 - (panel.left + panel.right) / 2) / panel.width, Math.abs((t + b) / 2 - (panel.top + panel.bottom) / 2) / panel.height);
  const filled = Math.max((r - l) / panel.width, (b - t) / panel.height);
  const shown = ["back", "out"].filter((act) => !document.querySelector(`[data-act="${act}"]`).hidden).join();
  return { whole, cut: Math.round(cut), off: Number(off.toFixed(3)), filled: Number(filled.toFixed(2)), close: document.querySelector(".stage").classList.contains("close"), shown };
});
const isWhole = (w) => w.whole && w.cut <= 0 && w.off < 0.04 && w.filled > 0.85 && !w.close && w.shown === "out";
let walk = 20261223;
const dice = (n) => { walk = (Math.imul(walk, 1103515245) + 12345) >>> 0; return (walk >>> 8) % n; };
const wheel = (deltaY, x, y) => f.evaluate(([deltaY, x, y]) => {
  const svg = document.querySelector(".stage-picture"), b = svg.getBoundingClientRect();
  svg.dispatchEvent(new WheelEvent("wheel", { deltaY, ctrlKey: true, clientX: b.x + (b.width * x) / 10, clientY: b.y + (b.height * y) / 10, bubbles: true, cancelable: true }));
}, [deltaY, x, y]);
// Whatever lies over it just then, these presses go to the word itself.
const word = (act) => f.evaluate((act) => { const b = document.querySelector(`[data-act="${act}"]`); if (!b.hidden) b.click(); }, act);
const WAYS_IN = {
  press: async () => { await f.focus(".stage"); await page.keyboard.press(String(1 + dice(5))); },
  nearer: () => word("in"),
  further: () => word("out"),
  whole: () => word("mode"),
  wheel: async () => { const by = dice(2) ? -40 : 30, x = dice(11), y = dice(11); for (let i = 0; i < 4; i++) await wheel(by, x, y); },
  drag: async () => {
    const b = await f.locator(".stage-picture").boundingBox();
    await f.evaluate(([dx, dy]) => {
      const svg = document.querySelector(".stage-picture"), b = svg.getBoundingClientRect(), at = (k) => ({ pointerId: 5, pointerType: "mouse", button: 0, clientX: b.x + dx * k, clientY: b.y + dy * k, bubbles: true });
      svg.dispatchEvent(new PointerEvent("pointerdown", at(0)));
      for (const k of [0.3, 0.6, 1]) svg.dispatchEvent(new PointerEvent("pointermove", at(k)));
      svg.dispatchEvent(new PointerEvent("pointerup", at(1)));
    }, [(dice(3) - 1) * b.width, (dice(3) - 1) * b.height]);
  },
  resize: () => page.setViewportSize({ width: [1100, 900, 1500][dice(3)], height: [1100, 760][dice(2)] }),
};
const WAYS_OUT = {
  "−": async () => { for (let i = 0; i < 14; i++) await word("out"); },
  "the wheel": async () => { for (let i = 0; i < 30; i++) await wheel(30, dice(11), dice(11)); },
  Escape: async () => { await f.focus(".stage"); await page.keyboard.press("Escape"); },
  "back to the band": () => word("back"),
};
const lost = [];
let first = await whereabouts();
if (!isWhole(first)) lost.push(`before: ${JSON.stringify(first)}`);
for (let round = 0; round < 24; round++) {
  const did = [];
  for (let i = 1 + dice(6); i > 0; i--) { const act = chosen(Object.keys(WAYS_IN)); did.push(act); await WAYS_IN[act](); if (dice(2)) await sleep(dice(300)); }
  const out = Object.keys(WAYS_OUT)[round % 4];
  await WAYS_OUT[out]();
  // The way back takes 380 ms of pictures, and a loaded machine draws few of them.
  let w = await whereabouts();
  for (let i = 0; i < 50 && !isWhole(w); i++) { await sleep(100); w = await whereabouts(); }
  if (!isWhole(w)) lost.push(`${did.join(" ")} → ${out}: ${JSON.stringify(w)}`);
}
function chosen(list) { return list[dice(list.length)]; }
check(!lost.length, "whatever was pressed, zoomed, dragged and resized, every way out ends at the whole band", lost.slice(0, 4).join("; ") || "24 walks");
// Up to somebody and back before there has been a picture: close up the Stage is taller, and nobody may be left with that.
{
  await page.setViewportSize({ width: 1100, height: 1100 });
  await sleep(1000);
  await settled();
  const small = [];
  for (const who of ["1", "3", "5"]) {
    await f.evaluate((key) => {
      const word = (act) => { const b = document.querySelector(`[data-act="${act}"]`); if (!b.hidden) b.click(); };
      word("in");
      document.querySelector(".stage").dispatchEvent(new KeyboardEvent("keydown", { key, code: `Digit${key}`, bubbles: true, cancelable: true }));
      for (let i = 0; i < 14; i++) word("out");
    }, who);
    // Before the next picture the last one is still there, and that was right.
    await settled();
    let w = await whereabouts();
    for (let i = 0; i < 50 && !isWhole(w); i++) { await sleep(100); w = await whereabouts(); }
    if (!isWhole(w)) small.push(`${who}: ${JSON.stringify(w)}`);
  }
  check(!small.length, "…also when somebody goes up to a player and back faster than it is drawn", small.join("; "));
}
await page.setViewportSize({ width: 1100, height: 1100 });

// What is written on a dot can be read, whatever the dot stands for, and by day and night.
const faint = await f.evaluate(() => {
  const ink = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true }), probe = document.querySelector(".stage").appendChild(document.createElement("i"));
  const light = (paint) => {
    probe.style.color = paint;
    ink.fillStyle = getComputedStyle(probe).color;
    ink.fillRect(0, 0, 1, 1);
    const [r, g, b] = [...ink.getImageData(0, 0, 1, 1).data].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
  };
  const root = document.documentElement, theme = root.dataset.theme, found = [];
  for (const dress of ["light", "dark"]) for (const dot of ["--sound", "--bloom", "--ink"]) {
    root.dataset.theme = dress;
    const [a, b] = [light("var(--ground)"), light(`var(${dot})`)].sort((x, y) => y - x);
    if (a / b < 3) found.push(`${dress} ${dot}: ${(a / b).toFixed(1)}`);
  }
  probe.remove();
  if (theme) root.dataset.theme = theme;
  else delete root.dataset.theme;
  return found;
});
check(!faint.length, "what is written on a dot can be read", faint.join("; "));

// Whatever is pressed: four strings, a piano on two staves, one whole note to a bar in every voice, playing on
// while parts are joined, left, muted, written in and struck out, and the instrument and the band change.
const VOICES = [["A", "Vln I", "[eb]4"], ["B", "Vln II", "c4"], ["C", "Vla", "E4"], ["D", "Cello", "D,4"], ["R", "Keys RH", "g4"], ["L", "Keys LH", "G4"]];
const tuneOf = (ids) => `X:1\nT:Whatever is pressed\nM:4/4\nL:1/4\nQ:1/4=120\nK:C\n${VOICES.filter(([id]) => ids.includes(id)).map(([id, name, bar], i) =>
  `V:${id} name="${name}"\n${Array.from({ length: 90 }, (_, k) => `${i === 0 && k === 0 ? '"C"' : ""}${bar.replace("[eb]", k % 2 ? "f" : "e")}|`).join("")}]`).join("\n")}\n`;
let voices = "ABCDRL", place = null;
const writtenRow = async () => (await row()).split(" ").filter((id) => id.length === 1);
const load = async (title) => {
  await page.fill("#args", JSON.stringify({ abcNotation: tuneOf(voices), title, autoplay: false }));
  await page.click("#send");
  await f.waitForFunction((title) => document.querySelector("#piece-title").textContent === title && !document.querySelector("#transport").hidden, title, { timeout: 30000 });
};
const shown = (n) => f.waitForFunction((n) => [...document.querySelectorAll(".part[data-part]")].filter((b) => b.dataset.part.startsWith("voice ")).length === n, n, { timeout: 30000 });
await load("Whatever is pressed");
await shown(voices.length);

// Nothing is lit until the piece has been heard, wherever it is, and then it stays lit when it is paused.
const shows = async (where = f) => {
  const { players } = await band(where), { sound, hand } = await coloured(where);
  return [players.reduce((n, p) => n + p.sounds.length + p.yours.length + p.next.length, 0) + (sound + hand > 30 ? 1 : 0), await where.evaluate(() => document.querySelector(".stage").dataset.state)];
};
/** What the Stage shows once it has had time to change its mind. */
const rests = async (where) => { await sleep(500); return shows(where); };
const seekTo = (part) => f.evaluate((part) => {
  const seek = document.getElementById("seek");
  seek.value = String(Number(seek.max) * part);
  for (const type of ["input", "change"]) seek.dispatchEvent(new Event(type, { bubbles: true }));
}, part);
const dark = (now) => now[0] === 0 && now[1] === "ready";
const stands = (now) => now[0] > 0 && now[1] === "paused";
const playABit = async () => { await f.click("#play"); await waitPlaying(); await sleep(1300); await f.click("#play"); };
let now = await rests();
check(dark(now), "a piece nobody has played lights nothing", now.join(", "));
await seekTo(0.3);
now = await rests();
check(dark(now), "…nor when it is looked at further on", now.join(", "));
await playABit();
now = await rests();
check(stands(now), "paused, it shows where the fingers are", now.join(", "));
await seekTo(0);
now = await rests();
check(dark(now), "back at the beginning, nothing is lit", now.join(", "));
await seekTo(0.3);
await load("Another piece");
await seekTo(0.3);
now = await rests();
check(dark(now), "another piece has not been played yet", now.join(", "));
await f.click("#stage-toggle");
await playABit();
await f.click("#stage-toggle");
now = await rests();
check(stands(now), "a piece that was played while the Stage was hidden has been heard", now.join(", "));
await seekTo(0);

await f.click("#play");
await waitPlaying(15000);
{
  // Beside a band the large ones stand in a row of their own.
  const written = await writtenRow();
  check(written.length === 5 && written.includes("R") && written.filter((id) => id !== "R").join("") === "ABCD", "a quartet is four players, and a piano on two staves is one", await row());
}

await f.click("#edit");
const write = async (ids) => { voices = ids; await f.fill("#abc-editor", tuneOf(ids)); await shown(ids.length); };

// Whoever joined a part keeps it when it is given another instrument.
await write("ABCD");
await f.focus(".stage");
await page.keyboard.press("1");
await f.click('[data-act="join"]');
const drawn = async () => (await player("voice A")).figure;
const violin = await drawn();
await midi(ON, A4, 100);
const onViolin = await down("voice A");
await f.selectOption("#instrument-select", "Cello");
for (let t = 0; t < 100 && (await drawn()) === violin; t++) await sleep(100);
const cello = await drawn();
check(violin === "violin" && /^cello:/.test(cello) && !(await partOn("Vln I$")) && (await f.evaluate(() => document.querySelector(".stage").classList.contains("joined"))), "another instrument is another drawing, and the part is still yours", `${violin} / ${cello}`);
check(onViolin !== "" && (await down("voice A")) === "", "…and a note held on the old one is let go", `${onViolin} / ${await down("voice A")}`);
await midi(OFF, A4, 0);
await f.waitForFunction(() => document.querySelector(".stage").stage.state.players.some((p) => p.next.length), null, { polling: 50, timeout: 8000 }).then(() => check(true, "close up, the next note is shown a beat ahead"), () => check(false, "close up, the next note is shown a beat ahead"));
await f.focus(".stage");
await page.keyboard.press("Escape");

/** The middle of a bar, when every voice has one long note: what is lit, what is let through to the ear, and what the buttons say. */
const look = () => f.evaluate(() => {
  const bar = (Number(document.getElementById("seek").value) / 2) % 1;
  if (bar < 0.3 || bar > 0.7) return null;
  const notes = (keys) => new Set(keys.filter((k) => /^(k\d|s\d+f|blow)/.test(k))).size;
  const { players } = document.querySelector(".stage").stage.state;
  // A new band is nowhere until its first picture, and that waits while the last one is rested from.
  if (players.some((p) => !p.box)) return null;
  const figures = players.filter((p) => p.id.startsWith("voice "))
    .map((p) => ({ id: p.id.slice(6), x: p.box.left + p.box.right, on: notes(p.sounds), yours: notes(p.yours) })).sort((a, b) => a.x - b.x);
  let heard = 0, unheard = 0;
  const seats = [];
  for (const { node, from, to } of globalThis.__sources) {
    const now = node.context.currentTime;
    if (from > now || to <= now || to - from < 1.6) continue; // the band's notes are shorter
    let level = null, at = node;
    while (at && !(at instanceof StereoPannerNode)) [level, at] = [at, at.__to];
    if (!at) continue;
    const loud = level.gain.value > 0.5;
    if (loud) heard++;
    else unheard++;
    seats.push({ pan: at.pan.value, loud });
  }
  return {
    figures, heard, unheard, seats: seats.sort((a, b) => a.pan - b.pan).map((s) => s.loud),
    pressed: Object.fromEntries([...document.querySelectorAll(".part[data-part]")].map((b) => [b.textContent, b.getAttribute("aria-pressed") === "true"])),
    joined: document.querySelector(".stage").classList.contains("joined"),
  };
});
/** Whether the drawing is red where a player's key is. */
const redAt = (who, key) => f.evaluate(([who, key]) => {
  const c = document.querySelector(".stage-picture"), at = document.querySelector(".stage").stage.whereIs(who, { key }), box = c.getBoundingClientRect(), k = c.width / box.width;
  if (!at) return false;
  const [x, y, r] = [(at.x - box.left) * k, (at.y - box.top) * k, 3 * k], d = c.getContext("2d").getImageData(x - r, y - r, 2 * r, 2 * r).data;
  let red = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] - d[i + 1] > 40 && d[i] - d[i + 2] > 40) red++;
  return red > d.length / 4 / 3;
}, [who, key]);
const mutedByHand = new Set();
/** Whose notes a figure shows: one voice's, or both hands' while one keyboard has both. */
const stavesOf = (figure, now) => (figure.id === "R" && voices.includes("L") && !now.figures.some((g) => g.id === "L") ? ["R", "L"] : [figure.id]);
/** What is wrong with what is on the screen, if anything. */
const wrong = (now) => {
  const ids = now.figures.map((g) => g.id);
  if (now.joined !== (place !== null)) return `joined: ${now.joined}`;
  let [on, yours] = [0, 0];
  for (const g of now.figures) {
    const staves = stavesOf(g, now);
    const quiet = staves.filter((v) => mutedByHand.has(v) || g.id === place);
    // Who is silenced shows nothing; what you have taken over shows what there is to play.
    const mine = g.id === place ? staves.length : 0;
    if (g.on !== staves.length - quiet.length || g.yours !== mine) return `${g.id} shows ${g.on} heard and ${g.yours} of yours, of ${staves.join("+")} with ${quiet.join("+") || "none"} quiet`;
    for (const v of staves) if (now.pressed[VOICES.find(([id]) => id === v)[1]] === quiet.includes(v)) return `the button of ${v}`;
    on += g.on;
    yours += quiet.length;
  }
  if (on !== now.heard || yours !== now.unheard) return `${on} lit and ${now.heard} heard, ${yours} silent and ${now.unheard} unheard`;
  if (ids.every((id) => "ABCD".includes(id)) && String(now.figures.map((g) => g.on > 0)) !== String(now.seats)) return `lit from left to right: ${now.figures.map((g) => g.on)}; heard: ${now.seats}`;
  return null;
};
/** Right by the middle of a bar soon after, and then for as long as anybody looks. */
const right = async () => {
  let why = "never the middle of a bar with everybody drawn", good = 0;
  for (let end = Date.now() + 12000; Date.now() < end; await sleep(40)) {
    const now = await look();
    if (!now) continue;
    why = wrong(now);
    if (why) good = 0;
    else if (++good === 4) return null;
  }
  return why;
};
/** The next middle of a bar. */
const soon = async () => { for (let t = 0; t < 200; t++, await sleep(40)) { const now = await look(); if (now) return now; } throw new Error("the music stands still"); };
const nameOf = (id) => VOICES.find(([v]) => v === id)[1];
const DO = {
  async join(id) {
    await f.focus(".stage");
    if (await f.isVisible('[data-act="back"]')) await f.click('[data-act="back"]');
    const labels = (await f.getAttribute(".stage-picture", "aria-label")).replace("The band: ", "").split(", ");
    await f.focus(".stage");
    await page.keyboard.press(String(1 + labels.findIndex((label) => label === nameOf(id) || (id === "R" && label === "Keys"))));
    await f.click('[data-act="join"]');
    place = id;
  },
  async leave() {
    await f.focus(".stage");
    await page.keyboard.press("Escape");
    place = null;
  },
  async mute(id) {
    // The names go up the page with the music, which may move between a press and its release.
    await f.locator(PART, { hasText: new RegExp(`^${nameOf(id)}$`) }).evaluate((name) => name.click());
    if (!mutedByHand.delete(id)) mutedByHand.add(id);
  },
  /** The first voice's, whoever is looked at. */
  async instrument(name) {
    // Not by the word that leads back to the band: whoever sits somewhere would leave the seat by it.
    await f.evaluate((name) => {
      const menu = (globalThis.__menu ??= document.querySelector("#instrument-select")), option = [...menu.options].find((o) => o.value === name || o.label === name);
      menu.value = option.value;
      menu.dispatchEvent(new Event("change", { bubbles: true }));
    }, name);
  },
  band: (style) => f.selectOption("#style-select", style),
  edit: write,
};
let seed = Number(process.env.SEED ?? 20261223);
const pick = (from) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return from[Math.floor((seed / 2 ** 31) * from.length)]; };
/** Something that can be done now. */
const anything = async () => {
  const mine = place ? stavesOf({ id: place }, await soon()) : [];
  const what = pick(["join", "join", "leave", "mute", "mute", "instrument", "band", "edit", "edit"]);
  if (what === "join") return [what, pick((await writtenRow()).filter((id) => id !== place))];
  if (what === "mute") return [what, pick([...voices].filter((v) => !mine.includes(v)))];
  if (what === "instrument") return [what, pick(["Flute", "Violin", "Acoustic Grand Piano"])];
  if (what === "band") return [what, pick(["folk", ""])];
  if (what === "leave") return [what];
  const v = pick([..."ABCDL"]);
  return [what, VOICES.map(([id]) => id).filter((id) => voices.includes(id) !== (id === v)).join("")];
};
// First what chance would seldom bring: hands that leave a piano somebody has joined, come back to it, and part.
await f.evaluate(() => { globalThis.__menu = document.querySelector("#instrument-select"); });
const FIRST = [["instrument", "Acoustic Grand Piano"], ["join", "R"], ["edit", "ABCDR"], ["edit", "ABCDRL"], ["instrument", "Violin"], ["mute", "L"], ["instrument", "Acoustic Grand Piano"], ["leave"], ["mute", "L"],
  ["instrument", "Violin"], ["join", "L"], ["instrument", "Acoustic Grand Piano"]];
await write("ABCDRL");
let fault = await right();
// The band is drawn by the thread that lays out the notes, and a browser without a graphics chip takes long for it.
const went = await f.evaluate(() => new Promise((done) => {
  const at = () => Number(document.getElementById("seek").value), from = at(), began = performance.now();
  setTimeout(() => done((at() - from) / ((performance.now() - began) / 1000)), 8000);
}));
check(went > 0.9, "the music does not wait for the drawing", `${went.toFixed(2)} seconds of it in a second`);
const did = [], happened = {};
const saw = (what) => { happened[what] = (happened[what] ?? 0) + 1; };
for (let i = 0; i < 36 && !fault; i++) {
  const [what, how] = FIRST[i] ?? (await anything());
  if (how === undefined ? !place : what === "edit" && how.length < 2) continue;
  const hands = place && stavesOf({ id: place }, await soon()).length;
  saw(place ? `${what} while joined` : what);
  await DO[what](how);
  did.push([what, how].join(" "));
  // Whoever's place it was may have gone, or become somebody's left hand, once the new arrangement is here.
  if (place && what !== "join") {
    await sleep(250);
    const now = await soon();
    if (!now.figures.some((g) => g.id === place)) { place = null; saw("whose place it was goes"); }
    else if (stavesOf({ id: place }, now).length !== hands) saw("a hand comes or goes");
  }
  fault = await right();
}
check(!fault, `what is lit is what is heard, after each of ${did.length} changes`, `${fault}\n  after ${did.slice(-8).join(", ")}`);
check(did.length > 25 && happened["a hand comes or goes"] > 3 && happened["whose place it was goes"] > 0, "…and the changes were these", Object.entries(happened).map(([what, n]) => `${what} ${n}`).join(", "));

// The highest key of a grand lies in the shadow of its cheek. It sounds like any other, and is as red.
await page.fill("#args", JSON.stringify({ title: "In the shade", autoplay: false, abcNotation: `X:1\nT:In the shade\nM:4/4\nL:1/1\nQ:1/4=120\nK:C\nV:1 name="Piano"\n%%MIDI program 0\n${"[c''''C]|".repeat(40)}\n` }));
await page.click("#send");
await f.waitForFunction(() => document.querySelector("#piece-title").textContent === "In the shade" && document.querySelector(".stage").stage.state.players.length === 1, null, { timeout: 30000 });
await f.click("#play");
await waitPlaying();
await f.focus(".stage");
await page.keyboard.press("Escape");
await page.keyboard.press("1");
await sleep(2500);
{
  const red = { k108: false, k60: false };
  for (let i = 0; i < 40 && !(red.k108 && red.k60); i++, await sleep(100)) for (const key of ["k108", "k60"]) red[key] ||= await redAt("voice 1", key);
  check(red.k60, "a key that sounds is red", JSON.stringify(red));
  check(red.k108, "…in the shade too", JSON.stringify(red));
}

// The home page has the same Stage, and a Stop that goes back to the beginning.
const home = await browser.newPage({ viewport: { width: 1200, height: 900 } });
home.on("pageerror", (e) => errors.push(String(e)));
await home.goto(new URL("widgets/home.html", HARNESS).href);
await drawnIn(home);
// With a graphics chip and without one it is the same drawing. Where there is none, WebGL does it here all the same.
{
  const inked = (page) => page.evaluate(() => {
    const c = document.querySelector(".stage-picture"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128 && d[i] + d[i + 1] + d[i + 2] < 300) n++;
    return n / (c.width * c.height);
  });
  const by = [];
  for (const init of [
    () => { const { getParameter } = WebGL2RenderingContext.prototype; WebGL2RenderingContext.prototype.getParameter = function (what) { const is = getParameter.call(this, what); return typeof is === "string" ? "a chip" : is; }; },
    () => { HTMLCanvasElement.prototype.getContext = ((get) => function (kind, ...rest) { return kind === "webgl2" ? null : get.call(this, kind, ...rest); })(HTMLCanvasElement.prototype.getContext); },
  ]) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.addInitScript(init);
    await page.goto(new URL("widgets/home.html", HARNESS).href);
    await drawnIn(page);
    await sleep(1000);
    by.push(await inked(page));
    await page.close();
  }
  check(by[0] > 0.01 && Math.abs(by[0] / by[1] - 1) < 0.25, "with WebGL and without, it is the same drawing", by.map((x) => `${(x * 100).toFixed(1)} % ink`).join(" and "));
}
// A machine without a chip that needs 400 ms for every picture: they come as they come, everybody in them plays on, and the page has its thread to itself.
{
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = ((get) => function (kind, ...rest) { return kind === "webgl2" ? null : get.call(this, kind, ...rest); })(HTMLCanvasElement.prototype.getContext);
    window.Worker = class extends Worker { postMessage(...a) { if (a[0]?.asked) { window.__asked = (window.__asked ?? 0) + 1; setTimeout(() => super.postMessage(...a), window.__slow ?? 0); } else super.postMessage(...a); } };
  });
  await page.goto(new URL("widgets/home.html", HARNESS).href);
  await drawnIn(page);
  await sleep(500);
  const seen = () => page.evaluate(() => {
    const c = document.querySelector(".stage-picture"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let red = 0, drawn = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) { drawn++; if (d[i] - d[i + 2] > 90) red++; }
    const { pictures, players } = document.querySelector(".stage").stage.state;
    return { red, drawn, pictures, lit: players.filter((p) => p.sounds.length).length, playing: document.querySelector(".stage").dataset.state === "playing", asked: window.__asked };
  });
  const before = await seen();
  await page.evaluate(() => { window.__slow = 400; });
  await page.click(".line .play");
  await page.waitForFunction(() => document.querySelector(".stage").dataset.state === "playing", null, { timeout: 20000 });
  const looks = [];
  for (let i = 0; i < 12; i++) { await sleep(500); looks.push(await seen()); }
  const last = looks.at(-1);
  check(last.playing && last.asked > 5 && last.pictures - looks[0].pictures >= 5 && looks.filter((l) => l.lit > 0 && l.red > before.red + 20).length >= 6, "where every picture takes long there are fewer of them, and who plays is lit", JSON.stringify([before, looks[0], last]));
  // Whoever goes to somebody gets there.
  const who = await page.evaluate(() => { const { stage } = document.querySelector(".stage"), [{ id, box }] = stage.state.players; return { ...stage.whereIs(id, "sound"), wide: box.right - box.left }; });
  await page.mouse.click(who.x, who.y);
  await sleep(4000);
  const wide = await page.evaluate(() => { const { left, right } = document.querySelector(".stage").stage.state.players[0].box; return right - left; });
  check(wide > who.wide * 1.3 && (await seen()).playing, "…and whoever goes to one of them gets there", JSON.stringify([who.wide, wide]));
  await page.focus(".stage");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 500, height: 900 });
  await page.emulateMedia({ colorScheme: "dark" });
  await sleep(4000);
  const anew = await seen();
  check(anew.playing && anew.drawn > 5000, "…also in another shape and other colours", JSON.stringify(anew));
  await page.close();
}
now = await rests(home);
check(dark(now), "the home page lights nothing before Play", now.join(", "));
await home.click(".line .play");
check(await home.waitForFunction(() => document.querySelector(".stage").stage.state.players.some((p) => p.sounds.length), null, { timeout: 20000 }).then(() => true, () => false), "…lights what it plays");
await home.click(".line .play");
now = await rests(home);
check(dark(now), "…and nothing after Stop", now.join(", "));
// At rest it sleeps.
{
  const awake = await home.evaluate(async () => {
    const { setTimeout: timer, requestAnimationFrame: frame } = window, wait = (ms) => new Promise((done) => timer(done, ms));
    await wait(23000);
    let n = 0;
    window.setTimeout = (...a) => (n++, timer(...a));
    window.requestAnimationFrame = (f) => (n++, frame.call(window, f));
    await wait(2000);
    [window.setTimeout, window.requestAnimationFrame] = [timer, frame];
    return n;
  });
  check(awake === 0, "nothing runs while nothing moves", `${awake} in two seconds`);
}
if (BROWSER === "chromium") {
  // Somebody has the browser use a few colours of their own: what sounds still has one.
  const few = await browser.newPage({ viewport: { width: 1200, height: 900 }, forcedColors: "active" });
  few.on("pageerror", (e) => errors.push(String(e)));
  await few.goto(new URL("widgets/home.html", HARNESS).href);
  await drawnIn(few);
  const colour = () => few.evaluate(() => {
    const c = document.querySelector(".stage-picture"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 60) n++;
    return n;
  });
  const before = await colour();
  await few.click(".line .play");
  let after = 0;
  for (let i = 0; i < 100 && after < 100; i++, await sleep(150)) after = Math.max(after, await colour());
  check(before < 20 && after >= 100, "in forced colours what sounds has a colour of its own", `${before} dots before Play, ${after} after`);
  await few.close();
}
await home.close();

// Two fingers on the Stage, by the browser itself: they bring the band closer, and the page stays as large as it is.
if (BROWSER === "chromium") {
  const phone = await browser.newPage({ viewport: { width: 390, height: 700 }, isMobile: true, hasTouch: true });
  const touch = await phone.context().newCDPSession(phone);
  const pinched = async (without) => {
    await phone.goto(new URL("widgets/home.html", HARNESS).href);
    await drawnIn(phone);
    if (without) await phone.evaluate(() => {
      for (const type of ["touchstart", "touchmove"]) window.addEventListener(type, (e) => e.stopImmediatePropagation(), { capture: true });
      document.querySelector(".stage-picture").style.touchAction = "manipulation";
    });
    const drawing = phone.locator(".stage-picture").first();
    await drawing.scrollIntoViewIfNeeded();
    const b = await drawing.boundingBox();
    await touch.send("Input.synthesizePinchGesture", { x: b.x + b.width / 2, y: b.y + b.height / 2, scaleFactor: 2, gestureSourceType: "touch" });
    return phone.evaluate(() => ({ page: Number(visualViewport.scale.toFixed(2)), nearer: !document.querySelector(".stage").stage.state.whole }));
  };
  const [now, without] = [await pinched(false), await pinched(true)];
  // Chromium without a screen of its own enlarges no page under Linux: there is nothing to keep it from.
  check(now.page === 1 && now.nearer && (without.page > 1.5 || process.platform === "linux"), "a pinch on the Stage brings the band closer and does not enlarge the page", `${JSON.stringify(now)}, and ${JSON.stringify(without)} without the Stage's own hands`);
  await phone.close();
}

// What is lit is yours to play, on a phone and with a finger too: a violin's stop, a guitar's, and the red string of a cello, whose stop is above the picture.
{
  const phone = await browser.newPage({ viewport: { width: 1300, height: 1100 }, hasTouch: true });
  phone.on("pageerror", (e) => errors.push(String(e)));
  await phone.addInitScript(STARTS);
  const show = async (args) => {
    const { widget } = await loadHarness(phone, HARNESS, { preset: "abc-basic", frameMatch: "mcp-app", args });
    await widget.waitForFunction(() => document.querySelector(".stage")?.stage?.state.players.length, null, { timeout: 20000 });
    await phone.addStyleTag({ content: "#widget-frame { width: 390px !important; }" });
    // Out of sight it sleeps.
    await widget.locator(".stage-picture").scrollIntoViewIfNeeded();
    await drawnIn(widget);
    return widget;
  };
  const at = (w, what) => w.evaluate((what) => {
    const { stage } = document.querySelector(".stage"), [player] = stage.state.players;
    if (what !== "string") return stage.whereIs(player.id, what === "stop" ? { key: player.sounds.find((key) => /^s\d+f/.test(key)) } : what);
    const { left, top, width, height } = document.querySelector(".stage-picture").getBoundingClientRect(), string = player.sounds.find((key) => /^s\d+$/.test(key));
    for (let y = top + height * 0.1; y < top + height; y += 8) {
      const on = Array.from({ length: Math.floor(width) }, (_, k) => left + k).filter((x) => stage.whoIsAt(x, y)?.key === string);
      if (on.length) return { x: on[on.length >> 1], y };
    }
    return null;
  }, what);
  // A violin's strings are six pixels apart here: the frame's own border counts.
  const tap = async (w, where) => { const [x, y] = await (await w.frameElement()).evaluate((frame) => { const { left, top } = frame.getBoundingClientRect(); return [left + frame.clientLeft, top + frame.clientTop]; }); await phone.touchscreen.tap(x + where.x, y + where.y); };
  const heard = [];
  for (const [who, program, note, what] of [["violin", 40, "A", "stop"], ["guitar", 24, "C", "stop"], ["cello", 42, "C,", "string"]]) {
    const w = await show({ title: who, autoplay: false, abcNotation: `X:1\nT:${who}\nM:none\nL:1/4\nQ:1/4=3\nK:C\nV:1\n%%MIDI program ${program}\n${note}|\nV:2\n%%MIDI program 0\nz|\n` });
    await w.click("#play");
    await w.waitForFunction(() => document.querySelector(".stage").stage.state.players[0].sounds.length, null, { timeout: 20000 });
    // Paused it stands on its note. While it plays, whoever bows sways with it.
    await sleep(500);
    await w.click("#play");
    await w.focus(".stage");
    await phone.keyboard.press("1");
    await w.waitForFunction(() => { const { arrived, whole } = document.querySelector(".stage").stage.state; return arrived && !whole; }, null, { timeout: 10000 });
    await sleep(800);
    const red = await at(w, what), before = await w.evaluate(() => { globalThis.__down = []; const look = () => { const { stage } = document.querySelector(".stage"); globalThis.__down.push(...stage.state.players[0].held); requestAnimationFrame(look); }; look(); return globalThis.__starts.length; });
    if (red) await tap(w, red);
    await sleep(1200);
    heard.push([who, ...(await w.evaluate(([before]) => { const { sounds } = document.querySelector(".stage").stage.state.players[0]; return [globalThis.__starts.length - before, sounds.every((key) => globalThis.__down.includes(key))]; }, [before]))]);
  }
  check(heard.every(([, starts, itself]) => starts === 1 && itself), "a finger on what is lit plays it, on a violin, a guitar and a cello's red string", JSON.stringify(heard));

  // Played to its end a piece is over: what sounded last goes out, and nothing stays red.
  const w = await show({ title: "Over", autoplay: false, abcNotation: "X:1\nT:Over\nM:4/4\nL:1/4\nQ:1/4=240\nK:C\nV:1\n%%MIDI program 40\nE G c2|\nV:2\n%%MIDI program 0\n[C,E,G,]4|\n" });
  await w.click("#play");
  await w.waitForFunction(() => document.querySelector(".stage").stage.state.players.every((p) => p.sounds.length), null, { timeout: 20000 });
  await w.waitForFunction(() => document.getElementById("play").dataset.playing !== "true", null, { timeout: 20000 });
  await sleep(1500);
  const [lit, { sound: red }] = [await w.evaluate(() => document.querySelector(".stage").stage.state.players.flatMap((p) => p.sounds)), await coloured(w)];
  check(!lit.length && red < 30, "a piece that has come to its end leaves nothing red", JSON.stringify([lit, red]));
  await phone.close();
}

check(errors.length === 0, "no page errors", errors.join(" | "));
await browser.close();
