// Acceptance check for what the Strudel widget does around playing, in a real browser: loading, sound level,
// what it tells the model, and Hydra's life. Each line is a bug that shipped once and that no unit test can see.
//
//   bun run build
//   bunx vite --config dev/vite.config.ts --port 5177
//   node scripts/verify-widget.mjs
import { LEVEL_TAP, createReporter, engine, loadHarness, openPage, sleep } from "./lib/verify-harness.mjs";

const HARNESS = process.env.HARNESS ?? "http://localhost:5177/";
const { check, finish } = createReporter();
const browser = await engine.launch({ headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });

// Counts WebGL draws, so a shader that should be gone can be caught still drawing.
const DRAW_COUNT = `(() => {
  globalThis.__draws = 0;
  for (const C of [globalThis.WebGLRenderingContext, globalThis.WebGL2RenderingContext]) {
    if (!C) continue;
    for (const name of ['drawArrays', 'drawElements']) {
      const real = C.prototype[name];
      C.prototype[name] = function (...args) { globalThis.__draws++; return real.apply(this, args); };
    }
  }
})();`;

// A browser that takes its time to set the first sound going, but less than the player waits for it before it says what it does.
const SLOW_SOUND = `(() => {
  const Real = globalThis.AudioContext, resume = Real.prototype.resume;
  Real.prototype.resume = async function () { await new Promise((done) => setTimeout(done, 200)); return resume.call(this); };
  globalThis.AudioContext = class extends Real { constructor(...how) { super(...how); void this.suspend(); } };
})();`;

/** A player on a page of its own. `run` replaces the code, as Ctrl+Enter does. */
async function player(code, { routes = {}, args = {}, initScripts = [] } = {}) {
  const { context, page } = await openPage(browser, { viewport: { width: 900, height: 900 }, initScripts: [LEVEL_TAP, DRAW_COUNT, ...initScripts] });
  for (const [url, handler] of Object.entries(routes)) await page.route(url, handler);
  const { frame } = await loadHarness(page, HARNESS, { args: { code, autoplay: true, ...args } });
  const inFrame = (fn, arg) => frame().evaluate(fn, arg);
  const until = async (fn, ms = 20000) => {
    for (let t = 0; t < ms; t += 100) {
      if (await fn()) return true;
      await sleep(100);
    }
    return false;
  };
  return {
    page,
    frame,
    inFrame,
    until,
    close: () => context.close(),
    playing: () => inFrame(() => globalThis.__player?.playing === true),
    run: (next) => inFrame((c) => { const editor = globalThis.__player; editor.code = c; return editor.evaluate(true); }, next),
    /** The loudest sample over the next `ms`. */
    peak: async (ms) => {
      await inFrame(() => { globalThis.__peak = 0; });
      await sleep(ms);
      return inFrame(() => globalThis.__peak);
    },
    /** Everything the model has been told. */
    told: () => page.evaluate(() => window.__harness.entries.map((e) => (typeof e === "string" ? e : JSON.stringify(e))).filter((e) => e.includes("update-model-context")).join("\n")),
  };
}

{
  // Nothing from outside but recordings: the player and Strudel are two files of ours (verify-fetched has the rest).
  const outside = [];
  const p = await player(`note("c3*4").s("supersaw")`, { routes: { "**/*": (route) => { const { hostname } = new URL(route.request().url()); if (/^(127\.0\.0\.1|localhost)$/.test(hostname)) return route.continue(); outside.push(hostname); return route.abort(); } } });
  check((await p.until(p.playing)) && !outside.some((host) => /unpkg|jsdelivr/.test(host)), "a synthesizer plays with nothing fetched from outside", outside.join());
  const saw = await p.peak(1500);
  check(saw > 0.02, "a worklet sound is heard without a click", `peak ${saw.toFixed(3)}`);

  await p.run(`stack(...Array(16).fill(0).map(() => note("c2*4").s('sawtooth').gain(2)))`);
  await sleep(300);
  const loud = await p.peak(1500);
  check(loud > 0.2 && loud < 1.1, "a piece far too loud is held at full scale", `peak ${loud.toFixed(2)}`);

  await p.run(`s("bd nosuchsound")`);
  check(await p.until(async () => /sound not found: nosuchsound/.test(await p.told()), 8000), "the model hears that a sound does not exist");

  await p.run(`note("c3").s("sawtooth").clip(500).room(1).roomsize(8).pianoroll()`);
  await sleep(2500);
  const drone = await p.peak(400);
  await p.frame().click("#play-btn");
  await sleep(120);
  const stopped = await p.peak(500);
  check(drone > 0.05 && stopped < 1e-3, "Stop is silent at once, long notes and rooms too", `peak ${drone.toFixed(3)}, then ${stopped.toFixed(5)}`);
  await p.run(`note("c2*8").s("sawtooth").pianoroll()`);
  check(await p.until(() => p.inFrame(() => globalThis.a.vol > 0.05)), "and what plays after it still moves the visuals");

  // A picture that is there before the first sound listens as well.
  const drawn = await player(`note("c2*8").s("sawtooth").pianoroll()`);
  check(await drawn.until(() => drawn.inFrame(() => globalThis.a?.vol > 0.05)), "visuals that are there from the start move to the music");
  await drawn.close();

  /** All that is red in two seconds: lanes, words of the code, names under the Stage, and players on it. */
  const red = (q) => q.inFrame(async () => {
    const lanes = new Set(), words = new Set(), names = new Set(), players = new Set();
    for (const end = performance.now() + 2100; performance.now() < end; await new Promise(requestAnimationFrame)) {
      for (const lane of document.querySelectorAll(".lane")) if ([...lane.querySelectorAll(".lit")].some((path) => path.getAttribute("d"))) lanes.add(lane.querySelector(".name").innerText.trim());
      for (const range of CSS.highlights?.get("sounding") ?? []) words.add(String(range));
      for (const name of document.querySelectorAll(".stage-name.lit")) names.add(name.innerText.split("\n")[0].trim());
      for (const player of document.querySelector(".stage")?.stage?.state.players ?? []) if (player.sounds.length) players.add(player.id);
    }
    return Object.entries({ lanes, words, names, players }).map(([what, all]) => `${what}: ${[...all].sort().join(", ")}`).join("; ");
  });
  // The player hears that the sound goes before the browser says so to everybody.
  const slow = await player(`tone: note("a3*4").s("sine").gain(.3)`, { initScripts: [SLOW_SOUND] });
  await slow.until(async () => (await slow.playing()) && (await slow.peak(200)) > 0.05);
  const late = await red(slow);
  check(late.startsWith("lanes: tone; words: 4, a3, sine; "), "notes and words light up also where the browser holds the sound back at first", late);
  await slow.close();

  // The server of a sound has it no more, or cannot be reached. The tones beside it play.
  for (const [how, answer] of [["a server that has a sound no more", (route) => route.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" }, body: "no" })], ["a server that cannot be reached", (route) => route.abort()]]) {
    const q = await player(`tune: note("c4 e4").s("gm_flute")\nbeat: s("bd triangle")\ntone: note("a3*4").s("sine").gain(.3)`, { routes: { "**/*": (route) => (/^(127\.0\.0\.1|localhost)$/.test(new URL(route.request().url()).hostname) ? route.continue() : answer(route)) } });
    const said = () => q.inFrame(() => { const line = document.getElementById("mistake"); return line.hidden ? "" : line.textContent; });
    await q.until(async () => /could not be fetched/.test(await said()), 12000);
    await sleep(2500);
    check(/could not be fetched, so silent: (?=.*gm_flute)(?=.*bd)/.test(await said()) && (await q.playing()) && (await q.peak(500)) > 0.05, `${how} is named, and stays named while the rest plays`, await said());
    check(/could not be fetched: (?=[^.]*gm_flute)(?=[^.]*bd)[^.]*\. The pattern is running/.test(await q.told()), "to the model as well");
    const lit = await red(q);
    check(lit === "lanes: beat, tone; words: 4, a3, sine, triangle; names: sine, triangle; players: sine keys, triangle keys", "and what is silent is red nowhere: not its notes, its words, its name or its player", lit);
    await q.close();
  }

  {
    // It comes at the second try, a quarter of a minute later. And one that fails only when nobody plays any more.
    let there = false;
    const tone = () => { const rate = 44100, bytes = Buffer.alloc(44 + rate); bytes.write("RIFF", 0); bytes.writeUInt32LE(36 + rate, 4); bytes.write("WAVEfmt ", 8); [16, 1 | (1 << 16), rate, 2 * rate, 2 | (16 << 16)].forEach((x, i) => bytes.writeUInt32LE(x, 16 + 4 * i)); bytes.write("data", 36); bytes.writeUInt32LE(rate, 40); for (let i = 0; i < rate / 2; i++) bytes.writeInt16LE(Math.round(20000 * Math.sin((2 * Math.PI * 330 * i) / rate)), 44 + 2 * i); return bytes; };
    const headers = { "access-control-allow-origin": "*" }, list = `samples({ ${["marimba", "slow"].map((name) => `${name}: 'https://raw.githubusercontent.com/test/${name}.wav'`).join(", ")} })\nsetcps(1)\n`;
    const q = await player(`${list}wood: s("marimba*2")\ntone: note("a3*4").s("sine").gain(.1)`, { routes: {
      "**/test/marimba.wav": (route) => route.fulfill(there ? { headers, contentType: "audio/wav", body: tone() } : { headers, status: 404, body: "no" }),
      "**/test/slow.wav": async (route) => { await sleep(4000); await route.fulfill({ headers, status: 404, body: "no" }).catch(() => {}); },
    } });
    const said = () => q.inFrame(() => { const line = document.getElementById("mistake"); return line.hidden ? "" : line.textContent; }), times = async (what) => (await q.told()).split(what).length - 1;
    await q.until(async () => /silent: marimba$/.test(await said()), 12000);
    const named = await said(), silent = await red(q);
    there = true;
    const gone = await q.until(async () => (await said()) === "", 25000), heard = await times("are heard from now on: marimba"), missed = await times("could not be fetched: marimba");
    check(/silent: marimba$/.test(named) && gone && heard === 1 && missed === 1, "a sound that comes at the second try is taken off the line, and the model hears it once", JSON.stringify([named, gone, heard, missed]));
    const back = await red(q);
    check(!/wood|marimba/.test(silent) && /lanes: tone, wood; .*marimba.*names: .*wood.*players: marimba/.test(back), "and only then it is red", JSON.stringify([silent, back]));
    await q.run(`${list}stack(s("slow*2"), note("a3*4").s("sine").gain(.1))`);
    await sleep(500);
    await q.frame().click("#play-btn");
    await sleep(5500);
    const after = await q.inFrame(() => [globalThis.__player.playing, document.getElementById("status").textContent, document.getElementById("mistake").hidden]);
    check(JSON.stringify(after) === '[false,"Ready",true]' && (await times("could not be fetched: slow")) === 0, "what fails after Stop is not reported, and the page does not say that it plays", JSON.stringify(after));
    // The same name with another file behind it, which is there.
    await q.run(`samples({ slow: 'https://raw.githubusercontent.com/test/marimba.wav' })\nsetcps(1)\nwood: s("slow*2")`);
    await q.until(q.playing);
    const other = await red(q);
    check(/^lanes: wood; words: .*slow/.test(other), "a sound that gets a file that is there is red again", other);
    await q.close();
  }

  await p.run(`silence`);
  check(await p.until(async () => /produces NO events/.test(await p.told()), 3000), "the model hears that a pattern is silent");

  await p.run(`s("bd*4")`);
  await p.inFrame(() => globalThis.__player.stop());
  check(await p.until(async () => /playback stopped/.test(await p.told()), 3000), "the model hears of a stop nobody pressed");

  await p.run(`globalThis.__n = remember('n', 1)\ns("bd*4")`);
  const cancelled = p.run(`await new Promise((r) => setTimeout(r, 1200))\nremember('n', 1, { merge: () => 99 })\ns("hh*4")`);
  await sleep(300);
  await p.page.click("#cancel");
  await cancelled;
  check((await p.inFrame(() => globalThis.__n.value)) === 1 && !(await p.playing()), "a piece cancelled while it loads neither plays nor changes what is remembered");

  for (const theme of ["light", "dark"]) {
    await p.page.evaluate((t) => window.__harness.bridge.sendHostContextChange({ theme: t }), theme);
    check(await p.until(() => p.inFrame((t) => document.documentElement.dataset.theme === t, theme), 2000), `the player follows the host to ${theme}`);
  }
  await p.close();
}

{
  const p = await player(`const setcps = (x) => x\nnote("c3 e3 g3").pianoroll()`, { args: { bpm: 90 } });
  await p.until(p.playing);
  const tempo = () => p.inFrame(() => [globalThis.__player?.cps, document.getElementById("status").textContent]);
  await p.until(async () => /as asked/.test((await tempo())[1]));
  const [cps, said] = await tempo();
  check(cps === 0.375 && /90 bpm, as asked/.test(said), "the tempo asked for reaches a piece with a setcps of its own", `${cps} cycles a second, "${said}"`);

  // Beside the code: neither covers the other.
  await p.inFrame(() => { document.getElementById("test-canvas").style.background = "rgb(255, 0, 255)"; });
  await sleep(300);
  /** The share of a strip at its right edge that is painted in that colour. */
  const pinkIn = async (selector) => {
    const box = await p.frame().locator(selector).boundingBox(), height = Math.min(120, box.height - 8);
    const shot = await p.page.screenshot({ clip: { x: box.x + box.width - 40, y: box.y + 4, width: 8, height } });
    return p.page.evaluate(async (data) => {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]));
      const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      const { data: px } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      let pink = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i] > px[i + 1] + 60 && px[i + 2] > px[i + 1] + 60) pink++;
      return pink / (px.length / 4);
    }, shot.toString("base64"));
  };
  const [picture, code] = [await pinkIn("#test-canvas"), await pinkIn(".cm-content")];
  check(picture > 0.1 && code === 0, "what the pattern draws is seen, over its code and not behind it", `${picture.toFixed(2)} of the picture, ${code} of the code`);

  await p.run(`const setcps = (x) => x\nnote("c4 e4").pianoroll()`);
  const [kept] = await tempo();
  await p.run(`setcps(0.7)\ns("bd*4")`);
  const [own, saidThen] = await tempo();
  check(kept === 0.375 && own === 0.7 && !/asked/.test(saidThen), "it outlives an edit of the notes, and gives way to a tempo the listener writes", `${kept}, ${own}, "${saidThen}"`);

  const figure = () => p.inFrame(() => ({ picture: document.getElementById("test-canvas").offsetHeight > 0, band: document.querySelector(".stage").offsetHeight > 0, word: document.getElementById("viz-btn").textContent }));
  await p.until(async () => (await figure()).band, 5000);
  const before = await figure();
  await p.frame().click("#viz-btn");
  const after = await figure();
  check(!before.picture && before.band && !after.band && /Show the/.test(after.word), "a piece that draws nothing has its band there, and a word puts it away", JSON.stringify([before, after]));
  await p.close();
}

{
  let answer;
  const p = await player(`stack(s("bd*4"), sing('hello there', 'c4 e4'))`, {
    routes: { "**/tts?*": async (route) => { await new Promise((r) => { answer = r; }); await route.fulfill({ status: 503, body: "" }); } },
  });
  await p.until(async () => answer);
  await sleep(800);
  const early = await p.playing();
  answer?.();
  check(!early && (await p.until(p.playing, 8000)), "a piece that sings waits for its words before bar 0", `playing early: ${early}`);
  await p.close();
}

{
  // The first pattern of a session, so nothing has had time to settle.
  const p = await player(`globalThis.__hydra = await initHydra({ feedStrudel: true })
globalThis.__rest = H("~")
src(s0).out()
note("c3 e3").s('sawtooth').pianoroll()`);
  await p.until(p.playing);
  const rollHidden = () => p.inFrame(() => getComputedStyle(document.getElementById("test-canvas")).display === "none");
  check((await p.inFrame(() => { try { return globalThis.__rest(); } catch (e) { return String(e); } })) === 0, "a rest under the playhead reads as 0 in a shader");
  await p.until(rollHidden, 3000);
  await p.run(await p.inFrame(() => globalThis.__player.code));
  check(await rollHidden(), "running a piece again keeps its piano roll inside the shader");
  await p.run(`await initHydra()\nosc(10).out()\ns("bd*4")`);
  const held = await p.inFrame(() => { const { bufferCount, textureCount, shaderCount } = globalThis.__hydra.regl.stats; return bufferCount + textureCount + shaderCount; });
  check(held === 0, "a new shader setup releases the old one's graphics memory", `${held} still held`);
  await p.close();
}

{
  let load;
  // A piece that also speaks does not start by itself, so nothing else would notice the late shader.
  const p = await player(`await initHydra()\nosc(10).out()\nstack(s("bd*4"), say('hello'))`, {
    routes: { "**/tts?*": (route) => route.abort(), "**/hydra-synth*": async (route) => { await new Promise((r) => { load = r; }); await route.continue(); } },
  });
  await p.until(async () => load);
  await p.page.click("#teardown");
  await sleep(300);
  load?.();
  await sleep(2500);
  const before = await p.inFrame(() => globalThis.__draws);
  await sleep(700);
  const after = await p.inFrame(() => globalThis.__draws);
  check(load && after === before, "a player closed while Hydra loads draws nothing afterwards", `${after - before} draws`);
  await p.close();
}

{
  // The pictures hear the music. One that has lost it does not fail, it only no longer follows: so its bands are read.
  const BASS = `note("c2*4").s('sawtooth').gain(0.8)`;
  const bands = (p, ms) => p.inFrame(async (ms) => {
    let most = 0;
    for (const end = performance.now() + ms; performance.now() < end; await new Promise((done) => setTimeout(done, 20))) most = Math.max(most, ...(globalThis.a?.fft ?? []));
    return most;
  }, ms);
  const follows = async (p) => { let most = 0; await p.until(async () => (most = await bands(p, 300)) > 0.1, 6000); return most; };
  const p = await player(`await initHydra()\nosc(() => { globalThis.__inside = Math.max(globalThis.__inside ?? 0, a.fft[0]); return 10 }).out()\n${BASS}`);
  await p.until(p.playing);
  const first = await follows(p), inside = await p.inFrame(() => globalThis.__inside ?? -1);
  check(first > 0.1 && inside > 0.1, "a shader that is there from the start hears the music", `${first.toFixed(2)}, and in the shader ${inside.toFixed(2)}`);
  await p.frame().click("#play-btn");
  let rest = 1;
  await p.until(async () => (rest = await bands(p, 300)) === 0, 6000);
  check(rest === 0 && !(await p.playing()), "and silence after Stop", rest.toFixed(2));
  await p.frame().click("#play-btn");
  await p.until(p.playing);
  const again = await follows(p);
  check(again > 0.1, "and the music again after Play", again.toFixed(2));
  await p.run(`${BASS}.scope()`);
  const next = await follows(p);
  check(next > 0.1, "a new version with another picture hears it too", next.toFixed(2));
  await p.close();
  for (const visuals of ["hydra-kaleid", "hydra-pulse", "hydra-wash", "hydra-feed"]) {
    const p = await player(BASS, { args: { visuals } });
    await p.until(p.playing);
    const heard = await follows(p), there = await p.inFrame(() => !!document.getElementById("hydra-canvas"));
    check(heard > 0.1 && there, `the bands hear the music behind ${visuals}`, `${heard.toFixed(2)}, shader ${there}`);
    await p.close();
  }
}

{
  // While somebody looks, the clock of the sound goes on after Stop, however long: WebKit takes a second to set going one that
  // has stood for half a minute, and the beats of that second are lost. Where nobody looks it stands.
  const p = await player(`s("bd*2")`, { args: { autoplay: false } }), clock = () => p.inFrame(() => globalThis.__peakOf.map((context) => context.state).join());
  await p.until(() => p.inFrame(() => !!globalThis.__player && !document.getElementById("play-btn").disabled));
  const press = async () => (await p.frame().$("#play-btn")).click();
  await press();
  await p.until(p.playing);
  await sleep(1000);
  await press();
  await sleep(9000);
  const seen = await clock();
  await p.page.evaluate(() => { document.querySelector("iframe").style.marginTop = "9000px"; });
  const stands = await p.until(async () => (await clock()) === "suspended", 15_000);
  await p.page.evaluate(() => { document.querySelector("iframe").style.marginTop = ""; });
  const again = await p.until(async () => (await clock()) === "running", 3000);
  check(seen === "running" && stands && again, "the clock of a player that has stopped goes on while somebody looks, stands when nobody does, and goes again before Play is pressed", JSON.stringify({ seen, stands, again }));
  await p.close();
}

await browser.close();
finish();
