// Every word on the pattern player's page does what it says, pressed with a real mouse, on a wide page and on a
// phone's: the tempo, a change played or taken back, the way to a mistake, recording and saving, sending and asking,
// watching, the band put away and brought back, playing along and keeping it, Play and the space bar.
//
//   HARNESS=http://127.0.0.1:5177/ node scripts/verify-words.mjs   (BROWSER=webkit)
import { BROWSER, createReporter, engine, LEVEL_TAP, loadHarness, openPage, sleep } from "./lib/verify-harness.mjs";

const HARNESS = process.env.HARNESS ?? "http://127.0.0.1:5177/";
const { check, finish } = createReporter();
const CODE = `setcps(0.5208)
const drums = s("bd*4, [~ cp]*2")
const bass = note("<c2 ab1>(5,8)").s("sawtooth").lpf(800)
const keys = note("<[c4,eb4,g4] [c4,eb4,ab4]>(3,8)").s("triangle").gain(0.6)
stack(drums, bass, keys)`;

const browser = await engine.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
for (const width of [900, 390]) {
  const { context, page } = await openPage(browser, { viewport: { width: 1300, height: 1100 }, initScripts: [LEVEL_TAP] });
  const errors = [], on = `(${width} wide)`;
  page.on("pageerror", (e) => errors.push(e.message));
  const { widget: w } = await loadHarness(page, HARNESS, { args: { code: CODE, title: "Words", autoplay: true } });
  await w.waitForFunction(() => globalThis.__player?.playing && document.querySelectorAll(".lane").length === 3, null, { timeout: 60000 });
  await page.addStyleTag({ content: `#widget-frame { width: ${width}px !important; }` });
  const press = (selector) => w.click(selector, { timeout: 5000 });
  const now = () => w.evaluate(() => {
    const editor = globalThis.__player, seen = (id) => { const e = document.getElementById(id); return e?.offsetParent ? e.textContent : null; };
    return { code: editor.code, cps: editor?.cps, playing: editor?.playing, change: seen("run-btn"), back: seen("undo-btn"), along: document.getElementById("play-along")?.getAttribute("aria-pressed"), bar: document.querySelector(".foot .voice")?.textContent ?? "", mistake: seen("mistake"), save: seen("download-btn"), record: seen("record-btn"), saved: document.getElementById("save-loop")?.offsetParent ? document.getElementById("save-loop").parentElement.textContent : null, ask: seen("ask-selection-btn"), watch: seen("stage-btn"), band: document.querySelector(".stage")?.offsetHeight > 0, codeSeen: document.querySelector(".cm-content").offsetHeight > 0 };
  });
  const until = async (test, ms = 5000) => { let is = await now(); for (let t = 0; t < ms && !test(is); t += 100) { await sleep(100); is = await now(); } return is; };
  const type = (from, to) => w.evaluate(([from, to]) => { const v = globalThis.__player.view, at = v.state.doc.toString().indexOf(from); v.dispatch({ changes: { from: at, to: at + from.length, insert: to } }); }, [from, to]);
  const heard = () => page.evaluate(() => window.__harness.entries.filter((e) => /ui\/message/.test(JSON.stringify(e))).length);

  await sleep(400);
  const wide = await w.evaluate(() => [Math.max(document.documentElement.scrollWidth, Math.ceil(document.querySelector(".cm-content").getBoundingClientRect().right)), innerWidth]);
  check(wide[0] <= wide[1] && wide[1] === width, `nothing is wider than the page ${on}`, String(wide));

  await press("#pace-faster");
  let is = await until((s) => s.code.startsWith("setcps(0.5417)"));
  check(is.code.startsWith("setcps(0.5417)") && Math.abs(is.cps - 0.5417) < 1e-6 && is.playing, `faster: the next five, in the code and in the ear ${on}`, `${is.cps}, ${is.code.split("\n")[0]}`);
  await press("#pace-reset");
  is = await until((s) => s.code === CODE);
  check(is.code === CODE && Math.abs(is.cps - 0.5208) < 1e-6, `and back to what was written ${on}`, `${is.cps}, ${is.code.split("\n")[0]}`);

  await type("bd*4", "bd*2");
  is = await until((s) => s.change);
  await press("#undo-btn");
  const undone = await until((s) => !s.change);
  check(is.change && !undone.change && undone.code === CODE, `a change can be taken back ${on}`, JSON.stringify([is.change, undone.change]));
  await type("bd*4", "bd*2");
  await until((s) => s.change);
  const places = () => w.evaluate(() => ["run-btn", "undo-btn"].map((id) => { const { left, top, width, height } = document.getElementById(id).getBoundingClientRect(); return [left + width / 2, top + height / 2].map(Math.round); }));
  const [[x, y], stays] = await places();
  await press("#run-btn");
  is = await until((s) => !s.change);
  const under = await w.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.textContent ?? "", [x, y]), [, stayed] = await places();
  check(under === "" && String(stayed) === String(stays), `no other word slides under the finger that pressed ${on}`, `"${under}", ${stays} -> ${stayed}`);
  check(!is.change && is.back && is.code.includes("bd*2") && is.playing, `or played; the way back stays ${on}`, JSON.stringify([is.change, is.back]));
  await press("#undo-btn");
  is = await until((s) => !s.back && s.code === CODE);
  const drums = await w.evaluate(() => globalThis.__player?.piece?.pattern.queryArc(0, 1).filter((h) => h.hasOnset() && h.value.s === "bd").length);
  check(!is.back && is.code === CODE && is.playing && drums === 4, `one press brings back what played before, and it plays ${on}`, JSON.stringify([is.back, is.code === CODE, drums]));
  check(/bar \d+/.test(is.bar), `the bar is said ${on}`, is.bar);

  await type("lpf(800)", "lpf(800))");
  await until((s) => s.change);
  await press("#run-btn");
  is = await until((s) => s.mistake);
  check(/line 3/.test(is.mistake ?? "") && is.playing, `a mistake says its line, and the music goes on ${on}`, is.mistake ?? "nothing said");
  await press("#mistake .press");
  const at = await w.evaluate(() => { const s = globalThis.__player.view.state; return s.doc.lineAt(s.selection.main.head).number; });
  await press("#undo-btn");
  is = await until((s) => !s.mistake);
  check(at === 3 && !is.mistake, `its line leads there, and taking it back clears it ${on}`, `line ${at}, ${is.mistake}`);

  await type("sawtooth\").lpf(800)", "sawtooth\").lpf(800");
  await until((s) => s.change);
  await press("#run-btn");
  is = await until((s) => s.mistake);
  check(/not closed, line 3/.test(is.mistake ?? ""), `a bracket left open is named where it was opened ${on}`, is.mistake ?? "nothing said");
  await press("#undo-btn");
  await until((s) => !s.mistake);

  const taken = async (n, ms) => { let got = null; for (let t = 0; t < ms && !got; t += 100) { await sleep(100); got = await page.evaluate((n) => JSON.stringify(window.__harness.downloads[n] ?? null), n).then(JSON.parse); } const it = (Array.isArray(got) ? got[0] : got?.contents?.[0] ?? got)?.resource; return { uri: it?.uri, bytes: Buffer.from(it?.blob ?? "", "base64") }; };
  /** How long, how loud, and how much of the end is loud: a WAV of 16 bits. */
  const wave = ({ bytes }) => { const rate = bytes.readUInt32LE(24), at = bytes.indexOf("data") + 8, samples = new Int16Array(bytes.buffer.slice(bytes.byteOffset + at, bytes.byteOffset + at + bytes.readUInt32LE(at - 4))); let peak = 0; for (const x of samples) peak = Math.max(peak, Math.abs(x)); return { seconds: samples.length / bytes.readUInt16LE(22) / rate, peak: peak / 32768 }; };
  /** Who made the sounds, as the file says it. */
  const signed = ({ bytes }) => { const at = bytes.indexOf("ICMT"); return at < 0 ? "" : bytes.subarray(at + 8, at + 8 + bytes.readUInt32LE(at + 4)).toString("utf8"); };
  is = await now();
  await press("#save-wav");
  const first = await taken(0, 30000), whole = wave(first), saved = await until((s) => /Saved/.test(s.saved ?? ""));
  // 16 bars at 0.5208 a second, and what rings after them.
  check(is.record === null && whole.peak > 0.1 && whole.seconds > 30.7 && whole.seconds < 34 && /Saved 16 bars/.test(saved.saved), `Save: a sound file of sixteen bars, and nothing to record ${on}`, JSON.stringify([is.record, whole, saved.saved]));
  await press("#save-loop");
  const loop = wave(await taken(1, 30000));
  check(loop.peak > 0.1 && Math.abs(loop.seconds - 2 / saved.cps) < 0.002, `only the loop: two bars, to the sample ${on}`, JSON.stringify([loop, saved.cps]));

  const said = await w.evaluate(() => document.querySelector("#sounds-made summary")?.textContent ?? "");
  check(/^Sounds: bd, cp by /.test(said) && /^bd, cp: uzu-drumkit, .*https:/.test(signed(first)), `whoever made the sounds is named, on the page and in the file ${on}`, JSON.stringify([said, signed(first)]));

  await type("lpf(800)", "lpf(mousex.range(400,800))");
  await until((s) => s.change);
  await press("#run-btn");
  is = await until((s) => s.record);
  check(/Record/.test(is.record ?? ""), `what follows the mouse is recorded as it is played ${on}`, JSON.stringify(is.record));
  await press("#record-btn");
  is = await until((s) => /Stop 0:0[1-9]/.test(s.record ?? ""));
  const counted = is.record;
  await press("#record-btn");
  is = await until((s) => s.save);
  await press("#download-btn");
  const take = await taken(2, 8000);
  check(/0:0[1-9]/.test(counted ?? "") && wave(take).peak > 0.1 && /uzu-drumkit/.test(signed(take)), `record, stop, save: a file with sound in it, and the names ${on}`, `${counted}, ${take.uri}, ${take.bytes.length} bytes, "${signed(take)}"`);
  await type("lpf(mousex.range(400,800))", "lpf(800)");
  await until((s) => s.change);
  await press("#run-btn");
  await until((s) => !s.change);

  for (const [id, type, test] of [["save-midi", "audio/midi", (b) => b.subarray(0, 4).toString("latin1") === "MThd" && b.readUInt16BE(10) >= 4], ["save-sheet", "text/vnd.abc", (b) => /^X:\s*1\n[^]*T:\s*Words[^]*K:/.test(b.toString("utf8"))]]) {
    const had = await page.evaluate(() => window.__harness.downloads.length);
    await press(`#${id}`);
    let got;
    for (let t = 0; t < 5000 && !got; t += 100) { await sleep(100); got = await page.evaluate((n) => JSON.stringify(window.__harness.downloads[n] ?? null), had).then(JSON.parse); }
    const it = (Array.isArray(got) ? got[0] : got?.contents?.[0] ?? got)?.resource, bytes = Buffer.from(it?.blob ?? "", "base64");
    check(it?.mimeType === type && test(bytes), `${id}: a file of that kind ${on}`, `${it?.uri} ${it?.mimeType}, ${bytes.length} bytes, ${bytes.subarray(0, 60).toString("latin1")}`);
  }

  let before = await heard();
  await press("#send-btn");
  for (let t = 0; t < 4000 && (await heard()) === before; t += 100) await sleep(100);
  check((await heard()) > before, `the code goes to the chat ${on}`);

  const wait = await now();
  await w.evaluate(() => { const v = globalThis.__player.view, at = v.state.doc.toString().indexOf("lpf"); v.focus(); v.dispatch({ selection: { anchor: at, head: at + 8 } }); });
  is = await until((s) => s.ask);
  check(!wait.ask && is.ask, `some of the code chosen: one can ask about it ${on}`, JSON.stringify([wait.ask, is.ask]));

  await press("#stage-btn");
  is = await until((s) => !s.codeSeen);
  check(!is.codeSeen && is.band && /Back to the code/.test(is.watch ?? ""), `watch the band: the code is put away ${on}`, JSON.stringify([is.codeSeen, is.band, is.watch]));
  await page.selectOption("#host-sizing", "max420");
  await sleep(600);
  const low = await w.evaluate(() => { const [drawing, names, last] = [".stage-picture", ".stage-who", ".last"].map((s) => document.querySelector(s).getBoundingClientRect()); return { drawing: Math.round(drawing.height), names: Math.round(names.top - drawing.bottom), words: Math.round(last.top - names.bottom) }; });
  check(low.drawing >= 150 && low.names >= 0 && low.words >= 0, `in a low chat the names stand under the band, and the words under the names ${on}`, JSON.stringify(low));
  await page.selectOption("#host-sizing", "auto");
  await sleep(300);
  await press("#stage-btn");
  check((await until((s) => s.codeSeen)).codeSeen, `and comes back ${on}`);
  await press("#viz-btn");
  is = await until((s) => !s.band);
  await press("#viz-btn");
  check(!is.band && (await until((s) => s.band)).band, `without the band, and with it ${on}`);

  const mine = (await now()).code, menu = w.locator(".stage-name select").first();
  await menu.selectOption("Flute", { timeout: 5000 });
  is = await until((s) => s.code.includes('s("gm_flute")') && s.back);
  const flute = await w.evaluate(() => globalThis.__player.piece.notes(0, 1).notes.some((n) => n.sound === "gm_flute"));
  check(is.code.includes('s("gm_flute")') && flute && is.playing, `another instrument is chosen where it stands, and written into the code ${on}`, is.code.split("\n").find((l) => l.includes("flute")) ?? "no flute");
  await press("#undo-btn");
  is = await until((s) => s.code === mine);
  check(is.code === mine && is.playing, `and one press brings back the one before ${on}`);

  // Two bars of the same figure.
  await press("#play-along");
  is = await until((s) => s.along === "true");
  check(is.along === "true", `one press, and one sits at the keys ${on}`, String(is.along));
  await sleep(700);
  // The browser says when a key went down, and the page may come round to it late. So does this: how busy the machine is makes no difference.
  await w.evaluate(async () => {
    const player = globalThis.__player, seat = document.activeElement, bar = Math.ceil(player.cycle() + 0.5);
    const at = (cycle, type, key) => new Promise((done) => {
      const look = () => {
        const late = player.cycle() - cycle;
        if (late < 0) return void setTimeout(look, 2);
        const event = new KeyboardEvent(type, { code: `Key${key.toUpperCase()}`, key, bubbles: true, cancelable: true });
        Object.defineProperty(event, "timeStamp", { value: performance.now() - (late / player.cps) * 1000 });
        seat.dispatchEvent(event);
        done();
      };
      look();
    });
    for (const round of [0, 1]) for (const [key, when] of [["a", 0], ["d", 0.25], ["g", 0.5], ["d", 0.75], ["a", 0.875]]) {
      await at(bar + round + when, "keydown", key);
      await at(bar + round + when + 0.06, "keyup", key);
    }
  });
  const code = (await now()).code;
  await type("[~ cp]*2\")", "[~ cp]*2\"");
  await press("#keep-btn");
  is = await until((s) => s.mistake);
  const kept = await w.evaluate(() => document.getElementById("keep-btn").checkVisibility());
  check(/not closed, line 2/.test(is.mistake ?? "") && kept && !is.code.includes("hand:"), `a mistake somewhere else does not take away what was played ${on}`, `${is.mistake}, ${kept}`);
  await type("[~ cp]*2\"", "[~ cp]*2\")");
  await until((s) => s.code === code);
  await press("#keep-btn");
  is = await until((s) => s.code !== code && s.playing);
  const line = is.code.trim().split("\n").at(-1);
  check(/^hand: note\("([a-g]b?\d) ~ ([a-g]b?\d) ~ ([a-g]b?\d) ~ \2 \1"\)\.s\("triangle"\)/.test(line), `what is played along becomes a line, in time ${on}`, line);
  let lanes = 0;
  for (let t = 0; t < 4000 && lanes !== 4; t += 100) { await sleep(100); lanes = await w.evaluate(() => globalThis.__player.view.state.values.find((v) => v?.strips)?.strips.length); }
  check(lanes === 4 && !(await now()).mistake, `it has a lane of its own, and the others play on ${on}`, `${lanes} lanes, ${(await now()).mistake}`);

  /** What the band shows as sounding: players, names, and vermilion dots of the picture. */
  const sounding = () => w.evaluate(() => {
    const c = document.querySelector(".stage-picture"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let red = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && d[i] > 120 && d[i] - d[i + 2] > 60 && d[i] - d[i + 1] > 40) red++;
    return { players: document.querySelector(".stage").stage.state.players.filter((p) => p.sounds.length).length, names: document.querySelectorAll(".stage-name.lit").length, red };
  });
  let most = { players: 0, names: 0, red: 0 };
  for (let t = 0; t < 6000 && !(most.players && most.names && most.red > 50); t += 100) { const s = await sounding(); most = { players: Math.max(most.players, s.players), names: Math.max(most.names, s.names), red: Math.max(most.red, s.red) }; await sleep(100); }
  // The finger that pressed Play is on Pause now, and every other word is where it was.
  const strip = () => w.evaluate(() => {
    const places = [...document.querySelectorAll(".foot, .foot button")].filter((e) => e.checkVisibility()).map((e) => { const { left, top, height } = e.getBoundingClientRect(); return [e.id || e.className, Math.round(left), Math.round(top + height / 2)].join(" "); });
    return { bar: /bar \d/.test(document.querySelector(".foot > .voice").innerText), places: places.join(", ") };
  });
  const plays = await strip();
  await press("#play-btn");
  is = await until((s) => !s.playing);
  await sleep(1500);
  const rests = await strip();
  check(plays.bar && !rests.bar && plays.places === rests.places, `nothing in the strip moves when it plays, or stops ${on}`, JSON.stringify([plays, rests]));
  const quiet = await sounding();
  check(most.players && most.names && most.red > 50 && !quiet.players && !quiet.names && quiet.red < 30, `what sounds is red in the band, and after Pause nothing is ${on}`, JSON.stringify([most, quiet]));
  await sleep(1500);
  const loud = async (ms) => { await w.evaluate(() => { globalThis.__peak = 0; }); await sleep(ms); return w.evaluate(() => globalThis.__peak); };
  /** Listens until it is so: on a busy machine the sound is behind the clock on the wall. */
  const hear = async (test) => { let peak = await loud(200); for (let t = 0; t < 5000 && !test(peak); t += 200) peak = await loud(200); return peak; };
  /** It begins, it is still there after a while, and it ends once nobody holds it. */
  const begun = async () => { await hear((peak) => peak > 0.02); await sleep(500); return loud(200); }, ended = () => hear((peak) => peak < 0.003);
  // The last press was on Play, and nobody has touched the instrument since: one still sits at it.
  await page.keyboard.down("g");
  const held = await begun();
  await page.keyboard.up("g");
  const gone = await ended();
  check(held > 0.02 && gone < 0.003, `a key sounds for as long as it is down ${on}`, `${held.toFixed(3)} held, ${gone.toFixed(4)} after`);
  if (BROWSER === "chromium" && width < 600) {
    const cdp = await context.newCDPSession(page), frame = await page.locator("#widget-frame").boundingBox();
    const key = await w.evaluate(() => { const { stage } = document.querySelector(".stage"), mine = stage.state.players.find((p) => p.letters); return ["60", "k60"].map((key) => stage.whereIs(mine.id, { key })).find(Boolean) ?? null; });
    const touch = (type, ...points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    await touch("touchStart", { x: frame.x + key.x, y: frame.y + key.y });
    const down = await begun();
    await touch("touchEnd");
    const up = await ended();
    check(down > 0.02 && up < 0.003, `a finger sounds when it lands, and until it lifts ${on}`, `${down.toFixed(3)} down, ${up.toFixed(4)} after`);
  }
  await w.evaluate(() => { const { view } = globalThis.__player; view.focus(); view.dispatch({ selection: { anchor: view.state.doc.length } }); });
  await page.keyboard.press("g");
  await sleep(300);
  const [typed, sounded] = [(await now()).code, await loud(200)];
  check(typed === `${is.code}g` && sounded < 0.003, `but in the code a letter is a letter ${on}`, `${JSON.stringify(typed.slice(-12))}, ${sounded.toFixed(4)}`);
  await page.keyboard.press("Backspace");
  await w.evaluate(() => document.activeElement?.blur());
  await press("#pattern-title");
  await page.keyboard.press("Space");
  check(!is.playing && (await until((s) => s.playing)).playing, `Play stops it, and the space bar begins again ${on}`);

  // Stop is also for what is still on its way. Afterwards nothing begins by itself, however late it comes.
  const label = () => w.evaluate(() => document.getElementById("play-btn").getAttribute("aria-label"));
  const called = async (word) => { let is = await label(); for (let t = 0; t < 5000 && is !== word; t += 50) { await sleep(50); is = await label(); } return is; };
  const silent = async (ms) => { let begun = false, peak = 0; for (let t = 0; t < ms; t += 200) { peak = Math.max(peak, await loud(200)); begun ||= (await now()).playing; } return { begun, peak }; };
  await press("#play-btn");
  await called("Play");
  await hear((peak) => peak < 0.003);
  let gate = null, open = null, asked = 0;
  await context.route(/./, async (route) => { if (gate && route.request().resourceType() === "fetch") { asked++; await gate; } await route.continue().catch(() => {}); });
  gate = new Promise((done) => { open = done; });
  await w.evaluate(() => { globalThis.__player.code = 's("rim*4, ~ oh")'; });
  await press("#play-btn");
  const loading = await called("Stop loading");
  await press("#play-btn");
  const calledOff = await called("Play");
  await sleep(300);
  const fetches = asked;
  open();
  gate = null;
  let after = await silent(2500);
  check(loading === "Stop loading" && calledOff === "Play" && fetches > 0 && !after.begun && after.peak < 0.003, `while the first sounds are on their way a second press takes the first back ${on}`, JSON.stringify([loading, calledOff, fetches, after]));

  await press("#play-btn");
  is = await until((s) => s.playing);
  await w.evaluate(() => { globalThis.__player.code = 'await new Promise((done) => setTimeout(done, 1500))\ns("cp*4")'; });
  await press("#run-btn");
  await sleep(200);
  await press("#play-btn");
  await until((s) => !s.playing);
  // The notes that had been given ahead are another matter; the change would begin after them.
  await sleep(1000);
  after = await silent(2500);
  check(is.playing && !after.begun && after.peak < 0.003, `Stop ends a change that is not heard yet, too ${on}`, JSON.stringify([is.playing, after]));
  await press("#play-btn");
  const slow = await called("Stop loading");
  await press("#play-btn");
  await called("Play");
  await press("#play-btn");
  const again = await called("Stop loading");
  await sleep(1000);
  const still = await label();
  is = await until((s) => s.playing);
  check([slow, again, still].every((word) => word === "Stop loading") && is.playing, `and the press after that one plays ${on}`, JSON.stringify([slow, again, still, is.playing]));

  // Whoever has sat down keeps the seat, whatever happens to the piece. In a bare stack nothing has a name to go by.
  await w.evaluate(() => { globalThis.__player.code = 'setcps(0.5)\nstack(\n  s("bd*4"),\n  note("c3 e3 g3 e3").s("gm_acoustic_guitar_nylon")\n)'; });
  await press("#run-btn");
  await until((s) => !s.change && s.playing);
  await w.waitForFunction(() => document.querySelector(".stage").stage.state.players.some((p) => p.figure.startsWith("guitar")), null, { timeout: 10000 });
  if ((await now()).along === "true") await press("#play-along");
  await press("#play-along");
  /** Who answers to the letter one presses. */
  const answers = async () => {
    await page.keyboard.down("a");
    let who = "";
    for (let t = 0; t < 2000 && !who; t += 50) { await sleep(50); who = await w.evaluate(() => document.querySelector(".stage").stage.state.players.filter((p) => p.held.length).map((p) => p.figure.split(":")[0]).join()); }
    await page.keyboard.up("a");
    await sleep(200);
    return who || "nobody";
  };
  const seats = [await answers()], bare = (await now()).code;
  // A note that is held rings on while somebody else changes the code, and ends when it is let go.
  {
    const holds = () => w.evaluate(() => document.querySelector(".stage").stage.state.players.filter((p) => p.held.length).map((p) => p.id).join());
    const holding = async (test) => { let who = await holds(); for (let t = 0; t < 4000 && !test(who); t += 50) { await sleep(50); who = await holds(); } return who; };
    const run = (code) => w.evaluate((code) => { globalThis.__player.code = code; return globalThis.__player.evaluate(true); }, code);
    await page.keyboard.down("d");
    const first = await holding((who) => who);
    await run(bare.replace('s("bd*4"),', 's("bd*4"), s("hh*4"),'));
    // Between the old page and the new one there may be a picture without anybody's hand in it.
    const then = await holding((who) => who && who !== first);
    await sleep(700);
    const later = await holds();
    await page.keyboard.up("d");
    const up = await holding((who) => !who);
    check(first && then && then !== first && later === then && !up, `a held note goes on while somebody else changes the code ${on}`, JSON.stringify([first, then, later, up]));
    await run(bare);
    await until((s) => s.code === bare && s.playing);
  }
  await press("#keep-btn");
  is = await until((s) => s.code !== bare && s.playing);
  seats.push(is.code === bare ? "not kept" : await answers());
  const with_ = is.code;
  await w.locator(".stage-name select").first().selectOption("Flute", { timeout: 5000 });
  is = await until((s) => s.code.includes('s("gm_flute")'));
  await sleep(600);
  seats.push(await answers());
  await press("#undo-btn");
  is = await until((s) => s.code === with_);
  await sleep(600);
  seats.push(await answers());
  check(seats.join() === "guitar,guitar,flute,guitar" && (await now()).along === "true", `one keeps the seat after keep, another instrument and take it back ${on}`, seats.join());
  // Whoever has turned the picture, or has come closer, still sees it so when the page turns: also when a player has something else in hand then.
  await press("#play-along");
  await w.evaluate(() => { globalThis.__player.code = 'setcps(2)\nkoto: note("<[c5 d5 e5 g5]!4 [db5 eb5 gb5 ab5]!4>").s("gm_koto")\ndrums: stack(s("bd*4"), s("sh*8").mask("<0!4 1!4>"))\nkeys: note("c3*2").s("gm_piano")'; });
  await press("#run-btn");
  await w.waitForFunction(() => document.querySelector(".stage").stage.state.players.some((p) => p.figure.startsWith("koto") && p.box), null, { timeout: 15000 });
  const paper = await (await w.$(".stage-picture")).boundingBox();
  for (const how of ["turned", "come closer"]) {
    if (how === "turned") {
      await page.mouse.move(paper.x + paper.width * 0.6, paper.y + 8); await page.mouse.down();
      for (let i = 1; i <= 8; i++) await page.mouse.move(paper.x + paper.width * 0.6 - i * 10, paper.y + 8);
      await page.mouse.up();
      await sleep(300);
    } else {
      await w.focus(".stage");
      for (let k = 0; k < 3; k++) await page.keyboard.press("+");
      await sleep(1500);
    }
    // Five pages.
    const seen = await w.evaluate(async () => {
      const { stage } = document.querySelector(".stage"), at = [], figures = new Set(), pages = new Set();
      let lost = 0;
      for (const from = globalThis.__player.cycle(); globalThis.__player.cycle() < from + 20;) {
        const { whole, players } = stage.state, box = players.find((p) => p.figure.startsWith("grand")).box;
        if (whole || !box) lost++; else at.push([box.left, box.right]);
        figures.add(players.map((p) => p.figure).join()); pages.add(Math.floor(globalThis.__player.cycle() / 4));
        await new Promise((r) => setTimeout(r, 40));
      }
      // By how many pixels the piano has moved to either side.
      const moved = Math.max(...[0, 1].map((k) => Math.max(...at.map((x) => x[k])) - Math.min(...at.map((x) => x[k]))));
      return { looks: at.length, lost, moved, figures: figures.size, pages: pages.size };
    });
    check(seen.looks > 50 && !seen.lost && seen.moved < 1 && seen.pages > 4 && seen.figures < 3, `whoever has ${how} stays there from page to page ${on}`, JSON.stringify(seen));
  }
  // Whom General MIDI has no name for, and whom somebody asked for by its number.
  const alone = async (code) => { await w.evaluate((code) => { globalThis.__player.code = code; return globalThis.__player.evaluate(true); }, code); await sleep(600); return w.evaluate(() => [...document.querySelectorAll(".stage-name")].map((e) => [...e.querySelectorAll("span:not(.choice)")].map((s) => s.textContent).join("").trim()).join()); };
  const own = [await alone('note("e4 g4").s("erhu")'), await alone('s("angelpad:1").slow(2)'), await alone('tune: note("e4 g4").s("zither")')];
  check(own.join("; ") === "erhu; pad; tune: zither", `a sound of ours is called what it is, and once ${on}`, own.join("; "));
  check(errors.length === 0, `no errors ${on}`, errors.join("; "));
  await context.close();
}
await browser.close();
finish();
