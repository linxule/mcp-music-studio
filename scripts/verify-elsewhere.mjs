// Our instruments and the shelf on somebody else's Strudel page: worker/static/strudel.js, fetched by the code of a pattern.
//
//   bun run build && node scripts/verify-elsewhere.mjs        # needs the network (unpkg.com) and the recordings; not in CI
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BROWSER, engine } from "./lib/engine.mjs";

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url)), OURS = "https://music-studio.linxule.com", headers = { "access-control-allow-origin": "*" };
let failed = 0;
const check = (name, ok, said = "") => { console.log(`${ok ? "✓" : "✗"} ${name}${said === "" ? "" : ` — ${said}`}`); if (!ok) failed++; };

const browser = await engine.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
for (const version of ["1.4.0", "1.3.0"]) {
  const page = await browser.newPage(), errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.route("https://strudel.test/", (route) => route.fulfill({ contentType: "text/html", body: `<!doctype html><script src="https://unpkg.com/@strudel/repl@${version}"></script><strudel-editor><!--\nsilence\n--></strudel-editor>` }));
  await page.route(`${OURS}/**`, (route) => {
    const path = new URL(route.request().url()).pathname, file = at(`worker/static${path}`);
    return existsSync(file) ? route.fulfill({ body: readFileSync(file), headers, contentType: path.endsWith(".js") ? "text/javascript" : "audio/mpeg" }) : route.fulfill({ status: 404, body: "", headers });
  });
  await page.goto("https://strudel.test/");
  await page.waitForFunction(() => document.querySelector("strudel-editor")?.editor?.repl && globalThis.registerSound, null, { timeout: 90_000 });
  await page.mouse.click(5, 5);
  await page.waitForTimeout(1500);
  const told = await page.evaluate(async (url) => {
    const { repl } = document.querySelector("strudel-editor").editor, audio = getAudioContext(), blocks = [];
    // It counts for itself: Chromium leaves `currentFrame` as it was for a block when the page is just connecting something, and is right again after it. That may be its very first one.
    const module = "registerProcessor('tape', class extends AudioWorkletProcessor { process([[x]]) { this.at = Math.max(currentFrame, (this.at ?? -128) + 128); this.port.postMessage([this.at, x ? x.slice() : new Float32Array(128)]); return true; } })";
    await audio.audioWorklet.addModule(`data:text/javascript,${encodeURIComponent(module)}`);
    const tape = new AudioWorkletNode(audio, "tape");
    tape.port.onmessage = ({ data }) => blocks.push(data);
    getSuperdoughAudioController().output.destinationGain.connect(tape).connect(audio.destination);
    // Twice round: the first time the recordings are still on their way, as with any sample there.
    await repl.evaluate(`setcps(0.5)\nawait import('${url}/strudel.js')\nstack(note("d4 f4 a4 d5").s("violin").clip(.4), note("d2").s("cello").gain(0))`);
    if (repl.state.evalError) return { error: String(repl.state.evalError) };
    await new Promise((resolve) => setTimeout(resolve, 6500));
    repl.stop();
    const start = blocks[0][0], data = new Float32Array(blocks.at(-1)[0] - start + 128), rate = audio.sampleRate;
    for (const [from, block] of blocks) data.set(block, from - start);
    const level = (from, to) => { let sum = 0; const [a, b] = [Math.round(from * rate), Math.round(to * rate)]; for (let i = a; i < b; i++) sum += (data[i] ?? 0) ** 2; return 10 * Math.log10(sum / (b - a) + 1e-12); };
    // It may be an octave off, as such a simple one is; the name of the note is right.
    const hz = (from) => { const a = Math.round(from * rate), n = Math.round(0.06 * rate); let [best, lag] = [-1, 0]; for (let k = Math.round(rate / 900); k < rate / 200; k++) { let [s, e] = [0, 1e-9]; for (let i = a; i < a + n; i++) { s += data[i] * data[i + k]; e += data[i + k] ** 2; } const like = s / Math.sqrt(e); if (like > best) [best, lag] = [like, k]; } return rate / lag; };
    // The last eight notes there are, counted back from where it stopped: half a second apart.
    const beats = []; for (let t = 2; t < data.length / rate - 0.6; t += 0.01) if (level(t, t + 0.02) > -40 && level(t - 0.03, t - 0.01) < level(t, t + 0.02) - 12 && (!beats.length || t - beats.at(-1) > 0.3)) beats.push(t);
    return { names: (await import(`${url}/strudel.js`)).names.length, beats: beats.slice(1).map((t, i) => Math.round(1000 * (t - beats[i]))), notes: beats.map((t) => Math.round(69 + 12 * Math.log2(hz(t + 0.12) / 440))), known: ["violin", "studio_piano", "trio_bd", "rhodes", "chapel"].every((name) => getSound(name)) };
  }, OURS);
  console.log(`── @strudel/repl ${version}`);
  check("one line of code brings them", !told.error && told.known && told.names > 50, told.error ?? `${told.names} names`);
  check("a violin plays in time and in tune", !told.error && told.beats.length >= 5 && told.beats.every((ms) => Math.abs(ms - 500) <= 40) && told.notes.every((n, i) => (n - [62, 65, 69, 74][(i + [62, 65, 69, 74].findIndex((m) => (m - told.notes[0]) % 12 === 0)) % 4]) % 12 === 0), JSON.stringify([told.beats, told.notes]));
  check("no errors", errors.length === 0, errors.join("; ").slice(0, 200));
  await page.close();
}
await browser.close();
console.log(failed ? `\n✗ ${failed} failed (${BROWSER})` : `\nall well (${BROWSER})`);
process.exit(failed ? 1 : 0);
