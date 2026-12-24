// The set: the built player in the dev harness, with the harness's own furniture put away, a hand, and the
// held clock (clock.js): the player waits for each picture, so none can be late or missing.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const TREE = path.resolve(here, "../../..");
/** Takes and cuts stay out of git. */
export const WORK = process.env.SHOW_WORK ?? path.join(os.tmpdir(), "ms-showcase");
/** The tree whose player is filmed, built: this one, or another to try. */
const PLAYER = process.env.PLAYER ?? TREE;
const PORT = process.env.HARNESS_PORT ?? "5251";
const FPS = 60;
/** Pictures are taken this much larger and made smaller, so that fine lines stay fine. */
const FINE = 2;
const FF = process.env.FFMPEG ?? "ffmpeg";
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

async function harness() {
  const base = `http://127.0.0.1:${PORT}/`;
  const up = () => fetch(base).then((r) => r.ok, () => false);
  if (await up()) return { base, stop() {} };
  const vite = spawn("bunx", ["vite", "--config", "dev/vite.config.ts", "--host", "127.0.0.1", "--port", PORT, "--strictPort"], { cwd: PLAYER, stdio: "ignore" });
  for (let i = 0; i < 120 && !(await up()); i++) await pause(250);
  return { base, stop: () => vite.kill() };
}

// Sounds and the Strudel player come from the net in the widget. Each is fetched once and kept,
// so that a second take is the same as the first. What the player asks its own site for, the instruments and the engine, comes from the filmed tree.
async function shelves(context, dist) {
  const shelf = path.join(WORK, "cache");
  fs.mkdirSync(shelf, { recursive: true });
  const cors = { "access-control-allow-origin": "*" };
  await context.route(/\/widgets\/[\w.-]+\.html/, (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: fs.readFileSync(path.join(dist, path.basename(new URL(route.request().url()).pathname))) }));
  await context.route(/^https:\/\/music-studio\.linxule\.com\//, (route) => {
    const file = path.join(PLAYER, "worker/static", path.normalize(new URL(route.request().url()).pathname));
    const contentType = { ".js": "text/javascript", ".mp3": "audio/mpeg", ".json": "application/json" }[path.extname(file)] ?? "application/octet-stream";
    return fs.existsSync(file) ? route.fulfill({ headers: cors, contentType, body: fs.readFileSync(file) }) : route.fulfill({ status: 404, headers: cors });
  });
  await context.route((url) => url.protocol === "https:" && url.hostname !== "music-studio.linxule.com", async (route) => {
    const file = path.join(shelf, crypto.createHash("sha1").update(route.request().url()).digest("hex"));
    if (!fs.existsSync(file + ".json")) {
      const got = await route.fetch().catch(() => null);
      if (!got) return route.abort();
      fs.writeFileSync(file, await got.body());
      fs.writeFileSync(file + ".json", JSON.stringify({ status: got.status(), type: got.headers()["content-type"] ?? "application/octet-stream", url: route.request().url() }));
    }
    const { status, type } = JSON.parse(fs.readFileSync(file + ".json", "utf8"));
    return route.fulfill({ status, headers: { ...cors, "content-type": type }, body: fs.readFileSync(file) });
  });
}

const FURNITURE = `
  .bar, .left { display: none !important }
  html, body { margin: 0 !important; overflow: hidden !important; background: var(--film-ground) !important }
  .cols, .right { display: block !important; position: static !important; margin: 0 !important; padding: 0 !important; border: 0 !important; height: auto !important; max-width: none !important; overflow: visible !important; background: none !important }
  .cols { position: absolute !important; left: 0; top: 0; width: 100vw; transform-origin: 0 0; transform: scale(var(--z, 1)) translate(calc(var(--x, 0) * -1px), calc(var(--y, 0) * -1px)) }
  #frame-wrap { position: absolute !important; left: 0; top: 0; width: var(--film-width) !important; height: var(--film-height) !important; border: 0 !important; background: none !important }
  #widget-frame { display: block; width: 100% !important; height: 100% !important; min-height: 0 !important; border: 0 !important; border-radius: 0 !important; background: var(--film-ground) !important }
  #hand { position: fixed; z-index: 9; left: 0; top: 0; width: 26px; height: 26px; margin: -13px 0 0 -13px; border-radius: 50%; background: var(--film-hand); opacity: 0; pointer-events: none }
`;
const HAND = { light: "rgba(117, 88, 115, 0.42)", dark: "rgba(211, 182, 208, 0.5)" };
const smooth = (p) => p * p * p * (p * (6 * p - 15) + 10);

/**
 * One take: `css` is the room the page has, `dpr` what one of its pixels becomes in the picture, `room` the player's own width and height.
 * Everything happens on the held clock, in seconds: `at(t, what)` for things that happen, `move(name, to, t, seconds)` for what glides.
 */
export async function openSet({ name, css: [W, H], dpr, room: [wide, high] = [W, H], kind = "sheet", theme = "light", ground = "#ffffff" }) {
  const dir = path.join(WORK, "takes", name), dist = path.join(PLAYER, "dist");
  if (!fs.existsSync(path.join(dist, kind === "sheet" ? "mcp-app.html" : "strudel-app.html"))) throw new Error(`${dist}: build the player first (bun run build)`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const stage = await harness();
  const browser = await chromium.launch({ headless: true, args: (process.env.CHROME_ARGS ?? "--use-angle=metal --enable-gpu --ignore-gpu-blocklist").split(" ") });
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: dpr * FINE, colorScheme: theme });
  await context.addInitScript({ path: path.join(here, "clock.js") });
  await shelves(context, dist);
  const page = await context.newPage(), said = [];
  page.on("pageerror", (e) => said.push(`error: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && said.push(`console: ${m.text().slice(0, 300)}`));
  await page.goto(`${stage.base}?host=Claude&theme=${theme}`);
  const ready = async () => { for (let i = 0; !(await page.evaluate(() => window.__harness?.ready)); i++) { if (i > 600) throw new Error("waited 30 s for the harness"); await pause(50); } };
  await ready();
  if (kind === "sheet") { await page.evaluate(() => window.__harness.usePreset("abc-quintet")); await ready(); }
  const widget = () => page.frames().find((f) => f.url().includes("/widgets/"));
  await page.addStyleTag({ content: FURNITURE });
  // The host is whoever holds the frame. This one says which theme it has, and gives the player the whole room.
  await page.evaluate(({ theme, wide, high, ground, hand }) => {
    for (const [k, v] of Object.entries({ ground, hand, width: `${wide}px`, height: `${high}px` })) document.documentElement.style.setProperty(`--film-${k}`, v);
    document.body.append(Object.assign(document.createElement("div"), { id: "hand" }));
    const { bridge } = window.__harness, tell = bridge.setHostContext.bind(bridge);
    bridge.setHostContext = (was) => tell({ ...was, theme, displayMode: "fullscreen", containerDimensions: { width: wide, height: high }, styles: { variables: { "--color-background-primary": ground } } });
    window.__harness.setSizing("fixed");
  }, { theme, wide, high, ground, hand: HAND[theme] });
  await page.evaluate(() => window.__clock.hold());

  const cdp = await context.newCDPSession(page);
  // Without a clip the picture comes in the page's own pixels, whatever the screen's are.
  const clip = { x: 0, y: 0, width: W, height: H, scale: dpr * FINE };
  let frame = 0, film = null;
  const cues = [], glides = [], values = { x: 0, y: 0, z: 1, handX: W * 0.72, handY: H + 60, handShow: 0, handPress: 0 };
  /** What has just changed can be missing in a picture (seen: a bar's letters, for one of sixty). Two that are the same are whole. */
  const picture = async () => {
    const take = async () => (await cdp.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true, clip })).data;
    let one = await take();
    for (let i = 0; i < 6; i++) { const next = await take(); if (next === one) break; one = next; }
    return Buffer.from(one, "base64");
  };

  const set = {
    page, widget,
    get t() { return frame / FPS; },
    at(t, what) { cues.push({ t, what }); },
    move(name, to, t, seconds) { cues.push({ t, what: () => glides.push({ name, from: values[name], to, t, seconds }) }); },
    /** The take starts here: what came before was only getting ready. */
    begins() { const t = set.t; for (const c of [...cues, ...glides]) c.t -= t; frame = 0; },
    /** Hands the player what a model writes. */
    give: (args) => page.evaluate((args) => { window.__harness.setArgs(args); void window.__harness.send(); }, args),

    /** Where the middle of something in the player is in the picture. */
    async spot(selector) {
      const found = await widget().evaluate((s) => { const b = document.querySelector(s)?.getBoundingClientRect(); return b && [b.x + b.width / 2, b.y + b.height / 2]; }, selector);
      if (!found) throw new Error(`nothing on the page answers to ${selector}`);
      return page.evaluate(([x, y]) => { const f = window.__harness.frame, b = f.getBoundingClientRect(), k = b.width / f.offsetWidth; return [b.x + x * k, b.y + y * k]; }, found);
    },
    /** A press that is not in the picture. */
    unseen: (selector) => widget().evaluate((s) => document.querySelector(s).click(), selector),
    /** The hand comes from where it is, and presses at `t`, once or twice. */
    press(t, selector, { travel = 0.6, stay = 0.5, times = 1 } = {}) {
      set.at(t - travel - 0.02, async () => {
        const [x, y] = await set.spot(selector);
        set.move("handX", x, set.t, travel);
        set.move("handY", y, set.t, travel);
        set.move("handShow", 1, set.t, 0.25);
      });
      for (let i = 0; i < times; i++) {
        const now = t + i * 0.15;
        set.move("handPress", 1, now - 0.06, 0.06);
        set.move("handPress", 0, now + 0.03, i + 1 < times ? 0.06 : 0.22);
        set.at(now, async () => {
          await page.mouse.move(...(await set.spot(selector)));
          await page.mouse.down({ clickCount: i + 1 });
          await page.mouse.up({ clickCount: i + 1 });
        });
      }
      set.move("handShow", 0, t + stay, 0.3);
    },
    /** The picture is filled by these things, with `air` around them; `up` is how much of the free room is above. */
    async look(selector, { air = 0.02, up = 0.5 } = {}) {
      const [l, t, r, b] = await widget().evaluate((s) => {
        const all = [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect()).filter((b) => b.width && b.height);
        return [Math.min(...all.map((b) => b.left)), Math.min(...all.map((b) => b.top)), Math.max(...all.map((b) => b.right)), Math.max(...all.map((b) => b.bottom))];
      }, selector), z = Math.min(W / (r - l), H / (b - t)) * (1 - 2 * air);
      Object.assign(values, { z, x: (l + r) / 2 - W / 2 / z, y: t - (H / z - (b - t)) * up });
    },

    async tick() {
      for (let i = 0; i < cues.length; i++) if (cues[i].t <= set.t + 1e-6) { const [{ what }] = cues.splice(i--, 1); await what(); i = -1; }
      for (let i = 0; i < glides.length; i++) {
        const g = glides[i], p = Math.min(1, Math.max(0, (set.t - g.t) / g.seconds));
        values[g.name] = g.from + (g.to - g.from) * smooth(p);
        if (p === 1) glides.splice(i--, 1);
      }
      await page.evaluate(({ v, ms }) => {
        for (const k of ["x", "y", "z"]) document.documentElement.style.setProperty(`--${k}`, v[k]);
        const h = document.getElementById("hand").style;
        h.opacity = v.handShow;
        h.transform = `translate(${v.handX}px, ${v.handY}px) scale(${1 - 0.32 * v.handPress})`;
        return window.__clock.step(ms);
      }, { v: values, ms: 1000 / FPS });
    },
    /** Let the clock run to `t`, taking pictures or not. */
    async run(t, { pictures = false } = {}) {
      while (set.t < t - 1e-6) {
        await set.tick();
        if (pictures) {
          if (!film) {
            film = spawn(FF, ["-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe", "-c:v", "png", "-framerate", String(FPS), "-i", "-", "-vf", `scale=${W * dpr}:${H * dpr}:flags=lanczos`, "-c:v", "libx264rgb", "-preset", "ultrafast", "-qp", "0", path.join(dir, "picture.mkv")], { stdio: ["pipe", "inherit", "inherit"] });
            film.done = new Promise((done, fail) => film.on("close", (code) => (code ? fail(new Error(`ffmpeg ${code}`)) : done())));
          }
          if (!film.stdin.write(await picture())) await new Promise((done) => film.stdin.once("drain", done));
        }
        frame++;
      }
    },
    /** Hold the clock where it is until the widget says yes: what comes over the net takes real time, not the film's. */
    async wait(test, what) {
      for (let i = 0; i < 1200; i++) { if (await widget().evaluate(test)) return; await pause(25); }
      throw new Error(`waited 30 s for ${what}`);
    },
    /** One picture, for assets/. Few colors: a PNG of a third the size. */
    async still(file) {
      execFileSync(FF, ["-hide_banner", "-loglevel", "error", "-y", "-f", "image2pipe", "-c:v", "png", "-i", "-", "-vf", `scale=${W * dpr}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=256:stats_mode=single[p];[b][p]paletteuse=dither=none`, "-frames:v", "1", "-update", "1", file], { input: await picture() });
    },
    /** What was filmed, for assets/: with few colors and small changes from picture to picture a GIF is the smallest, and shows everywhere. */
    async loop(file) {
      film.stdin.end();
      await film.done;
      execFileSync(FF, ["-hide_banner", "-loglevel", "error", "-y", "-i", path.join(dir, "picture.mkv"), "-vf", "fps=25,split[a][b];[a]palettegen=max_colors=200:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle", file]);
    },
    async close() { await browser.close(); stage.stop(); return said; },
  };
  return set;
}
