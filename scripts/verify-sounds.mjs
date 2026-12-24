// The shelf and the sounds of one's own in a real browser: heard by rendering them.
// Usage: bun scripts/verify-sounds.mjs        BROWSER=webkit for Safari's engine; NET=1 also times real sources
import { createServer } from "node:http";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { BROWSER, engine as browserEngine } from "./lib/engine.mjs";
import { strudel } from "./lib/strudel.mjs";
import { KITS, makerOf, ROOMS, THINGS } from "../src/strudel/sounds/shelf.ts";
import { TWELVE } from "../src/strudel/sounds/twelve.ts";
import maps from "../src/strudel/maps.json" with { type: "json" };

/** What somebody recorded out of doors does not begin on a beat. */
const PLACES = new Set(["yellowstone", "sounds-of-changes", "solar"]);

const root = fileURLToPath(new URL("..", import.meta.url));
const outDir = mkdtempSync(join(tmpdir(), "sounds-"));
await build({ root: join(root, "dev"), logLevel: "error", plugins: [strudel(root), viteSingleFile()], build: { target: "es2022", outDir, rollupOptions: { input: join(root, "dev/sounds.html") } } });
const html = readFileSync(join(outDir, "sounds.html"));
const server = createServer((_, response) => { response.setHeader("content-type", "text/html"); response.end(html); }).listen(0, "127.0.0.1");
await new Promise((ready) => server.once("listening", ready));
const address = `http://127.0.0.1:${server.address().port}/`;

const browser = await browserEngine.launch({ args: ["--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const context = await browser.newContext();
const SHELF = "https://music-studio.linxule.com/sounds/1/";
await context.route(`${SHELF}**`, (route) => {
  const file = join(root, "worker/static/sounds/1", decodeURIComponent(new URL(route.request().url()).pathname.split("/sounds/1/")[1]));
  return route.fulfill({ body: readFileSync(file), headers: { "access-control-allow-origin": "*", "content-type": file.endsWith(".json") ? "application/json" : file.endsWith(".mp3") ? "audio/mpeg" : "audio/flac" } });
});
const page = await context.newPage();
page.on("pageerror", (error) => console.log("  page:", error.message));
let failed = 0;
const check = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${more === "" ? "" : ` (${more})`}`); };
const open = async () => { await page.goto(address); await page.waitForFunction(() => window.own); };
await open();

/** Renders so many cycles, and gives the loudest of each step in decibels. */
const steps = (code, { to = 1, parts = 8, cps = 0.5 } = {}) => page.evaluate(async ({ code, to, parts, cps }) => {
  const evaluated = await engine.evaluate(code);
  if (!evaluated.ok) return { problem: evaluated.problem.message };
  const buffer = await engine.render(evaluated.piece, { from: 0, to, cps, tailSeconds: 0 }), size = Math.floor(buffer.length / parts);
  const data = buffer.getChannelData(0);
  return { levels: Array.from({ length: parts }, (_, i) => { let most = 0; for (let k = i * size; k < (i + 1) * size; k++) most = Math.max(most, Math.abs(data[k])); return Math.round(20 * Math.log10(most || 1e-6)); }) };
}, { code, to, parts, cps });

// ------------------------------------------------------------- the shelf
// Our player passes over our own list where it stands: what Strudel's page does with it is heard by way of another address.
const OWN = `samples('${SHELF}strudel.json')\n`, ELSEWHERE = "https://sounds.example/strudel.json", load = `samples('${ELSEWHERE}')\n`;
await context.route(ELSEWHERE, (route) => route.fulfill({ body: readFileSync(join(root, "worker/static/sounds/1/strudel.json")), headers: { "access-control-allow-origin": "*", "content-type": "application/json" } }));
const BEAT = "bd hh sd oh rim cb lt cr";
const silent = [], late = [];
for (const name of Object.keys(THINGS).filter((name) => !ROOMS.has(name))) {
  const { problem, begins, most } = await page.evaluate(async (code) => {
    const it = await engine.evaluate(code);
    if (!it.ok) return { problem: it.problem.message };
    const buffer = await engine.render(it.piece, { from: 0, to: 1, cps: 1, tailSeconds: 0 }), data = buffer.getChannelData(0), most = data.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    return { most, begins: data.findIndex((v) => Math.abs(v) > most / 30) / buffer.sampleRate };
  }, `s("${name}")`);
  if (problem || !(most > 0.01)) silent.push(problem ?? `${name} ${most}`);
  else if (begins > 0.03 && !PLACES.has(makerOf(name))) late.push(`${name} ${Math.round(1000 * begins)} ms`);
}
check("everything else on the shelf sounds without a note", silent.length === 0, silent.join(", "));
// An MP3 that a browser gives back with its padding would begin 25 ms late and more.
check("and begins on the beat", late.length === 0, late.join(", "));
const here = Object.fromEntries(await Promise.all(KITS.map(async ({ name }) => [name, await steps(`s("${BEAT}").bank("${name}")`)])));
const [chapel, hall] = [await steps(`s("bd ~ ~ ~").room(1).ir("chapel")`), await steps(`s("bd ~ ~ ~").room(1).ir("concerthall")`)];
check("a kick in the chapel is still there when the one in the hall has long gone", !chapel.problem && !hall.problem && chapel.levels[7] > -50 && chapel.levels[7] > hall.levels[7] + 10, `${chapel.problem ?? chapel.levels.join(" ")} / ${hall.problem ?? hall.levels.join(" ")}`);
const rough = [];
for (const { id, code, cycles } of TWELVE) {
  const it = await page.evaluate(async ([code, to]) => {
    heard.length = 0;
    const { ok, piece, problem } = await engine.evaluate(code);
    if (!ok) return problem.message;
    const { loudness, faults } = toneOf(audioOf(await engine.render(piece, { from: 0, to, tailSeconds: 1 })));
    return heard.length ? heard.join("; ") : loudness.integrated < -21 || loudness.integrated > -17 || loudness.truePeak > -0.5 ? `${loudness.integrated.toFixed(1)} LUFS, ${loudness.truePeak.toFixed(1)} dBTP` : faults.filter(({ kind }) => /click|clipping/.test(kind)).map(({ kind, times, from }) => `${kind} ${times} at ${from.toFixed(2)}`).join(", ");
  }, [code, cycles]);
  if (it) rough.push(`${id}: ${it}`);
}
check("the twelve play, all about as loud, with their peaks under the top", rough.length === 0, rough.join(" | "));
/** When a zither begins, in milliseconds: at once with us, and 25 and more after the beat as a plain list has it. */
const zither = (before) => page.evaluate(async (code) => { const { piece } = await engine.evaluate(code), data = (await engine.render(piece, { from: 0, to: 1, cps: 1, tailSeconds: 0 })).getChannelData(0), most = data.reduce((m, v) => Math.max(m, Math.abs(v)), 0); return Math.round(1000 * data.findIndex((v) => Math.abs(v) > most / 30) / 48000); }, `${before}s("zither")`);
const [own, next] = [await zither(OWN), await zither("")];
check("our own list, loaded here, takes nothing from the sounds that are here", own < 15 && next < 15, `the zither begins after ${own} ms, and after ${next} in the piece that comes then`);
// Only now: what a piece loads stays for all that come after it.
const elsewhere = await zither(load);
check("and the check would hear it if it did", elsewhere >= 15, `after ${elsewhere} ms from the list as Strudel reads it`);
for (const { name } of KITS) {
  const there = await steps(`${load}s("${BEAT}").bank("${name}")`);
  check(`${name} plays, here and from its list as at strudel.cc`, [here[name], there].every(({ problem, levels }) => !problem && levels.every((l) => l > -40)), `${here[name].problem ?? here[name].levels.join(" ")} / ${there.problem ?? there.levels.join(" ")}`);
}
const plain = await steps(`s("bd sd bd sd")`, { parts: 4 }), boom = await steps(`${load}s("bd sd bd sd").bank("boom")`, { parts: 4 });
check("a kit of ours is as loud as the one that plays without a name", plain.levels.every((l, i) => Math.abs(l - boom.levels[i]) < 5), `${plain.levels} / ${boom.levels}`);

// ------------------------------------------- as Strudel plays its samples
const differences = await page.evaluate(async () => {
  // A second and a half that is nowhere the same: any slip is seen.
  const rate = 48_000, buffer = decoder.createBuffer(1, 1.5 * rate, rate), data = buffer.getChannelData(0);
  let seed = 1;
  for (let i = 0, y = 0; i < data.length; i++) { seed = (seed * 16807) % 2147483647; y += 0.15 * (seed / 2147483647 - 0.5 - y); data[i] = 0.8 * y; }
  const wav = (() => { const v = new DataView(new ArrayBuffer(44 + 4 * data.length)), t = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0))); t(0, "RIFF"), v.setUint32(4, 36 + 4 * data.length, true), t(8, "WAVEfmt "), v.setUint32(16, 16, true), v.setUint16(20, 3, true), v.setUint16(22, 1, true), v.setUint32(24, rate, true), v.setUint32(28, 4 * rate, true), v.setUint16(32, 4, true), v.setUint16(34, 32, true), t(36, "data"), v.setUint32(40, 4 * data.length, true); data.forEach((x, i) => v.setFloat32(44 + 4 * i, x, true)); return v.buffer; })();
  const url = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
  engine.sounds.register("ours", recording(() => ({ buffer, pitch: null }), shaping));
  const out = {};
  for (const how of ["", ".chop(8)", ".slice(4, \"0 2 1 3\")", ".loopAt(2)", ".loopAt(2).chop(8)", ".speed(-1)", ".speed(\"1 2 -0.5 1\")", ".cut(1).fast(4)", ".clip(0.5)", ".fast(2).attack(0.1).release(0.2)", ".begin(0.3).end(0.6).loop(1).clip(1)", ".note(\"c3 e2\")", ".fit()", ".striate(4)", ".splice(4, \"0 3\")", ".penv(12).pattack(0.1)"]) {
    const render = async (name) => {
      const it = await engine.evaluate(`samples({ theirs: '${url}' })\ns("${name}")${how}`);
      if (!it.ok) throw new Error(`${how}: ${it.problem.message}`);
      return (await engine.render(it.piece, { from: 0, to: 2, cps: 0.5, tailSeconds: 0 })).getChannelData(0);
    };
    const [a, b] = [await render("theirs"), await render("ours")];
    let most = 0, off = 0;
    // Where a note begins between two samples, Strudel lets one of them through before the envelope takes hold: a tick. Ours does not. Two in a row must be the same.
    for (let i = 1; i < a.length; i++) { most = Math.max(most, Math.abs(a[i])); off = Math.max(off, Math.min(Math.abs(a[i] - b[i]), Math.abs(a[i - 1] - b[i - 1]))); }
    out[how || "alone"] = [Math.round(20 * Math.log10(most || 1e-9)), Math.round(20 * Math.log10(off || 1e-9))];
  }
  // And the comparison can tell: the same, a hundredth of a semitone higher.
  engine.sounds.register("ours", recording(() => ({ buffer, pitch: 35.99 }), shaping));
  const slip = await Promise.all(["theirs", "ours"].map(async (name) => (await engine.render((await engine.evaluate(`samples({ theirs: '${url}' })\nnote("c2").s("${name}")`)).piece, { from: 0, to: 2, cps: 0.5, tailSeconds: 0 })).getChannelData(0)));
  out.slip = Math.round(20 * Math.log10(slip[0].reduce((most, v, i) => Math.max(most, Math.abs(v - slip[1][i])), 0)));
  return out;
});
const { slip, ...compared } = differences;
check("a slip of a hundredth of a semitone would be seen", slip > -50, `${slip} dB`);
for (const [how, [level, off]] of Object.entries(compared)) check(`${how} sounds as Strudel's own sample does`, level > -40 && off < level - 60, `level ${level} dB, difference ${off} dB`);

// --------------------------------------------------------------- one's own
const bytes = [...readFileSync(join(root, "worker/static/sounds/1/boom/cb-0.flac"))];
const added = await page.evaluate(async (bytes) => { const { cuts, ...it } = await own.add("Kitchen bell.flac", new Uint8Array(bytes).buffer, "file"); return it; }, bytes);
check("a file becomes a sound, and is kept", added.name === "mine" && added.kept, JSON.stringify(added));
const line = await steps(added.line, { parts: 4 });
check("its first line plays", !line.problem && line.levels.some((l) => l > -30), line.problem ?? line.levels.join(" "));
await open();
check("it is there again when the page is", await page.evaluate(async () => (await own.restore()).some(({ name, title }) => name === "mine" && title === "Kitchen bell.flac")));
const again = await steps(`s("mine*4")`, { parts: 4 });
check("and plays", !again.problem && again.levels.every((l) => l > -30), again.problem ?? again.levels.join(" "));

const said = await page.evaluate(() => own.standIn(["bd", "my_door"]));
const standin = await steps(`s("my_door*4").chop(2)`, { parts: 4 });
check("what is somebody else's is said, and stood in for", /"my_door" is a sound from the device/.test(said) && standin.levels.every((l) => l > -40), standin.levels.join(" "));

const line2 = await page.evaluate(() => { const { buffer, pitch } = own.take("mine"); return carried("my_bell", { rate: buffer.sampleRate, channels: [buffer.getChannelData(0)], pitch }, 60_000); });
const sent = await steps(`${line2.line}\ns("my_bell*4")`, { parts: 4 });
check("it goes along inside the code", !sent.problem && sent.levels.every((l) => l > -30), `${line2.line.length} characters at ${line2.rate} Hz: ${sent.problem ?? sent.levels.join(" ")}`);
await page.evaluate(() => own.remove("mine"));

if (BROWSER === "chromium") {
  const mic = await page.evaluate(async () => {
    const levels = [], context = new AudioContext(), tracks = [], get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (asked) => { const stream = await get(asked); tracks.push(...stream.getTracks()); return stream; };
    const { seconds, name, cuts } = await own.add("Recording", await listen({ seconds: 2.5, onLevel: (l) => levels.push(l) }, context), "microphone");
    const ended = tracks.map(({ readyState }) => readyState);
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError"));
    const refused = await listen({ seconds: 1 }).catch((e) => e.message);
    return { seconds, name, cuts: cuts.length, levels: levels.length, loudest: Math.max(...levels), ended, refused };
  });
  check("a few seconds of the microphone are a sound", mic.seconds > 0.1 && mic.loudest > 0.01 && mic.levels > 10, JSON.stringify(mic));
  check("and the microphone is let go", mic.ended.length > 0 && mic.ended.every((s) => s === "ended"));
  check("a refusal is said in words", /not allowed here/.test(mic.refused));
}
const heard = await page.evaluate(() => heard);
check("nothing was missing", heard.length === 0, heard.join("; ").slice(0, 300));

// ------------------------------------------- which recordings a note takes: whoever made them is named by this
let recordings = true;
await context.route("https://music-studio.linxule.com/recordings/1/**", (route) => (recordings ? route.fulfill({ body: readFileSync(join(root, "worker/static/recordings/1", new URL(route.request().url()).pathname.split("/").at(-1))), headers: { "access-control-allow-origin": "*", "content-type": "audio/mpeg" } }) : route.abort()));
await context.route("https://paulrosen.github.io/**", (route) => route.abort());
await open();
const taken = (code, load = false) => page.evaluate(async ([code, load]) => {
  const { ok, piece, problem } = await engine.evaluate(code);
  if (!ok) return problem.message;
  if (load) await engine.sounds.load(piece, 0, 1);
  return [...new Set(piece.notes(0, 2).notes.flatMap(engine.sounds.taken))].join(" ");
}, [code, load]);
const names = async (what, code, wanted, load) => { const saw = await taken(code, load); check(`${what} is named as what it is`, saw === wanted, saw || "nobody"); };
const FILE = "data:audio/wav;base64,AAAA", uzu = maps.packs.find((pack) => pack._base.includes("uzu-drumkit"));
await names("a number with a fraction", `note("c4").s("gm_epiano1").n(0.5)`, "gm_epiano1:1");
await names("a drum machine by its short name", `s("bd").bank("TR808")`, "RolandTR808_bd:0");
await names("another word for a sound of ours", `soundAlias('trio_sd', 'boomer')\ns("boomer:1")`, "trio_sd:1");
await names("the room, where there is one", `stack(note("a4").s("violin"), s("trio_sd").room(1).ir("chapel"), s("trio_hh").ir("concerthall"))`, "trio_sd:0 chapel:0 trio_hh:0 violin");
await names("a note that nobody recorded", `note("e2 a4").s("violin")`, "gm_violin:0 violin");
const tune = (program) => `X:1\\nM:4/4\\nL:1/4\\nK:C\\nV:1 name=\\"One\\"\\n%%MIDI program ${program}\\nCDEF|\\nV:2 name=\\"Two\\"\\n%%MIDI program 40\\ncdef|\\n`;
await names("each player in a score", `await score('choir', '${tune(52)}')\ns("choir")`, "choir_aahs@fluid violin");
await names("one of its players", `s("choir_two")`, "violin");
const band = (await taken(`await score('band', '${tune(0)}'.replace('CDEF', '"C"CDEF'), { style: 'rock' })\ns("band")`)).split(" ");
check("and the band beside it: a real piano, and drums from the bank", ["studio_piano", "violin", "percussion@fluid"].every((name) => band.includes(name)), band.join(" "));
await names("a file under a name of its own", `await samples({ kick: ['${uzu.bd[1]}'] }, '${uzu._base}')\ns("kick")`, "bd:1");
await names("a list that is loaded again", `${load}s("rhodes trio_bd")`, "rhodes:0 trio_bd:0");
// Nobody here knows who made it: least of all the one whose name it has.
await names("somebody's own recording", `await samples({ rhodes: ['${FILE}'], bd: ['${FILE}'], gm_flute: ['${FILE}'], violin: ['${FILE}'] })\ns("rhodes bd gm_flute violin")`, "");
await page.evaluate(() => engine.sounds.register("piano", { play: () => null }));
await names("an instrument that a page has put there", `s("piano")`, "");
await open();
recordings = false;
await names("whoever plays for a violin that cannot be fetched", `note("a4").s("violin")`, "gm_violin:0", true);

if (process.env.NET) {
  console.log("\nHow long until the first sound of each is there, from its own place, nothing in the cache:");
  for (const code of ['s("bd").bank("RolandTR909")', 's("[bd,hh,sd,oh]").bank("RolandTR909")', 'note("c4").s("piano")', 'note("c4").s("gm_flute")', 'note("c4").s("gm_pad_warm")', 'note("c4").s("kalimba")', 'note("c4").s("steinway")', 's("gong")', 'note("c4").s("sax")']) {
    const times = [];
    for (let i = 0; i < 3; i++) {
      const fresh = await browser.newContext(), tab = await fresh.newPage();
      await tab.goto(address), await tab.waitForFunction(() => window.own);
      times.push(await tab.evaluate(async (code) => { const { piece } = await engine.evaluate(code), from = performance.now(); await engine.sounds.load(piece, 0, 1); return Math.round(performance.now() - from); }, code));
      await fresh.close();
    }
    console.log(`  ${code.padEnd(46)} ${times.sort((a, b) => a - b).join(" / ")} ms`);
  }
}
await browser.close();
server.close();
console.log(failed ? `\n${failed} failed` : "\nall well");
process.exit(failed ? 1 : 0);
