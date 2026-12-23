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

/** A player on a page of its own. `run` replaces the code, as Ctrl+Enter does. */
async function player(code, { routes = {} } = {}) {
  const { context, page } = await openPage(browser, { viewport: { width: 900, height: 900 }, initScripts: [LEVEL_TAP, DRAW_COUNT] });
  for (const [url, handler] of Object.entries(routes)) await page.route(url, handler);
  const { frame } = await loadHarness(page, HARNESS, { args: { code, autoplay: true } });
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
    playing: () => inFrame(() => document.querySelector("strudel-editor")?.editor?.repl?.scheduler?.started === true),
    run: (next) => inFrame((c) => { const { editor } = document.querySelector("strudel-editor"); editor.setCode(c); return editor.evaluate(true); }, next),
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
  let refused = 0;
  const p = await player(`note("c3*4").s("supersaw")`, {
    routes: { "**/@strudel/repl@*": (route) => (refused++ ? route.continue() : route.abort()) },
  });
  const retry = await p.frame().waitForSelector(".retry-btn", { timeout: 15000 }).catch(() => null);
  // Through the DOM, not the mouse: a mouse press would load the worklets the next check is about.
  await retry?.evaluate((button) => button.click());
  check(await p.until(p.playing), "a player that could not load Strudel plays after Retry");
  const saw = await p.peak(1500);
  check(saw > 0.02, "a worklet sound is heard without a click", `peak ${saw.toFixed(3)}`);

  await p.run(`stack(...Array(16).fill(0).map(() => note("c2*4").s('sawtooth').gain(2)))`);
  await sleep(300);
  const loud = await p.peak(1500);
  check(loud > 0.2 && loud < 1.5, "a piece far too loud is held near full scale", `peak ${loud.toFixed(2)}`);

  await p.run(`s("bd nosuchsound")`);
  check(await p.until(async () => /sound not found: nosuchsound/.test(await p.told()), 8000), "the model hears that a sound does not exist");

  await p.run(`silence`);
  check(await p.until(async () => /produces NO events/.test(await p.told()), 3000), "the model hears that a pattern is silent");

  await p.run(`s("bd*4")`);
  await p.inFrame(() => document.querySelector("strudel-editor").editor.repl.stop());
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
  const p = await player(`globalThis.__first = initHydra.__musicStudioWrapped === true
globalThis.__hydra = await initHydra({ feedStrudel: true })
globalThis.__rest = H("~")
src(s0).out()
note("c3 e3").s('sawtooth').pianoroll()`);
  await p.until(p.playing);
  const rollHidden = () => p.inFrame(() => getComputedStyle(document.getElementById("test-canvas")).display === "none");
  check(await p.inFrame(() => globalThis.__first), "the first initHydra() of a session is the widget's own");
  check((await p.inFrame(() => { try { return globalThis.__rest(); } catch (e) { return String(e); } })) === 0, "a rest under the playhead reads as 0 in a shader");
  await p.until(rollHidden, 3000);
  await p.run(await p.inFrame(() => document.querySelector("strudel-editor").editor.code));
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

await browser.close();
finish();
