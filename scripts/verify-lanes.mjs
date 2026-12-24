// The lanes under the code, in the real editor of the real player:
//   - each stands under the lines that play it, and lights when they sound;
//   - they disturb nothing: the same random keys go into the player and into a
//     bare Strudel editor beside it, and text, caret and selection must agree
//     after every one; so must typing, pasting and cutting over a selection
//     with lanes in it, and undo; the mouse; and what is copied;
//   - they stay under their lines while somebody types;
//   - a name in the margin silences its part, in the code and in the ear;
//   - other code put in while it plays leaves the caret where it was.
//
//   HARNESS=http://127.0.0.1:5177/ node scripts/verify-lanes.mjs   (BROWSER=webkit, SEED=…)
import { BROWSER, createReporter, engine, LEVEL_TAP, loadHarness, openPage, sleep } from "./lib/verify-harness.mjs";

const HARNESS = process.env.HARNESS ?? "http://127.0.0.1:5177/";
const { check, finish } = createReporter();
const CODE = `setcps(0.5)
$: s("bd*4, [~ cp]*2")

bass: note("<c2 ab1>(5,8)")
  .s("sawtooth")
  .lpf(800)
keys: note("c4 e4 g4").s("triangle") // soft
$: stack(
  s("hh*8"),
  s("oh*2")
)`;
const UNDER = { drums: `$: s("bd*4, [~ cp]*2")`, bass: "  .lpf(800)", keys: `keys: note("c4 e4 g4").s("triangle") // soft`, hat: `  s("hh*8"),`, "open hat": `  s("oh*2")` };

const browser = await engine.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const { page } = await openPage(browser, { viewport: { width: 1300, height: 1500 }, initScripts: [LEVEL_TAP] });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const { widget: w } = await loadHarness(page, HARNESS, { args: { code: CODE, title: "Lanes" } });
await w.waitForFunction(() => document.querySelectorAll(".lane").length === 5, null, { timeout: 60000 });

await w.evaluate(() => {
  const player = globalThis.__player;
  // As tall as its code, so that every line is on the page.
  document.head.append(Object.assign(document.createElement("style"), { textContent: ":root .main { height: 800px !important; } #twin.strudel-container { position: fixed; inset: auto 0 0; height: 330px; }" }));
  const strips = () => player.view.state.values.find((v) => v?.strips)?.strips ?? [];
  globalThis.__lanes = {
    player,
    under: () => Object.fromEntries([...document.querySelectorAll(".lane")].map((lane) => { let q = lane.parentElement; while (q && !q.classList.contains("cm-line")) q = q.previousElementSibling; return [lane.querySelector(".lane .name").textContent, q?.textContent ?? null]; })),
    /** Lanes that do not stand right under the line where their characters end, and lines that are not where CodeMirror has them. */
    lost() {
      const view = player.view;
      return strips().filter((s) => {
        if (!s.el.isConnected) return true;
        let q = s.el.parentElement;
        while (q && !q.classList.contains("cm-line")) q = q.previousElementSibling;
        const line = view.state.doc.lineAt(view.posAtDOM(q));
        return s.to < line.from || s.to > line.to;
      }).map((s) => s.id).concat(this.adrift());
    },
    adrift() {
      const view = player.view;
      view.coordsAtPos(0); // measures, if there is anything to measure, and may scroll the page
      const top = view.documentTop;
      return [...view.contentDOM.querySelectorAll(".cm-line")].filter((line) => Math.abs(view.lineBlockAt(view.posAtDOM(line)).top - (line.getBoundingClientRect().top - top)) > 2).map((line) => `line "${line.textContent}"`);
    },
    count: () => strips().length,
    read: () => [player, globalThis.__twin].map((e) => { const s = e.view.state, m = s.selection.main; return { text: s.doc.toString(), from: m.anchor, to: m.head }; }),
    both: (f) => [player, globalThis.__twin].forEach((e) => f(e.view)),
  };
});

const under = await w.evaluate(() => __lanes.under());
check(JSON.stringify(under) === JSON.stringify(UNDER), "each lane is under the lines that play it", JSON.stringify(under));
let lit = 0, dark = 0;
for (let i = 0; i < 30; i++) { (await w.evaluate(() => [...document.querySelectorAll(".lane .lit")].some((p) => p.getAttribute("d")))) ? lit++ : dark++; await sleep(60); }
check(lit > 20, `what sounds is lit (${lit} of 30 looks)`);
await sleep(8500);
check((await w.evaluate(() => __lanes.lost())).length === 0 && (await w.evaluate(() => __lanes.count())) === 5, "they are still there on the next page of the music");

// A name: the code says so, and the ear agrees.
const press = (name) => w.evaluate((name) => [...document.querySelectorAll(".lane .name")].find((b) => b.textContent.trim() === name).click(), name);
const text = () => w.evaluate(() => __lanes.player.code);
await press("bass");
await w.waitForFunction(() => document.querySelector(".lane.tacet"), null, { timeout: 5000 }).catch(() => {});
check((await text()).includes("\n_bass: note"), "a name pressed: _bass: in the code");
check(await w.evaluate(() => { const b = [...document.querySelectorAll(".lane .name")].find((x) => x.textContent.trim() === "bass"); return b.getAttribute("aria-pressed") === "false" && b.closest(".lane").classList.contains("tacet"); }), "its lane says tacet");
await press("bass");
await sleep(400);
check((await text()) === CODE, "pressed again: the code is as it was");
for (const name of ["drums", "bass", "keys", "hat", "open hat"]) { await press(name); await sleep(350); }
await sleep(900);
await w.evaluate(() => { globalThis.__peak = 0; });
await sleep(1500);
const quiet = await w.evaluate(() => globalThis.__peak);
check(quiet < 0.01, `everybody silenced: nothing is heard (peak ${quiet.toFixed(4)})`, await text());
for (const name of ["drums", "bass", "keys", "hat", "open hat"]) { await press(name); await sleep(350); }
await w.evaluate(() => { globalThis.__peak = 0; });
await sleep(1500);
check((await w.evaluate(() => globalThis.__peak)) > 0.05 && (await text()) === CODE, "and all of them back");

// Other code while it plays: the caret stays with its words, and so do the lanes whose lines are still there.
await w.evaluate(() => { const v = __lanes.player.view; v.focus(); v.dispatch({ selection: { anchor: v.state.doc.toString().indexOf("c4 e4") } }); });
await page.evaluate((args) => { document.getElementById("args").value = args; }, JSON.stringify({ title: "Lanes", code: CODE.replace("setcps(0.5)", "setcps(0.5)\n// a new first line").replace("lpf(800)", "lpf(500)") }));
await page.click("#send");
await w.waitForFunction(() => __lanes.player.code.includes("a new first line"), null, { timeout: 15000 });
check(await w.evaluate(() => { const s = __lanes.player.view.state; return s.doc.sliceString(s.selection.main.head, s.selection.main.head + 5) === "c4 e4"; }), "new code from the model: the caret is where it was");
await sleep(1200);
check((await w.evaluate(() => __lanes.lost())).length === 0 && (await w.evaluate(() => __lanes.count())) === 5, "and the lanes are under their lines");

// A bare editor beside it, and the same keys in both.
await w.click("#play-btn");
await w.evaluate(async () => { const box = document.createElement("div"); box.id = "twin"; box.className = "strudel-container"; document.querySelector(".main").after(box); globalThis.__twin = await globalThis.__player.engine.editor(box, { lights: false }); });
await sleep(1500);
await w.waitForFunction(() => { const [a, b] = [__lanes.player, globalThis.__twin].map((e) => e.view); return b.lineWrapping && Math.abs(a.defaultCharacterWidth - b.defaultCharacterWidth) < 0.1; }, null, { timeout: 5000 });
let seed = Number(process.env.SEED ?? 7);
const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const MOD = process.platform === "darwin" ? "Meta" : "Control";
const KEYS = ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", "End", "Home", "Enter", "Backspace", "Delete", "x", "Space", "Shift+ArrowDown", "Shift+ArrowUp", "Shift+End", `${MOD}+z`, `${MOD}+/`];
const focus = (which) => w.evaluate((which) => (which ? globalThis.__twin : __lanes.player).view.focus(), which);
const agree = async () => { const [a, b] = await w.evaluate(() => __lanes.read()); return a.text === b.text && a.from === b.from && a.to === b.to ? null : JSON.stringify([a, b].map((s) => [s.from, s.to, s.text.length])); };
/** The code, five lanes under it, and one selection in both editors. */
const reset = async (from, to = from) => {
  // Undo joins what comes within half a second to what was before.
  await sleep(550);
  await w.evaluate(([code, from, to]) => { __lanes.both((v) => v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: code }, selection: { anchor: from, head: to } })); return __lanes.player.evaluate(false); }, [CODE, from, to]);
  await w.waitForFunction(() => __lanes.count() === 5 && document.querySelectorAll(".lane").length === 5, null, { timeout: 10000 });
  await sleep(550);
};
let keys = 0, moved = 0, typed = 0, wrong = null, lost = null;
for (let round = 0; round < 5 && !wrong && !lost; round++) {
  // Safari leaves the caret before a new line typed at the very beginning, with lanes or without.
  await reset(1 + Math.floor(random() * (CODE.length - 1)));
  for (let i = 0; i < 40; i++) {
    const key = KEYS[Math.floor(random() * KEYS.length)], [before] = await w.evaluate(() => __lanes.read());
    if (BROWSER === "webkit" && key === "Enter" && before.to === 0) continue;
    // Before this round the two have different pasts.
    if (key === `${MOD}+z` && before.text === CODE) continue;
    for (const which of [0, 1]) { await focus(which); await page.keyboard.press(key); }
    let differ = await agree();
    // Safari hands a letter over a moment later.
    if (differ) { await sleep(150); differ = await agree(); }
    const [after] = await w.evaluate(() => __lanes.read());
    keys++;
    if (after.text !== before.text) typed++;
    else if (after.to !== before.to) moved++;
    if (differ) { wrong = `round ${round}, ${key} at ${before.from}–${before.to} of ${JSON.stringify(before.text)}: ${differ}`; break; }
    const gone = await w.evaluate(() => __lanes.lost());
    if (gone.length) { lost = `round ${round}, ${key}: ${gone}`; break; }
  }
}
check(!wrong, `${keys} random keys: text, caret and selection as in an editor without lanes (${typed} changed the text, ${moved} moved the caret)`, wrong ?? "");
check(!lost && typed > 30 && moved > 30, "and every lane under its line after each of them", lost ?? "");

const [from, to] = [CODE.indexOf("cp]*2"), CODE.indexOf("e4 g4")];
for (const act of ["x", "Enter", "Backspace", "Shift+Quote", "paste", "cut"]) {
  await reset(from, to);
  for (const which of [0, 1]) {
    await focus(which);
    if (act === "paste" || act === "cut") await w.evaluate(([which, act]) => { const data = new DataTransfer(); data.setData("text/plain", "one\ntwo"); (which ? globalThis.__twin : __lanes.player).view.contentDOM.dispatchEvent(new ClipboardEvent(act, { clipboardData: data, bubbles: true, cancelable: true })); }, [which, act]);
    else await page.keyboard.press(act);
    await page.keyboard.type("yz");
    await sleep(80);
  }
  const differ = await agree(), changed = (await text()) !== CODE;
  for (let i = 0; i < 8 && (await text()) !== CODE; i++) { await focus(0); await page.keyboard.press(`${MOD}+z`); }
  check(!differ && changed && (await text()) === CODE, `${act} over a selection with lanes in it: the same, and undone`, differ ?? JSON.stringify([changed, await text()]));
}

// Edits that land while the last evaluation is still settling: the page must show the text, line for line.
const settling = await w.evaluate(async (code) => {
  const editor = __lanes.player, view = editor.view;
  let seed = 11, edits = 0;
  const int = (n) => Math.floor(((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * n);
  for (let round = 0; round < 40; round++) {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code } });
    void editor.evaluate(false);
    for (let k = 0; k < 10; k++) {
      await new Promise((f) => setTimeout(f, int(40)));
      const from = int(view.state.doc.length + 1), to = Math.min(view.state.doc.length, from + [0, 0, 1, 1, 2, 9][int(6)]);
      view.dispatch({ changes: { from, to, insert: ["", "x", "\n", "yz\n", "\nq"][int(5)] } });
      edits++;
      const page = [...view.contentDOM.querySelectorAll(".cm-line")].map((l) => l.textContent).join("\n"), lost = __lanes.lost();
      if (page !== view.state.doc.toString() || lost.length) return { edits, round, k, lost, page };
    }
  }
  return { edits };
}, CODE);
check(settling.edits === 400, "400 random edits while evaluations settle: the page shows the text, and nothing is adrift", JSON.stringify(settling).slice(0, 400));

await reset(0);
const at = (words) => w.evaluate((words) => { const v = __lanes.player.view, pos = v.state.doc.toString().indexOf(words), c = v.coordsAtPos(pos); return { x: c.left + 1, y: (c.top + c.bottom) / 2, pos }; }, words);
const frame = await (await page.$("#widget-frame")).boundingBox();
const [a, b] = [await at("s(\"bd"), await at("keys:")];
await page.mouse.move(frame.x + a.x, frame.y + a.y);
await page.mouse.down();
await page.mouse.move(frame.x + b.x, frame.y + b.y - 20, { steps: 6 });
await page.mouse.move(frame.x + b.x, frame.y + b.y, { steps: 3 });
await page.mouse.up();
const [picked] = await w.evaluate(() => __lanes.read());
check(picked.from === a.pos && picked.to === b.pos, "the mouse drags a selection across two lanes", JSON.stringify([picked.from, picked.to, a.pos, b.pos]));
const copied = await w.evaluate(() => { const data = new DataTransfer(); __lanes.player.view.contentDOM.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true })); return data.getData("text/plain"); });
check(copied === CODE.slice(a.pos, b.pos), "and what is copied is the code alone", copied);

const real = errors.filter((e) => !/decode audio/.test(e));
check(real.length === 0, "no errors on the page", real.join(" | "));
await browser.close();
finish();
