import { readFileSync, readdirSync } from "node:fs";
import { devices } from "playwright";
import { BROWSER, engine } from "./engine.mjs";

export { BROWSER, engine };

/**
 * A local Worker writes its own address over ours in every header, the pages' connect-src among
 * them, so there (and only there) a page may not fetch the recorded instruments and says so.
 */
export const localWorkerNoise = (error, worker) => /127\.0\.0\.1|localhost/.test(worker) && /\/(recordings|sounds)\/\d+\//.test(error);

/** The live player with Strudel in it, as the local server saves one. */
export const withStrudel = (page) => page.replace("</head>", () => `<script>${strudelFile().text}</script></head>`);
/** Strudel as it was built: its name and what is in it. */
export function strudelFile() {
  const folder = new URL("../../dist/engine/", import.meta.url);
  const name = readdirSync(folder).find((entry) => /^strudel-.*\.js$/.test(entry));
  if (!name) throw new Error("No built strudel-*.js found in dist/engine/");
  return { name, text: readFileSync(new URL(name, folder), "utf8") };
}
/** Stage figures as they were built: their name and what is in them. */
export function stageFiguresFile() {
  const folder = new URL("../../dist/engine/", import.meta.url);
  const name = readdirSync(folder).find((entry) => /^stage-figures-.*\.js$/.test(entry));
  if (!name) throw new Error("No built stage-figures-*.js found in dist/engine/");
  return { name, text: readFileSync(new URL(name, folder), "utf8") };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** What the policy of a player's page refused (dev/vite.config.ts): in a chat it would be missing. */
const refused = new Set();
const TELL_REFUSED = `if (location.pathname.startsWith("/widgets/")) addEventListener("securitypolicyviolation", (e) => console.warn("[refused] " + e.effectiveDirective + " " + e.blockedURI))`;

export function createReporter() {
  let failed = 0;
  const ok = (msg) => console.log(`✓ ${msg}`);
  const fail = (msg) => {
    failed++;
    console.error(`✗ ${msg}`);
    process.exitCode = 1;
  };
  const check = (cond, msg, detail = "") =>
    cond ? ok(msg) : fail(detail ? `${msg} — ${detail}` : msg);
  const finish = () => {
    if (refused.size) fail(`the page's policy refused: ${[...refused].join(", ")}`);
    console.log(failed ? `${failed} failed` : "all passed");
    process.exitCode = failed ? 1 : 0;
  };
  return {
    ok,
    fail,
    check,
    finish,
    get failed() {
      return failed;
    },
  };
}

/** Half a second of PCM for tests that need a decodable signal, not a particular recording. */
export function testTone() {
  const rate = 44100, bytes = Buffer.alloc(44 + rate);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(36 + rate, 4);
  bytes.write("WAVEfmt ", 8);
  [16, 1 | (1 << 16), rate, 2 * rate, 2 | (16 << 16)].forEach((x, i) => bytes.writeUInt32LE(x, 16 + 4 * i));
  bytes.write("data", 36);
  bytes.writeUInt32LE(rate, 40);
  for (let i = 0; i < rate / 2; i++) bytes.writeInt16LE(Math.round(20000 * Math.sin((2 * Math.PI * 330 * i) / rate)), 44 + 2 * i);
  return bytes;
}

/**
 * The plain and session checks measure UI and timing, not the availability of GitHub's raw files.
 * Answer just their drum requests; exercise the real loader, decoder and audio graph as usual.
 */
export async function useTestDrums(page) {
  const { packs } = JSON.parse(readFileSync(new URL("../../src/strudel/maps.json", import.meta.url), "utf8"));
  const names = ["bd", "hh", "RolandTR909_bd", "RolandTR909_hh"];
  const urls = new Set(packs.flatMap((pack) => names.flatMap((name) =>
    (pack[name] ?? []).map((file) => new URL(file, pack._base).href))));
  const body = testTone();
  await page.route((url) => urls.has(url.href), (route) =>
    route.fulfill({ contentType: "audio/wav", headers: { "access-control-allow-origin": "*" }, body }));
}

/** Init script tapping every AudioContext's destination and tracking peak in `globalThis.__peak`; the contexts are in `__peakOf`. */
export const LEVEL_TAP = `(() => {
  if (!globalThis.BaseAudioContext) return;
  const desc = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'destination');
  const taps = new WeakMap();
  globalThis.__peak = 0;
  globalThis.__peakOf = [];
  Object.defineProperty(BaseAudioContext.prototype, 'destination', { configurable: true, get() {
    if (typeof this.createAnalyser !== 'function' || this instanceof OfflineAudioContext) return desc.get.call(this);
    let t = taps.get(this);
    if (!t) {
      const real = desc.get.call(this), g = this.createGain(), a = this.createAnalyser();
      a.fftSize = 512; g.connect(real); g.connect(a);
      Object.defineProperty(g, 'maxChannelCount', { value: real.maxChannelCount || 2 });
      const buf = new Float32Array(512);
      setInterval(() => {
        a.getFloatTimeDomainData(buf);
        let p = 0;
        for (const v of buf) p = Math.max(p, Math.abs(v));
        globalThis.__peak = Math.max(globalThis.__peak, p);
      }, 10);
      t = g; taps.set(this, t); globalThis.__peakOf.push(this);
    }
    return t;
  } });
})();`;

/** Init script recording per-sample peak levels into `globalThis.__levels`, binned by `cycle()`. */
export function cycleLevelTap({ fftSize = 512, intervalMs = 10, includeTime = false } = {}) {
  const sample = includeTime
    ? `[this.currentTime, peak, typeof globalThis.cycle === 'function' ? globalThis.cycle() : NaN]`
    : `[peak, typeof globalThis.cycle === 'function' ? globalThis.cycle() : NaN]`;
  return `(() => {
  if (!globalThis.BaseAudioContext) return;
  const desc = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'destination');
  const taps = new WeakMap();
  globalThis.__levels = [];
  Object.defineProperty(BaseAudioContext.prototype, 'destination', { configurable: true, get() {
    if (typeof this.createAnalyser !== 'function' || this instanceof OfflineAudioContext) return desc.get.call(this);
    let t = taps.get(this);
    if (!t) {
      const real = desc.get.call(this), g = this.createGain(), a = this.createAnalyser();
      a.fftSize = ${fftSize}; g.connect(real); g.connect(a);
      Object.defineProperty(g, 'maxChannelCount', { value: real.maxChannelCount || 2 });
      const buf = new Float32Array(a.fftSize);
      setInterval(() => {
        a.getFloatTimeDomainData(buf);
        let peak = 0;
        for (const v of buf) peak = Math.max(peak, Math.abs(v));
        globalThis.__levels.push(${sample});
      }, ${intervalMs});
      t = g; taps.set(this, t);
    }
    return t;
  } });
})();`;
}

export function sessionApi(origin) {
  const post = async (path, body) => {
    const res = await fetch(`${origin}${path}`, {
      method: "POST",
      headers: { "content-type": "text/plain;charset=UTF-8" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return [res.status, await res.json()];
  };
  const create = async (opens) => (await post("/session/new", opens))[1].id;
  const state = async (id, query = "") =>
    (await (await fetch(`${origin}/session/${id}/state${query}`)).json()).text;
  const update = (id, body) => post(`/session/${id}/update`, body);
  const waitFor = async (id, re, ms = 8000, query = "") => {
    let text = "";
    for (let t = 0; t < ms; t += 250) {
      text = await state(id, query);
      if (re.test(text)) return text;
      await sleep(250);
    }
    return text;
  };
  return { post, create, state, update, waitFor };
}

export async function openPage(
  browser,
  {
    viewport = { width: 1200, height: 900 },
    deviceScaleFactor,
    acceptDownloads,
    colorScheme,
    initScripts = [],
    permissions,
    permissionsOrigin,
  } = {},
) {
  const contextOptions = { viewport };
  if (deviceScaleFactor !== undefined) contextOptions.deviceScaleFactor = deviceScaleFactor;
  if (acceptDownloads !== undefined) contextOptions.acceptDownloads = acceptDownloads;
  if (colorScheme !== undefined) contextOptions.colorScheme = colorScheme;
  const context = await browser.newContext(contextOptions);
  for (const script of [TELL_REFUSED, ...initScripts]) await context.addInitScript(script);
  if (permissions) {
    await context.grantPermissions(
      permissions,
      permissionsOrigin ? { origin: permissionsOrigin } : undefined,
    );
  }
  const page = await context.newPage();
  // SLOW=5: as on a machine five times slower. What fails once in a while on a busy one fails then.
  if (Number(process.env.SLOW) > 1) await (await context.newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.SLOW) });
  page.on("console", (message) => { const [, what] = /^\[refused\] (.*)/.exec(message.text()) ?? []; if (what) refused.add(what); });
  return { context, page };
}

/** Safari on its side leaves a page this much of an iPhone. */
export const ON_ITS_SIDE = { width: 844, height: 340 };
/** A shared page on an iPhone, with the player in it. `tap` is a finger's, on what is in sight once it has been scrolled to. */
export async function onPhone(browser, url, { viewport = devices["iPhone 14"].viewport } = {}) {
  const { defaultBrowserType: _, ...iPhone } = devices["iPhone 14"];
  const context = await browser.newContext({ ...iPhone, viewport }), page = await context.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(url);
  const frame = await (await page.waitForSelector("#stage iframe", { timeout: 20000 })).contentFrame();
  const tap = async (selector, n = 0) => {
    const one = frame.locator(selector).nth(n);
    await one.waitFor({ timeout: 20000 });
    await one.evaluate((e) => {
      const foot = document.querySelector(".foot"), { top, bottom } = e.getBoundingClientRect();
      if (!foot.contains(e) && (top < 0 || bottom > foot.getBoundingClientRect().top)) e.scrollIntoView({ block: "end" });
      const under = e.getBoundingClientRect().bottom - foot.getBoundingClientRect().top;
      if (!foot.contains(e) && under > 0) document.querySelector(".main").scrollBy({ top: under + 8, behavior: "instant" });
    });
    await sleep(150);
    const { x, y, width, height } = await one.boundingBox();
    await page.touchscreen.tap(x + width / 2, y + height / 2);
  };
  /** Which part of it is between the top of the player and its foot. */
  const inSight = (selector) => frame.evaluate((selector) => {
    const { top, bottom, left, right } = document.querySelector(selector).getBoundingClientRect(), foot = document.querySelector(".foot").getBoundingClientRect().top;
    return { wide: Math.round(right - left), high: Math.round(bottom - top), seen: Math.round(Math.max(0, Math.min(bottom, foot) - Math.max(0, top))) };
  }, selector);
  return { context, page, frame, tap, inSight, errors };
}

export async function waitForWidgetFrame(page, match = "/widgets/", timeoutMs = 10000) {
  const frame = () => page.frames().find((f) => f.url().includes(match));
  const steps = Math.ceil(timeoutMs / 100);
  for (let i = 0; i < steps && !frame(); i++) await sleep(100);
  const found = frame();
  if (!found) throw new Error("the widget never loaded");
  return { frame, widget: found };
}

export async function loadHarness(
  page,
  harnessUrl,
  { preset, meta, args, frameMatch = "/widgets/" } = {},
) {
  await page.goto(harnessUrl);
  await page.waitForFunction(
    () => document.getElementById("state")?.textContent?.startsWith("connected"),
    null,
    { timeout: 30000 },
  );
  if (preset) await page.evaluate((p) => window.__harness.usePreset(p), preset);
  if (meta) await page.evaluate((m) => window.__harness.setResultMeta(m), meta);
  if (args !== undefined) await page.fill("#args", JSON.stringify(args));
  await page.click("#send");
  return waitForWidgetFrame(page, frameMatch);
}
